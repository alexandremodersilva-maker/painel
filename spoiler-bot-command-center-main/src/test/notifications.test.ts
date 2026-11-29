import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  devices: [{ token: "registered-device-token" }],
}));

vi.mock("google-auth-library", () => ({
  JWT: class {
    async getAccessToken() {
      return { token: "test-access-token" };
    }
  },
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: state.devices, error: null }).then(resolve, reject),
      };
      return query;
    },
  },
}));

import {
  buildAdminPushPayload,
  sendPixPushNotification,
  sendStoreSupportTicketPushNotification,
} from "@/lib/notifications.server";

const previousServiceAccount = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"];

beforeEach(() => {
  process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] = JSON.stringify({
    project_id: "test-project",
    client_email: "firebase@test.invalid",
    private_key: "test-private-key",
  });
});

afterEach(() => {
  if (previousServiceAccount === undefined) delete process.env["FIREBASE_SERVICE_ACCOUNT_JSON"];
  else process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] = previousServiceAccount;
  vi.unstubAllGlobals();
});

describe("buildAdminPushPayload", () => {
  it("uses the TigerBot site logo when no custom logo is provided", () => {
    const payload = buildAdminPushPayload({
      title: "TigerBot",
      body: "Atualização",
    });

    expect(payload.android?.notification?.icon).toBe("ic_stat_tigerbot");
    expect(payload.android?.notification?.color).toBe("#e89bb6");
    expect(payload.android?.notification?.image).toBe("https://tigrebot.com.br/tigerbot-logo.png");
  });

  it("keeps a premium branded payload with a logo image", () => {
    const payload = buildAdminPushPayload({
      title: "Promo imperdível",
      body: "Seu painel foi atualizado.",
      icon: "🐯",
      logoUrl: "https://example.com/tigerbot-logo.png",
    });

    expect(payload.title).toBe("Promo imperdível");
    expect(payload.body).toBe("Seu painel foi atualizado.");
    expect(payload.android?.notification?.icon).toBe("ic_stat_tigerbot");
    expect(payload.android?.notification?.image).toBe("https://example.com/tigerbot-logo.png");
  });
});

describe("push delivery", () => {
  it("retries a transient Firebase failure and delivers the Pix notification", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("temporarily unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sendPixPushNotification("user-1", "transaction-1", 1250, "pix_generated"),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const request = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(request.message.token).toBe(state.devices[0]?.token);
    expect(request.message.notification.image).toBe("https://tigrebot.com.br/tigerbot-logo.png");
    expect(request.message.android.notification.image).toBe(
      "https://tigrebot.com.br/tigerbot-logo.png",
    );
    expect(request.message.data).toEqual({
      event: "pix_generated",
      transactionId: "transaction-1",
    });
  });

  it("does not retry a permanent Firebase rejection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{"error":{"status":"INVALID_ARGUMENT"}}', { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sendPixPushNotification("user-1", "transaction-2", 1250, "pix_generated"),
    ).rejects.toThrow("Could not send 1 of 1 Pix push notification(s).");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("notifies the store owner about a new support ticket with the WhatsApp contact", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sendStoreSupportTicketPushNotification({
        userId: "owner-1",
        ticketId: "ticket-1",
        storeSlug: "minha-loja",
        customerName: "Ana",
        customerWhatsapp: "+5511999999999",
      }),
    ).resolves.toBeUndefined();

    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.message.notification.title).toBe("Novo chamado de suporte");
    expect(request.message.notification.body).toContain("WhatsApp: +5511999999999");
    expect(request.message.data).toEqual({
      event: "store_support_ticket",
      ticketId: "ticket-1",
      storeSlug: "minha-loja",
      customerWhatsapp: "+5511999999999",
    });
  });
});
