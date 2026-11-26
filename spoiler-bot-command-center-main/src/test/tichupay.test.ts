import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAdapter } from "@/lib/backend/gateways/registry";
import { tichupay } from "@/lib/backend/gateways/tichupay";
import type { GatewayCtx } from "@/lib/backend/gateways/types";

const webhookSecret = "tichupay-webhook-test-secret";
const splitSettings = {
  splitEnabled: true,
  splitAmountCents: 500,
  splitRecipientId: "123e4567-e89b-42d3-a456-426614174000",
  payerEmail: null,
};

function context(overrides: Partial<GatewayCtx> = {}): GatewayCtx {
  return {
    id: "tichupay-gateway",
    environment: "production",
    credentials: {
      app_id: "",
      api_key: "tichu-api-key",
      webhook_token: "",
      webhook_secret: webhookSecret,
      client_id: "",
      client_secret: "",
      certificate_b64: "",
      public_key: "",
      secret_key: "",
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
    webhookUrl: "https://shop.example/api/public/pay/tichupay-gateway/webhook-token",
    paymentSettings: splitSettings,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("TichuPay", () => {
  it("is registered as a payment gateway", () => {
    expect(getAdapter("tichupay")).toBe(tichupay);
  });

  it("tests the API key and webhook secret through the wallet endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(tichupay.test(context())).resolves.toContain("configurados");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://tichupay.com/api/wallet",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-api-key": "tichu-api-key" }),
      }),
    );
  });

  it("creates a Pix charge with the configured fixed split and no buyer document", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        transaction: {
          id: "internal-tx-123",
          txid: "gateway-tx-123",
          status: "pending",
          pix_copia_cola: "000201-pix-code",
          qr_code_base64: "cWItY29kZQ==",
          expires_at: "2026-11-26T14:00:00.000Z",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await tichupay.createCharge(context(), {
      amountCents: 5000,
      correlationId: "order-123",
      description: "Plano VIP",
      expiresInSec: 1800,
    });

    expect(result).toEqual({
      providerRef: "internal-tx-123",
      pixCode: "000201-pix-code",
      qrImage: "data:image/png;base64,cWItY29kZQ==",
      expiresAt: "2026-11-26T14:00:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://tichupay.com/api/pix/create",
      expect.objectContaining({ method: "POST" }),
    );
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload).toMatchObject({
      amount: 50,
      description: "Plano VIP",
      external_id: "order-123",
      webhook_url: "https://shop.example/api/public/pay/tichupay-gateway/webhook-token",
      expiration: 1800,
      split: [{ user_id: splitSettings.splitRecipientId, amount: 5 }],
    });
    expect(payload).not.toHaveProperty("customer");
  });

  it("rejects a split equal to the full charge before making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      tichupay.createCharge(
        context({
          paymentSettings: { ...splitSettings, splitAmountCents: 5000 },
        }),
        {
          amountCents: 5000,
          correlationId: "order-123",
          description: "Plano VIP",
          expiresInSec: 1800,
        },
      ),
    ).rejects.toThrow("menor que a cobrança");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a webhook secret before creating a charge", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const ctx = context({
      credentials: { ...context().credentials, webhook_secret: "" },
    });

    await expect(
      tichupay.createCharge(ctx, {
        amountCents: 5000,
        correlationId: "order-123",
        description: "Plano VIP",
        expiresInSec: 1800,
      }),
    ).rejects.toThrow("segredo HMAC");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads the charge status by TichuPay transaction ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ transaction: { status: "paid" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(tichupay.getChargeStatus(context(), "internal-tx-123")).resolves.toBe("paid");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://tichupay.com/api/pix/internal-tx-123",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-api-key": "tichu-api-key" }),
      }),
    );
  });

  it("accepts only a fresh valid HMAC payment webhook", () => {
    const body = { event: "payment.confirmed", transaction_id: "internal-tx-123" };
    const rawBody = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const headers = new Headers({
      "X-Webhook-Event": "payment.confirmed",
      "X-Webhook-Signature": `t=${timestamp},v1=${signature}`,
    });

    expect(tichupay.webhookRefs(body, headers, context(), rawBody)).toEqual({
      charges: ["internal-tx-123"],
      payouts: [],
      authorized: true,
    });
    expect(tichupay.webhookRefs(body, new Headers(), context(), rawBody).authorized).toBe(false);
  });
});
