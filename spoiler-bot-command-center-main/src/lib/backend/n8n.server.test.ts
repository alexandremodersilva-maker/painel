import { afterEach, describe, expect, it, vi } from "vitest";
import { createN8nWorkflow, inspectN8nWorkflow, type N8nWorkflowDocument } from "./n8n.server";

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
      parameters: { chatId: "={{$json.chat_id}}", text: "Oi" },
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
  });
});
