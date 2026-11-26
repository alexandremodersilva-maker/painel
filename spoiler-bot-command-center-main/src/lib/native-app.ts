import { Capacitor } from "@capacitor/core";
import { registerDevicePushToken, unregisterDevicePushToken } from "@/lib/notifications.functions";
import { supabase } from "@/integrations/supabase/client";

let pushListenersInstalled = false;
let activePushUserId: string | null = null;
let registeredPushToken: string | null = null;
let transactionNotificationChannel: ReturnType<typeof supabase.channel> | null = null;
let transactionNotificationUserId: string | null = null;
let localNotificationsAllowed = false;
const displayedPaymentNotifications = new Set<string>();

type PaymentNotificationEvent =
  | "pix_generated"
  | "pix_confirmed"
  | "international_checkout_created"
  | "international_payment_confirmed";

type TransactionNotification = {
  key: string;
  event: PaymentNotificationEvent;
  title: string;
  body: string;
};

export function buildTransactionNotification(
  transaction: Record<string, unknown>,
  previousStatus: string | null,
): TransactionNotification | null {
  if (transaction["kind"] !== "sale" || typeof transaction["id"] !== "string") return null;

  const status = transaction["status"];
  const event =
    status === "pending" && previousStatus !== "pending"
      ? "generated"
      : status === "paid" && previousStatus !== "paid"
        ? "confirmed"
        : null;
  if (!event) return null;

  const currency =
    transaction["payment_currency"] === "USD" || transaction["payment_currency"] === "EUR"
      ? transaction["payment_currency"]
      : "BRL";
  const international = currency !== "BRL";
  const rawAmount = international
    ? transaction["provider_amount_minor"]
    : transaction["amount_cents"];
  const amountMinor =
    typeof rawAmount === "number" || typeof rawAmount === "string" ? Number(rawAmount) : NaN;
  if (!Number.isFinite(amountMinor)) return null;
  const amount = new Intl.NumberFormat(
    international ? (currency === "EUR" ? "de-DE" : "en-US") : "pt-BR",
    international
      ? { style: "currency", currency }
      : { style: "currency", currency: "BRL" },
  ).format(amountMinor / 100);
  const paymentEvent: PaymentNotificationEvent = international
    ? event === "generated"
      ? "international_checkout_created"
      : "international_payment_confirmed"
    : event === "generated"
      ? "pix_generated"
      : "pix_confirmed";

  return {
    key: `${transaction["id"]}:${paymentEvent}`,
    event: paymentEvent,
    title:
      paymentEvent === "pix_generated"
        ? "Pix gerado"
        : paymentEvent === "pix_confirmed"
          ? "Venda confirmada"
          : paymentEvent === "international_checkout_created"
            ? "Checkout internacional criado"
            : "Pagamento internacional confirmado",
    body:
      event === "generated"
        ? `Uma cobrança de ${amount} foi criada.`
        : `Pagamento de ${amount} confirmado.`,
  };
}

function isPaymentNotificationEvent(value: unknown): value is PaymentNotificationEvent {
  return (
    value === "pix_generated" ||
    value === "pix_confirmed" ||
    value === "international_checkout_created" ||
    value === "international_payment_confirmed"
  );
}

async function showLocalNotification(
  LocalNotifications: typeof import("@capacitor/local-notifications").LocalNotifications,
  notification: { title: string; body: string; event?: string; transactionId?: string },
) {
  if (!localNotificationsAllowed) return;
  const key =
    notification.event && notification.transactionId
      ? `${notification.transactionId}:${notification.event}`
      : null;
  if (key && displayedPaymentNotifications.has(key)) return;
  if (key) {
    displayedPaymentNotifications.add(key);
    if (displayedPaymentNotifications.size > 500) {
      const oldest = displayedPaymentNotifications.values().next();
      if (!oldest.done) displayedPaymentNotifications.delete(oldest.value);
    }
  }

  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Math.trunc(Date.now() % 2_147_483_647),
          title: notification.title,
          body: notification.body,
          schedule: { at: new Date(Date.now() + 250) },
          channelId: "pix-alerts",
          smallIcon: "ic_stat_tigerbot",
          largeIcon: "ic_large_tigerbot",
          iconColor: "#e89bb6",
          extra: {
            ...(notification.event ? { event: notification.event } : {}),
            ...(notification.transactionId ? { transactionId: notification.transactionId } : {}),
          },
        },
      ],
    });
  } catch (error) {
    if (key) displayedPaymentNotifications.delete(key);
    throw error;
  }
}

function subscribeToTransactionNotifications(userId: string) {
  if (transactionNotificationUserId === userId && transactionNotificationChannel) return;
  if (transactionNotificationChannel) void supabase.removeChannel(transactionNotificationChannel);

  const notify = (transaction: Record<string, unknown>, previousStatus: string | null) => {
    const notification = buildTransactionNotification(transaction, previousStatus);
    if (!notification) return;
    void import("@capacitor/local-notifications")
      .then(({ LocalNotifications }) =>
        showLocalNotification(LocalNotifications, {
          ...notification,
          transactionId: String(transaction["id"]),
        }),
      )
      .catch((error: unknown) => {
        console.error("Could not display a live payment notification", error);
      });
  };

  transactionNotificationUserId = userId;
  transactionNotificationChannel = supabase
    .channel(`native-payment-notifications-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "transactions",
        filter: `owner_id=eq.${userId}`,
      },
      ({ new: transaction }) => notify(transaction, null),
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "transactions",
        filter: `owner_id=eq.${userId}`,
      },
      ({ new: transaction, old }) =>
        notify(
          transaction,
          typeof old["status"] === "string" ? old["status"] : null,
        ),
    )
    .subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
        console.error("Could not receive live payment notifications", error);
    });
}

export async function initializeNativeApp() {
  if (!Capacitor.isNativePlatform()) return;

  const [{ App }, { AppLauncher }, { Style, StatusBar }] = await Promise.all([
    import("@capacitor/app"),
    import("@capacitor/app-launcher"),
    import("@capacitor/status-bar"),
  ]);

  await StatusBar.setOverlaysWebView({ overlay: true });
  await StatusBar.setBackgroundColor({ color: "#101323" });
  await StatusBar.setStyle({ style: Style.Dark });
  await StatusBar.hide();

  await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) {
      window.history.back();
      return;
    }

    void App.exitApp();
  });

  document.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target !== "_blank") return;

      const destination = new URL(link.href, window.location.href);
      if (destination.protocol !== "https:" && destination.protocol !== "http:") return;

      event.preventDefault();
      void AppLauncher.openUrl({ url: destination.href })
        .then(({ completed }) => {
          if (!completed) {
            console.error(`Android could not open external link: ${destination.origin}`);
          }
        })
        .catch((error: unknown) => {
          console.error("Could not open external link from the Android app", error);
        });
    },
    true,
  );
}

export async function registerNativePushNotifications(userId: string) {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
  activePushUserId = userId;

  const { LocalNotifications } = await import("@capacitor/local-notifications");

  let localPermission = await LocalNotifications.checkPermissions();
  if (localPermission.display === "prompt" || localPermission.display === "prompt-with-rationale") {
    localPermission = await LocalNotifications.requestPermissions();
  }
  localNotificationsAllowed = localPermission.display === "granted";
  if (!localNotificationsAllowed)
    console.info("Live payment notifications are disabled because permission was not granted.");

  await LocalNotifications.createChannel({
    id: "pix-alerts",
    name: "Vendas e Pix",
    description: "Avisos de Pix gerados e pagamentos confirmados",
    importance: 5,
    sound: "default",
    vibration: true,
    lights: true,
    lightColor: "#e89bb6",
  });
  subscribeToTransactionNotifications(userId);

  if (!Capacitor.isPluginAvailable("PushNotifications")) return;
  const [{ App }, { PushNotifications }] = await Promise.all([
    import("@capacitor/app"),
    import("@capacitor/push-notifications"),
  ]);

  if (!pushListenersInstalled) {
    pushListenersInstalled = true;
    await PushNotifications.addListener("registration", async ({ value }) => {
      registeredPushToken = value;
      if (!activePushUserId) return;
      try {
        await registerDevicePushToken({ data: { token: value } });
      } catch (error) {
        console.error("Could not register this Android device for Pix notifications", error);
      }
    });

    await PushNotifications.addListener("registrationError", (error) => {
      console.error("Android push registration failed", error);
    });

    await PushNotifications.addListener("pushNotificationReceived", async (notification) => {
      if (!(await App.getState()).isActive) return;
      const event = notification.data?.["event"];
      const transactionId = notification.data?.["transactionId"];
      try {
        await showLocalNotification(LocalNotifications, {
          title: notification.title ?? "TigerBot",
          body: notification.body ?? "Você tem uma nova atualização de vendas.",
          ...(isPaymentNotificationEvent(event) ? { event } : {}),
          ...(typeof transactionId === "string" ? { transactionId } : {}),
        });
      } catch (error) {
        console.error("Could not display the Pix notification on this Android device", error);
      }
    });
  }

  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === "prompt" || permission.receive === "prompt-with-rationale")
    permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") {
    console.info("Pix push notifications are disabled because permission was not granted.");
    return;
  }

  await PushNotifications.register();
}

export async function unregisterNativePushNotifications() {
  activePushUserId = null;
  localNotificationsAllowed = false;
  transactionNotificationUserId = null;
  if (transactionNotificationChannel) {
    void supabase.removeChannel(transactionNotificationChannel);
    transactionNotificationChannel = null;
  }
  const token = registeredPushToken;
  registeredPushToken = null;
  if (!token || !Capacitor.isNativePlatform()) return;

  try {
    await unregisterDevicePushToken({ data: { token } });
  } catch (error) {
    console.error("Could not unregister this Android device's push token", error);
  }
}
