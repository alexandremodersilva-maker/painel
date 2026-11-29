import { createServerFn } from "@tanstack/react-start";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { OFFER_TEMPLATES, type OfferTemplate } from "./bot-offer";

const flowIdSchema = z.object({ flowId: z.string().uuid() });
const botFlowTemplateSchema = z.enum(["welcome", "keyword_reply", "sales"]);
const offerTemplateSchema = z.enum(
  OFFER_TEMPLATES.map((template) => template.id) as [OfferTemplate, ...OfferTemplate[]],
);
const baseFlowInputSchema = z
  .object({
    botId: z.string().uuid(),
    templateKey: botFlowTemplateSchema,
    name: z.string().trim().min(1).max(100),
    message: z.string().trim().max(4096).optional(),
    keyword: z.string().trim().max(80).optional(),
    offerTemplate: offerTemplateSchema.optional(),
  })
  .superRefine((data, context) => {
    if (data.templateKey === "sales" && !data.offerTemplate) {
      context.addIssue({
        code: "custom",
        path: ["offerTemplate"],
        message: "Escolha um modelo de venda para este fluxo.",
      });
    }
    if (data.templateKey !== "sales" && !data.message?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["message"],
        message: "Informe a mensagem automática.",
      });
    }
    if (data.templateKey === "keyword_reply" && !data.keyword?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["keyword"],
        message: "Informe a palavra-chave para este fluxo.",
      });
    }
  });

export const getN8nDashboardUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const rawUrl = process.env["N8N_API_URL"]?.trim();
    if (!rawUrl) throw new Error("Configure N8N_API_URL no servidor TigerBot.");
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch (error) {
      throw new Error("N8N_API_URL precisa ser uma URL válida.", { cause: error });
    }
    return { url: url.origin };
  });

export const createBaseBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => baseFlowInputSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { data: bot, error: botError } = await context.supabase
      .from("bots")
      .select("id")
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível verificar o bot: ${botError.message}`);
    if (!bot) throw new Error("Bot não encontrado nesta conta.");

    let flowConfig: Json;
    if (data.templateKey === "sales") {
      if (!data.offerTemplate) throw new Error("Escolha um modelo de venda para este fluxo.");
      flowConfig = { offer_template: data.offerTemplate };
    } else {
      const message = data.message?.trim();
      if (!message) throw new Error("Informe a mensagem automática.");
      flowConfig = {
        message,
        ...(data.templateKey === "keyword_reply" ? { keyword: data.keyword?.trim() } : {}),
      };
    }

    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .insert({
        owner_id: context.userId,
        bot_id: data.botId,
        flow_type: "base",
        template_key: data.templateKey,
        name: data.name,
        flow_config: flowConfig,
      })
      .select("id")
      .single();
    if (error) throw new Error(`Não foi possível criar o fluxo: ${error.message}`);
    return flow;
  });

export const createN8nBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ botId: z.string().uuid(), name: z.string().trim().min(1).max(100) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { data: bot, error: botError } = await context.supabase
      .from("bots")
      .select("id")
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível verificar o bot: ${botError.message}`);
    if (!bot) throw new Error("Bot não encontrado nesta conta.");

    const webhook = "Start";
    const workflow = {
      name: data.name,
      nodes: [
        {
          id: "tigerbot-webhook",
          name: webhook,
          type: "n8n-nodes-base.webhook",
          typeVersion: 2,
          position: [180, 160],
          parameters: {},
        },
      ],
      connections: {},
      settings: {},
    };
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .insert({
        owner_id: context.userId,
        bot_id: data.botId,
        flow_type: "n8n",
        template_key: null,
        name: data.name,
        flow_config: {},
        workflow_json: workflow,
      })
      .select("id")
      .single();
    if (error) throw new Error(`Não foi possível criar o fluxo: ${error.message}`);
    return flow;
  });

export const saveBaseBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        flowId: z.string().uuid(),
        name: z.string().trim().min(1).max(100),
        message: z.string().trim().max(4096).optional(),
        keyword: z.string().trim().max(80).optional(),
        offerTemplate: offerTemplateSchema.optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { data: flow, error: lookupError } = await context.supabase
      .from("bot_automation_flows")
      .select("id, flow_type, template_key")
      .eq("id", data.flowId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (lookupError) throw new Error(`Não foi possível verificar o fluxo: ${lookupError.message}`);
    if (!flow || flow.flow_type !== "base")
      throw new Error("Fluxo base não encontrado nesta conta.");
    if (flow.template_key === "sales" && !data.offerTemplate)
      throw new Error("Escolha um modelo de venda para este fluxo.");
    if (flow.template_key !== "sales" && !data.message?.trim())
      throw new Error("Informe a mensagem automática.");
    if (flow.template_key === "keyword_reply" && !data.keyword?.trim())
      throw new Error("Informe a palavra-chave para este fluxo.");

    let flowConfig: Json;
    if (flow.template_key === "sales") {
      if (!data.offerTemplate) throw new Error("Escolha um modelo de venda para este fluxo.");
      flowConfig = { offer_template: data.offerTemplate };
    } else {
      const message = data.message?.trim();
      if (!message) throw new Error("Informe a mensagem automática.");
      flowConfig = {
        message,
        ...(flow.template_key === "keyword_reply" ? { keyword: data.keyword?.trim() } : {}),
      };
    }

    const { error } = await context.supabase
      .from("bot_automation_flows")
      .update({
        name: data.name,
        updated_at: new Date().toISOString(),
        flow_config: flowConfig,
      })
      .eq("id", data.flowId);
    if (error) throw new Error(`Não foi possível salvar o fluxo: ${error.message}`);
    return { saved: true };
  });

export const syncN8nBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    flowIdSchema
      .extend({ name: z.string().trim().min(1).max(100), workflow: z.unknown() })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .select("id, flow_type, workflow_json, n8n_workflow_id, n8n_webhook_path, active")
      .eq("id", data.flowId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!flow || flow.flow_type !== "n8n") throw new Error("Fluxo n8n não encontrado nesta conta.");

    const {
      inspectN8nWorkflow,
      createN8nWorkflow,
      updateN8nWorkflow,
      setN8nWorkflowActive,
      hashN8nActionToken,
    } = await import("@/lib/backend/n8n.server");
    const inspection = inspectN8nWorkflow(data.workflow);
    const workflowJson = JSON.parse(JSON.stringify(inspection.workflow)) as Json;
    if (!inspection.runnable) {
      if (flow.active && flow.n8n_workflow_id)
        await setN8nWorkflowActive(flow.n8n_workflow_id, false);
      const { error: saveError } = await context.supabase
        .from("bot_automation_flows")
        .update({
          name: data.name,
          updated_at: new Date().toISOString(),
          workflow_json: workflowJson,
          active: false,
          flow_sync_error: inspection.reason,
        })
        .eq("id", data.flowId);
      if (saveError)
        throw new Error(`Não foi possível salvar o fluxo importado: ${saveError.message}`);
      return { synced: false, active: false, reason: inspection.reason };
    }

    const webhookPath = flow.n8n_webhook_path ?? `tigerbot-${randomBytes(24).toString("hex")}`;
    if (flow.active && flow.n8n_workflow_id) {
      await setN8nWorkflowActive(flow.n8n_workflow_id, false);
      const { error: deactivateError } = await context.supabase
        .from("bot_automation_flows")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("id", data.flowId);
      if (deactivateError)
        throw new Error(
          `O fluxo foi desativado no n8n, mas o TigerBot não conseguiu atualizar o status: ${deactivateError.message}`,
        );
    }

    const actionToken = randomBytes(32).toString("base64url");
    const { resolveBase } = await import("@/lib/backend/payments.server");
    const tigerBotBaseUrl = await resolveBase();
    const savedWorkflow = { ...inspection.workflow, name: String(inspection.workflow.name).trim() };
    const action = { flowId: data.flowId, token: actionToken, tigerBotBaseUrl };
    const remoteWorkflow = flow.n8n_workflow_id
      ? await updateN8nWorkflow(flow.n8n_workflow_id, savedWorkflow, webhookPath, action)
      : await createN8nWorkflow(savedWorkflow, webhookPath, action);

    const { error: saveError } = await context.supabase
      .from("bot_automation_flows")
      .update({
        name: data.name,
        updated_at: new Date().toISOString(),
        workflow_json: workflowJson,
        n8n_workflow_id: remoteWorkflow.id,
        n8n_webhook_path: webhookPath,
        n8n_action_token_hash: hashN8nActionToken(actionToken),
        active: false,
        flow_sync_error: null,
      })
      .eq("id", data.flowId);
    if (saveError)
      throw new Error(
        `O fluxo foi enviado ao n8n, mas não foi possível salvar o vínculo no TigerBot: ${saveError.message}`,
      );
    return { synced: true, active: false, reason: null };
  });

export const setBotAutomationFlowActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => flowIdSchema.extend({ active: z.boolean() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .select("id, bot_id, flow_type, workflow_json, n8n_workflow_id, active")
      .eq("id", data.flowId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!flow) throw new Error("Fluxo não encontrado nesta conta.");

    const n8nServer = await import("@/lib/backend/n8n.server");
    if (flow.flow_type === "n8n") {
      if (!flow.n8n_workflow_id)
        throw new Error("Sincronize um fluxo n8n válido antes de ativá-lo.");
      if (data.active) {
        const inspection = n8nServer.inspectN8nWorkflow(flow.workflow_json);
        if (!inspection.runnable)
          throw new Error(inspection.reason ?? "O workflow não pode ser executado.");
      }
    }

    let previousFlows: Array<{
      id: string;
      flow_type: string;
      n8n_workflow_id: string | null;
    }> = [];
    const deactivatedPreviousN8n: typeof previousFlows = [];

    async function restorePreviousFlows() {
      const failures: string[] = [];
      const previousFlowIds = previousFlows.map((previousFlow) => previousFlow.id);
      if (previousFlowIds.length) {
        const { error: restoreError } = await context.supabase
          .from("bot_automation_flows")
          .update({ active: true, updated_at: new Date().toISOString() })
          .in("id", previousFlowIds);
        if (restoreError) failures.push(`restaurar status no TigerBot: ${restoreError.message}`);
      }
      for (const previousFlow of deactivatedPreviousN8n) {
        if (!previousFlow.n8n_workflow_id) continue;
        try {
          const previousN8n = await import("@/lib/backend/n8n.server");
          await previousN8n.setN8nWorkflowActive(previousFlow.n8n_workflow_id, true);
        } catch (restoreError) {
          failures.push(
            `reativar n8n "${previousFlow.id}": ${
              restoreError instanceof Error ? restoreError.message : "erro desconhecido"
            }`,
          );
        }
      }
      return failures;
    }

    if (data.active) {
      const { data: foundPreviousFlows, error: previousFlowsError } = await context.supabase
        .from("bot_automation_flows")
        .select("id, flow_type, n8n_workflow_id")
        .eq("bot_id", flow.bot_id)
        .eq("active", true)
        .neq("id", flow.id);
      if (previousFlowsError)
        throw new Error(`Não foi possível verificar o fluxo ativo: ${previousFlowsError.message}`);
      previousFlows = foundPreviousFlows ?? [];

      try {
        for (const previousFlow of previousFlows) {
          if (previousFlow.flow_type === "n8n" && previousFlow.n8n_workflow_id) {
            const previousN8n = await import("@/lib/backend/n8n.server");
            await previousN8n.setN8nWorkflowActive(previousFlow.n8n_workflow_id, false);
            deactivatedPreviousN8n.push(previousFlow);
          }
        }
      } catch (deactivateError) {
        const rollbackFailures = await restorePreviousFlows();
        const detail =
          deactivateError instanceof Error ? deactivateError.message : "erro desconhecido";
        throw new Error(
          `Não foi possível pausar o fluxo anterior: ${detail}${
            rollbackFailures.length ? `; falha ao restaurar: ${rollbackFailures.join("; ")}` : ""
          }`,
          { cause: deactivateError },
        );
      }

      const previousFlowIds = previousFlows.map((previousFlow) => previousFlow.id);
      if (previousFlowIds.length) {
        const { error: pauseError } = await context.supabase
          .from("bot_automation_flows")
          .update({ active: false, updated_at: new Date().toISOString() })
          .in("id", previousFlowIds);
        if (pauseError) {
          const rollbackFailures = await restorePreviousFlows();
          throw new Error(
            `Não foi possível pausar o fluxo anterior no TigerBot: ${pauseError.message}${
              rollbackFailures.length ? `; falha ao restaurar: ${rollbackFailures.join("; ")}` : ""
            }`,
            { cause: pauseError },
          );
        }
      }
    }

    try {
      if (flow.flow_type === "n8n" && flow.n8n_workflow_id) {
        await n8nServer.setN8nWorkflowActive(flow.n8n_workflow_id, data.active);
      }
    } catch (activationError) {
      const rollbackFailures = data.active ? await restorePreviousFlows() : [];
      const detail =
        activationError instanceof Error ? activationError.message : "erro desconhecido";
      throw new Error(
        `Não foi possível ${data.active ? "ativar" : "pausar"} o fluxo no n8n: ${detail}${
          rollbackFailures.length ? `; falha ao restaurar: ${rollbackFailures.join("; ")}` : ""
        }`,
        { cause: activationError },
      );
    }

    const { error: updateError } = await context.supabase
      .from("bot_automation_flows")
      .update({
        active: data.active,
        flow_sync_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.flowId);
    if (updateError) {
      const rollbackFailures: string[] = [];
      if (flow.flow_type === "n8n" && flow.n8n_workflow_id) {
        try {
          await n8nServer.setN8nWorkflowActive(flow.n8n_workflow_id, flow.active);
        } catch (rollbackError) {
          rollbackFailures.push(
            `restaurar n8n: ${
              rollbackError instanceof Error ? rollbackError.message : "erro desconhecido"
            }`,
          );
        }
      }
      if (data.active) rollbackFailures.push(...(await restorePreviousFlows()));
      throw new Error(
        `O fluxo foi ${data.active ? "atualizado" : "pausado"} no n8n, mas o status não foi salvo no TigerBot: ${updateError.message}${
          rollbackFailures.length ? `; falha ao restaurar: ${rollbackFailures.join("; ")}` : ""
        }`,
        { cause: updateError },
      );
    }
    return { active: data.active };
  });

export const exportN8nBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => flowIdSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .select("id, flow_type, workflow_json")
      .eq("id", data.flowId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!flow || flow.flow_type !== "n8n") throw new Error("Fluxo n8n não encontrado nesta conta.");
    return flow.workflow_json;
  });

export const testN8nBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    flowIdSchema
      .extend({
        botId: z.string().uuid(),
        chatId: z.string().regex(/^-?\d{1,20}$/),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .select("id, bot_id, flow_type, active, n8n_webhook_path")
      .eq("id", data.flowId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível validar o teste n8n: ${error.message}`);
    if (
      !flow ||
      flow.flow_type !== "n8n" ||
      flow.bot_id !== data.botId ||
      !flow.active ||
      !flow.n8n_webhook_path
    ) {
      throw new Error("Ative o workflow n8n antes de testá-lo.");
    }

    const { triggerN8nWorkflow } = await import("@/lib/backend/n8n.server");
    await triggerN8nWorkflow(flow.n8n_webhook_path, {
      source: "tigerbot",
      event: "workflow.test",
      flowId: flow.id,
      botId: data.botId,
      chat_id: data.chatId,
      message: { chat: { id: data.chatId }, text: "/start" },
      update_id: Date.now(),
    });
    return { sent: true };
  });

export const deleteBotAutomationFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => flowIdSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { data: flow, error } = await context.supabase
      .from("bot_automation_flows")
      .select("id, n8n_workflow_id")
      .eq("id", data.flowId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!flow) throw new Error("Fluxo não encontrado nesta conta.");

    if (flow.n8n_workflow_id) {
      const { deleteN8nWorkflow } = await import("@/lib/backend/n8n.server");
      await deleteN8nWorkflow(flow.n8n_workflow_id);
    }
    const { error: deleteError } = await context.supabase
      .from("bot_automation_flows")
      .delete()
      .eq("id", data.flowId);
    if (deleteError)
      throw new Error(`Não foi possível excluir o fluxo do TigerBot: ${deleteError.message}`);
    return { deleted: true };
  });
