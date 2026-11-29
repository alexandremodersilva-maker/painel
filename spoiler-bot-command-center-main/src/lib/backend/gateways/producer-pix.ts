import { randomUUID } from "node:crypto";
import { parsePixBuyerIdentity } from "@/lib/pix-buyer-identity";
import { http, ProviderError, reais, type GatewayAdapter, type GatewayCtx } from "./types";

const terminalEvents = new Set([
  "TRANSACTION_CREATED",
  "TRANSACTION_PAID",
  "TRANSACTION_CANCELED",
  "TRANSACTION_REFUNDED",
  "TRANSACTION_CHARGED_BACK",
]);

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : null;
}

function transactionPayload(response: unknown) {
  const root = asObject(response);
  const payload = root?.["data"] ?? response;
  if (Array.isArray(payload)) return asObject(payload[0]);
  const payloadObject = asObject(payload);
  if (!payloadObject) return null;
  const transaction = asObject(payloadObject["transaction"]);
  if (transaction) return transaction;
  const transactions = payloadObject["transactions"];
  if (Array.isArray(transactions)) return asObject(transactions[0]);
  return payloadObject;
}

function assertProduction(ctx: GatewayCtx, providerName: string) {
  if (ctx.environment !== "production")
    throw new ProviderError(
      `${providerName} não documenta um ambiente sandbox; selecione Produção.`,
      true,
    );
}

function authHeaders(ctx: GatewayCtx) {
  const publicKey = ctx.credentials.public_key?.trim();
  const secretKey = ctx.credentials.secret_key?.trim();
  if (!publicKey || !secretKey)
    throw new ProviderError("Informe as chaves pública e secreta do gateway.", true);
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    "x-public-key": publicKey,
    "x-secret-key": secretKey,
  };
}

function payerEmail(ctx: GatewayCtx, providerName: string) {
  const email = ctx.paymentSettings?.payerEmail?.trim();
  if (!email)
    throw new ProviderError(
      `Configure no Admin o e-mail padrão de contato enviado nas cobranças ${providerName}.`,
      true,
    );
  return email;
}

function payerName(ctx: GatewayCtx, providerName: string) {
  const name = ctx.config.customer_name?.trim();
  if (!name || name.length < 3)
    throw new ProviderError(`Configure no Admin o nome exigido pela API ${providerName}.`, true);
  return name;
}

function payerIdentity(ctx: GatewayCtx, providerName: string) {
  const identity =
    ctx.config.customer_phone && ctx.config.customer_document
      ? parsePixBuyerIdentity(`${ctx.config.customer_document};${ctx.config.customer_phone}`)
      : null;
  if (!identity)
    throw new ProviderError(
      `Configure no Admin um CPF/CNPJ e telefone válidos para o gateway ${providerName}.`,
      true,
    );
  return identity;
}

function formattedDocument(document: string) {
  return document.length === 11
    ? `${document.slice(0, 3)}.${document.slice(3, 6)}.${document.slice(6, 9)}-${document.slice(9)}`
    : `${document.slice(0, 2)}.${document.slice(2, 5)}.${document.slice(5, 8)}/${document.slice(8, 12)}-${document.slice(12)}`;
}

function splitPayload(ctx: GatewayCtx, amountCents: number) {
  const settings = ctx.paymentSettings;
  if (!settings?.splitEnabled) return undefined;
  if (!settings.splitRecipientId.trim() || settings.splitAmountCents <= 0)
    throw new ProviderError("Configure o destino e o valor do split no Admin.", true);
  if (settings.splitAmountCents >= amountCents)
    throw new ProviderError("O valor do split precisa ser menor que o valor da cobrança.", true);
  return {
    producerId: settings.splitRecipientId.trim(),
    amount: Number(reais(settings.splitAmountCents)),
  };
}

function chargeStatus(response: unknown) {
  const transaction = transactionPayload(response);
  const root = asObject(response);
  const status = (
    stringValue(transaction?.["transactionStatus"]) ??
    stringValue(transaction?.["status"]) ??
    stringValue(root?.["status"]) ??
    ""
  ).toUpperCase();
  if (["COMPLETED", "PAID", "SUCCESS"].includes(status)) return "paid" as const;
  if (["EXPIRED", "CANCELED", "CANCELLED"].includes(status)) return "expired" as const;
  if (["FAILED", "REFUNDED", "CHARGED_BACK", "REJECTED"].includes(status)) return "failed" as const;
  return "pending" as const;
}

export function createProducerPixAdapter(
  id: "omegapay" | "onixpayments",
  providerName: string,
  baseUrl: string,
): GatewayAdapter {
  return {
    id,

    async test(ctx) {
      assertProduction(ctx, providerName);
      const headers = authHeaders(ctx);
      payerEmail(ctx, providerName);
      payerName(ctx, providerName);
      payerIdentity(ctx, providerName);
      const query = new URLSearchParams({ id: randomUUID() });
      try {
        await http(`${baseUrl}/gateway/transactions?${query}`, { headers });
      } catch (error) {
        if (!(error instanceof ProviderError) || error.status !== 404) throw error;
      }
      return `Conexão ${providerName} validada.`;
    },

    async createCharge(ctx, input) {
      assertProduction(ctx, providerName);
      const headers = authHeaders(ctx);
      const email = payerEmail(ctx, providerName);
      const identity = payerIdentity(ctx, providerName);
      const split = splitPayload(ctx, input.amountCents);
      const response: unknown = await http(`${baseUrl}/gateway/pix/receive`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          identifier: input.correlationId,
          amount: Number(reais(input.amountCents)),
          client: {
            name: payerName(ctx, providerName),
            email,
            phone: `+55${identity.payerPhone}`,
            document: formattedDocument(identity.payerDocument),
          },
          callbackUrl: ctx.webhookUrl,
          ...(split ? { splits: [split] } : {}),
        }),
      });

      const transaction = transactionPayload(response);
      const root = asObject(response);
      const status = (
        stringValue(transaction?.["transactionStatus"]) ??
        stringValue(transaction?.["status"]) ??
        stringValue(root?.["status"]) ??
        ""
      ).toUpperCase();
      if (["FAILED", "REJECTED", "CANCELED", "CANCELLED"].includes(status))
        throw new ProviderError(
          `${providerName} recusou a cobrança: ${stringValue(transaction?.["errorDescription"]) ?? status}.`,
          true,
        );

      const providerRef = stringValue(transaction?.["transactionId"]);
      const pix =
        asObject(transaction?.["pix"]) ?? asObject(asObject(transaction?.["order"])?.["pix"]);
      const pixCode = stringValue(pix?.["code"]);
      if (!providerRef || !pixCode || !pix) {
        const missing = [
          !providerRef ? "transactionId" : null,
          !pixCode ? "pix.code" : null,
        ].filter(Boolean);
        throw new ProviderError(
          `${providerName} não retornou ${missing.join(" e ")} na resposta de criação.`,
          false,
        );
      }

      const image = stringValue(pix["image"]) ?? "";
      let qrImage: string | null = null;
      if (image) {
        try {
          const parsed = new URL(image);
          if (parsed.protocol === "https:" && !parsed.username && !parsed.password)
            qrImage = parsed.toString();
        } catch {
          qrImage = null;
        }
      }
      if (!qrImage) {
        const base64 = stringValue(pix["base64"])?.replace(/\s/g, "") ?? "";
        const encoded = base64.replace(/^data:image\/png;base64,/, "");
        if (encoded && /^[A-Za-z0-9+/]*={0,2}$/.test(encoded))
          qrImage = `data:image/png;base64,${encoded}`;
      }

      const providerExpiresAt = pix["expiresAt"];
      const expiresAt =
        typeof providerExpiresAt === "string" && Number.isFinite(Date.parse(providerExpiresAt))
          ? new Date(providerExpiresAt).toISOString()
          : null;
      return { providerRef, pixCode, qrImage, expiresAt };
    },

    async getChargeStatus(ctx, providerRef) {
      assertProduction(ctx, providerName);
      const headers = authHeaders(ctx);
      const query = new URLSearchParams({ id: providerRef });
      const response = await http(`${baseUrl}/gateway/transactions?${query}`, { headers });
      return chargeStatus(response);
    },

    webhookRefs(body, headers) {
      const event = String(
        body?.event ?? body?.data?.event ?? headers.get("x-webhook-event") ?? "",
      ).toUpperCase();
      if (!terminalEvents.has(event)) return { charges: [], payouts: [], authorized: true };
      const ref =
        body?.transactionId ??
        body?.data?.transactionId ??
        body?.transaction?.id ??
        body?.data?.transaction?.id ??
        body?.id ??
        body?.data?.id;
      return {
        charges: typeof ref === "string" && ref ? [ref] : [],
        payouts: [],
        authorized: true,
      };
    },
  };
}

export const omegapay = createProducerPixAdapter(
  "omegapay",
  "OmegaPay",
  "https://app.omegapayments.com.br/api/v1",
);

export const onixpayments = createProducerPixAdapter(
  "onixpayments",
  "OnixPayments",
  "https://app.onixpayments.com.br/api/v1",
);
