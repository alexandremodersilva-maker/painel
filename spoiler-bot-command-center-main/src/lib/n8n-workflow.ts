import type { N8nWorkflowDocument, N8nWorkflowNode } from "@/lib/backend/n8n.server";

export function createBlankN8nWorkflow(): N8nWorkflowDocument {
  const start: N8nWorkflowNode = {
    id: crypto.randomUUID(),
    name: "Evento TigerBot",
    type: "n8n-nodes-base.webhook",
    typeVersion: 2,
    position: [120, 120],
    parameters: {
      httpMethod: "POST",
      path: "tigerbot-events",
      responseMode: "onReceived",
      options: {},
    },
  };
  return {
    name: "Novo fluxo TigerBot",
    nodes: [start],
    connections: {},
    settings: {},
  };
}
