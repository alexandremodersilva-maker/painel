import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChargeInput, GatewayCtx } from "@/lib/backend/gateways/types";
import { nxgate, pickBalance } from "@/lib/backend/gateways/nxgate";

const ctx: GatewayCtx = {
  id: "gateway-id",
  environment: "production",
  credentials: {
    app_id: "",
    api_key: "nxgate-test-key",
    webhook_token: "",
    webhook_secret: "",
    client_id: "",
    client_secret: "",
    certificate_b64: "",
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
  webhookUrl: "https://tigerbot.example/webhook",
  split: { enabled: true, percent: 15, recipient: "tigerbot-partner" },
};

describe("NXGate balance reading", () => {
  it("reads the available balance from the SDK shape", () => {
    expect(pickBalance({ balance: 10, blocked: 2, available: 8 })).toBe(8);
  });
  it("reads the Portuguese 'saldo' shape used by API Full accounts", () => {
    expect(pickBalance({ saldo: "1234,56" })).toBe(1234.56);
  });
  it("reads a nested data object", () => {
    expect(pickBalance({ data: { saldo_disponivel: 50 } })).toBe(50);
  });
  it("fails loudly instead of showing R$ 0,00 on an unknown answer", () => {
    expect(() => pickBalance({ foo: "bar" })).toThrow();
  });
});

describe("NXGate split payments", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends split_users through the API Full endpoint", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            data: { idTransaction: "nx-123", paymentCode: "000201..." },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const charge: ChargeInput = {
      amountCents: 4200,
      correlationId: "transaction-456",
      description: "Plano mensal",
      expiresInSec: 1800,
    };

    await nxgate.createCharge(ctx, charge);
    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.nxgate.com.br/pix/gerar");
    expect(body).toMatchObject({
      api_key: "nxgate-test-key",
      valor: 42,
      split_users: [{ username: "tigerbot-partner", percentage: 15 }],
    });
  });
});
