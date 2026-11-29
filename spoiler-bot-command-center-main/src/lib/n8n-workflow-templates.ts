import type { N8nWorkflowDocument } from "@/lib/backend/n8n.server";

export const N8N_SALES_TEMPLATES = [
  {
    id: "sales_direct",
    title: "Venda direta",
    description: "Boas-vindas e catálogo real do bot no /start, com checkout TigerBot.",
    triggerMode: "start",
    offerTemplate: "button_reveal",
    greeting: "Oi! Que bom ter você por aqui.",
    introText: "Escolha o plano ideal para liberar seu acesso.",
  },
  {
    id: "sales_hot_lead",
    title: "Lead quente",
    description: "Mostra os planos no /start e quando detectar intenção de compra na conversa.",
    triggerMode: "start_or_hot_lead",
    offerTemplate: "compact",
    greeting: "Oi! Me conta o que você está procurando.",
    introText: "Vi que você quer saber mais. Veja as opções disponíveis:",
  },
  {
    id: "sales_catalog",
    title: "Catálogo visual",
    description: "Apresenta os planos vinculados ao bot em uma grade compacta.",
    triggerMode: "start",
    offerTemplate: "catalog_grid",
    greeting: "Bem-vindo! Separei as opções para você.",
    introText: "Confira o catálogo e escolha seu acesso:",
  },
] as const;

export type N8nSalesTemplateKey = (typeof N8N_SALES_TEMPLATES)[number]["id"];
export type N8nWorkflowTemplateKey = N8nSalesTemplateKey | "blank";
export type N8nTriggerMode = "always" | "start" | "hot_lead" | "start_or_hot_lead";

const startNode = {
  id: "tigerbot-webhook",
  name: "Start",
  type: "n8n-nodes-base.webhook",
  typeVersion: 2,
  position: [120, 220] as [number, number],
  parameters: {},
};

export function createN8nWorkflowTemplate(
  name: string,
  templateKey: N8nWorkflowTemplateKey,
): N8nWorkflowDocument {
  if (templateKey === "blank") {
    return {
      name,
      nodes: [{ ...startNode, position: [...startNode.position] }],
      connections: {},
      settings: {},
    };
  }

  const template = N8N_SALES_TEMPLATES.find((item) => item.id === templateKey);
  if (!template) throw new Error("Modelo n8n desconhecido.");

  const greetingName = "Boas-vindas";
  const offerName = "Planos e checkout do bot";
  return {
    name,
    nodes: [
      { ...startNode, position: [...startNode.position] },
      {
        id: "tigerbot-greeting",
        name: greetingName,
        type: "tigerbot.sendMessage",
        typeVersion: 1,
        position: [440, 120],
        parameters: { text: template.greeting, triggerMode: "start" },
      },
      {
        id: "tigerbot-store-offer",
        name: offerName,
        type: "tigerbot.sendOffer",
        typeVersion: 1,
        position: [760, 220],
        parameters: {
          introText: template.introText,
          offerTemplate: template.offerTemplate,
          triggerMode: template.triggerMode,
        },
      },
    ],
    connections: {
      Start: { main: [[{ node: greetingName, type: "main", index: 0 }]] },
      [greetingName]: { main: [[{ node: offerName, type: "main", index: 0 }]] },
    },
    settings: { executionOrder: "v1" },
  };
}

export function shouldRunN8nStep(mode: N8nTriggerMode | undefined, update: unknown) {
  if (!mode || mode === "always") return true;
  if (!update || typeof update !== "object" || Array.isArray(update)) return false;
  const message = (update as Record<string, unknown>)["message"];
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const text = (message as Record<string, unknown>)["text"];
  if (typeof text !== "string") return false;

  const command = text.trim().split(/\s+/, 1)[0]?.split("@", 1)[0]?.toLowerCase();
  const isStart = command === "/start";
  if (mode === "start") return isStart;
  const isHotLead =
    /\b(pre[cç]o|valor|comprar|quero|assinar|plano|pagar|interesse|buy|price|subscribe)\b/i.test(
      text,
    );
  return mode === "hot_lead" ? isHotLead : isStart || isHotLead;
}
