import { beforeEach, describe, expect, it, vi } from "vitest";

const pushMocks = vi.hoisted(() => ({
  addListener: vi.fn(),
  register: vi.fn(),
  createChannel: vi.fn(),
  checkPermissions: vi.fn().mockResolvedValue({ display: "granted" }),
  requestPermissions: vi.fn(),
  schedule: vi.fn(),
  channel: {
    on: vi.fn(),
    subscribe: vi.fn(),
  },
}));
pushMocks.channel.on.mockImplementation(() => pushMocks.channel);

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isPluginAvailable: () => false,
    isNativePlatform: () => true,
    getPlatform: () => "android",
  },
}));

vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    addListener: pushMocks.addListener,
    register: pushMocks.register,
  },
}));

vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    createChannel: pushMocks.createChannel,
    checkPermissions: pushMocks.checkPermissions,
    requestPermissions: pushMocks.requestPermissions,
    schedule: pushMocks.schedule,
  },
}));

vi.mock("@capacitor/app", () => ({ App: {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: vi.fn(() => pushMocks.channel),
    removeChannel: vi.fn(),
  },
}));
vi.mock("@/lib/notifications.functions", () => ({
  registerDevicePushToken: vi.fn(),
  unregisterDevicePushToken: vi.fn(),
}));

import {
  buildTransactionNotification,
  registerNativePushNotifications,
} from "@/lib/native-app";

describe("native push notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a live local notification when a Pix charge becomes pending", () => {
    const notification = buildTransactionNotification(
      {
        id: "transaction-1",
        kind: "sale",
        status: "pending",
        amount_cents: 1590,
        payment_currency: "BRL",
      },
      "creating",
    );

    expect(notification).toEqual({
      key: "transaction-1:pix_generated",
      event: "pix_generated",
      title: "Pix gerado",
      body: "Uma cobrança de R$ 15,90 foi criada.",
    });
  });

  it("shows a live local notification when a Pix payment is confirmed", () => {
    const notification = buildTransactionNotification(
      {
        id: "transaction-1",
        kind: "sale",
        status: "paid",
        amount_cents: 1590,
        payment_currency: "BRL",
      },
      "pending",
    );

    expect(notification?.event).toBe("pix_confirmed");
    expect(notification?.title).toBe("Venda confirmada");
    expect(notification?.body).toContain("R$ 15,90");
  });

  it("uses Supabase to show a branded alert when Firebase push is unavailable", async () => {
    await registerNativePushNotifications("user-id");

    expect(pushMocks.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({ id: "pix-alerts", lightColor: "#e89bb6" }),
    );
    expect(pushMocks.channel.on).toHaveBeenCalledTimes(2);
    expect(pushMocks.channel.subscribe).toHaveBeenCalled();
    expect(pushMocks.addListener).not.toHaveBeenCalled();
    expect(pushMocks.register).not.toHaveBeenCalled();

    const updateListener = pushMocks.channel.on.mock.calls[1]?.[2];
    expect(updateListener).toBeTypeOf("function");
    if (typeof updateListener !== "function") throw new Error("The transaction listener is missing.");
    updateListener({
      new: {
        id: "transaction-2",
        kind: "sale",
        status: "pending",
        amount_cents: 1590,
        payment_currency: "BRL",
      },
      old: { status: "creating" },
    });

    await vi.waitFor(() => {
      expect(pushMocks.schedule).toHaveBeenCalledWith({
        notifications: [
          expect.objectContaining({
            title: "Pix gerado",
            largeIcon: "ic_large_tigerbot",
            iconColor: "#e89bb6",
          }),
        ],
      });
    });
  });
});
