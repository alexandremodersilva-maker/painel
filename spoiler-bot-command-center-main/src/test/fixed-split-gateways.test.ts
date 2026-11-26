import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { omegapay, onixpayments } from "@/lib/backend/gateways/producer-pix";
import { getAdapter } from "@/lib/backend/gateways/registry";
import { smokepay } from "@/lib/backend/gateways/smokepay";
import type { GatewayCtx } from "@/lib/backend/gateways/types";

const webhookSecret = "smokepay-webhook-test-secret";
const baseSettings = {
  splitEnabled: true,
  splitAmountCents: 500,
  splitRecipientId: "123e4567-e89b-42d3-a456-426614174000",
  payerEmail: "pagador@example.com",
};

function context(provider: "omegapay" | "onixpayments" | "smokepay"): GatewayCtx {
  return {
    id: `${provider}-gateway`,
    environment: "production",
    credentials: {
      app_id: "",
      api_key: "smoke-api-key",
      webhook_token: "webhook-token",
      webhook_secret: webhookSecret,
      client_id: "",
      client_secret: "",
      certificate_b64: "",
      public_key: "public-key",
      secret_key: "secret-key",
      hmac_secret: "",
    },
    config: {
      customer_name: "",
      customer_cpf_cnpj: "",
      pix_key: "",
      mtls_proxy_url: "",
      recipient_id: "",
      customer_email: "",
      customer_document: "",
      customer_phone: "",
      split_json: "",
    },
    webhookUrl: "https://shop.example/api/public/pay/gateway/webhook-token",
    paymentSettings: {
      ...baseSettings,
      ...(provider === "smokepay" ? {} : { splitRecipientId: "producer-123" }),
    },
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe.each(["omegapay", "onixpayments", "smokepay"] as const)(
  "gateway registry: %s",
  (provider) => {
    it("resolves the adapter", () => {
      expect(getAdapter(provider)?.id).toBe(provider);
    });
  },
);

describe.each([
  ["OmegaPay", omegapay, "https://app.omegapayments.com.br/api/v1", "omegapay"],
  ["OnixPayments", onixpayments, "https://app.onixpayments.com.br/api/v1", "onixpayments"],
] as const)("%s", (_name, adapter, baseUrl, provider) => {
  it("validates credentials through the documented transaction endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ message: "not found" }, 404));
    vi.stubGlobal("fetch", fetchMock);

    await expect(adapter.test(context(provider))).resolves.toContain("validada");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`${baseUrl}/gateway/transactions?id=`),
      expect.objectContaining({
        headers: expect.objectContaining({
          "x-public-key": "public-key",
          "x-secret-key": "secret-key",
        }),
      }),
    );
  });

  it("creates a Pix with real buyer details, the producer split, and configured email", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        transactionId: "txn-123",
        transactionStatus: "PENDING",
        order: {
          pix: {
            code: "000201-pix-code",
            image: "https://payments.example/qr.png",
            expiresAt: "2026-11-24T12:30:00.000Z",
          },
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await adapter.createCharge(context(provider), {
      amountCents: 5000,
      correlationId: "transaction-123",
      description: "Plano VIP",
      expiresInSec: 1800,
      payerName: "Maria",
      payerPhone: "11987654321",
      payerDocument: "52998224725",
    });

    expect(result).toEqual({
      providerRef: "txn-123",
      pixCode: "000201-pix-code",
      qrImage: "https://payments.example/qr.png",
      expiresAt: "2026-11-24T12:30:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${baseUrl}/gateway/pix/receive`,
      expect.objectContaining({ method: "POST" }),
    );
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload).toMatchObject({
      identifier: "transaction-123",
      amount: 50,
      client: {
        name: "Maria",
        email: "pagador@example.com",
        phone: "11987654321",
        document: "52998224725",
      },
      callbackUrl: "https://shop.example/api/public/pay/gateway/webhook-token",
      splits: [{ producerId: "producer-123", amount: 5 }],
    });
  });

  it("uses a provider-valid fallback when the Telegram name is too short", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        transactionId: "txn-123",
        transactionStatus: "PENDING",
        order: { pix: { code: "000201-pix-code" } },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await adapter.createCharge(context(provider), {
      amountCents: 5000,
      correlationId: "transaction-123",
      description: "Plano VIP",
      expiresInSec: 1800,
      payerName: "Jo",
      payerPhone: "11987654321",
      payerDocument: "52998224725",
    });

    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload.client.name).toBe("Cliente");
  });

  it("sends the buyer's phone and document instead of gateway-configured identity", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        transactionId: "txn-123",
        transactionStatus: "PENDING",
        order: { pix: { code: "000201-pix-code" } },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await adapter.createCharge(context(provider), {
      amountCents: 5000,
      correlationId: "transaction-123",
      description: "Plano VIP",
      expiresInSec: 1800,
      payerPhone: "11987654321",
      payerDocument: "52998224725",
    });

    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload.client.phone).toBe("11987654321");
    expect(payload.client.document).toBe("52998224725");
  });

  it("requires real buyer details before creating a Pix", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const ctx = context(provider);

    await expect(
      adapter.createCharge(ctx, {
        amountCents: 5000,
        correlationId: "transaction-123",
        description: "Plano VIP",
        expiresInSec: 1800,
      }),
    ).rejects.toThrow("exige CPF/CNPJ válido e telefone real do pagador");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not submit invalid buyer details", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      adapter.createCharge(context(provider), {
        amountCents: 5000,
        correlationId: "transaction-123",
        description: "Plano VIP",
        expiresInSec: 1800,
        payerPhone: "11987654321",
        payerDocument: "11111111111",
      }),
    ).rejects.toThrow("exige CPF/CNPJ válido");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not submit a split equal to the full charge", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      adapter.createCharge(
        {
          ...context(provider),
          paymentSettings: { ...baseSettings, splitAmountCents: 5000 },
        },
        {
          amountCents: 5000,
          correlationId: "transaction-123",
          description: "Plano VIP",
          expiresInSec: 1800,
          payerPhone: "11987654321",
          payerDocument: "52998224725",
        },
      ),
    ).rejects.toThrow("menor que o valor da cobrança");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a completed transaction to paid", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: { transactionStatus: "COMPLETED" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(adapter.getChargeStatus(context(provider), "txn-123")).resolves.toBe("paid");
    expect(fetchMock).toHaveBeenCalledWith(
      `${baseUrl}/gateway/transactions?id=txn-123`,
      expect.objectContaining({
        headers: expect.objectContaining({
          "x-public-key": "public-key",
          "x-secret-key": "secret-key",
        }),
      }),
    );
  });
});

describe("SmokePay", () => {
  it("creates a Pix with its fixed user split and validates HMAC webhooks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        transaction: {
          id: "smoke-txn-123",
          pix_copia_cola: "000201-smoke-pix",
          qr_code_base64: "cWItY29kZQ==",
          expires_at: "2026-11-24T12:30:00.000Z",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await smokepay.createCharge(context("smokepay"), {
      amountCents: 5000,
      correlationId: "transaction-smoke-123",
      description: "Plano VIP",
      expiresInSec: 1800,
    });

    expect(result).toEqual({
      providerRef: "smoke-txn-123",
      pixCode: "000201-smoke-pix",
      qrImage: "data:image/png;base64,cWItY29kZQ==",
      expiresAt: "2026-11-24T12:30:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://smokepay.com.br/api/pix/create",
      expect.objectContaining({ method: "POST" }),
    );
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload).toMatchObject({
      amount: 50,
      external_id: "transaction-smoke-123",
      webhook_url: "https://shop.example/api/public/pay/gateway/webhook-token",
      expiration: 1800,
      split: [
        {
          user_id: "123e4567-e89b-42d3-a456-426614174000",
          amount: 5,
        },
      ],
    });

    const body = { event: "payment.confirmed", transaction_id: "smoke-txn-123" };
    const rawBody = ` ${JSON.stringify(body)} `;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawSignature = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const headers = new Headers({
      "X-Webhook-Signature": `t=${timestamp},v1=${rawSignature}`,
    });
    expect(smokepay.webhookRefs(body, headers, context("smokepay"), rawBody)).toEqual({
      charges: ["smoke-txn-123"],
      payouts: [],
      authorized: true,
    });
    const canonicalSignature = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${JSON.stringify(body)}`)
      .digest("hex");
    expect(
      smokepay.webhookRefs(
        body,
        new Headers({ "X-Webhook-Signature": `t=${timestamp},v1=${canonicalSignature}` }),
        context("smokepay"),
        rawBody,
      ).authorized,
    ).toBe(true);
    expect(smokepay.webhookRefs(body, new Headers(), context("smokepay"), rawBody).authorized).toBe(
      false,
    );
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 301);
    const staleSignature = createHmac("sha256", webhookSecret)
      .update(`${staleTimestamp}.${rawBody}`)
      .digest("hex");
    expect(
      smokepay.webhookRefs(
        body,
        new Headers({ "X-Webhook-Signature": `t=${staleTimestamp},v1=${staleSignature}` }),
        context("smokepay"),
        rawBody,
      ).authorized,
    ).toBe(false);
  });

  it("rejects amounts below the provider minimum without making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      smokepay.createCharge(context("smokepay"), {
        amountCents: 99,
        correlationId: "transaction-small",
        description: "Plano VIP",
        expiresInSec: 1800,
      }),
    ).rejects.toThrow("pelo menos R$ 1,00");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps the provider's paid status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: { status: "paid" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(smokepay.getChargeStatus(context("smokepay"), "smoke-txn-123")).resolves.toBe(
      "paid",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://smokepay.com.br/api/pix/smoke-txn-123",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-api-key": "smoke-api-key" }),
      }),
    );
  });
});
