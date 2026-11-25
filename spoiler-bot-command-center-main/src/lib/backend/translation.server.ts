import type { BotLocale } from "@/lib/bot-offer";

const translations = new Map<string, string>();
const maxCachedTranslations = 1_000;
let warnedMissingApiKey = false;

export function hasAutoTranslationProvider(): boolean {
  return Boolean(process.env["DEEPL_AUTH_KEY"]?.trim());
}

export async function autoTranslateBotText(text: string, locale: BotLocale): Promise<string> {
  const source = text.trim();
  if (!source || locale === "pt") return text;

  const cacheKey = `${locale}:${source}`;
  const cached = translations.get(cacheKey);
  if (cached) {
    translations.delete(cacheKey);
    translations.set(cacheKey, cached);
    return cached;
  }

  const apiKey = process.env["DEEPL_AUTH_KEY"]?.trim();
  if (!apiKey) {
    if (!warnedMissingApiKey) {
      console.warn("Automatic bot translation is disabled: DEEPL_AUTH_KEY is not configured.");
      warnedMissingApiKey = true;
    }
    return text;
  }

  const endpoint = apiKey.endsWith(":fx")
    ? "https://api-free.deepl.com/v2/translate"
    : "https://api.deepl.com/v2/translate";

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        text: source,
        target_lang: locale === "en" ? "EN" : "ES",
      }),
    });
  } catch (error) {
    console.error("Automatic bot translation request failed.", error);
    return text;
  }

  if (!response.ok) {
    console.error(`Automatic bot translation failed with HTTP ${response.status}.`);
    return text;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.error("Automatic bot translation returned invalid JSON.", error);
    return text;
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    !("translations" in payload) ||
    !Array.isArray(payload.translations)
  ) {
    console.error("Automatic bot translation returned an unexpected response.");
    return text;
  }

  const first = payload.translations[0];
  if (!first || typeof first !== "object" || !("text" in first) || typeof first.text !== "string") {
    console.error("Automatic bot translation did not include translated text.");
    return text;
  }

  const translated = first.text.trim();
  if (!translated) {
    console.error("Automatic bot translation returned empty text.");
    return text;
  }

  translations.set(cacheKey, translated);
  if (translations.size > maxCachedTranslations) {
    const oldest = translations.keys().next().value;
    if (oldest) translations.delete(oldest);
  }
  return translated;
}
