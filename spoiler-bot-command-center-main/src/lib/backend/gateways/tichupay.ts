import { createHmac, timingSafeEqual } from "node:crypto";
import { http, ProviderError, reais, type GatewayAdapter, type GatewayCtx } from "./types";

const BASE_URL = "https://tichupay.com";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function transactionFrom(value: unknown): JsonObject | null {
  const root = asObject(value);
  return (
    asObject(root?.["transaction"]) ?? asObject(asObject(root?.["data"])?.["transaction"]) ?? root
  );
}

function apiKey(ctx: GatewayCtx) {
  const key = ctx.credentials.api_key?.trim();
  if (!key) throw new ProviderError("Informe a chave de API da TichuPay.", true);
  return key;
}

function webhookSecret(ctx: GatewayCtx) {
  const secret = ctx.credentials.webhook_secret?.trim();
  if (!secret) throw new ProviderError("Informe o segredo HMAC do webhook TichuPay.", true);
  return secret;
}

function assertProduction(ctx: GatewayCtx) {
  if (ctx.environment !== "production")
    throw new ProviderError("A TichuPay não documenta ambiente sandbox; selecione Produção.", true);
}

function authHeaders(ctx: GatewayCtx) {
  return {
    "x-api-key": apiKey(ctx),
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

function fixedSplit(ctx: GatewayCtx, amountCents: number) {
  const settings = ctx.paymentSettings;
  if (!settings?.splitEnabled) return undefined;
  if (
    !UUID_PATTERN.test(settings.splitRecipientId) ||
    !Number.isInteger(settings.splitAmountCents) ||
    settings.splitAmountCents <= 0 ||
    settings.splitAmountCents >= amountCents
  )
    throw new ProviderError(
      "Configure no Admin um UUID de destino e um valor de split menor que a cobrança TichuPay.",
      true,
    );
  return {
    user_id: settings.splitRecipientId,
    amount: Number(reais(settings.splitAmountCents)),
  };
}

function verifiedWebhook(headers: Headers, ctx: GatewayCtx, rawBody: string): boolean {
  const secret = ctx.credentials.webhook_secret?.trim();
  const signature = headers.get("x-webhook-signature");
  if (!secret || !signature) return false;

  const fields = Object.fromEntries(
    signature.split(",").map((part) => {
      const separator = part.indexOf("=");
      return separator < 0
        ? [part.trim(), ""]
        : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
    }),
  );
  const timestamp = fields["t"];
  const digest = fields["v1"];
  if (!timestamp || !/^\d+$/.test(timestamp) || !digest || !/^[a-f0-9]{64}$/i.test(digest))
    return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(digest, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function chargeStatus(response: unknown) {
  const transaction = transactionFrom(response);
  const status =
    typeof transaction?.["status"] === "string" ? transaction["status"].trim().toLowerCase() : "";
  if (["paid", "confirmed", "completed"].includes(status)) return "paid" as const;
  if (status === "expired") return "expired" as const;
  if (["failed", "canceled", "cancelled", "refunded", "charged_back", "rejected"].includes(status))
    return "failed" as const;
  return "pending" as const;
}

export const tichupay: GatewayAdapter = {
  id: "tichupay",

  async test(ctx) {
    assertProduction(ctx);
    webhookSecret(ctx);
    const response = await http(`${BASE_URL}/api/wallet`, { headers: authHeaders(ctx) });
    if (response?.success === false)
      throw new ProviderError("A TichuPay recusou a chave de API.", true);
    return "Conexão TichuPay e webhook configurados.";
  },

  async createCharge(ctx, input) {
    assertProduction(ctx);
    webhookSecret(ctx);
    if (input.amountCents < 100)
      throw new ProviderError("A cobrança TichuPay precisa ser de pelo menos R$ 1,00.", true);
    if (!ctx.webhookUrl.startsWith("https://"))
      throw new ProviderError(
        "Configure uma URL pública HTTPS para receber o webhook TichuPay.",
        true,
      );

    const split = fixedSplit(ctx, input.amountCents);
    const response = await http(`${BASE_URL}/api/pix/create`, {
      method: "POST",
      headers: authHeaders(ctx),
      body: JSON.stringify({
        amount: Number(reais(input.amountCents)),
        description: input.description,
        external_id: input.correlationId,
        webhook_url: ctx.webhookUrl,
        expiration: input.expiresInSec,
        ...(split ? { split: [split] } : {}),
      }),
    });

    const transaction = transactionFrom(response) ?? {};
    const providerRef =
      typeof transaction["id"] === "string"
        ? transaction["id"]
        : typeof transaction["txid"] === "string"
          ? transaction["txid"]
          : null;
    const pixCode =
      typeof transaction["pix_copia_cola"] === "string" ? transaction["pix_copia_cola"] : null;
    if (!providerRef || !pixCode)
      throw new ProviderError("A TichuPay não retornou o ID da transação e o código Pix.", false);

    const base64 =
      typeof transaction["qr_code_base64"] === "string" ? transaction["qr_code_base64"] : "";
    const qrImage = base64
      ? base64.startsWith("data:image/")
        ? base64
        : `data:image/png;base64,${base64}`
      : null;
    const expiresAt =
      typeof transaction["expires_at"] === "string" &&
      Number.isFinite(Date.parse(transaction["expires_at"]))
        ? new Date(transaction["expires_at"]).toISOString()
        : null;
    return { providerRef, pixCode, qrImage, expiresAt };
  },

  async getChargeStatus(ctx, providerRef) {
    assertProduction(ctx);
    const response = await http(`${BASE_URL}/api/pix/${encodeURIComponent(providerRef)}`, {
      headers: authHeaders(ctx),
    });
    return chargeStatus(response);
  },

  webhookRefs(body, headers, ctx, rawBody) {
    if (!verifiedWebhook(headers, ctx, rawBody))
      return { charges: [], payouts: [], authorized: false };

    const event =
      headers.get("x-webhook-event") ?? (typeof body?.event === "string" ? body.event : "");
    if (event !== "payment.confirmed") return { charges: [], payouts: [], authorized: true };

    const ref =
      (typeof body?.transaction_id === "string" && body.transaction_id) ||
      (typeof body?.txid === "string" && body.txid) ||
      "";
    return { charges: ref ? [ref] : [], payouts: [], authorized: true };
  },
};
