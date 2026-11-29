import { describe, expect, it } from "vitest";
import { inspectN8nWorkflow } from "@/lib/backend/n8n.server";
import {
  N8N_SALES_TEMPLATES,
  createN8nWorkflowTemplate,
  shouldRunN8nStep,
} from "@/lib/n8n-workflow-templates";

describe("TigerBot n8n sales templates", () => {
  it("creates runnable workflows connected to the bot catalog and checkout", () => {
    for (const template of N8N_SALES_TEMPLATES) {
      const workflow = createN8nWorkflowTemplate(template.title, template.id);
      expect(inspectN8nWorkflow(workflow)).toMatchObject({ runnable: true, reason: null });
      expect(workflow.connections["Start"]).toBeDefined();
      expect(
        workflow.nodes.find((node) => node.type === "tigerbot.sendOffer")?.parameters,
      ).toMatchObject({
        offerTemplate: template.offerTemplate,
        triggerMode: template.triggerMode,
      });
    }
  });

  it("runs offer steps only for the selected lead trigger", () => {
    expect(shouldRunN8nStep("start", { message: { text: "/start ref" } })).toBe(true);
    expect(shouldRunN8nStep("start", { message: { text: "Quais são os planos?" } })).toBe(false);
    expect(shouldRunN8nStep("hot_lead", { message: { text: "Qual o preço?" } })).toBe(true);
    expect(shouldRunN8nStep("hot_lead", { message: { text: "/start" } })).toBe(false);
    expect(shouldRunN8nStep("start_or_hot_lead", { message: { text: "Quero comprar" } })).toBe(
      true,
    );
    expect(shouldRunN8nStep("always", {})).toBe(true);
  });
});
