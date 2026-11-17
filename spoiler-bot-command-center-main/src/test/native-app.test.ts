import { beforeEach, describe, expect, it, vi } from "vitest";

const pushMocks = vi.hoisted(() => ({
  addListener: vi.fn(),
  register: vi.fn(),
  createChannel: vi.fn(),
}));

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
  LocalNotifications: { createChannel: pushMocks.createChannel },
}));

vi.mock("@capacitor/app", () => ({ App: {} }));
vi.mock("@/lib/notifications.functions", () => ({
  registerDevicePushToken: vi.fn(),
  unregisterDevicePushToken: vi.fn(),
}));

import { registerNativePushNotifications } from "@/lib/native-app";

describe("native push notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not initialize Firebase push when the Android plugin is unavailable", async () => {
    await registerNativePushNotifications("user-id");

    expect(pushMocks.addListener).not.toHaveBeenCalled();
    expect(pushMocks.register).not.toHaveBeenCalled();
    expect(pushMocks.createChannel).not.toHaveBeenCalled();
  });
});
