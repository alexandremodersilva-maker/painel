import { describe, expect, it } from "vitest";
import { b8tDocumentSchema } from "@/lib/b8t/functions";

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
});
