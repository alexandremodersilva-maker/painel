import { OFFER_TEMPLATES, type OfferTemplate } from "./bot-offer";

type AutomationFlow = {
  flow_type: string;
  template_key: string | null;
  flow_config: unknown;
};

export type BotAutomationRoute = {
  mode: "legacy" | "custom";
  flowType: "base" | "n8n" | null;
  templateKey: string | null;
  offerTemplate: OfferTemplate | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function resolveBotAutomationRoute(flow: AutomationFlow | null): BotAutomationRoute {
  if (!flow) {
    return { mode: "legacy", flowType: null, templateKey: null, offerTemplate: null };
  }

  if (flow.flow_type === "n8n") {
    return { mode: "custom", flowType: "n8n", templateKey: null, offerTemplate: null };
  }

  if (flow.flow_type !== "base") {
    throw new Error(`Tipo de fluxo não suportado: ${flow.flow_type}.`);
  }

  if (flow.template_key === "sales") {
    const config = isRecord(flow.flow_config) ? flow.flow_config : {};
    const selectedTemplate = config["offer_template"];
    const offerTemplate = OFFER_TEMPLATES.find((template) => template.id === selectedTemplate);
    if (!offerTemplate) {
      throw new Error("Escolha um modelo de venda válido para este fluxo base.");
    }
    return {
      mode: "legacy",
      flowType: "base",
      templateKey: "sales",
      offerTemplate: offerTemplate.id,
    };
  }

  if (flow.template_key === "welcome" || flow.template_key === "keyword_reply") {
    return {
      mode: "custom",
      flowType: "base",
      templateKey: flow.template_key,
      offerTemplate: null,
    };
  }

  throw new Error(`Modelo de fluxo base não suportado: ${flow.template_key ?? "vazio"}.`);
}
