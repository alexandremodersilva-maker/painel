import { createHash } from "node:crypto";

const SAFE_NODE_TYPES = new Set([
  "n8n-nodes-base.webhook",
  "n8n-nodes-base.set",
  "n8n-nodes-base.if",
  "n8n-nodes-base.switch",
  "n8n-nodes-base.wait",
  "n8n-nodes-base.noOp",
  "n8n-nodes-base.merge",
]);
const TIGERBOT_ACTION_NODES = {
  "tigerbot.sendMessage": { action: "sendMessage", fields: ["text", "bold", "triggerMode"] },
  "tigerbot.sendPhoto": { action: "sendPhoto", fields: ["photo", "caption", "bold"] },
  "tigerbot.sendLocation": { action: "sendLocation", fields: ["latitude", "longitude"] },
  "tigerbot.sendOffer": {
    action: "sendOffer",
    fields: ["introText", "offerTemplate", "triggerMode"],
  },
} as const;
const OFFER_TEMPLATES = new Set([
  "button_reveal",
  "classic",
  "catalog_grid",
  "featured",
  "compact",
]);
const N8N_TRIGGER_MODES = new Set(["always", "start", "hot_lead", "start_or_hot_lead"]);

export type N8nWorkflowNode = {
  id?: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  credentials?: Record<string, unknown>;
  [key: string]: unknown;
};

export type N8nWorkflowDocument = {
  name: string;
  nodes: N8nWorkflowNode[];
  connections: Record<string, unknown>;
  settings?: Record<string, unknown>;
  [key: string]: unknown;
};

export function hashN8nActionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function n8nBaseUrl() {
  const rawUrl = process.env["N8N_API_URL"]?.trim();
  const apiKey = process.env["N8N_API_KEY"]?.trim();
  if (!rawUrl || !apiKey) {
    throw new Error("Configure N8N_API_URL e N8N_API_KEY no servidor TigerBot.");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch (error) {
    throw new Error("N8N_API_URL precisa ser uma URL válida.", { cause: error });
  }
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("N8N_API_URL precisa usar HTTPS fora do ambiente local.");
  }
  return { baseUrl: url.toString().replace(/\/+$/, ""), apiKey };
}

async function n8nRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { baseUrl, apiKey } = n8nBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      ...init,
      signal: AbortSignal.timeout(12_000),
      headers: {
        "X-N8N-API-KEY": apiKey,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "erro de rede desconhecido";
    throw new Error(`Não foi possível conectar à API do n8n: ${detail}`, { cause: error });
  }
  if (!response.ok) {
    const message = (await response.text()).slice(0, 300);
    throw new Error(`A API do n8n respondeu HTTP ${response.status}: ${message}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function parseN8nWorkflow(input: unknown): N8nWorkflowDocument {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("O arquivo não contém um workflow n8n válido.");
  }
  const candidate = input as Record<string, unknown>;
  const workflow = (candidate["workflow"] ?? candidate) as Record<string, unknown>;
  if (
    typeof workflow["name"] !== "string" ||
    !Array.isArray(workflow["nodes"]) ||
    !workflow["connections"] ||
    typeof workflow["connections"] !== "object" ||
    Array.isArray(workflow["connections"])
  ) {
    throw new Error("O JSON precisa conter name, nodes e connections de um workflow n8n.");
  }
  if (workflow["nodes"].length < 1 || workflow["nodes"].length > 100) {
    throw new Error("O workflow precisa ter entre 1 e 100 nós.");
  }
  if (JSON.stringify(workflow).length > 1_000_000) {
    throw new Error("O arquivo do workflow excede o limite de 1 MB.");
  }
  const nodeNames = new Set<string>();
  for (const [index, rawNode] of workflow["nodes"].entries()) {
    if (!rawNode || typeof rawNode !== "object" || Array.isArray(rawNode)) {
      throw new Error(`O nó ${index + 1} não tem o formato esperado pelo n8n.`);
    }
    const node = rawNode as Record<string, unknown>;
    const position = node["position"];
    const parameters = node["parameters"];
    if (
      typeof node["name"] !== "string" ||
      !node["name"].trim() ||
      nodeNames.has(node["name"]) ||
      typeof node["type"] !== "string" ||
      typeof node["typeVersion"] !== "number" ||
      !Number.isFinite(node["typeVersion"]) ||
      !Array.isArray(position) ||
      position.length !== 2 ||
      position.some(
        (coordinate) => typeof coordinate !== "number" || !Number.isFinite(coordinate),
      ) ||
      !parameters ||
      typeof parameters !== "object" ||
      Array.isArray(parameters)
    ) {
      throw new Error(`O nó ${index + 1} não tem o formato esperado pelo n8n.`);
    }
    nodeNames.add(node["name"]);
  }
  return workflow as unknown as N8nWorkflowDocument;
}

export function inspectN8nWorkflow(input: unknown) {
  const workflow = parseN8nWorkflow(input);
  const webhookNodes = workflow.nodes.filter((node) => node.type === "n8n-nodes-base.webhook");
  const actionNodes = workflow.nodes.filter((node) =>
    Object.prototype.hasOwnProperty.call(TIGERBOT_ACTION_NODES, node.type),
  );
  const unsupported = workflow.nodes
    .filter(
      (node) =>
        (!SAFE_NODE_TYPES.has(node.type) &&
          !Object.prototype.hasOwnProperty.call(TIGERBOT_ACTION_NODES, node.type)) ||
        node.credentials,
    )
    .map((node) => node.name);
  if (webhookNodes.length !== 1) {
    return {
      workflow,
      runnable: false,
      reason: "O fluxo precisa ter exatamente um nó Webhook para receber eventos do TigerBot.",
    };
  }
  if (unsupported.length) {
    return {
      workflow,
      runnable: false,
      reason: `Nós não permitidos em uma instância compartilhada: ${unsupported.join(", ")}.`,
    };
  }
  if (!actionNodes.length) {
    return {
      workflow,
      runnable: false,
      reason: "Adicione uma etapa Texto, Foto ou Localização conectada ao Start.",
    };
  }
  const incompleteActions = actionNodes.filter((node) => {
    const hasValue = (value: unknown) =>
      (typeof value === "string" && value.trim().length > 0) ||
      (typeof value === "number" && Number.isFinite(value));
    const triggerMode = node.parameters["triggerMode"];
    const invalidTriggerMode =
      triggerMode !== undefined &&
      (typeof triggerMode !== "string" || !N8N_TRIGGER_MODES.has(triggerMode));
    if (node.type === "tigerbot.sendMessage")
      return !hasValue(node.parameters["text"]) || invalidTriggerMode;
    if (node.type === "tigerbot.sendPhoto") return !hasValue(node.parameters["photo"]);
    if (node.type === "tigerbot.sendLocation")
      return !hasValue(node.parameters["latitude"]) || !hasValue(node.parameters["longitude"]);
    if (node.type === "tigerbot.sendOffer") {
      const offerTemplate = node.parameters["offerTemplate"];
      return (
        (offerTemplate !== undefined &&
          (typeof offerTemplate !== "string" || !OFFER_TEMPLATES.has(offerTemplate))) ||
        invalidTriggerMode
      );
    }
    return false;
  });
  if (incompleteActions.length) {
    return {
      workflow,
      runnable: false,
      reason: `Preencha os campos obrigatórios: ${incompleteActions.map((node) => node.name).join(", ")}.`,
    };
  }
  const reachable = new Set([webhookNodes[0]!.name]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [source, outputs] of Object.entries(workflow.connections)) {
      if (
        !reachable.has(source) ||
        !outputs ||
        typeof outputs !== "object" ||
        Array.isArray(outputs)
      )
        continue;
      for (const output of Object.values(outputs)) {
        if (!Array.isArray(output)) continue;
        for (const branch of output) {
          if (!Array.isArray(branch)) continue;
          for (const connection of branch) {
            if (
              connection &&
              typeof connection === "object" &&
              !Array.isArray(connection) &&
              "node" in connection &&
              typeof connection.node === "string" &&
              !reachable.has(connection.node)
            ) {
              reachable.add(connection.node);
              changed = true;
            }
          }
        }
      }
    }
  }
  const unreachableActions = actionNodes.filter((node) => !reachable.has(node.name));
  if (unreachableActions.length) {
    return {
      workflow,
      runnable: false,
      reason: `Conecte ao Start as etapas: ${unreachableActions.map((node) => node.name).join(", ")}.`,
    };
  }
  return { workflow, runnable: true, reason: null };
}

function safeWorkflowPayload(
  workflow: N8nWorkflowDocument,
  webhookPath: string,
  action: { flowId: string; token: string; tigerBotBaseUrl: string },
) {
  const nodes = workflow.nodes.map((node) => {
    const actionSpec = Object.entries(TIGERBOT_ACTION_NODES).find(
      ([nodeType]) => nodeType === node.type,
    )?.[1];
    if (actionSpec) {
      const chatId =
        typeof node.parameters["chatId"] === "string" &&
        node.parameters["chatId"] !== "={{$json.chat_id}}"
          ? node.parameters["chatId"]
          : "={{$json.body.chat_id}}";
      const actionParameters: Array<{ name: string; value: string }> = actionSpec.fields.map(
        (field) => {
          const value = node.parameters[field];
          const normalizedValue =
            field === "latitude" && value === "={{$json.latitude}}"
              ? "={{$json.body.update.message.location.latitude}}"
              : field === "longitude" && value === "={{$json.longitude}}"
                ? "={{$json.body.update.message.location.longitude}}"
                : value;
          return {
            name: field,
            value:
              field === "bold" && normalizedValue === undefined
                ? "false"
                : typeof normalizedValue === "boolean"
                  ? String(normalizedValue)
                  : typeof normalizedValue === "string" || typeof normalizedValue === "number"
                    ? String(normalizedValue)
                    : "",
          };
        },
      );
      if (node.type === "tigerbot.sendMessage" || node.type === "tigerbot.sendOffer") {
        actionParameters.push(
          { name: "tgUserId", value: "={{$json.body.tg_user_id}}" },
          { name: "update", value: "={{$json.body.update}}" },
        );
      }
      return {
        id: node.id,
        name: node.name,
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.2,
        position: node.position,
        parameters: {
          method: "POST",
          url: `${action.tigerBotBaseUrl}/api/public/n8n/actions`,
          sendHeaders: true,
          headerParameters: {
            parameters: [{ name: "Authorization", value: `Bearer ${action.token}` }],
          },
          sendBody: true,
          specifyBody: "keypair",
          bodyParameters: {
            parameters: [
              { name: "flowId", value: action.flowId },
              { name: "action", value: actionSpec.action },
              { name: "botId", value: "={{$json.body.botId}}" },
              { name: "chatId", value: chatId },
              ...actionParameters,
            ],
          },
          options: {},
        },
      };
    }
    return {
      ...node,
      ...(node.type === "n8n-nodes-base.webhook"
        ? {
            parameters: {
              ...node.parameters,
              httpMethod: "POST",
              path: webhookPath,
              responseMode: "onReceived",
              authentication: "none",
            },
          }
        : {}),
    };
  });
  const {
    id: _id,
    active: _active,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...rest
  } = workflow as N8nWorkflowDocument & Record<string, unknown>;
  return { ...rest, nodes };
}

export async function testN8nConnection() {
  await n8nRequest<{ data?: Array<{ id?: string }> }>("/workflows?limit=1");
  return { connected: true };
}

export async function getN8nWorkflow(workflowId: string) {
  return n8nRequest<N8nWorkflowDocument>(`/workflows/${encodeURIComponent(workflowId)}`);
}

export async function createN8nWorkflow(
  workflow: N8nWorkflowDocument,
  webhookPath: string,
  action: { flowId: string; token: string; tigerBotBaseUrl: string },
) {
  const payload = safeWorkflowPayload(workflow, webhookPath, action);
  return n8nRequest<{ id: string; name: string }>("/workflows", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateN8nWorkflow(
  workflowId: string,
  workflow: N8nWorkflowDocument,
  webhookPath: string,
  action: { flowId: string; token: string; tigerBotBaseUrl: string },
) {
  const payload = safeWorkflowPayload(workflow, webhookPath, action);
  return n8nRequest<{ id: string; name: string }>(`/workflows/${encodeURIComponent(workflowId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function setN8nWorkflowActive(workflowId: string, active: boolean) {
  const action = active ? "activate" : "deactivate";
  return n8nRequest<{ id: string }>(`/workflows/${encodeURIComponent(workflowId)}/${action}`, {
    method: "POST",
  });
}

export async function deleteN8nWorkflow(workflowId: string) {
  const path = `/workflows/${encodeURIComponent(workflowId)}`;
  try {
    return await n8nRequest<void>(path, { method: "DELETE" });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !error.message.includes("HTTP 409") ||
      !/cannot delete a published workflow/i.test(error.message)
    ) {
      throw error;
    }
    await setN8nWorkflowActive(workflowId, false);
    return n8nRequest<void>(path, { method: "DELETE" });
  }
}

export function n8nWebhookUrl(webhookPath: string) {
  const { baseUrl } = n8nBaseUrl();
  return `${baseUrl}/webhook/${encodeURIComponent(webhookPath)}`;
}

export async function triggerN8nWorkflow(webhookPath: string, event: unknown) {
  const url = n8nWebhookUrl(webhookPath);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    throw new Error(`O webhook n8n respondeu HTTP ${response.status}.`);
  }
}
