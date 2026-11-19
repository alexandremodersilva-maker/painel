import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { b8tDocumentSchema, validateRunnableB8tFlow } from "@/lib/b8t/functions";
import { botSettingsPatchSchema } from "@/lib/b8t/ai.functions";

describe("Fluxo B8T document validation", () => {
  it("accepts a valid 1.0 flow", () => {
    const flow = b8tDocumentSchema.parse({
      format: "b8t",
      version: "1.0",
      name: "Vendas Pix",
      nodes: [
        { id: "start", type: "start", position: { x: 0, y: 0 }, data: {} },
        {
          id: "message",
          type: "message",
          position: { x: 0, y: 100 },
          data: { text: "Escolha um plano" },
        },
      ],
      edges: [{ id: "edge-1", source: "start", target: "message" }],
      metadata: {},
    });

    expect(flow.name).toBe("Vendas Pix");
    expect(flow.nodes).toHaveLength(2);
  });

  it("accepts an ordered product catalog block", () => {
    const flow = b8tDocumentSchema.parse({
      format: "b8t",
      version: "1.0",
      name: "Catálogo",
      nodes: [
        { id: "start", type: "start", position: { x: 0, y: 0 }, data: {} },
        {
          id: "products",
          type: "products",
          position: { x: 0, y: 100 },
          data: { planIds: ["second-product", "first-product"] },
        },
      ],
      edges: [{ id: "catalog-edge", source: "start", target: "products" }],
    });

    expect(flow.nodes[1]?.type).toBe("products");
    expect(flow.nodes[1]?.data["planIds"]).toEqual(["second-product", "first-product"]);
  });

  it("rejects unsupported format and malformed positions", () => {
    expect(() =>
      b8tDocumentSchema.parse({
        format: "other",
        version: "1.0",
        name: "Inválido",
        nodes: [{ id: "n", type: "start", position: { x: "left", y: 0 }, data: {} }],
        edges: [],
        metadata: {},
      }),
    ).toThrow();
  });

  it("rejects unsupported block types", () => {
    expect(() =>
      b8tDocumentSchema.parse({
        format: "b8t",
        version: "1.0",
        name: "Inválido",
        nodes: [
          { id: "n", type: "javascript", position: { x: 0, y: 0 }, data: { code: "alert(1)" } },
        ],
        edges: [],
        metadata: {},
      }),
    ).toThrow();
  });

  it("rejects duplicate node IDs and connections to missing nodes", () => {
    const flow = {
      format: "b8t",
      version: "1.0",
      name: "Fluxo inválido",
      nodes: [
        { id: "start", type: "start", position: { x: 0, y: 0 }, data: {} },
        { id: "start", type: "message", position: { x: 0, y: 100 }, data: {} },
      ],
      edges: [{ id: "edge-1", source: "start", target: "missing" }],
      metadata: {},
    };

    expect(() => b8tDocumentSchema.parse(flow)).toThrow(/ID de bloco duplicado/);
    expect(() =>
      b8tDocumentSchema.parse({
        ...flow,
        nodes: [{ id: "start", type: "start", position: { x: 0, y: 0 }, data: {} }],
        edges: [{ id: "edge-1", source: "start", target: "missing" }],
      }),
    ).toThrow(/blocos existentes/);
  });

  it("accepts the HOT PREMIUM funnel with every button and checkout path connected", () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), "../HOT PREMIUM — FUNIL VIP.b8t"), "utf8"),
    );
    const flow = b8tDocumentSchema.parse(raw);
    const nodeById = new Map(flow.nodes.map((node) => [node.id, node]));
    const expectedPrices = { checkout_basic: 990, checkout_premium: 1990, checkout_vip: 3990 };

    for (const node of flow.nodes.filter((item) => item.type === "buttons")) {
      const labels = String(node.data["buttons"] ?? "")
        .split("\n")
        .filter(Boolean);
      const connectedLabels = flow.edges
        .filter((edge) => edge.source === node.id)
        .map((edge) => edge.label);
      expect(connectedLabels).toEqual(expect.arrayContaining(labels));
    }

    for (const node of flow.nodes.filter(
      (item) => item.type === "action" && item.data["action"] === "create_plan_checkout",
    )) {
      const branches = flow.edges
        .filter((edge) => edge.source === node.id)
        .map((edge) => edge.label);
      expect(branches).toEqual(expect.arrayContaining(["success", "error"]));
      expect(node.data["expectedPriceCents"]).toBe(
        expectedPrices[node.id as keyof typeof expectedPrices],
      );
    }

    const start = flow.nodes.find((node) => node.type === "start");
    const reachable = new Set<string>();
    const visit = (id: string) => {
      if (reachable.has(id)) return;
      reachable.add(id);
      for (const edge of flow.edges.filter((item) => item.source === id)) visit(edge.target);
    };
    if (start) visit(start.id);
    expect(reachable.size).toBe(nodeById.size);
    expect(validateRunnableB8tFlow(flow)).toEqual([]);
  });
});

describe("AI bot settings allowlist", () => {
  it("accepts a safe content and presentation proposal", () => {
    expect(
      botSettingsPatchSchema.parse({
        welcome_text: "Bem-vindo!",
        offer_template: "catalog_grid",
        follow_up_enabled: true,
        follow_up_1_delay_minutes: 90,
      }),
    ).toEqual({
      welcome_text: "Bem-vindo!",
      offer_template: "catalog_grid",
      follow_up_enabled: true,
      follow_up_1_delay_minutes: 90,
    });
  });

  it("rejects empty proposals, credentials, and invalid follow-up delays", () => {
    expect(() => botSettingsPatchSchema.parse({})).toThrow();
    expect(() => botSettingsPatchSchema.parse({ webhook_url: "https://example.com" })).toThrow();
    expect(() => botSettingsPatchSchema.parse({ token: "secret" })).toThrow();
    expect(() => botSettingsPatchSchema.parse({ follow_up_1_delay_minutes: 0 })).toThrow();
  });
});

describe("B8T runnable flow validation", () => {
  it("rejects unconnected button options and unreachable blocks", () => {
    const flow = b8tDocumentSchema.parse({
      format: "b8t",
      version: "1.0",
      name: "Menu incompleto",
      nodes: [
        { id: "start", type: "start", position: { x: 0, y: 0 }, data: {} },
        {
          id: "menu",
          type: "buttons",
          position: { x: 0, y: 100 },
          data: { title: "Menu", buttons: "Comprar\nSuporte" },
        },
        { id: "buy", type: "message", position: { x: 0, y: 200 }, data: {} },
        { id: "support", type: "message", position: { x: 200, y: 200 }, data: {} },
      ],
      edges: [
        { id: "start-menu", source: "start", target: "menu" },
        { id: "menu-buy", source: "menu", target: "buy", label: "Comprar" },
      ],
    });

    expect(validateRunnableB8tFlow(flow)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Falta ligar a opção "Suporte"'),
        expect.stringContaining("sem caminho desde o Início"),
      ]),
    );
  });
});
