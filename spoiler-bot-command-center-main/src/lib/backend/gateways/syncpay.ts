import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { parsePixBuyerIdentity } from "@/lib/pix-buyer-identity";
import { http, ProviderError, reais, type GatewayAdapter, type GatewayCtx } from "./types";

const BASE_URL = "https://api.syncpayments.com.br";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CachedToken = { value: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();
const tokenRequests = new Map<string, Promise<string>>();

function credentials(ctx: GatewayCtx) {
  const clientId = ctx.credentials.client_id?.trim();
  const clientSecret = ctx.credentials.client_secret?.trim();
  if (!clientId || !clientSecret)
    throw new ProviderError("Informe o Client ID e o Client Secret da SyncPay.", true);
  return { clientId, clientSecret };
}

function webhookToken(ctx: GatewayCtx) {
  const token = ctx.credentials.webhook_token?.trim();
  if (!token) throw new ProviderError("Informe o token Bearer do webhook SyncPay.", true);
  return token;
}

function tokenKey(ctx: GatewayCtx) {
  const { clientId, clientSecret } = credentials(ctx);
  return createHash("sha256").update(`${clientId}\0${clientSecret}`).digest("hex");
}

async function requestAccessToken(ctx: GatewayCtx, key: string) {
  const { clientId, clientSecret } = credentials(ctx);
  const response = await http(`${BASE_URL}/api/partner/v1/auth-token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
  });
  const value = typeof response?.access_token === "string" ? response.access_token.trim() : "";
  const expiresIn = Number(response?.expires_in);
  if (!value || !Number.isFinite(expiresIn) || expiresIn <= 0)
    throw new ProviderError("A SyncPay não retornou um token de acesso válido.", false);

  tokenCache.set(key, {
    value,
    expiresAt: Date.now() + Math.max(expiresIn * 1000 - 60_000, 1_000),
  });
  return value;
}

async function accessToken(ctx: GatewayCtx, refresh = false) {
  const key = tokenKey(ctx);
  const cached = tokenCache.get(key);
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.value;
  if (refresh) tokenCache.delete(key);

  const pending = tokenRequests.get(key);
  if (pending) return pending;

  const request = requestAccessToken(ctx, key);
  tokenRequests.set(key, request);
  try {
    return await request;
  } finally {
    if (tokenRequests.get(key) === request) tokenRequests.delete(key);
  }
}

async function apiRequest(ctx: GatewayCtx, path: string, init: RequestInit = {}) {
  const key = tokenKey(ctx);
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(ctx, attempt === 1);
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body) headers.set("Content-Type", "application/json");
    try {
      return await http(`${BASE_URL}${path}`, { ...init, headers });
    } catch (error) {
      if (attempt === 0 && error instanceof ProviderError && error.status === 401) {
        tokenCache.delete(key);
        continue;
      }
      throw error;
    }
  }
  throw new ProviderError("A SyncPay recusou o token de acesso.", false, 401);
}

function partnerSplit(ctx: GatewayCtx) {
  const settings = ctx.paymentSettings;
  if (!settings?.splitEnabled) return undefined;
  const percentage = settings.splitPercent;
  if (
    !UUID_PATTERN.test(settings.splitRecipientId) ||
    typeof percentage !== "number" ||
    !Number.isInteger(percentage) ||
    percentage <= 0 ||
    percentage >= 100
  )
    throw new ProviderError(
      "Configure no Admin uma porcentagem inteira entre 1% e 99% e o Client ID UUID do recebedor SyncPay.",
      true,
    );
  return { percentage, user_id: settings.splitRecipientId };
}

function buyerDetails(ctx: GatewayCtx) {
  const name = ctx.config.customer_name?.trim();
  const email = ctx.config.customer_email?.trim();
  const identity =
    ctx.config.customer_document && ctx.config.customer_phone
      ? parsePixBuyerIdentity(`${ctx.config.customer_document};${ctx.config.customer_phone}`)
      : null;
  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !identity)
    throw new ProviderError(
      "Configure no Admin um nome, e-mail válido, CPF/CNPJ e telefone válidos para as cobranças SyncPay.",
      true,
    );
  return { name, email, document: identity.payerDocument, phone: identity.payerPhone };
}

function authorizedWebhook(headers: Headers, ctx: GatewayCtx) {
  const expected = ctx.credentials.webhook_token?.trim();
  const authorization = headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!expected || !match?.[1]) return false;
  const expectedBytes = Buffer.from(expected);
  const receivedBytes = Buffer.from(match[1].trim());
  return (
    expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes)
  );
}

function validSignature(headers: Headers, ctx: GatewayCtx, rawBody: string) {
  const secret = ctx.credentials.webhook_token?.trim();
  const signature = headers.get("x-syncpay-signature");
  if (!secret || !signature) return false;
  const fields = new Map(
    signature.split(",").map((part) => {
      const separator = part.indexOf("=");
      return separator < 0
        ? [part.trim(), ""]
        : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
    }),
  );
  const timestamp = fields.get("t") ?? "";
  const digest = fields.get("v1") ?? "";
  if (!/^\d+$/.test(timestamp) || !/^[\da-f]{64}$/i.test(digest)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(digest, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

function statusFromWebhook(value: unknown): "paid" | "expired" | "failed" | null {
  const status = String(value ?? "").toLowerCase();
  if (status === "completed" || status === "paid") return "paid";
  if (status === "expired") return "expired";
  if (
    ["failed", "refused", "three_ds_failed", "refunding", "refunded", "chargeback", "med"].includes(
      status,
    )
  )
    return "failed";
  return null;
}

function chargeStatus(response: unknown) {
  const root = response as {
    data?: { transaction?: { status?: unknown } };
    transaction?: { status?: unknown };
  };
  const status = String(root?.data?.transaction?.status ?? root?.transaction?.status ?? "")
    .trim()
    .toLowerCase();
  if (status === "completed" || status === "paid") return "paid" as const;
  if (status === "expired") return "expired" as const;
  if (
    ["failed", "refused", "three_ds_failed", "refunding", "refunded", "chargeback", "med"].includes(
      status,
    )
  )
    return "failed" as const;
  return "pending" as const;
}

export const syncpay: GatewayAdapter = {
  id: "syncpay",

  async test(ctx) {
    webhookToken(ctx);
    buyerDetails(ctx);
    const response = await apiRequest(ctx, "/api/partner/v1/profile");
    const profile = response?.data;
    if (profile?.status !== "approved")
      throw new ProviderError(
        `A conta SyncPay precisa estar aprovada para transacionar (status atual: ${String(profile?.status ?? "desconhecido")}).`,
        true,
      );
    return "Credenciais SyncPay e conta aprovada.";
  },

  async createCharge(ctx, input) {
    webhookToken(ctx);
    if (input.amountCents < 100)
      throw new ProviderError("A SyncPay exige cobranças Pix de pelo menos R$ 1,00.", true);
    if (!ctx.webhookUrl.startsWith("https://"))
      throw new ProviderError(
        "Configure uma URL pública HTTPS para receber webhooks SyncPay.",
        true,
      );

    const split = partnerSplit(ctx);
    const response = await apiRequest(ctx, "/api/partner/v1/cash-in", {
      method: "POST",
      body: JSON.stringify({
        amount: Number(reais(input.amountCents)),
        description: input.description,
        webhook_url: ctx.webhookUrl,
        client: buyerDetails(ctx),
        ...(split ? { split: [split] } : {}),
      }),
    });
    const data = response?.data ?? response;
    const providerRef =
      typeof data?.identifier === "string" ? data.identifier : data?.transaction?.reference_id;
    const pixCode = typeof data?.pix_code === "string" ? data.pix_code : data?.payment?.pix?.code;
    if (typeof providerRef !== "string" || !providerRef || typeof pixCode !== "string" || !pixCode)
      throw new ProviderError("A SyncPay não retornou o identificador e o código Pix.", false);
    return { providerRef, pixCode, expiresAt: null };
  },

  async getChargeStatus(ctx, providerRef) {
    const response = await apiRequest(
      ctx,
      `/api/partner/v2/transactions/${encodeURIComponent(providerRef)}`,
    );
    return chargeStatus(response);
  },

  webhookRefs(body, headers, ctx, rawBody) {
    const event = String(
      headers.get("x-syncpay-event") ??
        body?.event ??
        headers.get("x-webhook-event") ??
        headers.get("x-event") ??
        "",
    ).toLowerCase();
    const transactionEvent = event === "transaction.created" || event === "transaction.updated";
    const authorized = transactionEvent
      ? validSignature(headers, ctx, rawBody)
      : authorizedWebhook(headers, ctx);
    if (!authorized) return { charges: [], payouts: [], authorized: false };

    if (
      event &&
      !["cashin.created", "cashin.updated", "transaction.created", "transaction.updated"].includes(
        event,
      )
    )
      return { charges: [], payouts: [], authorized: true };

    const transaction = body?.transaction;
    const status = String(transaction?.status ?? body?.status ?? "").toLowerCase();
    if (status === "pending") return { charges: [], payouts: [], authorized: true };

    const ref =
      (typeof transaction?.reference_id === "string" && transaction.reference_id) ||
      (typeof body?.id === "string" && body.id) ||
      (typeof body?.reference_id === "string" && body.reference_id) ||
      (typeof body?.identifier === "string" && body.identifier) ||
      "";
    const chargeStatus = statusFromWebhook(status);
    return {
      charges: ref && chargeStatus ? [ref] : [],
      payouts: [],
      authorized: true,
      ...(ref && chargeStatus ? { chargeStatuses: { [ref]: chargeStatus } } : {}),
    };
  },
};
