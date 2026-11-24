import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { http, ProviderError, reais, type GatewayAdapter, type GatewayCtx } from "./types";

const BASE = "https://smokepay.com.br";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertProduction(ctx: GatewayCtx) {
  if (ctx.environment !== "production")
    throw new ProviderError(
      "A documentação da SmokePay não informa um ambiente sandbox; selecione Produção.",
      true,
    );
}

function apiKey(ctx: GatewayCtx) {
  const key = ctx.credentials.api_key?.trim();
  if (!key) throw new ProviderError("Informe a chave de API da SmokePay.", true);
  return key;
}

function webhookSecret(ctx: GatewayCtx) {
  const secret = ctx.credentials.webhook_secret?.trim();
  if (!secret) throw new ProviderError("Configure o segredo HMAC do webhook SmokePay.", true);
  return secret;
}

function fixedSplit(ctx: GatewayCtx, amountCents: number) {
  const settings = ctx.paymentSettings;
  if (!settings?.splitEnabled) return undefined;
  if (
    !UUID_PATTERN.test(settings.splitRecipientId) ||
    !Number.isInteger(settings.splitAmountCents) ||
    settings.splitAmountCents <= 0
  )
    throw new ProviderError("Configure um UUID de destino e o valor do split no Admin.", true);
  if (settings.splitAmountCents >= amountCents)
    throw new ProviderError("O valor do split precisa ser menor que o valor da cobrança.", true);
  return {
    user_id: settings.splitRecipientId,
    amount: Number(reais(settings.splitAmountCents)),
  };
}

function verifySignature(rawBody: string, header: string | null, secret: string) {
  if (!header) return false;
  const fields = new Map(
    header.split(",").map((part) => {
      const separator = part.indexOf("=");
      return separator < 0
        ? [part.trim(), ""]
        : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
    }),
  );
  const timestamp = fields.get("t") ?? "";
  const signature = fields.get("v1") ?? "";
  if (!/^\d+$/.test(timestamp) || !/^[\da-f]{64}$/i.test(signature)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function qrImage(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  if (value.startsWith("data:image/")) return value;
  return `data:image/png;base64,${value}`;
}

export const smokepay: GatewayAdapter = {
  id: "smokepay",

  async test(ctx) {
    assertProduction(ctx);
    const key = apiKey(ctx);
    webhookSecret(ctx);
    try {
      await http(`${BASE}/api/pix/${randomUUID()}`, {
        headers: { "x-api-key": key },
      });
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404)
        return "Chave de API e segredo de webhook configurados.";
      throw error;
    }
    return "Chave de API e segredo de webhook configurados.";
  },

  async createCharge(ctx, input) {
    assertProduction(ctx);
    if (input.amountCents < 100)
      throw new ProviderError("A SmokePay exige cobranças Pix de pelo menos R$ 1,00.", true);
    const split = fixedSplit(ctx, input.amountCents);
    const response = await http(`${BASE}/api/pix/create`, {
      method: "POST",
      headers: {
        "x-api-key": apiKey(ctx),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        amount: Number(reais(input.amountCents)),
        description: input.description,
        external_id: input.correlationId,
        webhook_url: ctx.webhookUrl,
        expiration: input.expiresInSec,
        ...(split ? { split: [split] } : {}),
      }),
    });

    const transaction =
      response?.transaction ?? response?.data?.transaction ?? response?.data ?? response;
    const providerRef = transaction?.id ?? transaction?.txid;
    const pixCode = transaction?.pix_copia_cola;
    if (typeof providerRef !== "string" || !providerRef || typeof pixCode !== "string" || !pixCode)
      throw new ProviderError("SmokePay não retornou o ID e o código Pix.", false);

    const expiresAt =
      typeof transaction.expires_at === "string" &&
      Number.isFinite(Date.parse(transaction.expires_at))
        ? new Date(transaction.expires_at).toISOString()
        : null;
    return {
      providerRef,
      pixCode,
      qrImage: qrImage(transaction.qr_code_base64),
      expiresAt,
    };
  },

  async getChargeStatus(ctx, providerRef) {
    assertProduction(ctx);
    const response = await http(`${BASE}/api/pix/${encodeURIComponent(providerRef)}`, {
      headers: { "x-api-key": apiKey(ctx) },
    });
    const transaction =
      response?.transaction ?? response?.data?.transaction ?? response?.data ?? response;
    const status = String(transaction?.status ?? "").toLowerCase();
    if (status === "paid") return "paid";
    if (status === "expired" || status === "cancelled" || status === "canceled") return "expired";
    if (status === "failed" || status === "refunded") return "failed";
    return "pending";
  },

  webhookRefs(body, headers, ctx, rawBody) {
    const secret = ctx.credentials.webhook_secret?.trim();
    const signature = headers.get("x-webhook-signature");
    const canonicalBody = JSON.stringify(body);
    const authorized = Boolean(
      secret &&
      signature &&
      (verifySignature(rawBody, signature, secret) ||
        (canonicalBody && verifySignature(canonicalBody, signature, secret))),
    );
    if (!authorized) return { charges: [], payouts: [], authorized: false };
    const event = String(body?.event ?? headers.get("x-webhook-event") ?? "").toLowerCase();
    if (event !== "payment.confirmed") return { charges: [], payouts: [], authorized: true };
    const ref = body?.transaction_id ?? body?.txid;
    return {
      charges: typeof ref === "string" && ref ? [ref] : [],
      payouts: [],
      authorized: true,
    };
  },
};
