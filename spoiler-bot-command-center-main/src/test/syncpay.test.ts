import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { getAdapter } from "@/lib/backend/gateways/registry";
import { syncpay } from "@/lib/backend/gateways/syncpay";
import type { GatewayCtx } from "@/lib/backend/gateways/types";

let contextNumber = 0;
const recipientId = "123e4567-e89b-42d3-a456-426614174000";

function context(overrides: Partial<GatewayCtx> = {}): GatewayCtx {
  contextNumber += 1;
  return {
    id: `syncpay-gateway-${contextNumber}`,
    environment: "production",
    credentials: {
      app_id: "",
      api_key: "",
      webhook_token: "syncpay-webhook-token",
      webhook_secret: "",
      client_id: `syncpay-client-${contextNumber}`,
      client_secret: "syncpay-client-secret",
      certificate_b64: "",
      public_key: "",
      secret_key: "",
      hmac_secret: "",
    },
    config: {
      customer_name: "Maria da Silva",
      customer_cpf_cnpj: "",
      pix_key: "",
      mtls_proxy_url: "",
      recipient_id: "",
      customer_email: "pagador@example.com",
      customer_document: "529.982.247-25",
      customer_phone: "(11) 98765-4321",
      split_json: "",
    },
    webhookUrl: "https://shop.example/api/public/pay/gateway/webhook-token",
    paymentSettings: {
      splitEnabled: true,
      splitAmountCents: 500,
      splitRecipientId: recipientId,
      payerEmail: null,
      splitPercent: 12,
    },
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

describe("SyncPay", () => {
  it("is registered as a payment gateway", () => {
    expect(getAdapter("syncpay")).toBe(syncpay);
  });

  it("authenticates and verifies the partner profile", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-1", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: { status: "approved" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(syncpay.test(context())).resolves.toContain("aprovada");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.syncpayments.com.br/api/partner/v1/auth-token",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      client_id: expect.any(String),
      client_secret: "syncpay-client-secret",
    });
    const profileCall = fetchMock.mock.calls[1];
    expect(profileCall?.[0]).toBe("https://api.syncpayments.com.br/api/partner/v1/profile");
    expect(new Headers(profileCall?.[1]?.headers).get("Authorization")).toBe("Bearer access-1");
  });

  it("creates a Pix charge with the admin split percentage and configured payer data", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-2", expires_in: 3600 }))
      .mockResolvedValueOnce(
        jsonResponse({
          identifier: "syncpay-reference-123",
          pix_code: "000201-pix-code",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const ctx = context();

    await expect(
      syncpay.createCharge(ctx, {
        amountCents: 5000,
        correlationId: "order-123",
        description: "Plano VIP",
        expiresInSec: 1800,
      }),
    ).resolves.toEqual({
      providerRef: "syncpay-reference-123",
      pixCode: "000201-pix-code",
      expiresAt: null,
    });
    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(payload).toMatchObject({
      amount: 50,
      description: "Plano VIP",
      webhook_url: ctx.webhookUrl,
      client: {
        name: "Maria da Silva",
        email: "pagador@example.com",
        document: "52998224725",
        phone: "11987654321",
      },
      split: [{ percentage: 12, user_id: recipientId }],
    });
  });

  it("rejects an invalid recipient or percentage before creating a charge", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      syncpay.createCharge(
        context({
          paymentSettings: {
            splitEnabled: true,
            splitAmountCents: 500,
            splitRecipientId: "not-a-uuid",
            payerEmail: null,
            splitPercent: 12,
          },
        }),
        {
          amountCents: 5000,
          correlationId: "order-123",
          description: "Plano VIP",
          expiresInSec: 1800,
        },
      ),
    ).rejects.toThrow("Client ID UUID");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a completed transaction to paid", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-3", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: { transaction: { status: "completed" } } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(syncpay.getChargeStatus(context(), "reference-123")).resolves.toBe("paid");
    const statusCall = fetchMock.mock.calls[1];
    expect(statusCall?.[0]).toBe(
      "https://api.syncpayments.com.br/api/partner/v2/transactions/reference-123",
    );
    expect(new Headers(statusCall?.[1]?.headers).get("Authorization")).toBe("Bearer access-3");
  });

  it("renews an expired access token once after an API 401", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "expired-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthenticated." }, 401))
      .mockResolvedValueOnce(jsonResponse({ access_token: "fresh-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: { transaction: { status: "completed" } } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(syncpay.getChargeStatus(context(), "reference-789")).resolves.toBe("paid");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Authorization")).toBe(
      "Bearer expired-token",
    );
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get("Authorization")).toBe(
      "Bearer fresh-token",
    );
  });

  it("accepts only webhooks with the configured Bearer token", () => {
    const ctx = context();
    const body = { id: "reference-123", status: "completed" };
    const validHeaders = new Headers({ Authorization: "Bearer syncpay-webhook-token" });

    expect(syncpay.webhookRefs(body, validHeaders, ctx, JSON.stringify(body))).toEqual({
      charges: ["reference-123"],
      payouts: [],
      authorized: true,
      chargeStatuses: { "reference-123": "paid" },
    });
    expect(
      syncpay.webhookRefs(
        body,
        new Headers({ Authorization: "Bearer wrong-token" }),
        ctx,
        JSON.stringify(body),
      ).authorized,
    ).toBe(false);
  });

  it("verifies modern transaction webhooks using the raw-body HMAC", () => {
    const ctx = context();
    const body = {
      event: "transaction.updated",
      transaction: { reference_id: "reference-456", status: "completed" },
    };
    const rawBody = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const digest = createHmac("sha256", ctx.credentials.webhook_token)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const headers = new Headers({
      "X-SyncPay-Event": "transaction.updated",
      "X-SyncPay-Signature": `t=${timestamp},v1=${digest}`,
    });

    expect(syncpay.webhookRefs(body, headers, ctx, rawBody)).toEqual({
      charges: ["reference-456"],
      payouts: [],
      authorized: true,
      chargeStatuses: { "reference-456": "paid" },
    });

    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 301);
    const staleDigest = createHmac("sha256", ctx.credentials.webhook_token)
      .update(`${staleTimestamp}.${rawBody}`)
      .digest("hex");
    expect(
      syncpay.webhookRefs(
        body,
        new Headers({
          "X-SyncPay-Event": "transaction.updated",
          "X-SyncPay-Signature": `t=${staleTimestamp},v1=${staleDigest}`,
        }),
        ctx,
        rawBody,
      ).authorized,
    ).toBe(false);
  });
});
