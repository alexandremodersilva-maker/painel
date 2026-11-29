import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  Download,
  FileJson2,
  Pencil,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Workflow,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { N8nWorkflowEditor } from "@/components/n8n-workflow-editor";
import { PageHeader } from "@/components/admin/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { testRecoveryFunnel } from "@/lib/panel.functions";
import {
  deleteN8nRecoveryFunnel,
  exportN8nRecoveryFunnel,
  getN8nConnectionStatus,
  setN8nRecoveryFunnelActive,
  syncN8nRecoveryFunnel,
  testN8nRecoveryFunnel,
} from "@/lib/n8n.functions";
import { createBlankN8nWorkflow } from "@/lib/n8n-workflow";
import type { N8nWorkflowDocument } from "@/lib/backend/n8n.server";
import type { Json } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/funis")({
  head: () => ({ meta: [{ title: "Lead Recovery — TigerBot" }] }),
  component: FunisPage,
});

const mediaBucket = "bot-media";

type FunnelMedia = {
  id: string;
  media_type: "photo" | "video";
  media_url: string | null;
  file?: File;
};

type FunnelStep = {
  id: string;
  position: number;
  delay_minutes: number;
  message_text: string;
  media: FunnelMedia[];
};

type FunnelDraft = {
  id: string;
  name: string;
  flowType: "basic" | "n8n";
  botIds: string[];
  steps: FunnelStep[];
  workflow: N8nWorkflowDocument | null;
};

type BotOption = { id: string; name: string; username: string; active: boolean };
type RecoveryFunnel = {
  id: string;
  name: string;
  created_at: string;
  flowType: "basic" | "n8n" | "humanized";
  workflow: N8nWorkflowDocument | null;
  n8nActive: boolean;
  n8nWorkflowId: string | null;
  flowSyncError: string | null;
  steps: FunnelStep[];
  botIds: string[];
};
type FunnelPageData = {
  ownerId: string;
  bots: BotOption[];
  funnels: RecoveryFunnel[];
};

function blankStep(position: number): FunnelStep {
  return {
    id: crypto.randomUUID(),
    position,
    delay_minutes: position === 1 ? 60 : 1440,
    message_text: "",
    media: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function normalizeWorkflow(value: unknown): N8nWorkflowDocument {
  const candidate = isRecord(value) && isRecord(value["workflow"]) ? value["workflow"] : value;
  if (
    !isRecord(candidate) ||
    typeof candidate["name"] !== "string" ||
    !Array.isArray(candidate["nodes"]) ||
    !isRecord(candidate["connections"])
  ) {
    throw new Error("O arquivo não é um workflow n8n com name, nodes e connections.");
  }
  return candidate as unknown as N8nWorkflowDocument;
}

function FunisPage() {
  return <RecoveryFunnelsPanel />;
}

export function RecoveryFunnelsPanel({
  botId,
  embedded = false,
}: {
  botId?: string;
  embedded?: boolean;
} = {}) {
  const qc = useQueryClient();
  const testFunnelFn = useServerFn(testRecoveryFunnel);
  const syncN8nFn = useServerFn(syncN8nRecoveryFunnel);
  const setN8nActiveFn = useServerFn(setN8nRecoveryFunnelActive);
  const deleteN8nFn = useServerFn(deleteN8nRecoveryFunnel);
  const exportN8nFn = useServerFn(exportN8nRecoveryFunnel);
  const n8nStatusFn = useServerFn(getN8nConnectionStatus);
  const testN8nFn = useServerFn(testN8nRecoveryFunnel);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<FunnelDraft | null>(null);
  const [createTypeOpen, setCreateTypeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [n8nBusy, setN8nBusy] = useState<string | null>(null);
  const [testChatId, setTestChatId] = useState("");
  const [testBotId, setTestBotId] = useState("");
  const { data, error, isPending, refetch } = useQuery<FunnelPageData>({
    queryKey: ["recovery-funnels", botId ?? "all"],
    queryFn: async () => {
      const { data: userResult, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userResult.user)
        throw new Error("Entre na sua conta para configurar as sequências de recuperação.");
      const ownerId = userResult.user.id;
      let botsQuery = supabase
        .from("bots")
        .select("id, name, username, active")
        .eq("owner_id", ownerId);
      if (botId) botsQuery = botsQuery.eq("id", botId);
      const [botsResult, funnelsResult] = await Promise.all([
        botsQuery.order("created_at"),
        supabase
          .from("recovery_funnels")
          .select(
            "id, name, created_at, flow_type, workflow_json, n8n_active, n8n_workflow_id, flow_sync_error",
          )
          .eq("owner_id", ownerId)
          .order("created_at"),
      ]);
      for (const result of [botsResult, funnelsResult]) {
        if (result.error) throw result.error;
      }
      const funnelIds = (funnelsResult.data ?? []).map((funnel) => funnel.id);
      if (!funnelIds.length) return { ownerId, bots: botsResult.data ?? [], funnels: [] };

      let assignmentsQuery = supabase
        .from("recovery_funnel_bots")
        .select("funnel_id, bot_id")
        .eq("owner_id", ownerId)
        .in("funnel_id", funnelIds);
      if (botId) assignmentsQuery = assignmentsQuery.eq("bot_id", botId);
      const [stepsResult, assignmentsResult] = await Promise.all([
        supabase
          .from("recovery_funnel_steps")
          .select("id, funnel_id, position, delay_minutes, message_text, media_type, media_url")
          .in("funnel_id", funnelIds)
          .order("position"),
        assignmentsQuery,
      ]);
      for (const result of [stepsResult, assignmentsResult]) {
        if (result.error) throw result.error;
      }

      const stepIds = (stepsResult.data ?? []).map((step) => step.id);
      const mediaResult = stepIds.length
        ? await supabase
            .from("recovery_funnel_step_media")
            .select("id, funnel_step_id, position, media_type, media_url")
            .in("funnel_step_id", stepIds)
            .order("position")
        : { data: [], error: null };
      if (mediaResult.error) throw mediaResult.error;

      return {
        ownerId,
        bots: botsResult.data ?? [],
        funnels: (funnelsResult.data ?? [])
          .filter(
            (funnel) =>
              !botId ||
              (assignmentsResult.data ?? []).some(
                (assignment) => assignment.funnel_id === funnel.id && assignment.bot_id === botId,
              ),
          )
          .map((funnel) => ({
            ...funnel,
            flowType: funnel.flow_type as RecoveryFunnel["flowType"],
            workflow: (funnel.workflow_json ?? null) as N8nWorkflowDocument | null,
            n8nActive: funnel.n8n_active,
            n8nWorkflowId: funnel.n8n_workflow_id,
            flowSyncError: funnel.flow_sync_error,
            steps: (stepsResult.data ?? [])
              .filter((step) => step.funnel_id === funnel.id)
              .map((step) => {
                const media = (mediaResult.data ?? [])
                  .filter((item) => item.funnel_step_id === step.id)
                  .map((item) => ({
                    id: item.id,
                    media_type: item.media_type as FunnelMedia["media_type"],
                    media_url: item.media_url,
                  }));
                if (!media.length && step.media_type && step.media_url) {
                  media.push({
                    id: crypto.randomUUID(),
                    media_type: step.media_type as FunnelMedia["media_type"],
                    media_url: step.media_url,
                  });
                }
                return { ...step, media };
              }),
            botIds: (assignmentsResult.data ?? [])
              .filter((assignment) => assignment.funnel_id === funnel.id)
              .map((assignment) => assignment.bot_id),
          })),
      };
    },
    retry: 1,
    refetchOnWindowFocus: true,
  });

  function createFunnel(flowType: "basic" | "n8n") {
    setCreateTypeOpen(false);
    setTestBotId(botId ?? "");
    setTestChatId("");
    setDraft({
      id: crypto.randomUUID(),
      name: flowType === "n8n" ? "Novo fluxo n8n" : "",
      flowType,
      botIds: botId ? [botId] : [],
      steps: flowType === "basic" ? [blankStep(1)] : [],
      workflow: flowType === "n8n" ? createBlankN8nWorkflow() : null,
    });
  }

  function editFunnel(funnel: RecoveryFunnel) {
    setTestBotId(botId ?? funnel.botIds[0] ?? "");
    setTestChatId("");
    setDraft({
      id: funnel.id,
      name: funnel.name,
      flowType: funnel.flowType === "humanized" ? "basic" : funnel.flowType,
      botIds: botId ? [botId] : [...funnel.botIds],
      steps:
        funnel.steps.length > 0
          ? funnel.steps.map((step, index) => ({
              ...step,
              position: index + 1,
              delay_minutes: Number.isInteger(step.delay_minutes) ? step.delay_minutes : 60,
              message_text: typeof step.message_text === "string" ? step.message_text : "",
              media: Array.isArray(step.media)
                ? step.media
                    .filter(
                      (item) =>
                        (item.media_type === "photo" || item.media_type === "video") &&
                        typeof item.media_url === "string",
                    )
                    .map((item) => ({ ...item }))
                : [],
            }))
          : [blankStep(1)],
      workflow: funnel.workflow,
    });
  }

  async function sendTestMessage() {
    if (!draft || !testBotId || !testChatId.trim()) {
      toast.error("Selecione um bot vinculado e informe o ID numérico do seu chat no Telegram.");
      return;
    }
    setTesting(true);
    try {
      if (draft.flowType === "n8n") {
        await testN8nFn({
          data: { funnelId: draft.id, botId: testBotId, chatId: testChatId.trim() },
        });
        toast.success("Evento de teste enviado ao workflow n8n.");
      } else {
        const result = await testFunnelFn({
          data: { funnelId: draft.id, botId: testBotId, chatId: testChatId.trim() },
        });
        toast.success(`Teste enviado: ${result.sent} mensagem(ns) no Telegram.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível testar a sequência.");
    } finally {
      setTesting(false);
    }
  }

  async function checkN8nConnection() {
    setN8nBusy("connection");
    try {
      const result = await n8nStatusFn();
      toast.success(result.connected ? "n8n conectado." : "n8n não respondeu.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível conectar ao n8n.");
    } finally {
      setN8nBusy(null);
    }
  }

  async function importFunnelFile(file: File) {
    if (!data) return;
    if (file.size > 1_000_000) {
      toast.error("O arquivo não pode passar de 1 MB.");
      return;
    }
    try {
      const imported: unknown = JSON.parse(await file.text());
      const packageData = isRecord(imported) ? imported : null;
      const isTigerBotFlow = packageData?.["format"] === "tigerbot-flow";
      const flowType = isTigerBotFlow ? packageData?.["flowType"] : null;
      if (flowType === "basic" || (!isTigerBotFlow && packageData?.["steps"])) {
        const source = packageData?.["steps"];
        if (!Array.isArray(source) || source.length === 0)
          throw new Error("O arquivo não contém etapas de funil válidas.");
        const steps: FunnelStep[] = source.map((rawStep, index) => {
          if (!isRecord(rawStep) || typeof rawStep["message_text"] !== "string")
            throw new Error(`A etapa ${index + 1} não tem uma mensagem válida.`);
          const delay = rawStep["delay_minutes"];
          return {
            id: crypto.randomUUID(),
            position: index + 1,
            delay_minutes:
              typeof delay === "number" && Number.isInteger(delay)
                ? delay
                : index === 0
                  ? 60
                  : 1440,
            message_text: rawStep["message_text"],
            media: [],
          };
        });
        setDraft({
          id: crypto.randomUUID(),
          name:
            isTigerBotFlow && typeof packageData?.["name"] === "string"
              ? packageData["name"]
              : file.name.replace(/\.json$/i, ""),
          flowType: "basic",
          botIds: botId ? [botId] : [],
          steps,
          workflow: null,
        });
        setTestBotId(botId ?? "");
        setTestChatId("");
        toast.info("Fluxo importado. Reenvie manualmente as mídias privadas do funil.");
      } else {
        const workflow = normalizeWorkflow(isTigerBotFlow ? packageData?.["workflow"] : imported);
        setDraft({
          id: crypto.randomUUID(),
          name: workflow.name,
          flowType: "n8n",
          botIds: botId ? [botId] : [],
          steps: [],
          workflow,
        });
        setTestBotId(botId ?? "");
        setTestChatId("");
        toast.success("Workflow n8n importado para edição. Revise os nós antes de publicar.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível importar o arquivo.");
    }
  }

  async function exportFunnel(funnel: RecoveryFunnel) {
    setN8nBusy(`export-${funnel.id}`);
    try {
      if (funnel.flowType === "n8n") {
        const workflow = funnel.n8nWorkflowId
          ? await exportN8nFn({ data: { funnelId: funnel.id } })
          : {
              format: "tigerbot-flow",
              version: 1,
              flowType: "n8n",
              name: funnel.name,
              workflow: funnel.workflow,
            };
        downloadJson(`${funnel.name.replace(/[^\w.-]+/g, "-")}.json`, workflow);
      } else {
        downloadJson(`${funnel.name.replace(/[^\w.-]+/g, "-")}.json`, {
          format: "tigerbot-flow",
          version: 1,
          flowType: "basic",
          name: funnel.name,
          steps: funnel.steps.map((step) => ({
            delay_minutes: step.delay_minutes,
            message_text: step.message_text,
          })),
        });
      }
      toast.success("Fluxo exportado em JSON.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível exportar o fluxo.");
    } finally {
      setN8nBusy(null);
    }
  }

  async function toggleN8nFunnel(funnel: RecoveryFunnel) {
    setN8nBusy(funnel.id);
    try {
      await setN8nActiveFn({
        data: { funnelId: funnel.id, active: !funnel.n8nActive },
      });
      toast.success(funnel.n8nActive ? "Workflow pausado." : "Workflow ativado.");
      await qc.invalidateQueries({ queryKey: ["recovery-funnels"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível atualizar o workflow.",
      );
    } finally {
      setN8nBusy(null);
    }
  }

  function updateStep(index: number, changes: Partial<FunnelStep>) {
    if (!draft) return;
    setDraft({
      ...draft,
      steps: draft.steps.map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...changes } : step,
      ),
    });
  }

  async function saveFunnel() {
    if (!draft || !data) return;
    if (!draft.name.trim()) {
      toast.error("Dê um nome para a sequência de recuperação.");
      return;
    }
    if (
      draft.flowType === "basic" &&
      (!draft.steps.length || draft.steps.some((step) => !step.message_text.trim()))
    ) {
      toast.error("Preencha o texto de todas as etapas.");
      return;
    }
    if (
      draft.steps.some(
        (step) =>
          !Number.isInteger(step.delay_minutes) ||
          step.delay_minutes < 1 ||
          step.delay_minutes > 525600,
      )
    ) {
      toast.error("O tempo de espera deve ser entre 1 minuto e 1 ano.");
      return;
    }

    setSaving(true);
    const uploadedPaths: string[] = [];
    try {
      if (draft.flowType === "n8n") {
        if (!draft.workflow) throw new Error("Crie ou importe um workflow n8n antes de salvar.");
        const workflow = { ...draft.workflow, name: draft.name.trim() };
        const workflowJson = JSON.parse(JSON.stringify(workflow)) as Json;
        const isExisting = data.funnels.some((funnel) => funnel.id === draft.id);
        const saved = isExisting
          ? await supabase
              .from("recovery_funnels")
              .update({
                name: draft.name.trim(),
                flow_type: "n8n",
                workflow_json: workflowJson,
                updated_at: new Date().toISOString(),
              })
              .eq("id", draft.id)
              .eq("owner_id", data.ownerId)
          : await supabase.from("recovery_funnels").insert({
              id: draft.id,
              owner_id: data.ownerId,
              name: draft.name.trim(),
              flow_type: "n8n",
              workflow_json: workflowJson,
            });
        if (saved.error) throw new Error(`Não foi possível salvar o fluxo: ${saved.error.message}`);

        const { error: clearAssignmentsError } = await supabase
          .from("recovery_funnel_bots")
          .delete()
          .eq("funnel_id", draft.id);
        if (clearAssignmentsError)
          throw new Error(
            `Fluxo salvo, mas não foi possível atualizar os bots vinculados: ${clearAssignmentsError.message}`,
          );
        if (draft.botIds.length) {
          const { error: assignmentError } = await supabase.from("recovery_funnel_bots").insert(
            draft.botIds.map((assignedBotId) => ({
              funnel_id: draft.id,
              bot_id: assignedBotId,
              owner_id: data.ownerId,
            })),
          );
          if (assignmentError)
            throw new Error(
              `Fluxo salvo, mas não foi possível vincular os bots: ${assignmentError.message}`,
            );
        }

        setDraft(null);
        await qc.invalidateQueries({ queryKey: ["recovery-funnels"] });
        try {
          const syncResult = await syncN8nFn({
            data: { funnelId: draft.id, workflow },
          });
          if (!syncResult.synced) {
            toast.error(
              syncResult.reason ?? "O workflow não pode ser executado no n8n compartilhado.",
            );
          } else {
            toast.success("Workflow salvo e sincronizado com o n8n.");
          }
          await qc.invalidateQueries({ queryKey: ["recovery-funnels"] });
        } catch (syncError) {
          toast.error(
            `Fluxo salvo no TigerBot, mas não sincronizado com o n8n: ${
              syncError instanceof Error ? syncError.message : "falha de conexão"
            }`,
          );
        }
        return;
      }

      const savedSteps: FunnelStep[] = [];
      for (const [index, step] of draft.steps.entries()) {
        const savedMedia: FunnelMedia[] = [];
        for (const media of step.media) {
          if (!media.file) {
            savedMedia.push(media);
            continue;
          }
          const ext = media.file.name.split(".").pop()?.replace(/[^\w]/g, "") || "media";
          const path = `${data.ownerId}/recovery-funnels/${draft.id}/${crypto.randomUUID()}.${ext}`;
          const { error: uploadError } = await supabase.storage
            .from(mediaBucket)
            .upload(path, media.file);
          if (uploadError) throw uploadError;
          uploadedPaths.push(path);
          savedMedia.push({
            id: media.id,
            media_type: media.media_type,
            media_url: path,
          });
        }
        savedSteps.push({
          ...step,
          position: index + 1,
          media: savedMedia,
        });
      }

      const { error: saveError } = await supabase.rpc("save_recovery_funnel", {
        _funnel_id: data.funnels.some((funnel) => funnel.id === draft.id) ? draft.id : null,
        _name: draft.name.trim(),
        _steps: savedSteps.map(({ id: _id, ...step }) => ({
          position: step.position,
          delay_minutes: step.delay_minutes,
          message_text: step.message_text,
          media: step.media.map(({ id: _mediaId, file: _file, ...media }) => media),
        })),
        _bot_ids: draft.botIds,
      });
      if (saveError) throw saveError;

      const newMediaPaths = new Set(
        savedSteps.flatMap((step) => step.media.map((media) => media.media_url).filter(Boolean)),
      );
      const oldMediaPaths = (data.funnels.find((funnel) => funnel.id === draft.id)?.steps ?? [])
        .flatMap((step) => step.media.map((media) => media.media_url))
        .filter((path): path is string => path !== null && !newMediaPaths.has(path));
      if (oldMediaPaths.length) {
        const { error: cleanupError } = await supabase.storage
          .from(mediaBucket)
          .remove(oldMediaPaths);
        if (cleanupError)
          toast.error(
            `Sequência salva, mas uma mídia antiga não foi removida: ${cleanupError.message}`,
          );
      }

      toast.success("Sequência salva e bots atualizados.");
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["recovery-funnels"] });
    } catch (saveError) {
      const { error: cleanupError } = uploadedPaths.length
        ? await supabase.storage.from(mediaBucket).remove(uploadedPaths)
        : { error: null };
      const message =
        saveError instanceof Error ? saveError.message : "Não foi possível salvar a sequência.";
      toast.error(
        cleanupError
          ? `${message}; também não foi possível limpar as mídias enviadas: ${cleanupError.message}`
          : message,
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteFunnel(funnel: RecoveryFunnel) {
    if (!data || !window.confirm(`Excluir a sequência “${funnel.name}”?`)) return false;
    try {
      if (funnel.flowType === "n8n") {
        await deleteN8nFn({ data: { funnelId: funnel.id } });
      } else {
        const { error: deleteError } = await supabase
          .from("recovery_funnels")
          .delete()
          .eq("id", funnel.id);
        if (deleteError) throw deleteError;
      }
    } catch (deleteError) {
      toast.error(
        deleteError instanceof Error ? deleteError.message : "Não foi possível excluir o fluxo.",
      );
      return false;
    }
    const paths = funnel.steps
      .flatMap((step) => step.media.map((media) => media.media_url))
      .filter((path): path is string => path !== null);
    if (paths.length) {
      const { error: cleanupError } = await supabase.storage.from(mediaBucket).remove(paths);
      if (cleanupError)
        toast.error(
          `Sequência apagada, mas uma mídia antiga não foi removida: ${cleanupError.message}`,
        );
    }
    toast.success("Sequência excluída.");
    await qc.invalidateQueries({ queryKey: ["recovery-funnels"] });
    return true;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={embedded ? "Recuperação de leads" : "Lead Recovery"}
        desc={
          embedded
            ? "Escolha e gerencie os fluxos vinculados a este bot."
            : "Crie fluxos TigerBot ou n8n, importe arquivos e vincule-os aos bots."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <input
              ref={importFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFunnelFile(file);
                event.target.value = "";
              }}
            />
            <Button type="button" variant="outline" onClick={() => importFileRef.current?.click()}>
              <FileJson2 className="size-4" /> Importar JSON
            </Button>
            <Button type="button" onClick={() => setCreateTypeOpen(true)}>
              <Plus className="size-4" /> Novo fluxo
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold">Fluxos base e n8n</p>
          <p className="mt-1 text-muted-foreground">
            Fluxos base mantêm o agendamento atual do TigerBot. Quando um fluxo n8n está vinculado,
            ele recebe os eventos privados do Telegram e substitui as sequências base desse bot.
            Pagamentos e liberação de acesso continuam validados pelo TigerBot.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Para publicar n8n, configure N8N_API_URL e N8N_API_KEY somente no servidor. Fluxos
            importados com nós não permitidos podem ser editados/exportados, mas não são ativados.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={n8nBusy === "connection"}
          onClick={() => void checkN8nConnection()}
        >
          <RefreshCw className="size-4" />
          {n8nBusy === "connection" ? "Conectando…" : "Testar n8n"}
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="font-medium text-destructive">
              Não foi possível carregar as sequências de recuperação: {error.message}
            </p>
            <p className="mt-1 text-muted-foreground">
              Se o erro indicar permissão, confirme as migrações da recuperação de leads no
              Supabase, incluindo a 20261108110000 para os envios automáticos.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={isPending}
            onClick={() => void refetch()}
          >
            <RefreshCw className="size-4" /> Tentar novamente
          </Button>
        </div>
      )}
      {isPending && <p className="text-sm text-muted-foreground">Carregando sequências…</p>}
      {data && data.funnels.length === 0 && (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center">
          <Workflow className="mx-auto size-10 text-primary" />
          <p className="mt-3 font-semibold">Nenhuma sequência de recuperação criada</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Crie sua primeira sequência e escolha em quais bots ela será usada.
          </p>
          <Button className="mt-4" onClick={() => setCreateTypeOpen(true)}>
            <Plus className="size-4" /> Criar fluxo
          </Button>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {(data?.funnels ?? []).map((funnel) => (
          <section key={funnel.id} className="space-y-3 rounded-2xl border bg-card p-4">
            <div className="flex min-w-0 items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                    {funnel.flowType === "n8n" ? "n8n" : "Fluxo base"}
                  </span>
                  {funnel.flowType === "n8n" && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        funnel.n8nActive
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-warning/30 bg-warning/10 text-warning"
                      }`}
                    >
                      {funnel.n8nActive
                        ? "Ativo"
                        : funnel.n8nWorkflowId
                          ? "Pausado"
                          : "Não sincronizado"}
                    </span>
                  )}
                </div>
                <h2 className="truncate text-lg font-semibold">{funnel.name}</h2>
                {funnel.flowType === "n8n" && funnel.flowSyncError && (
                  <p className="mt-1 text-xs text-destructive">{funnel.flowSyncError}</p>
                )}
              </div>
              <Workflow className="size-5 shrink-0 text-primary" />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {funnel.flowType === "n8n" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={n8nBusy === funnel.id || !funnel.n8nWorkflowId}
                  onClick={() => void toggleN8nFunnel(funnel)}
                >
                  {funnel.n8nActive ? <Pause className="size-4" /> : <Play className="size-4" />}
                  {funnel.n8nActive ? "Pausar" : "Ativar"}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={n8nBusy === `export-${funnel.id}`}
                onClick={() => void exportFunnel(funnel)}
              >
                <Download className="size-4" /> Exportar
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => editFunnel(funnel)}>
                <Pencil className="size-4" /> Editar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => void deleteFunnel(funnel)}
              >
                <Trash2 className="size-4" /> Excluir
              </Button>
            </div>
          </section>
        ))}
      </div>

      <Dialog open={createTypeOpen} onOpenChange={setCreateTypeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Escolha o tipo de fluxo</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <button
              type="button"
              className="rounded-xl border p-4 text-left transition hover:border-primary"
              onClick={() => createFunnel("basic")}
            >
              <strong>Fluxo básico TigerBot</strong>
              <p className="mt-1 text-sm text-muted-foreground">
                Sequência pronta de recuperação com mensagens, mídias e intervalos.
              </p>
            </button>
            <button
              type="button"
              className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-left transition hover:border-primary"
              onClick={() => createFunnel("n8n")}
            >
              <strong>Workflow n8n</strong>
              <p className="mt-1 text-sm text-muted-foreground">
                Crie visualmente, conecte nós, importe JSON e publique na instância n8n.
              </p>
            </button>
            <button
              type="button"
              disabled
              className="cursor-not-allowed rounded-xl border border-dashed p-4 text-left opacity-60"
            >
              <strong>Fluxo humanizado</strong>
              <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase">
                Em desenvolvimento
              </span>
              <p className="mt-1 text-sm text-muted-foreground">Em breve.</p>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && !saving && setDraft(null)}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] min-h-0 w-[calc(100%-1rem)] min-w-0 flex-col overflow-hidden p-4 sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:p-6">
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle>
              {data?.funnels.some((funnel) => funnel.id === draft?.id)
                ? draft?.flowType === "n8n"
                  ? "Editar workflow n8n"
                  : "Editar fluxo base"
                : draft?.flowType === "n8n"
                  ? "Novo workflow n8n"
                  : "Novo fluxo base"}
            </DialogTitle>
          </DialogHeader>
          {draft && data && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain pb-4 pr-1">
                <div>
                  <Label htmlFor="funnel-name">Nome da sequência</Label>
                  <Input
                    id="funnel-name"
                    maxLength={100}
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    placeholder="Ex.: Recuperação de prévia grátis"
                  />
                </div>

                {embedded ? (
                  <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                    Esta sequência será executada pelo bot selecionado.
                  </p>
                ) : (
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Usar esta sequência nos bots</legend>
                    {data.bots.length === 0 && (
                      <p className="text-sm text-muted-foreground">Cadastre um bot primeiro.</p>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {data.bots.map((bot) => (
                        <label
                          key={bot.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm"
                        >
                          <Checkbox
                            checked={draft.botIds.includes(bot.id)}
                            onCheckedChange={(checked) =>
                              setDraft({
                                ...draft,
                                botIds: checked
                                  ? [...draft.botIds, bot.id]
                                  : draft.botIds.filter((id) => id !== bot.id),
                              })
                            }
                          />
                          <span>@{bot.username}</span>
                          {!bot.active && (
                            <span className="text-xs text-muted-foreground">(desligado)</span>
                          )}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}

                {data.funnels.some((funnel) => funnel.id === draft.id) && (
                  <section className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
                    <div>
                      <h3 className="font-semibold">
                        {draft.flowType === "n8n" ? "Testar workflow" : "Testar envio"}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {draft.flowType === "n8n"
                          ? "Envia um evento de teste ao webhook de produção do n8n. O workflow precisa estar ativo."
                          : "Envia a primeira etapa salva diretamente para seu chat. Inicie o bot com /start antes do teste; isso não agenda uma recuperação."}
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="funnel-test-bot">Bot vinculado</Label>
                        {embedded ? (
                          <p className="mt-2 text-sm text-muted-foreground">
                            @{data.bots.find((item) => item.id === testBotId)?.username ?? "bot"}
                          </p>
                        ) : (
                          <select
                            id="funnel-test-bot"
                            className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            value={testBotId}
                            onChange={(event) => setTestBotId(event.target.value)}
                          >
                            <option value="">Selecione um bot</option>
                            {draft.botIds.map((botId) => {
                              const bot = data.bots.find((item) => item.id === botId);
                              return (
                                <option key={botId} value={botId}>
                                  @{bot?.username ?? bot?.name ?? "bot"}
                                </option>
                              );
                            })}
                          </select>
                        )}
                      </div>
                      <div>
                        <Label htmlFor="funnel-test-chat-id">Seu ID numérico no Telegram</Label>
                        <Input
                          id="funnel-test-chat-id"
                          inputMode="numeric"
                          value={testChatId}
                          onChange={(event) => setTestChatId(event.target.value)}
                          placeholder="Ex.: 123456789"
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={testing || !draft.botIds.length || !testChatId.trim()}
                      onClick={() => void sendTestMessage()}
                    >
                      {testing
                        ? "Enviando teste…"
                        : draft.flowType === "n8n"
                          ? "Testar workflow agora"
                          : "Testar envio agora"}
                    </Button>
                  </section>
                )}

                {draft.flowType === "n8n" && draft.workflow && (
                  <section className="space-y-3">
                    <div>
                      <h3 className="font-semibold">Editor visual do workflow</h3>
                      <p className="text-sm text-muted-foreground">
                        Arraste os nós e conecte as saídas. O gatilho Webhook recebe atualizações do
                        Telegram; “Enviar mensagem Telegram” usa o bot vinculado sem expor o token
                        dele. Nós não permitidos ficam bloqueados para execução.
                      </p>
                    </div>
                    <N8nWorkflowEditor
                      key={draft.id}
                      workflow={draft.workflow}
                      onChange={(workflow) => setDraft({ ...draft, workflow })}
                    />
                  </section>
                )}

                {draft.flowType === "basic" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">Etapas</h3>
                        <p className="text-xs text-muted-foreground">
                          Cada etapa envia a mensagem com um botão “🔥 Aproveitar” para os planos.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            steps: [...draft.steps, blankStep(draft.steps.length + 1)],
                          })
                        }
                      >
                        <Plus className="size-4" /> Adicionar etapa
                      </Button>
                    </div>
                    {draft.steps.map((step, index) => (
                      <section
                        key={step.id}
                        className="space-y-3 rounded-xl border bg-background/40 p-4"
                      >
                        <div className="flex items-center justify-between">
                          <h4 className="font-semibold">Etapa {index + 1}</h4>
                          {draft.steps.length > 1 && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Remover etapa ${index + 1}`}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  steps: draft.steps.filter((_, i) => i !== index),
                                })
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                          <div className="min-w-0">
                            <Label>Texto da mensagem</Label>
                            <Textarea
                              className="min-w-0 max-w-full overflow-x-hidden [overflow-wrap:anywhere]"
                              maxLength={4000}
                              value={step.message_text}
                              onChange={(event) =>
                                updateStep(index, { message_text: event.target.value })
                              }
                              placeholder="Escreva uma mensagem curta e objetiva."
                            />
                          </div>
                          <div>
                            <Label>Aguardar antes de enviar (minutos)</Label>
                            <Input
                              type="number"
                              min={1}
                              max={525600}
                              value={step.delay_minutes}
                              onChange={(event) =>
                                updateStep(index, {
                                  delay_minutes: Number(event.target.value) || 1,
                                })
                              }
                            />
                            <p className="mt-1 text-xs text-muted-foreground">
                              {index === 0 ? "Após o /start" : "Após a etapa anterior"}
                            </p>
                          </div>
                        </div>
                        <div className="space-y-3">
                          <p className="text-sm font-medium">
                            Mídias (até 3 imagens e 3 vídeos por etapa)
                          </p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {(["photo", "video"] as const).map((type) => {
                              const isImage = type === "photo";
                              const count = step.media.filter(
                                (media) => media.media_type === type,
                              ).length;
                              return (
                                <div key={type}>
                                  <Label>
                                    {isImage
                                      ? "Imagens JPG/PNG (máx. 5 MB cada)"
                                      : "Vídeos MP4 (máx. 50 MB cada)"}
                                  </Label>
                                  <Input
                                    type="file"
                                    multiple
                                    accept={isImage ? "image/jpeg,image/png" : "video/mp4"}
                                    disabled={count >= 3}
                                    onChange={(event) => {
                                      const files = Array.from(event.target.files ?? []);
                                      const validFiles = files.filter((file) => {
                                        const validType = isImage
                                          ? file.type === "image/jpeg" || file.type === "image/png"
                                          : file.type === "video/mp4";
                                        const maxSize = isImage ? 5 * 1024 * 1024 : 50_000_000;
                                        if (!validType) {
                                          toast.error(
                                            isImage
                                              ? "Escolha imagens JPG ou PNG."
                                              : "Escolha vídeos MP4.",
                                          );
                                          return false;
                                        }
                                        if (file.size > maxSize) {
                                          toast.error(
                                            `${file.name} ultrapassa o limite de ${isImage ? "5" : "50"} MB.`,
                                          );
                                          return false;
                                        }
                                        return true;
                                      });
                                      const available = 3 - count;
                                      if (validFiles.length > available)
                                        toast.error(
                                          `Você pode adicionar no máximo 3 ${isImage ? "imagens" : "vídeos"} por etapa.`,
                                        );
                                      const selected = validFiles
                                        .slice(0, available)
                                        .map((file) => ({
                                          id: crypto.randomUUID(),
                                          media_type: type,
                                          media_url: null,
                                          file,
                                        }));
                                      if (selected.length)
                                        updateStep(index, { media: [...step.media, ...selected] });
                                      event.target.value = "";
                                    }}
                                  />
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {count}/3 adicionados
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                          {step.media.length > 0 && (
                            <ul className="space-y-1">
                              {step.media.map((media) => (
                                <li
                                  key={media.id}
                                  className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1 text-xs"
                                >
                                  <span className="min-w-0 truncate">
                                    {media.media_type === "photo" ? "Imagem" : "Vídeo"} ·{" "}
                                    {media.file?.name ??
                                      media.media_url?.split("/").pop() ??
                                      "anexado"}
                                  </span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      updateStep(index, {
                                        media: step.media.filter((item) => item.id !== media.id),
                                      })
                                    }
                                  >
                                    Remover
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>
              <div className="sticky bottom-0 flex shrink-0 flex-col gap-2 border-t bg-background/95 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur sm:flex-row sm:justify-end">
                {data?.funnels.find((funnel) => funnel.id === draft?.id) && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={saving}
                    onClick={async () => {
                      const funnel = data.funnels.find((item) => item.id === draft?.id);
                      if (funnel && (await deleteFunnel(funnel))) setDraft(null);
                    }}
                  >
                    <Trash2 className="size-3.5" /> Excluir fluxo
                  </Button>
                )}
                <Button variant="outline" disabled={saving} onClick={() => setDraft(null)}>
                  Cancelar
                </Button>
                <Button disabled={saving} onClick={() => void saveFunnel()}>
                  {saving ? "Salvando…" : "Salvar fluxo"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
