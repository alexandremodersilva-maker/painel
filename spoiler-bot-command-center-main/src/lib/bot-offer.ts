// Pure rules for how the bot lays out its sales message (shared by server code and tests).

/** Telegram button colors, cycled so each plan sits on its own colored row. */
export const PLAN_STYLES = ["success", "primary", "danger"] as const;
export type TelegramButtonStyle = (typeof PLAN_STYLES)[number];
export const PLAN_BUTTON_STYLES = [
  { value: "success", label: "Verde", className: "bg-success/15 text-success border-success/30" },
  { value: "primary", label: "Azul", className: "bg-primary/15 text-primary border-primary/30" },
  {
    value: "danger",
    label: "Vermelho",
    className: "bg-destructive/15 text-destructive border-destructive/30",
  },
] as const;
export const planStyle = (index: number) => PLAN_STYLES[index % PLAN_STYLES.length]!;

export const OFFER_TEMPLATES = [
  {
    id: "button_reveal",
    label: "Botão de planos",
    description: "Chamada com botões para liberar acesso e abrir a prévia grátis.",
  },
  {
    id: "classic",
    label: "Lista clássica",
    description: "Prévia, chamada e um botão por plano, em lista vertical.",
  },
  {
    id: "catalog_grid",
    label: "Catálogo em grade",
    description: "Planos organizados em duas colunas para ocupar menos espaço.",
  },
  {
    id: "featured",
    label: "Oferta em destaque",
    description: "Destaca o primeiro plano e oferece acesso à lista completa.",
  },
  {
    id: "compact",
    label: "Aproveitar — modelo 5",
    description: "Mensagem sem preços com um botão vermelho “🔥 Aproveitar” para abrir os planos.",
  },
] as const;

export type OfferTemplate = (typeof OFFER_TEMPLATES)[number]["id"];
export type BotLocale = "pt" | "en" | "es";
export type BotCurrency = "BRL" | "USD" | "EUR";
export type ForeignCheckoutProvider = "fanvue" | "lustify";
export type BotMessageField =
  "welcome_text" | "cta_text" | "start_help_text" | "after_payment_text";

const DEFAULT_BOT_MESSAGES: Record<BotMessageField, Record<BotLocale, string>> = {
  welcome_text: {
    pt: "Bem-vindo ao VIP!",
    en: "Welcome to VIP!",
    es: "¡Te damos la bienvenida al VIP!",
  },
  cta_text: {
    pt: "Escolha seu plano",
    en: "Choose your plan",
    es: "Elige tu plan",
  },
  start_help_text: { pt: "", en: "", es: "" },
  after_payment_text: {
    pt: "Pagamento confirmado! Aqui está seu acesso:",
    en: "Payment confirmed! Here is your access:",
    es: "¡Pago confirmado! Aquí tienes tu acceso:",
  },
};

export function localizedBotMessage(
  row: Record<string, unknown>,
  field: BotMessageField,
  locale: BotLocale,
): string {
  const translated = locale === "pt" ? row[field] : row[`${field}_${locale}`];
  if (typeof translated === "string" && translated.trim()) return translated.trim();
  return DEFAULT_BOT_MESSAGES[field][locale];
}

const BOT_COPY = {
  pt: {
    chooseLanguage: "🌎 Escolha seu idioma:",
    chooseCurrency: "💱 Qual moeda você usa?",
    noCurrencies: "Nenhuma moeda está disponível para este bot no momento.",
    priceUnavailable: "O valor total não está disponível para pagamento nesta moeda.",
    noPlans: "Nenhum plano disponível nesta moeda.",
    choosePlan: "Escolha seu plano:",
    takeOffer: "🔥 Aproveitar",
    freePreview: "🔥 Prévia grátis 🔥",
    subscribe: "🔓 Assinar",
    chooseUpsell: "✨ Oferta especial para completar sua compra:",
    acceptUpsell: "✅ Sim, adicionar",
    declineUpsell: "Não, obrigado",
    preparingPayment: "Preparando pagamento...",
    planUnavailable: "Esse plano não está mais disponível.",
    upsellUnavailable:
      "Essa oferta não está mais disponível. Escolha um plano para tentar novamente.",
    testAccount: "🧪 Conta de teste: nenhuma cobrança ou QR Code real será gerado.",
    pixBuyerDataPrompt:
      "Para gerar este Pix, o gateway exige os dados do pagador. Envie CPF/CNPJ e telefone com DDD separados por ponto e vírgula.\nExemplo: 529.982.247-25; (11) 98765-4321\nEles serão enviados ao gateway apenas para esta cobrança e não serão gravados pelo TigerBot. O bot tentará apagar sua mensagem depois de processá-la, mas o Telegram pode manter registros conforme suas políticas. Você pode cancelar com /cancelar.",
    pixBuyerDataInvalid:
      "Não consegui validar os dados. Envie um CPF/CNPJ válido e um telefone com DDD separados por ponto e vírgula, ou use /cancelar.",
    pixBuyerDataCancelled:
      "Solicitação cancelada. Nenhuma cobrança foi criada. Escolha um plano quando quiser tentar novamente.",
    pixBuyerDataUnavailable:
      "Essa solicitação de pagamento não está mais disponível. Escolha o plano novamente.",
    pixBuyerDataDeleteWarning:
      "Não consegui apagar sua mensagem automaticamente. Apague-a manualmente para remover seus dados da conversa.",
    finishPayment: "💠 Finalize seu pagamento",
    pixInstructions: "Realize o pagamento utilizando o código Pix abaixo.",
    alreadyPaid: "✅ Já paguei",
    otherPlans: "⬅️ Outros planos",
    payWithFanvue: "💳 Pagar com Fanvue",
    payWithLustify: "💳 Pagar com Lustify",
    foreignCheckout:
      "Finalize o pagamento no checkout seguro. Seu acesso será enviado aqui após a confirmação.",
    plan: "Plano",
    upsell: "Adicional",
    total: "Total",
    validity: "Válido até",
    lifetime: "Acesso vitalício",
    personalLink: "O link é pessoal, vale para 1 entrada e expira em 24h.",
    accessLink: "🔓 Entrar no grupo VIP",
    paid: "Pagamento confirmado!",
  },
  en: {
    chooseLanguage: "🌎 Choose your language:",
    chooseCurrency: "💱 Which currency do you use?",
    noCurrencies: "No currency is available for this bot right now.",
    priceUnavailable: "The total is not available for payment in this currency.",
    noPlans: "No plans are available in this currency.",
    choosePlan: "Choose your plan:",
    takeOffer: "🔥 Get it",
    freePreview: "🔥 Free preview 🔥",
    subscribe: "🔓 Subscribe",
    chooseUpsell: "✨ A special offer to complete your purchase:",
    acceptUpsell: "✅ Yes, add it",
    declineUpsell: "No, thanks",
    preparingPayment: "Preparing your payment...",
    planUnavailable: "This plan is no longer available.",
    upsellUnavailable: "This offer is no longer available. Choose a plan to try again.",
    testAccount: "🧪 Test account: no real charge or QR code will be created.",
    pixBuyerDataPrompt:
      "To create this Pix, the payment gateway requires the payer's details. Send your CPF/CNPJ and phone number with area code separated by a semicolon.\nExample: 529.982.247-25; (11) 98765-4321\nThey will only be sent to the gateway for this payment and will not be stored by TigerBot. The bot will try to delete your message after processing it, but Telegram may retain records under its policies. Send /cancel to cancel.",
    pixBuyerDataInvalid:
      "I couldn't validate those details. Send a valid CPF/CNPJ and phone number with area code separated by a semicolon, or send /cancel.",
    pixBuyerDataCancelled:
      "Request cancelled. No charge was created. Choose a plan whenever you want to try again.",
    pixBuyerDataUnavailable:
      "This payment request is no longer available. Please choose the plan again.",
    pixBuyerDataDeleteWarning:
      "I couldn't delete your message automatically. Please delete it manually to remove your details from the chat.",
    finishPayment: "💠 Complete your payment",
    pixInstructions: "Pay using the Pix code below.",
    alreadyPaid: "✅ I've paid",
    otherPlans: "⬅️ Other plans",
    payWithFanvue: "💳 Pay with Fanvue",
    payWithLustify: "💳 Pay with Lustify",
    foreignCheckout:
      "Complete your payment at the secure checkout. Your access will be sent here after confirmation.",
    plan: "Plan",
    upsell: "Add-on",
    total: "Total",
    validity: "Valid until",
    lifetime: "Lifetime access",
    personalLink: "This personal link is valid for one entry and expires in 24 hours.",
    accessLink: "🔓 Join the VIP group",
    paid: "Payment confirmed!",
  },
  es: {
    chooseLanguage: "🌎 Elige tu idioma:",
    chooseCurrency: "💱 ¿Qué moneda usas?",
    noCurrencies: "No hay monedas disponibles para este bot en este momento.",
    priceUnavailable: "El total no está disponible para pagar en esta moneda.",
    noPlans: "No hay planes disponibles en esta moneda.",
    choosePlan: "Elige tu plan:",
    takeOffer: "🔥 Aprovechar",
    freePreview: "🔥 Vista previa gratis 🔥",
    subscribe: "🔓 Suscribirse",
    chooseUpsell: "✨ Una oferta especial para completar tu compra:",
    acceptUpsell: "✅ Sí, agregar",
    declineUpsell: "No, gracias",
    preparingPayment: "Preparando el pago...",
    planUnavailable: "Este plan ya no está disponible.",
    upsellUnavailable: "Esta oferta ya no está disponible. Elige un plan para intentarlo de nuevo.",
    testAccount: "🧪 Cuenta de prueba: no se generará ningún cobro ni código QR real.",
    pixBuyerDataPrompt:
      "Para crear este Pix, la pasarela de pago necesita los datos del pagador. Envía tu CPF/CNPJ y teléfono con código de área separados por punto y coma.\nEjemplo: 529.982.247-25; (11) 98765-4321\nSolo se enviarán a la pasarela para este pago y TigerBot no los guardará. El bot intentará borrar tu mensaje después de procesarlo, pero Telegram puede conservar registros según sus políticas. Envía /cancel para cancelar.",
    pixBuyerDataInvalid:
      "No pude validar los datos. Envía un CPF/CNPJ válido y un teléfono con código de área separados por punto y coma, o envía /cancel.",
    pixBuyerDataCancelled:
      "Solicitud cancelada. No se creó ningún cobro. Elige un plan cuando quieras volver a intentarlo.",
    pixBuyerDataUnavailable:
      "Esta solicitud de pago ya no está disponible. Elige el plan nuevamente.",
    pixBuyerDataDeleteWarning:
      "No pude borrar tu mensaje automáticamente. Bórralo manualmente para quitar tus datos de la conversación.",
    finishPayment: "💠 Finaliza tu pago",
    pixInstructions: "Realiza el pago con el código Pix que aparece abajo.",
    alreadyPaid: "✅ Ya pagué",
    otherPlans: "⬅️ Otros planes",
    payWithFanvue: "💳 Pagar con Fanvue",
    payWithLustify: "💳 Pagar con Lustify",
    foreignCheckout:
      "Finaliza el pago en el checkout seguro. Tu acceso se enviará aquí después de la confirmación.",
    plan: "Plan",
    upsell: "Adicional",
    total: "Total",
    validity: "Válido hasta",
    lifetime: "Acceso de por vida",
    personalLink: "El enlace es personal, permite una entrada y vence en 24 horas.",
    accessLink: "🔓 Entrar al grupo VIP",
    paid: "¡Pago confirmado!",
  },
} as const;

export type BotCopyKey = keyof (typeof BOT_COPY)["pt"];

export function botCopy(locale: BotLocale, key: BotCopyKey): string {
  return BOT_COPY[locale][key];
}

export function localizedPlanField(
  row: Record<string, unknown>,
  field: "name" | "description",
  locale: BotLocale,
): string {
  const translated = row[`${field}_${locale}`];
  return String((typeof translated === "string" && translated.trim()) || row[field] || "");
}

export function localizedSpoilerCaption(row: Record<string, unknown>, locale: BotLocale): string {
  const translated = row[`caption_${locale}`];
  return String((typeof translated === "string" && translated.trim()) || row["caption"] || "");
}

export function currencyPrice(
  row: Record<string, unknown>,
  currency: BotCurrency,
  provider?: ForeignCheckoutProvider,
): number | null {
  const key =
    currency === "BRL"
      ? "price_cents"
      : currency === "EUR"
        ? "lustify_price_eur_cents"
        : provider === "fanvue"
          ? "fanvue_price_cents"
          : "lustify_price_cents";
  const value = Number(row[key]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function formatBotCurrency(amountCents: number, currency: BotCurrency): string {
  const locale = currency === "BRL" ? "pt-BR" : currency === "EUR" ? "de-DE" : "en-US";
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amountCents / 100);
}

/** Telegram albums hold at most 10 photos/videos. */
export const MAX_ALBUM = 10;

export function planButtonRows<T>(plans: T[], layout: "stack" | "grid" = "stack"): T[][] {
  if (layout === "stack") return plans.map((plan) => [plan]);
  const rows: T[][] = [];
  for (let index = 0; index < plans.length; index += 2) {
    rows.push(plans.slice(index, index + 2));
  }
  return rows;
}

/**
 * Splits the preview media into send units, keeping their order.
 * Consecutive photos (and/or videos) become one album when grouping is on; everything else goes alone.
 */
export function groupSpoilers<T extends { media_type: string }>(
  items: T[],
  opts: { photos: boolean; videos: boolean },
  max = MAX_ALBUM,
): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  const flush = () => {
    if (cur.length) out.push(cur);
    cur = [];
  };
  for (const it of items) {
    const groupable =
      (it.media_type === "photo" && opts.photos) || (it.media_type === "video" && opts.videos);
    if (!groupable) {
      flush();
      out.push([it]);
      continue;
    }
    cur.push(it);
    if (cur.length === max) flush();
  }
  flush();
  return out;
}
