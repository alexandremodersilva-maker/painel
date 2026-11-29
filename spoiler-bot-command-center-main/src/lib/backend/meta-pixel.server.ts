import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { CANONICAL_SITE_ORIGIN, storefrontOrigin } from "@/lib/storefront-url";

const graphApiVersion = "v27.0";

type MetaPixelSettings = {
  owner_id: string;
  pixel_id: string;
  access_token: string | null;
  updated_at: string;
};

type MetaPixelEvent = {
  event_name: string;
  event_time: number;
  event_id: string;
  event_source_url: string;
  action_source: "website";
  user_data: {
    em?: string[];
    external_id?: string[];
    client_user_agent?: string;
  };
  custom_data?: {
    value: number;
    currency: string;
    content_ids?: string[];
    content_type?: "product";
    content_name?: string;
    contents?: Array<{ id: string; quantity: number; item_price: number }>;
  };
};

type MetaApiResponse = {
  events_received?: number;
  fbtrace_id?: string;
  error?: { message?: string };
};

type StorePurchasePixelData = {
  id: string;
  owner_id: string;
  kind: string;
  delivery_mode: string;
  store_customer_id: string | null;
  plan_id: string | null;
  store_plan_name: string | null;
  amount_cents: number;
  payment_currency: string | null;
  provider_amount_minor: number | null;
  paid_at: string | null;
};

function databaseError(message: string, error: { message: string }) {
  return new Error(`${message}: ${error.message}`);
}

export async function getMetaPixelDashboard(ownerId: string) {
  const [settingsResult, eventsResult] = await Promise.all([
    supabaseAdmin
      .from("meta_pixel_settings")
      .select("owner_id, pixel_id, access_token, updated_at")
      .eq("owner_id", ownerId)
      .maybeSingle(),
    supabaseAdmin
      .from("meta_pixel_events")
      .select("id, pixel_id, event_id, event_name, status, message, events_received, created_at")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  if (settingsResult.error)
    throw databaseError("Não foi possível carregar a configuração do Pixel", settingsResult.error);
  if (eventsResult.error)
    throw databaseError("Não foi possível carregar o histórico do Pixel", eventsResult.error);

  const settings = settingsResult.data as MetaPixelSettings | null;
  return {
    pixelId: settings?.pixel_id ?? "",
    hasAccessToken: Boolean(settings?.access_token),
    updatedAt: settings?.updated_at ?? null,
    events: eventsResult.data ?? [],
  };
}

export async function saveMetaPixelSettings(input: {
  ownerId: string;
  pixelId: string;
  accessToken?: string;
  clearAccessToken: boolean;
}) {
  const { data: current, error: currentError } = await supabaseAdmin
    .from("meta_pixel_settings")
    .select("access_token")
    .eq("owner_id", input.ownerId)
    .maybeSingle();
  if (currentError)
    throw databaseError("Não foi possível carregar as credenciais atuais do Pixel", currentError);

  const accessToken = input.clearAccessToken
    ? null
    : input.accessToken?.trim() || current?.access_token || null;
  const { error } = await supabaseAdmin.from("meta_pixel_settings").upsert(
    {
      owner_id: input.ownerId,
      pixel_id: input.pixelId,
      access_token: accessToken,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id" },
  );
  if (error) throw databaseError("Não foi possível salvar as credenciais do Pixel", error);
  return { pixelId: input.pixelId, hasAccessToken: Boolean(accessToken) };
}

export async function disconnectMetaPixel(ownerId: string) {
  const { error } = await supabaseAdmin
    .from("meta_pixel_settings")
    .delete()
    .eq("owner_id", ownerId);
  if (error) throw databaseError("Não foi possível desconectar o Pixel", error);
}

async function loadMetaPixelConfig(ownerId: string) {
  const { data, error } = await supabaseAdmin
    .from("meta_pixel_settings")
    .select("owner_id, pixel_id, access_token, updated_at")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) throw databaseError("Não foi possível carregar as credenciais do Pixel", error);
  if (!data) throw new Error("Configure o ID do Pixel antes de enviar eventos.");
  if (!data.access_token)
    throw new Error("Adicione o token da Conversions API para enviar eventos pelo servidor.");
  return data as MetaPixelSettings & { access_token: string };
}

async function claimEvent(ownerId: string, pixelId: string, eventId: string, eventName: string) {
  const { data: existing, error: existingError } = await supabaseAdmin
    .from("meta_pixel_events")
    .select("id, status")
    .eq("owner_id", ownerId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (existingError)
    throw databaseError("Não foi possível verificar o envio anterior do evento", existingError);

  if (existing?.status === "sent" || existing?.status === "pending") return false;
  if (existing?.status === "failed") {
    const { data, error } = await supabaseAdmin
      .from("meta_pixel_events")
      .update({ status: "pending", message: null, events_received: null, pixel_id: pixelId })
      .eq("id", existing.id)
      .eq("status", "failed")
      .select("id")
      .maybeSingle();
    if (error) throw databaseError("Não foi possível reservar o reenvio do evento", error);
    return Boolean(data);
  }

  const { data, error } = await supabaseAdmin
    .from("meta_pixel_events")
    .insert({
      owner_id: ownerId,
      pixel_id: pixelId,
      event_id: eventId,
      event_name: eventName,
      status: "pending",
    })
    .select("id")
    .maybeSingle();
  if (!error) return Boolean(data);
  if (error.code !== "23505")
    throw databaseError("Não foi possível registrar o evento do Pixel", error);
  return false;
}

async function postMetaEvent(
  config: MetaPixelSettings & { access_token: string },
  event: MetaPixelEvent,
  testEventCode?: string,
) {
  const form = new URLSearchParams({
    access_token: config.access_token,
    data: JSON.stringify([event]),
  });
  if (testEventCode) form.set("test_event_code", testEventCode);
  const response = await fetch(
    `https://graph.facebook.com/${graphApiVersion}/${encodeURIComponent(config.pixel_id)}/events`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    },
  );
  const body = (await response.json().catch(() => ({}))) as MetaApiResponse;
  if (!response.ok || body.error)
    throw new Error(body.error?.message || `A Meta respondeu com HTTP ${response.status}.`);
  if (!body.events_received) throw new Error("A Meta não confirmou o recebimento do evento.");
  return { eventsReceived: body.events_received, traceId: body.fbtrace_id ?? null };
}

async function sendLoggedEvent(
  ownerId: string,
  config: MetaPixelSettings & { access_token: string },
  event: MetaPixelEvent,
  testEventCode?: string,
) {
  const claimed = await claimEvent(ownerId, config.pixel_id, event.event_id, event.event_name);
  if (!claimed) return { eventsReceived: 0, alreadySent: true };

  try {
    const result = await postMetaEvent(config, event, testEventCode);
    const { error } = await supabaseAdmin
      .from("meta_pixel_events")
      .update({
        status: "sent",
        message: "Evento aceito pela Meta.",
        events_received: result.eventsReceived,
      })
      .eq("owner_id", ownerId)
      .eq("event_id", event.event_id);
    if (error)
      throw databaseError("Evento enviado, mas não foi possível registrar o resultado", error);
    return { ...result, alreadySent: false };
  } catch (error) {
    const message = (error instanceof Error ? error.message : "Falha desconhecida")
      .replaceAll(config.access_token, "[redacted]")
      .slice(0, 500);
    const { error: logError } = await supabaseAdmin
      .from("meta_pixel_events")
      .update({ status: "failed", message })
      .eq("owner_id", ownerId)
      .eq("event_id", event.event_id);
    if (logError) throw databaseError(`${message}; não foi possível registrar a falha`, logError);
    throw new Error(message);
  }
}

export async function sendMetaPixelTest(ownerId: string, testEventCode: string) {
  const config = await loadMetaPixelConfig(ownerId);
  const event: MetaPixelEvent = {
    event_name: "PageView",
    event_time: Math.floor(Date.now() / 1000),
    event_id: randomUUID(),
    event_source_url: `${storefrontOrigin(CANONICAL_SITE_ORIGIN)}/`,
    action_source: "website",
    user_data: { client_user_agent: "TigerBot Meta Pixel connection test" },
  };
  return sendLoggedEvent(ownerId, config, event, testEventCode);
}

export async function sendStorePurchaseMetaEvent(transaction: StorePurchasePixelData) {
  if (
    transaction.kind !== "sale" ||
    transaction.delivery_mode !== "store_token" ||
    !transaction.store_customer_id
  )
    return;

  const { data: configData, error: configError } = await supabaseAdmin
    .from("meta_pixel_settings")
    .select("owner_id, pixel_id, access_token, updated_at")
    .eq("owner_id", transaction.owner_id)
    .maybeSingle();
  if (configError)
    throw databaseError("Não foi possível carregar as credenciais do Pixel", configError);
  if (!configData?.access_token) return;
  const config = configData as MetaPixelSettings & { access_token: string };
  const { data: customer, error: customerError } = await supabaseAdmin
    .from("store_customers")
    .select("email, auth_user_id")
    .eq("id", transaction.store_customer_id)
    .eq("owner_id", transaction.owner_id)
    .maybeSingle();
  if (customerError)
    throw databaseError(
      "Não foi possível carregar os dados de correspondência da compra",
      customerError,
    );

  const userData: MetaPixelEvent["user_data"] = {};
  if (customer?.email) {
    userData.em = [createHash("sha256").update(customer.email.trim().toLowerCase()).digest("hex")];
  }
  if (customer?.auth_user_id) {
    userData.external_id = [createHash("sha256").update(customer.auth_user_id).digest("hex")];
  }
  const currency =
    transaction.payment_currency === "USD" || transaction.payment_currency === "EUR"
      ? transaction.payment_currency
      : "BRL";
  const minorAmount =
    currency === "BRL"
      ? transaction.amount_cents
      : (transaction.provider_amount_minor ?? transaction.amount_cents);
  const value = minorAmount / 100;
  const event: MetaPixelEvent = {
    event_name: "Purchase",
    event_time: Math.floor(new Date(transaction.paid_at ?? Date.now()).getTime() / 1000),
    event_id: transaction.id,
    event_source_url: `${storefrontOrigin(CANONICAL_SITE_ORIGIN)}/`,
    action_source: "website",
    user_data: userData,
    custom_data: {
      value,
      currency,
      content_ids: [transaction.plan_id ?? transaction.id],
      content_type: "product",
      ...(transaction.store_plan_name ? { content_name: transaction.store_plan_name } : {}),
      contents: [
        {
          id: transaction.plan_id ?? transaction.id,
          quantity: 1,
          item_price: value,
        },
      ],
    },
  };
  await sendLoggedEvent(transaction.owner_id, config, event);
}
