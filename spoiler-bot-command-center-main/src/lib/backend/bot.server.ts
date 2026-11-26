import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { currentBot, esc, fetchTelegramUserPhoto, tg, tgUpload } from "./telegram.server";
import {
  createCharge,
  createFanvueCharge,
  createLustifyCheckout,
  pixBuyerDataRequirement,
  syncCharge,
} from "./payments.server";
import { fanvueSalesEnabled } from "./fanvue.server";
import { scheduleSpoilerDeletion, sendConfiguredBotMessage, sendSpoilers } from "./media.server";
import { brl } from "@/lib/providers-meta";
import {
  OFFER_TEMPLATES,
  botCopy,
  currencyPrice,
  formatBotCurrency,
  localizedBotMessage,
  localizedPlanField,
  planButtonRows,
  planStyle,
  type BotCurrency,
  type BotLocale,
  type ForeignCheckoutProvider,
  type OfferTemplate,
  type TelegramButtonStyle,
} from "@/lib/bot-offer";
import { parsePixBuyerIdentity, type PixBuyerIdentity } from "@/lib/pix-buyer-identity";
import { autoTranslateBotText, hasAutoTranslationProvider } from "./translation.server";

const db = () => supabaseAdmin as any;
const texts = () => currentBot().row;
type PendingPixCustomerData = {
  locale: unknown;
  awaiting_pix_customer_data: boolean;
  pending_plan_id: string | null;
  pending_currency: unknown;
  pending_upsell_id: string | null;
  pending_pix_gateway_id: string | null;
  pending_pix_upsell_selected: boolean;
};
type PrivateTelegramMessage = {
  message_id?: number;
  chat: { id: number };
  from: { id: number };
  text?: string;
};
/** The account that owns the bot handling this update: its plans, spoilers and gateways are the only ones used. */
const ownerId = () => currentBot().row.owner_id as string;
async function taxFeeEnabled() {
  const { data, error } = await db()
    .from("owner_tax_bots")
    .select("active, apply_to_all_bots")
    .eq("owner_id", ownerId())
    .maybeSingle();
  if (error)
    throw new Error(`Não foi possível verificar a configuração do Bot-Taxa: ${error.message}`);
  return Boolean(data?.active && data.apply_to_all_bots);
}
async function isTestAccount(tgUserId: number) {
  const { data, error } = await db()
    .from("bot_test_accounts")
    .select("id")
    .eq("owner_id", ownerId())
    .eq("tg_user_id", tgUserId)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível verificar a conta de teste: ${error.message}`);
  return Boolean(data);
}

async function botSpoilers() {
  const { data } = await db()
    .from("spoilers")
    .select("*")
    .eq("owner_id", ownerId())
    .eq("active", true)
    .or(`bot_id.is.null,bot_id.eq.${currentBot().id}`)
    .order("position")
    .order("created_at");
  return data ?? [];
}
async function botPlans() {
  const { data: chats } = await db()
    .from("telegram_chats")
    .select("chat_id")
    .eq("bot_id", currentBot().id);
  const ids = (chats ?? []).map((c: any) => c.chat_id);
  if (!ids.length) return [];
  const { data } = await db()
    .from("plans")
    .select("*")
    .eq("owner_id", ownerId())
    .eq("active", true)
    .in("chat_id", ids)
    .order("position")
    .order("price_cents");
  return (data ?? []).filter((p: any) => (p.bot_ids ?? []).includes(currentBot().id));
}

const localeValue = (value: unknown): BotLocale =>
  value === "en" || value === "es" ? value : "pt";
const currencyValue = (value: unknown): BotCurrency | null =>
  value === "BRL" || value === "USD" ? value : null;
const userPreferences = async (tgUserId: number) => {
  const { data, error } = await db()
    .from("telegram_users")
    .select("locale, selected_currency")
    .eq("bot_id", currentBot().id)
    .eq("tg_user_id", tgUserId)
    .maybeSingle();
  if (error)
    throw new Error(`Não foi possível carregar as preferências do cliente: ${error.message}`);
  return {
    locale: localeValue(data?.locale),
    currency: currencyValue(data?.selected_currency),
  };
};
const saveUserPreferences = async (
  tgUserId: number,
  chatId: number,
  values: Record<string, unknown>,
) => {
  if (await isTestAccount(tgUserId)) return;
  const { error } = await db()
    .from("telegram_users")
    .upsert(
      { bot_id: currentBot().id, tg_user_id: tgUserId, chat_id: chatId, ...values },
      { onConflict: "bot_id,tg_user_id" },
    );
  if (error)
    throw new Error(`Não foi possível salvar as preferências do cliente: ${error.message}`);
};

async function activePaymentProviders() {
  const { data, error } = await db()
    .from("gateways")
    .select("id, provider, config")
    .eq("owner_id", ownerId())
    .eq("status", "active")
    .eq("cashin_enabled", true);
  if (error) throw new Error(`Não foi possível consultar os meios de pagamento: ${error.message}`);
  return data ?? [];
}

async function providerForCurrency(currency: BotCurrency, plans: any[]) {
  if (currency === "EUR") return null;
  if (currency === "BRL") return "pix";
  const providers = await activePaymentProviders();
  if (currency === "USD" && (await fanvueSalesEnabled(ownerId()))) {
    const hasFanvuePrice = plans.some((plan) => {
      const price = currencyPrice(plan, "USD", "fanvue");
      return price !== null && price >= 300 && price <= 1_000_000;
    });
    if (hasFanvuePrice) return "fanvue";
  }
  const hasLustify = providers.some((gateway: any) => gateway.provider === "lustify");
  if (!hasLustify) return null;
  return plans.some(
    (plan) => Number(plan.lustify_price_cents) >= 100 && Number(plan.lustify_price_cents) <= 70_000,
  )
    ? "lustify"
    : null;
}

async function availableCurrencies(plans: any[]) {
  const [providers, fanvueEnabled] = await Promise.all([
    activePaymentProviders(),
    fanvueSalesEnabled(ownerId()),
  ]);
  const currencies: { currency: BotCurrency; provider: "pix" | ForeignCheckoutProvider }[] = [];
  if (
    providers.some((gateway: any) => gateway.provider !== "lustify") &&
    plans.some((plan) => currencyPrice(plan, "BRL") !== null)
  )
    currencies.push({ currency: "BRL", provider: "pix" });
  if (
    fanvueEnabled &&
    plans.some((plan) => {
      const price = currencyPrice(plan, "USD", "fanvue");
      return price !== null && price >= 300 && price <= 1_000_000;
    })
  )
    currencies.push({ currency: "USD", provider: "fanvue" });
  const hasLustify = providers.some((gateway: any) => gateway.provider === "lustify");
  if (
    hasLustify &&
    plans.some((plan) => {
      const price = currencyPrice(plan, "USD", "lustify");
      return price !== null && price >= 100 && price <= 70_000;
    }) &&
    !currencies.some((item) => item.currency === "USD")
  )
    currencies.push({ currency: "USD", provider: "lustify" });
  return currencies;
}

const botMessage = async (
  field: "welcome_text" | "cta_text" | "start_help_text" | "after_payment_text",
  locale: BotLocale,
) => {
  const row = texts();
  const translated = locale === "pt" ? row[field] : row[`${field}_${locale}`];
  if (typeof translated === "string" && translated.trim()) return translated.trim();
  const source = row[field];
  if (
    locale !== "pt" &&
    hasAutoTranslationProvider() &&
    typeof source === "string" &&
    source.trim()
  )
    return autoTranslateBotText(source, locale);
  return localizedBotMessage(row, field, locale);
};

const plansButton = async (locale: BotLocale) => {
  const row = texts();
  const configuredTranslation =
    locale === "pt" ? row.access_button_text : row[`access_button_text_${locale}`];
  let text =
    typeof configuredTranslation === "string" && configuredTranslation.trim()
      ? configuredTranslation.trim()
      : locale === "pt"
        ? "🔓 Liberar acesso"
        : botCopy(locale, "choosePlan");
  if (
    locale !== "pt" &&
    !row[`access_button_text_${locale}`] &&
    hasAutoTranslationProvider() &&
    typeof row.access_button_text === "string" &&
    row.access_button_text.trim()
  ) {
    text = await autoTranslateBotText(row.access_button_text, locale);
  }
  return [
    {
      text: text.slice(0, 64),
      callback_data: `menu:plans:${locale}`,
      style: (row.offer_button_style || "primary") as TelegramButtonStyle,
    },
  ];
};

async function localizedPlanText(
  row: Record<string, unknown>,
  field: "name" | "description",
  locale: BotLocale,
): Promise<string> {
  const translated = locale === "pt" ? row[field] : row[`${field}_${locale}`];
  if (typeof translated === "string" && translated.trim()) return translated.trim();
  if (
    locale !== "pt" &&
    hasAutoTranslationProvider() &&
    typeof row[field] === "string" &&
    row[field].trim()
  )
    return autoTranslateBotText(row[field], locale);
  return localizedPlanField(row, field, locale);
}

async function planKeyboard(
  plans: any[],
  layout: "stack" | "grid" = "stack",
  currency: BotCurrency,
  provider: "pix" | ForeignCheckoutProvider,
  locale: BotLocale,
  includeSelection = false,
) {
  const buttons = await Promise.all(
    plans.map(async (p, index) => ({
      text: `${await localizedPlanText(p, "name", locale)} · ${formatBotCurrency(
        currencyPrice(p, currency, provider === "pix" ? undefined : provider)!,
        currency,
      )}`.slice(0, 64),
      callback_data: includeSelection
        ? `plan:${p.id}:${currency}:${locale}`
        : `plan:${p.id}:${locale}`,
      style: p.button_style || planStyle(index),
    })),
  );
  return { inline_keyboard: planButtonRows(buttons, layout) };
}

type IntroPlan = { id: string; name: string; button_style?: TelegramButtonStyle | null };

async function introPlanKeyboard(plans: IntroPlan[], layout: "stack" | "grid", locale: BotLocale) {
  const buttons = await Promise.all(
    plans.map(async (plan, index) => ({
      text: (await localizedPlanText(plan, "name", locale)).slice(0, 64),
      callback_data: `featured:${plan.id}:${locale}`,
      style: plan.button_style || planStyle(index),
    })),
  );
  return { inline_keyboard: planButtonRows(buttons, layout) };
}

async function sendLanguagePrompt(chatId: number) {
  return tg("sendMessage", {
    chat_id: chatId,
    text: "🌐 🇧🇷 Português · 🇺🇸 English · 🇪🇸 Español",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "PT", callback_data: "language:pt" },
          { text: "EN", callback_data: "language:en" },
          { text: "ES", callback_data: "language:es" },
        ],
      ],
    },
  });
}

async function sendCurrencyPrompt(
  chatId: number,
  locale: BotLocale,
  userId: number,
  featuredPlanId?: string,
) {
  const plans = await botPlans();
  const options = await availableCurrencies(plans);
  if (!options.length)
    return tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "noCurrencies") });
  const labels: Record<BotLocale, Record<BotCurrency, string>> = {
    pt: {
      BRL: "🇧🇷 BRL · Real",
      USD: "🇺🇸 USD · Dólar americano",
      EUR: "🇪🇺 EUR · Euro",
    },
    en: {
      BRL: "🇧🇷 BRL · Brazilian real",
      USD: "🇺🇸 USD · US dollar",
      EUR: "🇪🇺 EUR · Euro",
    },
    es: {
      BRL: "🇧🇷 BRL · Real brasileño",
      USD: "🇺🇸 USD · Dólar estadounidense",
      EUR: "🇪🇺 EUR · Euro",
    },
  };
  const message = await tg("sendMessage", {
    chat_id: chatId,
    text: botCopy(locale, "chooseCurrency"),
    reply_markup: {
      inline_keyboard: options.map(({ currency }) => [
        {
          text: labels[locale][currency],
          callback_data: `currency:${currency}:${locale}${featuredPlanId ? `:${featuredPlanId}` : ""}`,
        },
      ]),
    },
  });
  await saveUserPreferences(userId, chatId, {
    selected_currency: null,
    pending_checkout_token: null,
    pending_plan_id: null,
    pending_currency: null,
    pending_upsell_id: null,
    pending_pix_gateway_id: null,
    pending_pix_upsell_selected: false,
    awaiting_pix_customer_data: false,
  });
  return message;
}

/** Sends the configured sales layout. The compact layout reveals prices only after tapping the offer button. */
async function sendOffer(
  chatId: number,
  plansP?: Promise<any[]>,
  mode: "intro" | "plans" = "plans",
  locale: BotLocale = "pt",
  currency?: BotCurrency | null,
) {
  const s = texts();
  const loadedPlans = await (plansP ?? botPlans());
  const provider = currency ? await providerForCurrency(currency, loadedPlans) : null;
  const plans =
    mode === "intro" || !currency || !provider
      ? loadedPlans
      : loadedPlans.filter((plan: any) => {
          const price = currencyPrice(plan, currency, provider === "pix" ? undefined : provider);
          return (
            price !== null &&
            (provider !== "fanvue" || (price >= 300 && price <= 1_000_000)) &&
            (provider !== "lustify" || (price >= 100 && price <= 70_000))
          );
        });
  const [helpText, welcomeText, ctaText] = await Promise.all([
    botMessage("start_help_text", locale),
    botMessage("welcome_text", locale),
    botMessage("cta_text", locale),
  ]);
  const help = mode === "intro" && helpText ? `\n\n<b>${esc(helpText)}</b>` : "";
  const head = `<b>${esc(welcomeText)}</b>${help}${ctaText ? `\n\n<b>${esc(ctaText)}</b>` : ""}`;
  const send = (text: string, replyMarkup?: Record<string, unknown>) =>
    mode === "intro"
      ? sendConfiguredBotMessage(chatId, "start", text, replyMarkup, "HTML")
      : tg("sendMessage", { chat_id: chatId, parse_mode: "HTML", text, reply_markup: replyMarkup });
  const previewButton = {
    text: botCopy(locale, "freePreview"),
    callback_data: `menu:preview:${locale}`,
    style: "danger",
  };
  const withPreviewButton = (replyMarkup: Record<string, unknown>) => {
    if (mode !== "intro" || s.preview_button_enabled === false) return replyMarkup;
    const keyboard = Array.isArray(replyMarkup["inline_keyboard"])
      ? replyMarkup["inline_keyboard"]
      : [];
    return { ...replyMarkup, inline_keyboard: [...keyboard, [previewButton]] };
  };
  if (!plans.length)
    return send(
      mode === "intro"
        ? `${head}\n\n<i>${esc(botCopy(locale, "noPlans"))}</i>`
        : `<i>${esc(botCopy(locale, "noPlans"))}</i>`,
      mode === "intro"
        ? withPreviewButton({
            inline_keyboard: [
              [
                {
                  text: botCopy(locale, "takeOffer"),
                  callback_data: `menu:plans:${locale}`,
                  style: "danger",
                },
              ],
            ],
          })
        : undefined,
    );
  const template = OFFER_TEMPLATES.some((item) => item.id === s.offer_template)
    ? (s.offer_template as OfferTemplate)
    : "button_reveal";

  if (mode === "intro" && template === "compact")
    return send(
      head,
      withPreviewButton({
        inline_keyboard: [
          [
            {
              text: botCopy(locale, "takeOffer"),
              callback_data: `menu:plans:${locale}`,
              style: "danger",
            },
          ],
        ],
      }),
    );
  if (mode === "intro" && template === "button_reveal")
    return send(head, {
      inline_keyboard: [
        [
          ...(await plansButton(locale)),
          ...(s.preview_button_enabled === false ? [] : [previewButton]),
        ],
      ],
    });
  if (mode === "intro" && template === "featured") {
    const featured = plans.find((plan: any) => plan.id === s.featured_plan_id) ?? plans[0];
    const featuredName = await localizedPlanText(featured, "name", locale);
    const savedFeaturedButtonText =
      locale === "pt" ? s.featured_button_text : s[`featured_button_text_${locale}`];
    let featuredButtonText =
      (typeof savedFeaturedButtonText === "string" && savedFeaturedButtonText.trim()) ||
      (locale === "en" ? `Buy ${featuredName}` : `Comprar ${featuredName}`);
    if (
      locale !== "pt" &&
      !savedFeaturedButtonText &&
      hasAutoTranslationProvider() &&
      typeof s.featured_button_text === "string" &&
      s.featured_button_text.trim()
    )
      featuredButtonText = await autoTranslateBotText(s.featured_button_text, locale);
    return send(
      `${head}\n\n✨ <b>${locale === "en" ? "Featured" : locale === "es" ? "Destacado" : "Em destaque"}</b>\n${esc(featuredName)} · ${featured.duration_days ? `${featured.duration_days} ${locale === "en" ? "days" : locale === "es" ? "días" : "dias"}` : botCopy(locale, "lifetime")}`,
      withPreviewButton({
        inline_keyboard: [
          [
            {
              text: String(featuredButtonText).slice(0, 64),
              callback_data: `featured:${featured.id}:${locale}`,
              style: (s.featured_button_style ||
                featured.button_style ||
                "success") as TelegramButtonStyle,
            },
          ],
          await plansButton(locale),
        ],
      }),
    );
  }
  if (mode === "intro" && template === "compact") {
    return send(head, {
      inline_keyboard: [
        [
          {
            text: botCopy(locale, "takeOffer"),
            callback_data: `menu:plans:${locale}`,
            style: "danger",
          },
        ],
      ],
    });
  }
  if (mode === "intro" && template === "classic") {
    return send(head, withPreviewButton(await introPlanKeyboard(plans, "stack", locale)));
  }
  if (mode === "intro" && template === "catalog_grid") {
    return send(head, withPreviewButton(await introPlanKeyboard(plans, "grid", locale)));
  }

  const layout = mode === "intro" && template === "catalog_grid" ? "grid" : "stack";
  return send(
    mode === "intro" ? head : `<b>${esc(botCopy(locale, "choosePlan"))}</b>`,
    currency && provider
      ? await planKeyboard(plans, layout, currency, provider, locale, true)
      : { inline_keyboard: [] },
  );
}

/** Sends the localized welcome and free-preview media after language selection. */
async function sendStart(chatId: number, locale: BotLocale) {
  await sendOffer(chatId, botPlans(), "intro", locale);
}

const localizedName = (row: any, locale: BotLocale) => localizedPlanText(row, "name", locale);
const localizedDescription = (row: any, locale: BotLocale) =>
  localizedPlanText(row, "description", locale);

function upsellPriceFor(
  upsell: any,
  currency: BotCurrency,
  provider: "pix" | ForeignCheckoutProvider,
) {
  const price = currencyPrice(upsell, currency, provider === "pix" ? undefined : provider);
  if (price === null) return null;
  if (provider === "fanvue" && (price < 300 || price > 1_000_000)) return null;
  if (provider === "lustify" && (price < 100 || price > 70_000)) return null;
  return price;
}

async function activeBotUpsell() {
  const { data, error } = await db()
    .from("bot_upsells")
    .select("*")
    .eq("owner_id", ownerId())
    .eq("bot_id", currentBot().id)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível carregar o upsell deste bot: ${error.message}`);
  return data;
}

async function sendUpsellOffer(
  chatId: number,
  tgUserId: number,
  locale: BotLocale,
  currency: BotCurrency,
  provider: "pix" | ForeignCheckoutProvider,
  plan: any,
  upsell: any,
) {
  const price = upsellPriceFor(upsell, currency, provider);
  if (price === null) return false;
  const planPrice = currencyPrice(plan, currency, provider === "pix" ? undefined : provider);
  const combined = planPrice === null ? null : planPrice + price;
  if (
    combined === null ||
    (provider === "fanvue" && (combined < 300 || combined > 1_000_000)) ||
    (provider === "lustify" && (combined < 100 || combined > 70_000))
  )
    return false;
  const token = crypto.randomUUID();
  await saveUserPreferences(tgUserId, chatId, {
    pending_checkout_token: token,
    pending_plan_id: plan.id,
    pending_currency: currency,
    pending_upsell_id: upsell.id,
  });
  const [name, description] = await Promise.all([
    localizedName(upsell, locale),
    localizedDescription(upsell, locale),
  ]);
  const currencyName = formatBotCurrency(price, currency);
  const lines = [
    `<b>${botCopy(locale, "chooseUpsell")}</b>`,
    `✨ <b>${esc(name)}</b> · ${currencyName}`,
    description ? esc(description) : "",
  ].filter(Boolean);
  await tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: lines.join("\n\n"),
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: botCopy(locale, "acceptUpsell"),
            callback_data: `upsell:yes:${token}`,
            style: "success",
          },
          { text: botCopy(locale, "declineUpsell"), callback_data: `upsell:no:${token}` },
        ],
      ],
    },
  });
  return true;
}

async function createPlanCheckout(
  chatId: number,
  tgUserId: number,
  locale: BotLocale,
  currency: BotCurrency,
  plan: any,
  upsell: any | null,
  buyerIdentity?: PixBuyerIdentity,
  forceGatewayId?: string,
) {
  const plans = await botPlans();
  const provider = await providerForCurrency(currency, plans);
  if (!provider) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "noCurrencies") });
    return;
  }
  const planPrice = currencyPrice(plan, currency, provider === "pix" ? undefined : provider);
  const upsellPrice = upsell ? upsellPriceFor(upsell, currency, provider) : 0;
  if (planPrice === null || upsellPrice === null) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "planUnavailable") });
    return;
  }
  const [planName, upsellName] = await Promise.all([
    localizedName(plan, locale),
    upsell ? localizedName(upsell, locale) : null,
  ]);
  const paymentName = [planName, upsellName].filter(Boolean).join(" + ");
  const totalBrlCents = Number(plan.price_cents) + Number(upsell?.price_cents ?? 0);
  const totalProviderCents = planPrice + upsellPrice;
  if (
    (provider === "fanvue" && (totalProviderCents < 300 || totalProviderCents > 1_000_000)) ||
    (provider === "lustify" && (totalProviderCents < 100 || totalProviderCents > 70_000))
  ) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "priceUnavailable") });
    return;
  }
  const savedUpsellContent = upsell
    ? locale === "pt"
      ? upsell.content
      : upsell[`content_${locale}`]
    : null;
  const upsellContent =
    typeof savedUpsellContent === "string" && savedUpsellContent.trim()
      ? savedUpsellContent
      : upsell && locale !== "pt" && hasAutoTranslationProvider() && upsell.content
        ? await autoTranslateBotText(String(upsell.content), locale)
        : upsell
          ? String(upsell.content ?? "")
          : null;
  if (provider === "pix" && !buyerIdentity) {
    const requirement = await pixBuyerDataRequirement(ownerId(), totalBrlCents);
    if (requirement) {
      await saveUserPreferences(tgUserId, chatId, {
        pending_checkout_token: null,
        pending_plan_id: plan.id,
        pending_currency: currency,
        pending_upsell_id: upsell?.id ?? null,
        pending_pix_gateway_id: requirement.forceGatewayId,
        pending_pix_upsell_selected: Boolean(upsell),
        awaiting_pix_customer_data: true,
      });
      await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "pixBuyerDataPrompt") });
      return;
    }
  }
  let tx: any;
  let paymentProvider: ForeignCheckoutProvider | null = null;
  if (provider === "pix") {
    const feeApplies = await taxFeeEnabled();
    tx = await createCharge({
      kind: "sale",
      ownerId: ownerId(),
      amountCents: totalBrlCents,
      description: `VIP ${paymentName}`.slice(0, 100),
      planId: plan.id,
      taxFeeApplicable: feeApplies,
      tgUserId,
      botId: currentBot().id,
      baseHint: currentBot().row.webhook_url,
      ...(buyerIdentity
        ? {
            payerPhone: buyerIdentity.payerPhone,
            payerDocument: buyerIdentity.payerDocument,
          }
        : {}),
      ...(forceGatewayId ? { forceGatewayId } : {}),
      ...(upsell
        ? {
            upsell: {
              id: upsell.id,
              priceCents: upsellPrice,
              currency: "BRL" as const,
              name: upsellName!,
              content: upsellContent,
            },
          }
        : {}),
    });
  } else if (provider === "fanvue") {
    paymentProvider = "fanvue";
    tx = await createFanvueCharge({
      ownerId: ownerId(),
      amountCents: totalBrlCents,
      plan: { id: plan.id, name: paymentName, fanvue_price_cents: totalProviderCents },
      tgUserId,
      botId: currentBot().id,
      ...(upsell
        ? {
            upsell: {
              id: upsell.id,
              priceCents: upsellPrice,
              currency: "USD" as const,
              name: upsellName!,
              content: upsellContent,
            },
          }
        : {}),
    });
  } else {
    paymentProvider = "lustify";
    const gateways = await activePaymentProviders();
    const gateway = gateways.find((item: any) => item.provider === "lustify");
    if (!gateway) {
      await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "noCurrencies") });
      return;
    }
    const lustifyCurrency = "USD" as const;
    tx = await createLustifyCheckout({
      ownerId: ownerId(),
      gatewayId: gateway.id,
      amountCents: totalBrlCents,
      lustifyPriceCents: totalProviderCents,
      currency: lustifyCurrency,
      planId: plan.id,
      planName: paymentName,
      tgUserId,
      botId: currentBot().id,
      ...(upsell
        ? {
            upsell: {
              id: upsell.id,
              priceCents: upsellPrice,
              currency: lustifyCurrency,
              name: upsellName!,
              content: upsellContent,
            },
          }
        : {}),
    });
  }
  const messageIds = tx.checkout_url
    ? await sendForeignCheckout(chatId, tx, plan, locale, paymentProvider!, upsell ?? undefined)
    : await sendPix(chatId, tx, plan, locale, upsell ?? undefined);
  const { error: runError } = await db()
    .from("recovery_funnel_runs")
    .update({
      last_message_ids: messageIds,
      updated_at: new Date().toISOString(),
    })
    .eq("bot_id", currentBot().id)
    .eq("tg_user_id", tgUserId)
    .is("completed_at", null);
  if (runError)
    throw new Error(
      `O pagamento foi enviado, mas não foi possível registrar a mensagem para a recuperação: ${runError.message}`,
    );
}

async function clearPixBuyerDataState(tgUserId: number, chatId: number) {
  await saveUserPreferences(tgUserId, chatId, {
    pending_checkout_token: null,
    pending_plan_id: null,
    pending_currency: null,
    pending_upsell_id: null,
    pending_pix_gateway_id: null,
    pending_pix_upsell_selected: false,
    awaiting_pix_customer_data: false,
  });
}

async function deletePixBuyerDataMessage(message: PrivateTelegramMessage, locale: BotLocale) {
  if (typeof message.message_id !== "number") {
    await tg("sendMessage", {
      chat_id: message.chat.id,
      text: botCopy(locale, "pixBuyerDataDeleteWarning"),
    });
    return;
  }
  try {
    await tg("deleteMessage", { chat_id: message.chat.id, message_id: message.message_id });
  } catch {
    await tg("sendMessage", {
      chat_id: message.chat.id,
      text: botCopy(locale, "pixBuyerDataDeleteWarning"),
    });
  }
}

async function handlePixBuyerDataReply(
  message: PrivateTelegramMessage,
  pending: PendingPixCustomerData,
) {
  const tgUserId = message.from.id;
  const chatId = message.chat.id;
  const locale = localeValue(pending.locale);
  const command =
    String(message.text ?? "")
      .trim()
      .split(/\s|@/)[0]
      ?.toLowerCase() ?? "";

  if (command === "/cancelar" || command === "/cancel") {
    await clearPixBuyerDataState(tgUserId, chatId);
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "pixBuyerDataCancelled") });
    return;
  }

  const buyerIdentity =
    typeof message.text === "string" ? parsePixBuyerIdentity(message.text) : null;
  if (!buyerIdentity) {
    await deletePixBuyerDataMessage(message, locale);
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "pixBuyerDataInvalid") });
    return;
  }

  const currency = currencyValue(pending.pending_currency);
  const plans = await botPlans();
  const plan = plans.find((candidate: any) => candidate.id === pending.pending_plan_id);
  const activeUpsell = pending.pending_pix_upsell_selected ? await activeBotUpsell() : null;
  if (
    !currency ||
    !plan ||
    (pending.pending_pix_upsell_selected &&
      (!pending.pending_upsell_id || activeUpsell?.id !== pending.pending_upsell_id))
  ) {
    await deletePixBuyerDataMessage(message, locale);
    await clearPixBuyerDataState(tgUserId, chatId);
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "pixBuyerDataUnavailable") });
    return;
  }

  await deletePixBuyerDataMessage(message, locale);
  await clearPixBuyerDataState(tgUserId, chatId);
  await createPlanCheckout(
    chatId,
    tgUserId,
    locale,
    currency,
    plan,
    activeUpsell,
    buyerIdentity,
    pending.pending_pix_gateway_id ?? undefined,
  );
}

async function sendPreview(chatId: number, locale: BotLocale) {
  const bg: Promise<unknown>[] = [];
  const messageIds = await sendSpoilers(chatId, await botSpoilers(), bg, locale);
  await Promise.all(bg);
  await tg("sendMessage", {
    chat_id: chatId,
    text: botCopy(locale, "subscribe"),
    reply_markup: {
      inline_keyboard: [
        [{ text: botCopy(locale, "subscribe"), callback_data: `menu:plans:${locale}` }],
      ],
    },
  });
  if (texts().preview_media_auto_delete !== false)
    scheduleSpoilerDeletion(chatId, messageIds, 10_000);
}

async function continueFeaturedCheckout(
  chatId: number,
  tgUserId: number,
  locale: BotLocale,
  currency: BotCurrency,
  planId: string,
) {
  const plans = await botPlans();
  const plan = plans.find((candidate: any) => candidate.id === planId);
  if (!plan) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "planUnavailable") });
    return;
  }
  if (await isTestAccount(tgUserId)) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "testAccount") });
    return;
  }
  const provider = await providerForCurrency(currency, plans);
  const price = provider
    ? currencyPrice(plan, currency, provider === "pix" ? undefined : provider)
    : null;
  if (!provider || price === null) {
    await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "planUnavailable") });
    return;
  }
  const upsell = await activeBotUpsell();
  const upsellPrice = upsell ? upsellPriceFor(upsell, currency, provider) : null;
  try {
    if (upsell && upsellPrice !== null) {
      const shown = await sendUpsellOffer(
        chatId,
        tgUserId,
        locale,
        currency,
        provider,
        plan,
        upsell,
      );
      if (shown) return;
    }
    await createPlanCheckout(chatId, tgUserId, locale, currency, plan, null);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await tg("sendMessage", { chat_id: chatId, text: `⚠️ ${message}` });
  }
}

async function queueFollowup(tgUserId: number, chatId: number) {
  const { data: assignments, error: assignmentError } = await db()
    .from("recovery_funnel_bots")
    .select("funnel_id")
    .eq("bot_id", currentBot().id);
  if (assignmentError)
    throw new Error(
      `Não foi possível carregar os funis deste bot: ${assignmentError.message}${assignmentError.code === "42501" ? " Aplique a migração 20261108110000_recovery_funnel_service_role_permissions.sql no Supabase." : ""}`,
    );
  const funnelIds = (assignments ?? []).map((assignment: any) => assignment.funnel_id);
  if (!funnelIds.length) return;
  const { data: firstSteps, error: stepsError } = await db()
    .from("recovery_funnel_steps")
    .select("funnel_id, delay_minutes")
    .in("funnel_id", funnelIds)
    .eq("position", 1);
  if (stepsError)
    throw new Error(
      `Não foi possível carregar as etapas iniciais do funil: ${stepsError.message}${stepsError.code === "42501" ? " Aplique a migração 20261108110000_recovery_funnel_service_role_permissions.sql no Supabase." : ""}`,
    );
  const runs = (firstSteps ?? []).map((step: any) => ({
    funnel_id: step.funnel_id,
    bot_id: currentBot().id,
    tg_user_id: tgUserId,
    chat_id: chatId,
    step_position: 1,
    next_at: new Date(Date.now() + Math.max(1, Number(step.delay_minutes)) * 60_000).toISOString(),
    locked_until: null,
    completed_at: null,
    updated_at: new Date().toISOString(),
  }));
  if (!runs.length) return;
  const { error } = await db()
    .from("recovery_funnel_runs")
    .upsert(runs, { onConflict: "funnel_id,bot_id,tg_user_id" });
  if (error) throw new Error(`Não foi possível agendar o funil: ${error.message}`);
}

async function sendMySubs(chatId: number, userId: number, locale: BotLocale = "pt") {
  const { data } = await db()
    .from("subscriptions")
    .select("*, plans(*)")
    .eq("tg_user_id", userId)
    .eq("bot_id", currentBot().id)
    .eq("status", "active");
  if (!data?.length)
    return tg("sendMessage", {
      chat_id: chatId,
      text:
        locale === "en"
          ? "You don't have active VIP access yet."
          : locale === "es"
            ? "Aún no tienes acceso VIP activo."
            : "Você ainda não tem acesso VIP ativo.",
      reply_markup: { inline_keyboard: [await plansButton(locale)] },
    });
  const lines = await Promise.all(
    data.map(async (s: any) => {
      const name = s.plans ? await localizedName(s.plans, locale) : botCopy(locale, "plan");
      return `• <b>${esc(name)}</b> — ${s.expires_at ? `${locale === "en" ? "until" : locale === "es" ? "hasta" : "até"} ${new Date(s.expires_at).toLocaleDateString(locale === "en" ? "en-US" : locale === "es" ? "es-ES" : "pt-BR", { timeZone: "America/Sao_Paulo" })}` : botCopy(locale, "lifetime")}`;
    }),
  );
  return tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: `${locale === "en" ? "🔓 Your access:" : locale === "es" ? "🔓 Tus accesos:" : "🔓 Seus acessos:"}\n${lines.join("\n")}`,
    reply_markup: { inline_keyboard: [await plansButton(locale)] },
  });
}

async function sendReceipts(chatId: number, userId: number, locale: BotLocale = "pt") {
  const { data } = await db()
    .from("transactions")
    .select(
      "id, kind, amount_cents, paid_at, created_at, provider_ref, payment_currency, provider_amount_minor, plans(name)",
    )
    .eq("tg_user_id", userId)
    .eq("bot_id", currentBot().id)
    .eq("status", "paid")
    .order("paid_at", { ascending: false })
    .limit(10);
  if (!data?.length)
    return tg("sendMessage", {
      chat_id: chatId,
      text:
        locale === "en"
          ? "You don't have any payment receipts yet."
          : locale === "es"
            ? "Aún no tienes comprobantes de pago."
            : "Você ainda não tem comprovantes de pagamento.",
      reply_markup: { inline_keyboard: [await plansButton(locale)] },
    });
  const blocks = await Promise.all(
    data.map(async (t: any) => {
      const d = new Date(t.paid_at ?? t.created_at).toLocaleString(
        locale === "en" ? "en-US" : locale === "es" ? "es-ES" : "pt-BR",
        {
          timeZone: "America/Sao_Paulo",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        },
      );
      const label =
        t.kind === "tax"
          ? locale === "en"
            ? "Bot-Tax fee"
            : locale === "es"
              ? "Tasa fija Bot-Taxa"
              : "Taxa fixa Bot-Taxa"
          : t.plans
            ? await localizedName(t.plans, locale)
            : botCopy(locale, "plan");
      const amount =
        (t.payment_currency === "USD" || t.payment_currency === "EUR") &&
        t.provider_amount_minor != null
          ? formatBotCurrency(Number(t.provider_amount_minor), t.payment_currency)
          : brl(t.amount_cents);
      return `🧾 <b>${esc(label)}</b>\n💵 ${amount} · ✅ ${locale === "en" ? "Paid" : locale === "es" ? "Pagado" : "Pago"}\n📅 ${d}\n🔖 ${locale === "en" ? "Order" : locale === "es" ? "Pedido" : "Pedido"} <code>${t.id.slice(0, 8)}</code>${t.payment_currency === "USD" || t.payment_currency === "EUR" ? `\n🏦 ${t.payment_currency === "EUR" ? "Lustify" : "Fanvue"} <code>${esc(String(t.provider_ref ?? ""))}</code>` : t.provider_ref ? `\n🏦 ID Pix <code>${esc(String(t.provider_ref))}</code>` : ""}`;
    }),
  );
  return tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: `🧾 <b>${locale === "en" ? "Your receipts" : locale === "es" ? "Tus comprobantes" : "Seus comprovantes"}</b>\n\n${blocks.join("\n\n")}`,
    reply_markup: { inline_keyboard: [await plansButton(locale)] },
  });
}

async function sendPix(chatId: number, tx: any, plan: any, locale: BotLocale, upsell?: any) {
  const [planName, upsellName] = await Promise.all([
    localizedName(plan, locale),
    upsell ? localizedName(upsell, locale) : tx.upsell_name,
  ]);
  const caption = [
    `💳 <b>${esc(planName)}</b> — ${brl(plan.price_cents)}`,
    upsell && `✨ <b>${esc(upsellName)}</b> — ${brl(upsell.price_cents)}`,
    `<b>${botCopy(locale, "total")}: ${brl(tx.amount_cents)}</b>`,
    "",
    `💠 <b>${botCopy(locale, "finishPayment")}</b>`,
    botCopy(locale, "pixInstructions"),
  ]
    .filter(Boolean)
    .join("\n");
  const kb = {
    inline_keyboard: [
      [{ text: botCopy(locale, "alreadyPaid"), callback_data: `check:${tx.id}`, style: "success" }],
      [{ text: botCopy(locale, "otherPlans"), callback_data: `menu:plans:${locale}` }],
    ],
  };
  let firstMessage: { message_id: number } | null = null;
  try {
    if (tx.qr_image?.startsWith("data:"))
      firstMessage = await tgUpload("sendPhoto", "photo", tx.qr_image, {
        chat_id: String(chatId),
        caption,
        parse_mode: "HTML",
      });
    else if (tx.qr_image?.startsWith("http"))
      firstMessage = await tg("sendPhoto", {
        chat_id: chatId,
        photo: tx.qr_image,
        caption,
        parse_mode: "HTML",
      });
    else
      firstMessage = await tg("sendMessage", {
        chat_id: chatId,
        text: caption,
        parse_mode: "HTML",
      });
  } catch {
    firstMessage = await tg("sendMessage", { chat_id: chatId, text: caption, parse_mode: "HTML" });
  }
  const codeMessage = await tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: `<code>${esc(tx.pix_code)}</code>`,
    reply_markup: kb,
  });
  return [firstMessage?.message_id, codeMessage?.message_id].filter(
    (messageId): messageId is number => typeof messageId === "number",
  );
}

async function sendForeignCheckout(
  chatId: number,
  tx: any,
  plan: any,
  locale: BotLocale,
  provider: ForeignCheckoutProvider,
  upsell?: any,
) {
  const currency = tx.payment_currency === "EUR" ? "EUR" : "USD";
  const amount = formatBotCurrency(Number(tx.provider_amount_minor), currency);
  const [planName, upsellName] = await Promise.all([
    localizedName(plan, locale),
    upsell ? localizedName(upsell, locale) : tx.upsell_name,
  ]);
  const lines = [
    `💳 <b>${esc(planName)}</b>`,
    upsellName ? `✨ <b>${esc(upsellName)}</b>` : "",
    `<b>${botCopy(locale, "total")}: ${amount}</b>`,
    "",
    botCopy(locale, "foreignCheckout"),
  ].filter(Boolean);
  const message = await tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [
          {
            text:
              provider === "fanvue"
                ? botCopy(locale, "payWithFanvue")
                : botCopy(locale, "payWithLustify"),
            url: tx.checkout_url,
          },
        ],
        [{ text: botCopy(locale, "otherPlans"), callback_data: `menu:plans:${locale}` }],
      ],
    },
  });
  return typeof message?.message_id === "number" ? [message.message_id] : [];
}

function pickMedia(m: any): { type: string; file_id: string } | null {
  if (m.photo?.length) return { type: "photo", file_id: m.photo[m.photo.length - 1].file_id };
  if (m.video) return { type: "video", file_id: m.video.file_id };
  if (m.animation) return { type: "animation", file_id: m.animation.file_id };
  if (m.document) return { type: "document", file_id: m.document.file_id };
  return null;
}

async function upsertChat(chat: any, extra: Record<string, unknown> = {}) {
  await db()
    .from("telegram_chats")
    .upsert(
      {
        chat_id: chat.id,
        title: chat.title ?? chat.username ?? String(chat.id),
        type: chat.type,
        username: chat.username ?? null,
        updated_at: new Date().toISOString(),
        bot_id: currentBot().id,
        ...extra,
      },
      { onConflict: "bot_id,chat_id" },
    );
}

const quiet = (p: Promise<unknown>) => p.catch((e) => console.error("telegram", e));

export async function handleUpdate(update: any) {
  // bot added/removed/promoted in a group or channel
  if (update.my_chat_member) {
    const m = update.my_chat_member;
    const st = m.new_chat_member?.status;
    if (m.chat.type !== "private")
      await upsertChat(m.chat, {
        bot_status: st,
        is_admin: st === "administrator" || st === "creator",
      });
    return;
  }

  const post =
    update.channel_post ?? (update.message?.chat?.type !== "private" ? update.message : null);
  if (post) {
    const { data: known } = await db()
      .from("telegram_chats")
      .select("chat_id")
      .eq("bot_id", currentBot().id)
      .eq("chat_id", post.chat.id)
      .maybeSingle();
    if (!known) await upsertChat(post.chat);
    const media = pickMedia(post);
    if (media) {
      await db()
        .from("chat_media")
        .upsert(
          {
            bot_id: currentBot().id,
            chat_id: post.chat.id,
            message_id: post.message_id,
            media_type: media.type,
            file_id: media.file_id,
            caption: post.caption ?? null,
          },
          { onConflict: "chat_id,message_id,file_id", ignoreDuplicates: true },
        );
    }
    return;
  }

  if (update.callback_query) {
    const q = update.callback_query;
    const chatId = q.message?.chat?.id ?? q.from.id;
    const [kind, id, token, localeArg] = String(q.data ?? "").split(":");
    if (kind === "language" && (id === "pt" || id === "en" || id === "es")) {
      const locale = localeValue(id);
      const ack = quiet(tg("answerCallbackQuery", { callback_query_id: q.id }));
      await Promise.all([
        ack,
        saveUserPreferences(q.from.id, chatId, {
          locale,
          selected_currency: null,
          pending_checkout_token: null,
          pending_plan_id: null,
          pending_currency: null,
          pending_upsell_id: null,
          pending_pix_gateway_id: null,
          pending_pix_upsell_selected: false,
          awaiting_pix_customer_data: false,
        }),
      ]);
      await sendStart(chatId, locale);
      return;
    }
    if (kind === "featured" && id) {
      const locale = localeValue(token ?? (await userPreferences(q.from.id)).locale);
      await quiet(tg("answerCallbackQuery", { callback_query_id: q.id }));
      await sendCurrencyPrompt(chatId, locale, q.from.id, id);
      return;
    }
    if (kind === "currency" && currencyValue(id)) {
      const locale = localeValue(token ?? (await userPreferences(q.from.id)).locale);
      const currency = currencyValue(id)!;
      const plans = await botPlans();
      const available = await availableCurrencies(plans);
      if (!available.some((option) => option.currency === currency)) {
        await tg("answerCallbackQuery", {
          callback_query_id: q.id,
          text: botCopy(locale, "noCurrencies"),
          show_alert: true,
        });
        return;
      }
      await Promise.all([
        quiet(tg("answerCallbackQuery", { callback_query_id: q.id })),
        saveUserPreferences(q.from.id, chatId, {
          selected_currency: currency,
          pending_checkout_token: null,
          pending_plan_id: null,
          pending_currency: null,
          pending_upsell_id: null,
          pending_pix_gateway_id: null,
          pending_pix_upsell_selected: false,
          awaiting_pix_customer_data: false,
        }),
      ]);
      if (localeArg) {
        await continueFeaturedCheckout(chatId, q.from.id, locale, currency, localeArg);
        return;
      }
      await sendOffer(chatId, Promise.resolve(plans), "plans", locale, currency);
      return;
    }
    if (kind === "upsell" && (id === "yes" || id === "no") && token) {
      const ack = quiet(tg("answerCallbackQuery", { callback_query_id: q.id }));
      const { data: pending, error } = await db()
        .from("telegram_users")
        .select(
          "locale, selected_currency, pending_checkout_token, pending_plan_id, pending_currency, pending_upsell_id",
        )
        .eq("bot_id", currentBot().id)
        .eq("tg_user_id", q.from.id)
        .maybeSingle();
      if (error) throw new Error(`Não foi possível validar a oferta selecionada: ${error.message}`);
      const locale = localeValue(pending?.locale);
      const currency = currencyValue(pending?.pending_currency);
      if (pending?.pending_checkout_token !== token || !pending?.pending_plan_id || !currency) {
        await ack;
        await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "upsellUnavailable") });
        return;
      }
      const plans = await botPlans();
      const plan = plans.find((candidate: any) => candidate.id === pending.pending_plan_id);
      const upsell = id === "yes" ? await activeBotUpsell() : null;
      const provider = await providerForCurrency(currency, plans);
      const upsellPrice = upsell && provider ? upsellPriceFor(upsell, currency, provider) : null;
      if (
        !plan ||
        (id === "yes" &&
          (!upsell || upsell.id !== pending.pending_upsell_id || upsellPrice === null))
      ) {
        await ack;
        await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "upsellUnavailable") });
        return;
      }
      await Promise.all([
        ack,
        saveUserPreferences(q.from.id, chatId, {
          pending_checkout_token: null,
          pending_plan_id: null,
          pending_currency: null,
          pending_upsell_id: null,
          pending_pix_gateway_id: null,
          pending_pix_upsell_selected: false,
          awaiting_pix_customer_data: false,
        }),
      ]);
      try {
        await createPlanCheckout(
          chatId,
          q.from.id,
          locale,
          currency,
          plan,
          id === "yes" ? upsell : null,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await tg("sendMessage", { chat_id: chatId, text: `⚠️ ${message}` });
      }
      return;
    }
    if (kind === "menu") {
      // acknowledge the tap and answer at the same time
      const ack = quiet(tg("answerCallbackQuery", { callback_query_id: q.id }));
      if (id === "plans") {
        const locale = localeValue(token ?? (await userPreferences(q.from.id)).locale);
        await ack;
        await sendCurrencyPrompt(chatId, locale, q.from.id);
        return;
      }
      const locale = localeValue(token ?? (await userPreferences(q.from.id)).locale);
      const work =
        id === "preview"
          ? sendPreview(chatId, locale)
          : id === "subs"
            ? sendMySubs(chatId, q.from.id, locale)
            : id === "receipts"
              ? sendReceipts(chatId, q.from.id, locale)
              : sendCurrencyPrompt(chatId, locale, q.from.id);
      await Promise.all([ack, work]);
      return;
    }
    if (kind === "plan" && id) {
      const preferences = await userPreferences(q.from.id);
      const callbackLocale = token === "pt" || token === "en" || token === "es" ? token : undefined;
      const locale = localeValue(localeArg ?? callbackLocale ?? preferences.locale);
      const currency = currencyValue(token) ?? preferences.currency;
      if (!currency) {
        await tg("answerCallbackQuery", { callback_query_id: q.id });
        await sendCurrencyPrompt(chatId, locale, q.from.id);
        return;
      }
      const ack = quiet(
        tg("answerCallbackQuery", {
          callback_query_id: q.id,
          text: botCopy(locale, "preparingPayment"),
        }),
      );
      const plans = await botPlans();
      const plan = plans.find((candidate: any) => candidate.id === id);
      if (!plan) {
        await ack;
        await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "planUnavailable") });
        return;
      }
      if (await isTestAccount(q.from.id)) {
        await ack;
        await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "testAccount") });
        return;
      }
      const provider = await providerForCurrency(currency, plans);
      const price =
        plan && provider
          ? currencyPrice(plan, currency, provider === "pix" ? undefined : provider)
          : null;
      if (!provider || price === null) {
        await ack;
        await tg("sendMessage", { chat_id: chatId, text: botCopy(locale, "planUnavailable") });
        return;
      }
      const upsell = await activeBotUpsell();
      const upsellPrice = upsell ? upsellPriceFor(upsell, currency, provider) : null;
      await ack;
      try {
        if (upsell && upsellPrice !== null) {
          const shown = await sendUpsellOffer(
            chatId,
            q.from.id,
            locale,
            currency,
            provider,
            plan,
            upsell,
          );
          if (shown) return;
        }
        await createPlanCheckout(chatId, q.from.id, locale, currency, plan, null);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await tg("sendMessage", { chat_id: chatId, text: `⚠️ ${message}` });
      }
      return;
    }
    if (kind === "check" && id) {
      const locale = (await userPreferences(q.from.id)).locale;
      const { data: own } = await db()
        .from("transactions")
        .select("id, tg_user_id, tax_fee_applicable")
        .eq("id", id)
        .eq("bot_id", currentBot().id)
        .maybeSingle();
      if (!own || own.tg_user_id !== q.from.id)
        return tg("answerCallbackQuery", {
          callback_query_id: q.id,
          text: "Pedido não encontrado.",
        });
      let tx: any;
      try {
        tx = await syncCharge(id);
      } catch {
        tx = null;
      }
      const msg =
        tx?.status === "paid"
          ? tx.tax_fee_applicable
            ? locale === "en"
              ? "Plan payment confirmed! Open the Bot-Tax bot to complete payment and unlock your access."
              : locale === "es"
                ? "¡Pago del plan confirmado! Abre el bot Bot-Taxa para completar el pago y recibir tu acceso."
                : "Pagamento do plano confirmado! Abra o Bot-Taxa para concluir o pagamento e liberar seu acesso."
            : `${botCopy(locale, "paid")} ✅ ${
                locale === "en"
                  ? "Your access has been sent."
                  : locale === "es"
                    ? "Tu acceso fue enviado."
                    : "Seu acesso foi enviado."
              }`
          : tx?.status === "expired"
            ? locale === "en"
              ? "This payment expired. Choose another plan to try again."
              : locale === "es"
                ? "Este pago venció. Elige otro plan para intentarlo de nuevo."
                : "Esse Pix expirou. Toque em Outros planos para gerar outro."
            : locale === "en"
              ? "We haven't found your payment yet. Wait a few seconds and try again."
              : locale === "es"
                ? "Aún no encontramos tu pago. Espera unos segundos e inténtalo de nuevo."
                : "Ainda não identificamos o pagamento. Aguarde alguns segundos e tente de novo.";
      return tg("answerCallbackQuery", { callback_query_id: q.id, text: msg, show_alert: true });
    }
    return tg("answerCallbackQuery", { callback_query_id: q.id });
  }

  const msg = update.message;
  if (msg?.chat?.type === "private" && msg.from) {
    const from = msg.from;
    const text =
      String(msg.text ?? "")
        .trim()
        .split(/\s|@/)[0]
        ?.toLowerCase() ?? "";
    const saveUser = async () => {
      const userData: Record<string, unknown> = {
        tg_user_id: from.id,
        chat_id: msg.chat.id,
        username: from.username ?? null,
        first_name: from.first_name ?? null,
        bot_id: currentBot().id,
        last_seen_at: new Date().toISOString(),
        pending_pix_gateway_id: null,
        pending_pix_upsell_selected: false,
        awaiting_pix_customer_data: false,
      };
      if (text === "/start")
        Object.assign(userData, {
          selected_currency: null,
          pending_checkout_token: null,
          pending_plan_id: null,
          pending_currency: null,
          pending_upsell_id: null,
          pending_pix_gateway_id: null,
          pending_pix_upsell_selected: false,
          awaiting_pix_customer_data: false,
        });
      if (/^\/(start|planos|comprovantes|meusplanos|status)\b/.test(text)) {
        const { data: existing } = await db()
          .from("telegram_users")
          .select("photo_data")
          .eq("bot_id", currentBot().id)
          .eq("tg_user_id", from.id)
          .maybeSingle();
        const photoData = existing?.photo_data ?? (await fetchTelegramUserPhoto(from.id));
        if (photoData) userData["photo_data"] = photoData;
      }
      return db().from("telegram_users").upsert(userData, { onConflict: "bot_id,tg_user_id" });
    };
    const testAccount = await isTestAccount(from.id);
    let pendingPixCustomerData: PendingPixCustomerData | null = null;
    if (!testAccount && text !== "/start") {
      const { data, error } = await db()
        .from("telegram_users")
        .select(
          "locale, awaiting_pix_customer_data, pending_plan_id, pending_currency, pending_upsell_id, pending_pix_gateway_id, pending_pix_upsell_selected",
        )
        .eq("bot_id", currentBot().id)
        .eq("tg_user_id", from.id)
        .maybeSingle();
      if (error)
        throw new Error(`Não foi possível verificar os dados pendentes do Pix: ${error.message}`);
      if (data?.awaiting_pix_customer_data) pendingPixCustomerData = data;
    }
    const response = pendingPixCustomerData
      ? (async () => {
          try {
            await handlePixBuyerDataReply(msg, pendingPixCustomerData);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await tg("sendMessage", { chat_id: msg.chat.id, text: `⚠️ ${message}` });
          }
        })()
      : text === "/start"
        ? testAccount
          ? sendLanguagePrompt(msg.chat.id)
          : Promise.all([sendLanguagePrompt(msg.chat.id), queueFollowup(from.id, msg.chat.id)])
        : text === "/meusplanos" || text === "/status"
          ? (async () => {
              const locale = (await userPreferences(from.id)).locale;
              await sendMySubs(msg.chat.id, from.id, locale);
            })()
          : text === "/comprovantes"
            ? (async () => {
                const locale = (await userPreferences(from.id)).locale;
                await sendReceipts(msg.chat.id, from.id, locale);
              })()
            : text === "/planos"
              ? (async () => {
                  const locale = (await userPreferences(from.id)).locale;
                  await sendCurrencyPrompt(msg.chat.id, locale, from.id);
                })()
              : (async () => {
                  const locale = (await userPreferences(from.id)).locale;
                  await sendOffer(msg.chat.id, undefined, "intro", locale);
                })();
    const saveStartEvent = async () => {
      if (text !== "/start" || testAccount) return;
      const { error } = await db()
        .from("bot_start_events")
        .insert({
          owner_id: ownerId(),
          bot_id: currentBot().id,
          tg_user_id: from.id,
          first_name: from.first_name ?? null,
          username: from.username ?? null,
        });
      if (error) throw new Error(`Não foi possível registrar o início do bot: ${error.message}`);
    };
    const persistLeadAndStartEvent = async () => {
      if (testAccount || pendingPixCustomerData) return;
      const { error } = await saveUser();
      if (error) throw new Error(`Não foi possível salvar os dados do cliente: ${error.message}`);
      await saveStartEvent();
    };
    await Promise.all([persistLeadAndStartEvent(), response]);
  }
}
