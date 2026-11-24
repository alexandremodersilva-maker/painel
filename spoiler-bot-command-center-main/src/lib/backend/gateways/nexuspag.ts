import { createHmac, timingSafeEqual } from "node:crypto";
import { http, ProviderError, reais, type GatewayAdapter, type GatewayCtx } from "./types";

const BASE = "https://nexuspag.com";
const SIGNATURE_TOLERANCE_SECONDS = 300;

function apiKey(ctx: GatewayCtx) {
  const key = ctx.credentials.api_key?.trim();
  if (!key) throw new ProviderError("Informe a chave de API da NexusPag.", true);
  return key;
}

function webhookSecret(ctx: GatewayCtx) {
  const secret = ctx.credentials.webhook_secret?.trim();
  if (!secret)
    throw new ProviderError(
      "Informe o webhook secret da NexusPag para validar notificações.",
      true,
    );
  return secret;
}

function authHeaders(ctx: GatewayCtx) {
  return {
    "x-api-key": apiKey(ctx),
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

export function verifyNexusPagSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowMs = Date.now(),
) {
  if (!signatureHeader || !secret || !rawBody) return false;
  const fields = new Map(
    signatureHeader.split(",").map((field) => {
      const separator = field.indexOf("=");
      return separator < 0
        ? ["", ""]
        : [field.slice(0, separator).trim(), field.slice(separator + 1).trim()];
    }),
  );
  const timestamp = fields.get("t");
  const signature = fields.get("v1");
  if (!timestamp || !/^\d+$/.test(timestamp) || !signature || !/^[\da-f]{64}$/i.test(signature))
    return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function splitFor(ctx: GatewayCtx, chargeAmountCents: number) {
  if (!ctx.split?.enabled) return undefined;
  const userId = ctx.split.recipient.trim();
  const amountCents = ctx.split.amountCents;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    !Number.isSafeInteger(chargeAmountCents) ||
    chargeAmountCents <= amountCents
  )
    throw new ProviderError(
      "Configure um UUID de conta e um valor fixo de split menor que o valor da cobrança para NexusPag.",
      true,
    );
  return [{ user_id: userId, amount: Number(reais(amountCents)) }];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function transactionFrom(response: unknown): Record<string, unknown> {
  const root = asRecord(response) ?? {};
  const data = asRecord(root["data"]);
  return asRecord(root["transaction"]) ?? asRecord(data?.["transaction"]) ?? data ?? root;
}

function qrImage(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  return value.startsWith("data:") ? value : `data:image/png;base64,${value}`;
}

export const nexuspag: GatewayAdapter = {
  id: "nexuspag",

  async test(ctx) {
    webhookSecret(ctx);
    try {
      await http(`${BASE}/api/pix/tigerbot-connection-test`, { headers: authHeaders(ctx) });
      return "Chave de API e webhook configurados.";
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404)
        return "Chave de API aceita; o endpoint respondeu ao teste com uma transação inexistente.";
      throw error;
    }
  },

  async createCharge(ctx, input) {
    webhookSecret(ctx);
    const amount = input.amountCents / 100;
    if (!Number.isFinite(amount) || amount < 1)
      throw new ProviderError("A NexusPag exige cobranças de pelo menos R$ 1,00.", true);

    const split = splitFor(ctx, input.amountCents);
    const response = await http(`${BASE}/api/pix/create`, {
      method: "POST",
      headers: authHeaders(ctx),
      body: JSON.stringify({
        amount: Number(reais(input.amountCents)),
        description: input.description.slice(0, 200),
        external_id: input.correlationId,
        webhook_url: ctx.webhookUrl,
        expiration: input.expiresInSec,
        ...(split ? { split } : {}),
      }),
    });
    const transaction = transactionFrom(response);
    const providerRef = transaction["txid"] ?? transaction["id"];
    const pixCode = transaction["pix_copia_cola"];
    if (
      (typeof providerRef !== "string" && typeof providerRef !== "number") ||
      typeof pixCode !== "string" ||
      !providerRef ||
      !pixCode
    )
      throw new ProviderError("A NexusPag não retornou o identificador e o código Pix.", false);

    return {
      providerRef: String(providerRef),
      pixCode,
      qrImage: qrImage(transaction["qr_code_base64"]),
      expiresAt: typeof transaction["expires_at"] === "string" ? transaction["expires_at"] : null,
    };
  },

  async getChargeStatus(ctx, ref) {
    const response = await http(`${BASE}/api/pix/${encodeURIComponent(ref)}`, {
      headers: authHeaders(ctx),
    });
    const status = String(transactionFrom(response)["status"] ?? "").toLowerCase();
    if (status === "paid") return "paid";
    if (status === "expired" || status === "cancelled" || status === "canceled") return "expired";
    if (status === "failed") return "failed";
    return "pending";
  },

  webhookRefs(body, headers, ctx, rawBody) {
    const authorized = verifyNexusPagSignature(
      rawBody,
      headers.get("x-webhook-signature"),
      ctx.credentials.webhook_secret?.trim() ?? "",
    );
    if (!authorized) return { charges: [], payouts: [], authorized: false };

    const event = body?.event ?? headers.get("x-webhook-event");
    const txid = body?.txid ?? body?.transaction?.txid;
    return {
      charges: event === "payment.confirmed" && typeof txid === "string" && txid ? [txid] : [],
      payouts: [],
      authorized: true,
    };
  },
};
