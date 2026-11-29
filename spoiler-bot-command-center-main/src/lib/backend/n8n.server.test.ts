import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createN8nWorkflow,
  deleteN8nWorkflow,
  inspectN8nWorkflow,
  type N8nWorkflowDocument,
} from "./n8n.server";

const workflow: N8nWorkflowDocument = {
  name: "Recovery flow",
  nodes: [
    {
      id: "webhook",
      name: "Webhook",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      parameters: { httpMethod: "GET", path: "untrusted-path" },
    },
    {
      id: "send",
      name: "Send message",
      type: "tigerbot.sendMessage",
      typeVersion: 1,
      position: [200, 0],
      parameters: { text: "Oi", bold: true },
    },
  ],
  connections: {
    Webhook: {
      main: [[{ node: "Send message", type: "main", index: 0 }]],
    },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("n8n workflow validation and sync", () => {
  it("only accepts workflows with one webhook and allowed nodes without credentials", () => {
    expect(inspectN8nWorkflow(workflow)).toMatchObject({ runnable: true, reason: null });
    expect(() =>
      inspectN8nWorkflow({
        ...workflow,
        nodes: workflow.nodes.map((node) =>
          node.name === "Webhook" ? { ...node, parameters: [] } : node,
        ),
      }),
    ).toThrow("formato esperado");
    expect(
      inspectN8nWorkflow({
        ...workflow,
        nodes: [
          ...workflow.nodes,
          {
            id: "code",
            name: "Code",
            type: "n8n-nodes-base.code",
            typeVersion: 2,
            position: [400, 0],
            parameters: {},
          },
        ],
      }),
    ).toMatchObject({ runnable: false });
    expect(
      inspectN8nWorkflow({
        ...workflow,
        nodes: workflow.nodes.filter((node) => node.type === "n8n-nodes-base.webhook"),
        connections: {},
      }),
    ).toMatchObject({
      runnable: false,
      reason: "Adicione uma etapa Texto, Foto ou Localização conectada ao Start.",
    });
    expect(
      inspectN8nWorkflow({
        ...workflow,
        nodes: workflow.nodes.map((node) =>
          node.type === "tigerbot.sendMessage" ? { ...node, parameters: { text: " " } } : node,
        ),
      }),
    ).toMatchObject({
      runnable: false,
      reason: "Preencha os campos obrigatórios: Send message.",
    });
    expect(
      inspectN8nWorkflow({
        ...workflow,
        nodes: workflow.nodes.map((node) =>
          node.name === "Webhook" ? { ...node, credentials: { httpBasicAuth: {} } } : node,
        ),
      }),
    ).toMatchObject({ runnable: false });
  });

  it("pins the webhook and compiles TigerBot message actions before sending to n8n", async () => {
    vi.stubEnv("N8N_API_URL", "https://n8n.example");
    vi.stubEnv("N8N_API_KEY", "test-api-key");
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ id: "remote-id", name: "Recovery flow" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await createN8nWorkflow(workflow, "tigerbot-random-path", {
      flowId: "flow-id",
      token: "action-token",
      tigerBotBaseUrl: "https://tigerbot.example",
    });

    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      nodes: Array<{ name: string; type: string; parameters: Record<string, unknown> }>;
    };
    const webhook = requestBody.nodes.find((node) => node.name === "Webhook");
    const action = requestBody.nodes.find((node) => node.name === "Send message");
    expect(webhook?.parameters).toMatchObject({
      path: "tigerbot-random-path",
      httpMethod: "POST",
      authentication: "none",
    });
    expect(action?.type).toBe("n8n-nodes-base.httpRequest");
    expect(action?.parameters["url"]).toBe("https://tigerbot.example/api/public/n8n/actions");
    const bodyParameters = action?.parameters["bodyParameters"] as {
      parameters: Array<{ name: string; value: string }>;
    };
    expect(bodyParameters.parameters).toContainEqual({ name: "flowId", value: "flow-id" });
    expect(bodyParameters.parameters).toContainEqual({
      name: "chatId",
      value: "={{$json.body.chat_id}}",
    });
    expect(bodyParameters.parameters).toContainEqual({
      name: "botId",
      value: "={{$json.body.botId}}",
    });
    expect(bodyParameters.parameters).toContainEqual({ name: "bold", value: "true" });

    const legacyWorkflow: N8nWorkflowDocument = {
      ...workflow,
      nodes: workflow.nodes.map((node) =>
        node.type === "tigerbot.sendMessage"
          ? {
              ...node,
              parameters: { ...node.parameters, chatId: "={{$json.chat_id}}" },
            }
          : node,
      ),
    };
    await createN8nWorkflow(legacyWorkflow, "tigerbot-legacy-path", {
      flowId: "flow-id",
      token: "action-token",
      tigerBotBaseUrl: "https://tigerbot.example",
    });
    const legacyRequestBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      nodes: Array<{ name: string; parameters: Record<string, unknown> }>;
    };
    const legacyAction = legacyRequestBody.nodes.find((node) => node.name === "Send message");
    const legacyBodyParameters = legacyAction?.parameters["bodyParameters"] as {
      parameters: Array<{ name: string; value: string }>;
    };
    expect(legacyBodyParameters.parameters).toContainEqual({
      name: "chatId",
      value: "={{$json.body.chat_id}}",
    });
  });

  it("compiles Telegram photo and location nodes into restricted TigerBot actions", async () => {
    vi.stubEnv("N8N_API_URL", "https://n8n.example");
    vi.stubEnv("N8N_API_KEY", "test-api-key");
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ id: "remote-id", name: "Telegram actions" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const workflowWithTelegramActions: N8nWorkflowDocument = {
      ...workflow,
      nodes: [
        ...workflow.nodes,
        {
          name: "Send photo",
          type: "tigerbot.sendPhoto",
          typeVersion: 1,
          position: [400, 0],
          parameters: {
            photo: "={{$json.photo_url}}",
            caption: "Veja isso",
          },
        },
        {
          name: "Send location",
          type: "tigerbot.sendLocation",
          typeVersion: 1,
          position: [600, 0],
          parameters: {
            chatId: "={{$json.chat_id}}",
            latitude: "-23.55",
            longitude: "-46.63",
          },
        },
      ],
      connections: {
        ...workflow.connections,
        "Send message": { main: [[{ node: "Send photo", type: "main", index: 0 }]] },
        "Send photo": { main: [[{ node: "Send location", type: "main", index: 0 }]] },
      },
    };
    expect(inspectN8nWorkflow(workflowWithTelegramActions)).toMatchObject({
      runnable: true,
      reason: null,
    });

    await createN8nWorkflow(workflowWithTelegramActions, "tigerbot-test-path", {
      flowId: "flow-id",
      token: "action-token",
      tigerBotBaseUrl: "https://tigerbot.example",
    });

    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      nodes: Array<{ name: string; type: string; parameters: Record<string, unknown> }>;
    };
    const photoAction = requestBody.nodes.find((node) => node.name === "Send photo");
    const locationAction = requestBody.nodes.find((node) => node.name === "Send location");
    expect(photoAction?.type).toBe("n8n-nodes-base.httpRequest");
    expect(locationAction?.type).toBe("n8n-nodes-base.httpRequest");
    expect(
      (photoAction?.parameters["bodyParameters"] as { parameters: Array<unknown> }).parameters,
    ).toContainEqual({ name: "action", value: "sendPhoto" });
    expect(
      (photoAction?.parameters["bodyParameters"] as { parameters: Array<unknown> }).parameters,
    ).toContainEqual({ name: "bold", value: "false" });
    expect(
      (locationAction?.parameters["bodyParameters"] as { parameters: Array<unknown> }).parameters,
    ).toContainEqual({ name: "action", value: "sendLocation" });
    expect(
      (locationAction?.parameters["bodyParameters"] as { parameters: Array<unknown> }).parameters,
    ).toContainEqual({ name: "latitude", value: "-23.55" });
  });

  it("unpublishes an n8n workflow before retrying deletion after HTTP 409", async () => {
    vi.stubEnv("N8N_API_URL", "https://n8n.example");
    vi.stubEnv("N8N_API_KEY", "test-api-key");
    const responses = [
      new Response(
        JSON.stringify({
          message: "Cannot delete a published workflow. Unpublish it before deleting.",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
      new Response(JSON.stringify({ id: "remote-id" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      new Response(null, { status: 204 }),
    ];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        responses.shift() ?? new Response(null, { status: 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await deleteN8nWorkflow("remote-id");

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      "/api/v1/workflows/remote-id",
      "/api/v1/workflows/remote-id/deactivate",
      "/api/v1/workflows/remote-id",
    ]);
    expect(fetchMock.mock.calls.map((call) => call[1]?.method)).toEqual([
      "DELETE",
      "POST",
      "DELETE",
    ]);
  });
});
