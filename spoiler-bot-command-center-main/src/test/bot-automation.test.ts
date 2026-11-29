import { describe, expect, it } from "vitest";
import { resolveBotAutomationRoute } from "@/lib/bot-automation";

describe("resolveBotAutomationRoute", () => {
  it("keeps the existing bot flow when no custom automation is active", () => {
    expect(resolveBotAutomationRoute(null)).toEqual({
      mode: "legacy",
      flowType: null,
      templateKey: null,
      offerTemplate: null,
    });
  });

  it("routes an active n8n workflow instead of the default responder", () => {
    expect(
      resolveBotAutomationRoute({
        flow_type: "n8n",
        template_key: null,
        flow_config: {},
      }),
    ).toEqual({
      mode: "custom",
      flowType: "n8n",
      templateKey: null,
      offerTemplate: null,
    });
  });

  it("routes editable base replies instead of the default responder", () => {
    expect(
      resolveBotAutomationRoute({
        flow_type: "base",
        template_key: "welcome",
        flow_config: { message: "Olá!" },
      }),
    ).toMatchObject({
      mode: "custom",
      flowType: "base",
      templateKey: "welcome",
    });
  });

  it("uses the chosen sales layout while retaining the base checkout flow", () => {
    expect(
      resolveBotAutomationRoute({
        flow_type: "base",
        template_key: "sales",
        flow_config: { offer_template: "compact" },
      }),
    ).toMatchObject({
      mode: "legacy",
      flowType: "base",
      templateKey: "sales",
      offerTemplate: "compact",
    });
  });

  it("rejects a sales flow with an invalid offer layout", () => {
    expect(() =>
      resolveBotAutomationRoute({
        flow_type: "base",
        template_key: "sales",
        flow_config: { offer_template: "unknown" },
      }),
    ).toThrow("Escolha um modelo de venda válido");
  });
});
