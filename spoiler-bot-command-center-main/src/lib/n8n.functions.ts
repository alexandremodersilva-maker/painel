import { createServerFn } from "@tanstack/react-start";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

const funnelIdSchema = z.object({ funnelId: z.string().uuid() });

export const getN8nConnectionStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { testN8nConnection } = await import("@/lib/backend/n8n.server");
    return testN8nConnection();
  });

export const syncN8nRecoveryFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => funnelIdSchema.extend({ workflow: z.unknown() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: funnel, error: funnelError } = await context.supabase
      .from("recovery_funnels")
      .select("id, flow_type, workflow_json, n8n_workflow_id, n8n_webhook_path, n8n_active")
      .eq("id", data.funnelId)
      .maybeSingle();
    if (funnelError) throw new Error(`Não foi possível verificar o fluxo: ${funnelError.message}`);
    if (!funnel || funnel.flow_type !== "n8n")
      throw new Error("Fluxo n8n não encontrado nesta conta.");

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
      if (funnel.n8n_active && funnel.n8n_workflow_id)
        await setN8nWorkflowActive(funnel.n8n_workflow_id, false);
      const { error: saveError } = await context.supabase
        .from("recovery_funnels")
        .update({
          workflow_json: workflowJson,
          n8n_active: false,
          flow_sync_error: inspection.reason,
        })
        .eq("id", data.funnelId);
      if (saveError)
        throw new Error(`Não foi possível salvar o fluxo importado: ${saveError.message}`);
      return { synced: false, active: false, reason: inspection.reason };
    }

    const webhookPath = funnel.n8n_webhook_path ?? `tigerbot-${randomBytes(24).toString("hex")}`;
    if (funnel.n8n_active && funnel.n8n_workflow_id) {
      await setN8nWorkflowActive(funnel.n8n_workflow_id, false);
      const { error: deactivateError } = await context.supabase
        .from("recovery_funnels")
        .update({ n8n_active: false })
        .eq("id", data.funnelId);
      if (deactivateError)
        throw new Error(
          `O fluxo foi desativado no n8n, mas o TigerBot não conseguiu atualizar o status: ${deactivateError.message}`,
        );
    }

    const actionToken = randomBytes(32).toString("base64url");
    const { resolveBase } = await import("@/lib/backend/payments.server");
    const tigerBotBaseUrl = await resolveBase();
    const savedWorkflow = { ...inspection.workflow, name: String(inspection.workflow.name).trim() };
    const remoteWorkflow = funnel.n8n_workflow_id
      ? await updateN8nWorkflow(funnel.n8n_workflow_id, savedWorkflow, webhookPath, {
          funnelId: data.funnelId,
          token: actionToken,
          tigerBotBaseUrl,
        })
      : await createN8nWorkflow(savedWorkflow, webhookPath, {
          funnelId: data.funnelId,
          token: actionToken,
          tigerBotBaseUrl,
        });

    const { error: saveError } = await context.supabase
      .from("recovery_funnels")
      .update({
        workflow_json: workflowJson,
        n8n_workflow_id: remoteWorkflow.id,
        n8n_webhook_path: webhookPath,
        n8n_action_token_hash: hashN8nActionToken(actionToken),
        n8n_active: false,
        flow_sync_error: null,
      })
      .eq("id", data.funnelId);
    if (saveError)
      throw new Error(
        `O fluxo foi enviado ao n8n, mas não foi possível salvar o vínculo no TigerBot: ${saveError.message}`,
      );
    return { synced: true, active: false, reason: null };
  });

export const setN8nRecoveryFunnelActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => funnelIdSchema.extend({ active: z.boolean() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: funnel, error } = await context.supabase
      .from("recovery_funnels")
      .select("id, flow_type, workflow_json, n8n_workflow_id")
      .eq("id", data.funnelId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!funnel || funnel.flow_type !== "n8n" || !funnel.n8n_workflow_id)
      throw new Error("Sincronize um fluxo n8n válido antes de ativá-lo.");

    if (data.active) {
      const { data: assignment, error: assignmentError } = await context.supabase
        .from("recovery_funnel_bots")
        .select("bot_id")
        .eq("funnel_id", data.funnelId)
        .limit(1)
        .maybeSingle();
      if (assignmentError)
        throw new Error(
          `Não foi possível verificar os bots vinculados: ${assignmentError.message}`,
        );
      if (!assignment) throw new Error("Vincule o fluxo a pelo menos um bot antes de ativá-lo.");
    }

    const { inspectN8nWorkflow, setN8nWorkflowActive } = await import("@/lib/backend/n8n.server");
    const inspection = inspectN8nWorkflow(funnel.workflow_json);
    if (!inspection.runnable)
      throw new Error(inspection.reason ?? "O workflow não pode ser executado.");
    await setN8nWorkflowActive(funnel.n8n_workflow_id, data.active);

    const { error: updateError } = await context.supabase
      .from("recovery_funnels")
      .update({ n8n_active: data.active, flow_sync_error: null })
      .eq("id", data.funnelId);
    if (updateError)
      throw new Error(`O n8n foi atualizado, mas o status não foi salvo: ${updateError.message}`);
    return { active: data.active };
  });

export const exportN8nRecoveryFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => funnelIdSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { data: funnel, error } = await context.supabase
      .from("recovery_funnels")
      .select("id, flow_type, workflow_json")
      .eq("id", data.funnelId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!funnel || funnel.flow_type !== "n8n")
      throw new Error("Fluxo n8n não encontrado nesta conta.");
    return funnel.workflow_json;
  });

export const testN8nRecoveryFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    funnelIdSchema
      .extend({
        botId: z.string().uuid(),
        chatId: z.string().regex(/^-?\d{1,20}$/),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const [{ data: funnel, error: funnelError }, { data: assignment, error: assignmentError }] =
      await Promise.all([
        context.supabase
          .from("recovery_funnels")
          .select("id, flow_type, n8n_active, n8n_webhook_path")
          .eq("id", data.funnelId)
          .maybeSingle(),
        context.supabase
          .from("recovery_funnel_bots")
          .select("funnel_id")
          .eq("funnel_id", data.funnelId)
          .eq("bot_id", data.botId)
          .maybeSingle(),
      ]);
    if (funnelError || assignmentError)
      throw new Error(
        `Não foi possível validar o teste n8n: ${funnelError?.message ?? assignmentError?.message}`,
      );
    if (
      !funnel ||
      funnel.flow_type !== "n8n" ||
      !funnel.n8n_active ||
      !funnel.n8n_webhook_path ||
      !assignment
    ) {
      throw new Error("Ative o workflow e vincule um bot antes de testar.");
    }

    const { triggerN8nWorkflow } = await import("@/lib/backend/n8n.server");
    await triggerN8nWorkflow(funnel.n8n_webhook_path, {
      source: "tigerbot",
      event: "workflow.test",
      flowId: funnel.id,
      botId: data.botId,
      chat_id: data.chatId,
      message: { chat: { id: data.chatId }, text: "/start" },
      update_id: Date.now(),
    });
    return { sent: true };
  });

export const deleteN8nRecoveryFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => funnelIdSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { data: funnel, error } = await context.supabase
      .from("recovery_funnels")
      .select("id, flow_type, n8n_workflow_id")
      .eq("id", data.funnelId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível verificar o fluxo: ${error.message}`);
    if (!funnel || funnel.flow_type !== "n8n")
      throw new Error("Fluxo n8n não encontrado nesta conta.");

    if (funnel.n8n_workflow_id) {
      const { deleteN8nWorkflow } = await import("@/lib/backend/n8n.server");
      await deleteN8nWorkflow(funnel.n8n_workflow_id);
    }
    const { error: deleteError } = await context.supabase
      .from("recovery_funnels")
      .delete()
      .eq("id", data.funnelId);
    if (deleteError)
      throw new Error(`Não foi possível excluir o fluxo do TigerBot: ${deleteError.message}`);
    return { deleted: true };
  });
