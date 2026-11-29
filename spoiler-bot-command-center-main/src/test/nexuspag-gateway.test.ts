import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChargeInput, GatewayCtx } from "@/lib/backend/gateways/types";
import { nexuspag, verifyNexusPagSignature } from "@/lib/backend/gateways/nexuspag";

const webhookSecret = "nexus-webhook-secret";
const rawBody = '{"event":"payment.confirmed","txid":"pix-123","status":"paid"}';
const ctx: GatewayCtx = {
  id: "gateway-id",
  environment: "production",
  credentials: {
    app_id: "",
    api_key: "nxp_live_test",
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
  webhookUrl: "https://tigerbot.example/api/public/pay/gateway-id/token",
  split: {
    enabled: true,
    amountCents: 500,
    recipient: "550e8400-e29b-41d4-a716-446655440000",
  },
};

const charge: ChargeInput = {
  amountCents: 5000,
  correlationId: "transaction-123",
  description: "Plano mensal",
  expiresInSec: 1800,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NexusPag gateway", () => {
  it("checks raw-body HMAC and rejects stale or altered notifications", () => {
    const now = 1_700_000_000_000;
    const timestamp = String(now / 1000);
    const signature = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const header = `t=${timestamp},v1=${signature}`;

    expect(verifyNexusPagSignature(rawBody, header, webhookSecret, now)).toBe(true);
    expect(verifyNexusPagSignature(`${rawBody} `, header, webhookSecret, now)).toBe(false);
    expect(verifyNexusPagSignature(rawBody, header, webhookSecret, now + 301_000)).toBe(false);
  });

  it("extracts a payment reference only from a valid signed confirmation", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const headers = new Headers({
      "x-webhook-event": "payment.confirmed",
      "x-webhook-signature": `t=${timestamp},v1=${signature}`,
    });

    expect(nexuspag.webhookRefs(JSON.parse(rawBody), headers, ctx, rawBody)).toEqual({
      charges: ["pix-123"],
      payouts: [],
      authorized: true,
    });
    expect(nexuspag.webhookRefs(JSON.parse(rawBody), headers, ctx, `${rawBody} `)).toEqual({
      charges: [],
      payouts: [],
      authorized: false,
    });
  });

  it("sends a fixed NexusPag split using the destination UUID and amount", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            transaction: {
              txid: "pix-123",
              pix_copia_cola: "000201...",
              qr_code_base64: "cXItY29kZQ==",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await nexuspag.createCharge(ctx, charge);
    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://nexuspag.com/api/pix/create");
    expect(body).toMatchObject({
      amount: 50,
      external_id: "transaction-123",
      webhook_url: ctx.webhookUrl,
      expiration: 1800,
      split: [
        {
          user_id: "550e8400-e29b-41d4-a716-446655440000",
          amount: 5,
        },
      ],
    });
    expect(result).toMatchObject({ providerRef: "pix-123", pixCode: "000201..." });
  });

  it("blocks an active split with an invalid destination before calling the provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const invalidCtx = {
      ...ctx,
      split: { ...ctx.split!, recipient: "not-a-uuid" },
    };

    await expect(nexuspag.createCharge(invalidCtx, charge)).rejects.toThrow(
      "Configure um UUID de conta e um valor fixo de split menor que o valor da cobrança para NexusPag.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks a fixed split equal to or above the charge amount", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const invalidCtx = {
      ...ctx,
      split: { ...ctx.split!, amountCents: charge.amountCents },
    };

    await expect(nexuspag.createCharge(invalidCtx, charge)).rejects.toThrow(
      "Configure um UUID de conta e um valor fixo de split menor que o valor da cobrança para NexusPag.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send a split when the administrator has disabled it", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            transaction: { txid: "pix-123", pix_copia_cola: "000201..." },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const disabledCtx = { ...ctx, split: { ...ctx.split!, enabled: false } };

    await nexuspag.createCharge(disabledCtx, charge);
    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).not.toHaveProperty("split");
  });

  it("requires a webhook secret before creating a charge", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const withoutSecret = {
      ...ctx,
      credentials: { ...ctx.credentials, webhook_secret: "" },
    };

    await expect(nexuspag.createCharge(withoutSecret, charge)).rejects.toThrow(
      "Informe o webhook secret da NexusPag para validar notificações.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
