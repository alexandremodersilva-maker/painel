import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Bot,
  Check,
  ExternalLink,
  FileDown,
  FileUp,
  GitBranch,
  LoaderCircle,
  Pencil,
  PowerOff,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import type { N8nWorkflowDocument } from "@/lib/backend/n8n.server";
import {
  createBaseBotAutomationFlow,
  createN8nBotAutomationFlow,
  deleteBotAutomationFlow,
  exportN8nBotAutomationFlow,
  getN8nDashboardUrl,
  saveBaseBotAutomationFlow,
  setBotAutomationFlowActive,
  syncN8nBotAutomationFlow,
  testN8nBotAutomationFlow,
} from "@/lib/bot-automation.functions";
import { getN8nConnectionStatus } from "@/lib/n8n.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { N8nWorkflowEditor } from "@/components/n8n-workflow-editor";

type AutomationFlow = Database["public"]["Tables"]["bot_automation_flows"]["Row"];
type TemplateKey = "welcome" | "keyword_reply";
type FlowConfig = { message?: string; keyword?: string };
const EMPTY_AUTOMATION_FLOWS: AutomationFlow[] = [];

const templates: Array<{
  key: TemplateKey;
  title: string;
  description: string;
  defaultName: string;
  defaultMessage: string;
}> = [
  {
    key: "welcome",
    title: "Boas-vindas",
    description: "Envie uma mensagem personalizada quando a pessoa iniciar o bot.",
    defaultName: "Boas-vindas",
    defaultMessage: "Oi! Que bom ter você por aqui. Como posso ajudar?",
  },
  {
    key: "keyword_reply",
    title: "Resposta por palavra-chave",
    description: "Responda automaticamente quando uma mensagem contiver uma palavra.",
    defaultName: "Resposta automática",
    defaultMessage: "Claro! Vou te passar mais informações.",
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isWorkflowDocument(value: unknown): value is N8nWorkflowDocument {
  if (
    !isRecord(value) ||
    typeof value["name"] !== "string" ||
    !Array.isArray(value["nodes"]) ||
    !isRecord(value["connections"])
  )
    return false;
  return value["nodes"].every((node) => {
    if (!isRecord(node) || !Array.isArray(node["position"]) || !isRecord(node["parameters"]))
      return false;
    return (
      typeof node["name"] === "string" &&
      typeof node["type"] === "string" &&
      typeof node["typeVersion"] === "number" &&
      node["position"].length === 2 &&
      node["position"].every((item) => typeof item === "number")
    );
  });
}

function readWorkflow(value: Json | null): N8nWorkflowDocument | null {
  if (!value) return null;
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  return isWorkflowDocument(parsed) ? parsed : null;
}

function readConfig(value: Json): FlowConfig {
  if (!isRecord(value)) return {};
  return {
    message: typeof value["message"] === "string" ? value["message"] : "",
    keyword: typeof value["keyword"] === "string" ? value["keyword"] : "",
  };
}

function downloadJson(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function BotAutomationFlows({ botId }: { botId: string }) {
  const queryClient = useQueryClient();
  const createBase = useServerFn(createBaseBotAutomationFlow);
  const createN8n = useServerFn(createN8nBotAutomationFlow);
  const saveBase = useServerFn(saveBaseBotAutomationFlow);
  const syncN8n = useServerFn(syncN8nBotAutomationFlow);
  const setActive = useServerFn(setBotAutomationFlowActive);
  const removeFlow = useServerFn(deleteBotAutomationFlow);
  const exportFlow = useServerFn(exportN8nBotAutomationFlow);
  const testFlow = useServerFn(testN8nBotAutomationFlow);
  const checkN8n = useServerFn(getN8nConnectionStatus);
  const getDashboardUrl = useServerFn(getN8nDashboardUrl);
  const importInput = useRef<HTMLInputElement>(null);

  const flowsQuery = useQuery({
    queryKey: ["botAutomationFlows", botId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bot_automation_flows")
        .select("*")
        .eq("bot_id", botId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(`Não foi possível carregar os fluxos: ${error.message}`);
      return data;
    },
  });
  const connectionQuery = useQuery({
    queryKey: ["n8nConnectionStatus"],
    queryFn: () => checkN8n(),
    retry: false,
  });
  const dashboardQuery = useQuery({
    queryKey: ["n8nDashboardUrl"],
    queryFn: () => getDashboardUrl(),
    enabled: connectionQuery.data?.connected === true,
    retry: false,
  });

  const flows = flowsQuery.data ?? EMPTY_AUTOMATION_FLOWS;
  const activeFlow = flows.find((flow) => flow.active) ?? null;
  const [creating, setCreating] = useState(false);
  const [creationKind, setCreationKind] = useState<"base" | "n8n" | null>(null);
  const [templateKey, setTemplateKey] = useState<TemplateKey | null>(null);
  const [newName, setNewName] = useState("");
  const [newMessage, setNewMessage] = useState("");
  const [newKeyword, setNewKeyword] = useState("");
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [editingFlow, setEditingFlow] = useState(false);
  const [flowName, setFlowName] = useState("");
  const [flowMessage, setFlowMessage] = useState("");
  const [flowKeyword, setFlowKeyword] = useState("");
  const [workflow, setWorkflow] = useState<N8nWorkflowDocument | null>(null);
  const [workflowRevision, setWorkflowRevision] = useState(0);
  const [testChatId, setTestChatId] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedFlow = useMemo(
    () => flows.find((flow) => flow.id === selectedFlowId) ?? null,
    [flows, selectedFlowId],
  );

  useEffect(() => {
    if (!flows.length) {
      if (selectedFlowId) setSelectedFlowId(null);
      return;
    }
    if (!flows.some((flow) => flow.id === selectedFlowId)) {
      setSelectedFlowId(flows.find((flow) => flow.active)?.id ?? flows[0]?.id ?? null);
    }
  }, [flows, selectedFlowId]);

  useEffect(() => {
    if (!selectedFlow) return;
    setFlowName(selectedFlow.name);
    const config = readConfig(selectedFlow.flow_config);
    setFlowMessage(config.message ?? "");
    setFlowKeyword(config.keyword ?? "");
    setWorkflow(readWorkflow(selectedFlow.workflow_json));
    setWorkflowRevision((revision) => revision + 1);
  }, [selectedFlow]);

  async function refreshFlows() {
    await queryClient.invalidateQueries({ queryKey: ["botAutomationFlows", botId] });
  }

  function startCreate() {
    setCreating(true);
    setCreationKind(null);
    setTemplateKey(null);
    setNewName("");
    setNewMessage("");
    setNewKeyword("");
  }

  function chooseTemplate(template: (typeof templates)[number]) {
    setTemplateKey(template.key);
    setNewName(template.defaultName);
    setNewMessage(template.defaultMessage);
    setNewKeyword("");
  }

  async function createBaseFlow() {
    if (!templateKey) return;
    const template = templates.find((item) => item.key === templateKey);
    if (!template) return;
    setBusy(true);
    try {
      const flow = await createBase({
        data: {
          botId,
          templateKey,
          name: newName,
          message: newMessage,
          ...(templateKey === "keyword_reply" ? { keyword: newKeyword } : {}),
        },
      });
      await refreshFlows();
      setSelectedFlowId(flow.id);
      setEditingFlow(true);
      setCreating(false);
      toast.success("Fluxo base criado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o fluxo.");
    } finally {
      setBusy(false);
    }
  }

  async function createN8nFlow() {
    setBusy(true);
    try {
      const flow = await createN8n({
        data: { botId, name: newName.trim() || "Novo fluxo n8n" },
      });
      await refreshFlows();
      setSelectedFlowId(flow.id);
      setEditingFlow(true);
      setCreating(false);
      setCreationKind(null);
      toast.success("Fluxo n8n criado. Edite e sincronize para enviá-lo ao n8n.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o fluxo n8n.");
    } finally {
      setBusy(false);
    }
  }

  async function saveSelectedFlow() {
    if (!selectedFlow) return;
    setBusy(true);
    try {
      if (selectedFlow.flow_type === "base") {
        await saveBase({
          data: {
            flowId: selectedFlow.id,
            name: flowName,
            message: flowMessage,
            ...(selectedFlow.template_key === "keyword_reply" ? { keyword: flowKeyword } : {}),
          },
        });
        toast.success("Fluxo base salvo.");
      } else {
        if (!workflow) throw new Error("O JSON do workflow está inválido.");
        const nextWorkflow = { ...workflow, name: flowName.trim() };
        const result = await syncN8n({
          data: { flowId: selectedFlow.id, name: flowName, workflow: nextWorkflow },
        });
        setWorkflow(nextWorkflow);
        if (result.synced) toast.success("Workflow sincronizado com o n8n.");
        else toast.error(result.reason ?? "O workflow não pode ser executado.");
      }
      await refreshFlows();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o fluxo.");
    } finally {
      setBusy(false);
    }
  }

  async function updateFlowActive(flowId: string, active: boolean) {
    setBusy(true);
    try {
      await setActive({ data: { flowId, active } });
      await refreshFlows();
      toast.success(active ? "Fluxo ativado." : "Fluxo pausado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o fluxo.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleFlow(active: boolean) {
    if (!selectedFlow) return;
    await updateFlowActive(selectedFlow.id, active);
  }

  async function deleteSelectedFlow() {
    if (!selectedFlow || !window.confirm(`Excluir o fluxo "${selectedFlow.name}"?`)) return;
    setBusy(true);
    try {
      await removeFlow({ data: { flowId: selectedFlow.id } });
      setEditingFlow(false);
      await refreshFlows();
      toast.success("Fluxo excluído.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir o fluxo.");
    } finally {
      setBusy(false);
    }
  }

  async function exportSelectedFlow() {
    if (!selectedFlow) return;
    setBusy(true);
    try {
      const exported = workflow ?? (await exportFlow({ data: { flowId: selectedFlow.id } }));
      if (!exported) throw new Error("Este fluxo ainda não contém um workflow para exportar.");
      downloadJson(exported, `${selectedFlow.name.replace(/[^a-z0-9-_]+/gi, "-")}.json`);
      toast.success("Workflow exportado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível exportar.");
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    if (!selectedFlow || !testChatId.trim()) {
      toast.error("Informe o ID de um chat Telegram para testar.");
      return;
    }
    setBusy(true);
    try {
      await testFlow({
        data: {
          flowId: selectedFlow.id,
          botId,
          chatId: testChatId.trim(),
        },
      });
      toast.success("Evento de teste enviado ao workflow.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível testar o workflow.");
    } finally {
      setBusy(false);
    }
  }

  async function importWorkflow(file: File | undefined) {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const candidate = isRecord(parsed) ? (parsed["workflow"] ?? parsed) : null;
      if (!isWorkflowDocument(candidate))
        throw new Error("O arquivo não contém um workflow n8n válido.");
      setWorkflow(candidate);
      setWorkflowRevision((revision) => revision + 1);
      setFlowName(candidate.name);
      toast.success("Workflow importado. Sincronize para publicar as alterações.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível importar o arquivo.");
    } finally {
      if (importInput.current) importInput.current.value = "";
    }
  }

  if (flowsQuery.isPending) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> Carregando automações do bot...
      </div>
    );
  }

  if (flowsQuery.error) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-card p-5">
        <p className="text-sm text-destructive">
          {flowsQuery.error instanceof Error
            ? flowsQuery.error.message
            : "Não foi possível carregar as automações."}
        </p>
        <Button className="mt-3" size="sm" variant="outline" onClick={() => flowsQuery.refetch()}>
          <RefreshCw className="mr-2 size-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <div id="bot-automation-flows" className="space-y-4">
      <section className="overflow-hidden rounded-2xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-primary/10 via-card to-violet-500/10 p-5">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <Workflow className="size-5" />
            </div>
            <div>
              <h3 className="font-semibold">Automações do bot</h3>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Fluxos independentes da recuperação de leads. Crie respostas base ou conecte o bot
                ao n8n.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${
                connectionQuery.data?.connected
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                  : connectionQuery.isPending
                    ? "border-border bg-muted text-muted-foreground"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {connectionQuery.isPending
                ? "Verificando n8n..."
                : connectionQuery.data?.connected
                  ? "n8n conectado"
                  : "n8n desconectado"}
            </span>
            {dashboardQuery.data?.url && (
              <Button asChild size="sm" variant="outline">
                <a href={dashboardQuery.data.url} target="_blank" rel="noreferrer">
                  Abrir painel n8n <ExternalLink className="ml-2 size-3.5" />
                </a>
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => connectionQuery.refetch()}
              disabled={connectionQuery.isFetching}
              aria-label="Verificar conexão n8n"
            >
              <RefreshCw className={`size-4 ${connectionQuery.isFetching ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </section>

      {connectionQuery.isError && (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
          role="alert"
        >
          <p className="font-medium text-destructive">Não foi possível conectar à API do n8n.</p>
          <p className="mt-1 break-words text-muted-foreground">
            {connectionQuery.error instanceof Error
              ? connectionQuery.error.message
              : "Confira N8N_API_URL, N8N_API_KEY e o escopo workflow:list nas variáveis do servidor TigerBot."}
          </p>
        </div>
      )}

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Fluxo ativo
          </p>
          {activeFlow ? (
            <>
              <p className="mt-1 truncate font-semibold">{activeFlow.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {activeFlow.flow_type === "n8n" ? "n8n · automação personalizada" : "Fluxo base"}
              </p>
            </>
          ) : (
            <>
              <p className="mt-1 font-semibold">Nenhum fluxo está ativo</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Crie um fluxo ou ative um dos fluxos pausados para automatizar este bot.
              </p>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeFlow ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedFlowId(activeFlow.id);
                  setEditingFlow(true);
                }}
              >
                <Pencil className="mr-1.5 size-4" /> Editar fluxo
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void updateFlowActive(activeFlow.id, false)}
                disabled={busy}
              >
                <PowerOff className="mr-1.5 size-4" /> Desativar
              </Button>
            </>
          ) : null}
          <Button size="sm" onClick={startCreate}>
            <Plus className="mr-1.5 size-4" />
            {activeFlow ? "Criar novo" : "Criar meu fluxo"}
          </Button>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(240px,0.75fr)_minmax(0,1.8fr)]">
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">Seus fluxos</h3>
              <p className="text-xs text-muted-foreground">{flows.length} configurado(s)</p>
            </div>
          </div>

          <Dialog
            open={creating}
            onOpenChange={(open) => {
              if (!busy) setCreating(open);
            }}
          >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle className="text-xl">Crie seu fluxo</DialogTitle>
                <DialogDescription>
                  Escolha um modelo simples para começar ou abra o editor visual do n8n.
                </DialogDescription>
              </DialogHeader>
              <div className="animate-in fade-in-0 slide-in-from-bottom-2 space-y-4 duration-300">
                {!creationKind ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setCreationKind("base")}
                        className="group min-h-40 rounded-2xl border bg-card p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-primary hover:bg-primary/5 hover:shadow-lg"
                      >
                        <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                          <GitBranch className="size-5" />
                        </span>
                        <span className="block text-base font-semibold">Fluxo base</span>
                        <span className="mt-2 block text-sm text-muted-foreground">
                          Comece com boas-vindas ou respostas por palavra-chave, sem configurar o
                          n8n.
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreationKind("n8n");
                          setNewName("Novo fluxo n8n");
                        }}
                        className="group min-h-40 rounded-2xl border bg-card p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-violet-500 hover:bg-violet-500/5 hover:shadow-lg"
                      >
                        <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500 transition group-hover:bg-violet-500 group-hover:text-white">
                          <Workflow className="size-5" />
                        </span>
                        <span className="block text-base font-semibold">Criar com n8n</span>
                        <span className="mt-2 block text-sm text-muted-foreground">
                          Monte etapas conectáveis para automatizar respostas e ações do Telegram.
                        </span>
                      </button>
                    </div>
                  </>
                ) : creationKind === "base" ? (
                  <>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="rounded p-1 text-muted-foreground hover:bg-muted"
                        aria-label="Voltar às opções"
                        onClick={() => {
                          setCreationKind(null);
                          setTemplateKey(null);
                        }}
                      >
                        <ArrowLeft className="size-4" />
                      </button>
                      <p className="text-sm font-medium">Escolha um fluxo base</p>
                    </div>
                    <div className="grid gap-2">
                      {templates.map((template) => (
                        <button
                          key={template.key}
                          type="button"
                          onClick={() => chooseTemplate(template)}
                          className={`rounded-xl border p-3 text-left transition ${
                            templateKey === template.key
                              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                              : "bg-card hover:border-primary/50"
                          }`}
                        >
                          <span className="text-sm font-semibold">{template.title}</span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {template.description}
                          </span>
                        </button>
                      ))}
                    </div>
                    {templateKey && (
                      <div className="animate-in fade-in-0 slide-in-from-bottom-2 space-y-3 border-t pt-3 duration-200">
                        <div>
                          <Label htmlFor="new-flow-name">Nome do fluxo</Label>
                          <Input
                            id="new-flow-name"
                            className="mt-1"
                            value={newName}
                            onChange={(event) => setNewName(event.target.value)}
                          />
                        </div>
                        {templateKey === "keyword_reply" && (
                          <div>
                            <Label htmlFor="new-flow-keyword">Palavra-chave</Label>
                            <Input
                              id="new-flow-keyword"
                              className="mt-1"
                              value={newKeyword}
                              onChange={(event) => setNewKeyword(event.target.value)}
                              placeholder="ex.: preço"
                            />
                          </div>
                        )}
                        <div>
                          <Label htmlFor="new-flow-message">Mensagem automática</Label>
                          <Textarea
                            id="new-flow-message"
                            className="mt-1"
                            value={newMessage}
                            onChange={(event) => setNewMessage(event.target.value)}
                          />
                        </div>
                        <Button
                          className="w-full"
                          size="sm"
                          onClick={createBaseFlow}
                          disabled={busy || !newName.trim() || !newMessage.trim()}
                        >
                          {busy ? (
                            <LoaderCircle className="mr-2 size-4 animate-spin" />
                          ) : (
                            <Plus className="mr-2 size-4" />
                          )}
                          Criar fluxo base
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                      aria-label="Voltar às opções"
                      onClick={() => setCreationKind(null)}
                    >
                      <ArrowLeft className="size-4" />
                    </button>
                    <div>
                      <Label htmlFor="new-n8n-name">Nome do fluxo</Label>
                      <Input
                        id="new-n8n-name"
                        className="mt-1"
                        value={newName}
                        onChange={(event) => setNewName(event.target.value)}
                      />
                    </div>
                    {!connectionQuery.data?.connected && (
                      <p className="text-xs text-warning">
                        A conexão n8n não está disponível. O fluxo será salvo aqui e poderá ser
                        sincronizado depois.
                      </p>
                    )}
                    <Button
                      className="w-full"
                      size="sm"
                      onClick={createN8nFlow}
                      disabled={busy || !newName.trim()}
                    >
                      {busy ? (
                        <LoaderCircle className="mr-2 size-4 animate-spin" />
                      ) : (
                        <Workflow className="mr-2 size-4" />
                      )}
                      Criar fluxo n8n
                    </Button>
                  </div>
                )}
                <Button
                  className="w-full sm:w-auto"
                  size="sm"
                  variant="ghost"
                  onClick={() => setCreating(false)}
                >
                  Cancelar
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {!flows.length && !creating && (
            <div className="rounded-xl border border-dashed p-6 text-center">
              <Bot className="mx-auto size-7 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium">Nenhum fluxo criado</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Comece com um modelo base ou crie seu fluxo no n8n.
              </p>
            </div>
          )}

          <div className="space-y-2">
            {flows.map((flow) => (
              <button
                key={flow.id}
                type="button"
                onClick={() => {
                  setSelectedFlowId(flow.id);
                  setEditingFlow(true);
                }}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  selectedFlowId === flow.id
                    ? "border-primary bg-primary/[0.04] ring-1 ring-primary/20"
                    : "hover:border-primary/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{flow.name}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {flow.flow_type === "n8n" ? "n8n" : "Fluxo base"}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      flow.active
                        ? "bg-emerald-500/10 text-emerald-600"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {flow.active ? "Ativo" : "Pausado"}
                  </span>
                </div>
                {flow.flow_sync_error && (
                  <span className="mt-2 block text-xs text-destructive">
                    {flow.flow_sync_error}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        <Dialog
          open={editingFlow && Boolean(selectedFlow)}
          onOpenChange={(open) => {
            if (!busy) setEditingFlow(open);
          }}
        >
          <DialogContent className="!fixed !inset-0 !left-0 !top-0 !z-[70] !flex !h-[100dvh] !w-screen !max-w-none !translate-x-0 !translate-y-0 !flex-col !gap-0 !overflow-hidden !rounded-none !border-0 !p-0">
            <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-6">
              <DialogTitle className="text-xl">Configurar automação do Telegram</DialogTitle>
              <DialogDescription>
                Escolha o que o bot deve fazer quando receber uma mensagem privada.
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
              <section
                id="automation-flow-editor"
                className="mx-auto min-w-0 max-w-[1600px] rounded-2xl border bg-card p-3 sm:p-5"
              >
                {!selectedFlow ? (
                  <div className="flex min-h-64 flex-col items-center justify-center text-center">
                    <Workflow className="size-9 text-muted-foreground/50" />
                    <p className="mt-3 font-medium">Seu fluxo começa aqui</p>
                    <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                      Crie um fluxo para configurar uma automação independente para este bot.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                      <div className="min-w-48 flex-1">
                        <Label htmlFor="automation-flow-name">Nome do fluxo</Label>
                        <Input
                          id="automation-flow-name"
                          className="mt-1 max-w-lg"
                          value={flowName}
                          maxLength={100}
                          onChange={(event) => setFlowName(event.target.value)}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {selectedFlow.active ? "Ativo" : "Pausado"}
                        </span>
                        <Switch
                          checked={selectedFlow.active}
                          disabled={
                            busy ||
                            (selectedFlow.flow_type === "n8n" && !selectedFlow.n8n_workflow_id)
                          }
                          onCheckedChange={(checked) => void toggleFlow(checked)}
                          aria-label={selectedFlow.active ? "Pausar fluxo" : "Ativar fluxo"}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={deleteSelectedFlow}
                          disabled={busy}
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </div>

                    {selectedFlow.flow_type === "base" ? (
                      <div className="max-w-2xl space-y-4">
                        <div className="rounded-xl border bg-muted/30 p-3">
                          <p className="text-sm font-medium">
                            {selectedFlow.template_key === "welcome"
                              ? "Resposta ao comando /start"
                              : "Resposta quando detectar a palavra-chave"}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Este fluxo usa as atualizações do bot e não altera as regras de
                            recuperação de leads.
                          </p>
                        </div>
                        {selectedFlow.template_key === "keyword_reply" && (
                          <div>
                            <Label htmlFor="automation-keyword">Palavra-chave</Label>
                            <Input
                              id="automation-keyword"
                              className="mt-1"
                              value={flowKeyword}
                              onChange={(event) => setFlowKeyword(event.target.value)}
                              maxLength={80}
                            />
                          </div>
                        )}
                        <div>
                          <Label htmlFor="automation-message">Mensagem automática</Label>
                          <Textarea
                            id="automation-message"
                            className="mt-1 min-h-28"
                            value={flowMessage}
                            onChange={(event) => setFlowMessage(event.target.value)}
                            maxLength={4096}
                          />
                        </div>
                        <Button onClick={saveSelectedFlow} disabled={busy}>
                          {busy ? (
                            <LoaderCircle className="mr-2 size-4 animate-spin" />
                          ) : (
                            <Save className="mr-2 size-4" />
                          )}
                          Salvar alterações
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">Editor visual conectado ao n8n</p>
                            <p className="text-xs text-muted-foreground">
                              Nós suportados pelo TigerBot. Para recursos avançados, use o painel
                              n8n.
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <input
                              ref={importInput}
                              type="file"
                              accept="application/json,.json"
                              className="hidden"
                              onChange={(event) => void importWorkflow(event.target.files?.[0])}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => importInput.current?.click()}
                              disabled={busy}
                            >
                              <FileUp className="mr-1.5 size-4" /> Importar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={exportSelectedFlow}
                              disabled={busy}
                            >
                              <FileDown className="mr-1.5 size-4" /> Exportar
                            </Button>
                          </div>
                        </div>
                        <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                          O Start recebe mensagens privadas enviadas ao bot. Adicione Texto ou Foto
                          para responder no mesmo chat; o destino é preenchido automaticamente.
                        </p>
                        {workflow ? (
                          <N8nWorkflowEditor
                            key={`${selectedFlow.id}-${workflowRevision}`}
                            workflow={workflow}
                            onChange={setWorkflow}
                          />
                        ) : (
                          <p className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
                            O workflow salvo está inválido. Importe um JSON válido para continuar.
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                          <Button onClick={saveSelectedFlow} disabled={busy || !workflow}>
                            {busy ? (
                              <LoaderCircle className="mr-2 size-4 animate-spin" />
                            ) : (
                              <Save className="mr-2 size-4" />
                            )}
                            Salvar e sincronizar
                          </Button>
                          {selectedFlow.active && (
                            <>
                              <Input
                                className="w-48"
                                value={testChatId}
                                onChange={(event) => setTestChatId(event.target.value)}
                                placeholder="ID do chat para teste"
                                inputMode="numeric"
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={runTest}
                                disabled={busy || !testChatId.trim()}
                              >
                                <Check className="mr-1.5 size-4" /> Testar
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </DialogContent>
        </Dialog>

        <section className="min-w-0 rounded-2xl border bg-card p-5">
          {selectedFlow ? (
            <div className="flex h-full min-h-56 flex-col items-start justify-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Fluxo selecionado
              </p>
              <h3 className="mt-2 text-lg font-semibold">{selectedFlow.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {selectedFlow.flow_type === "n8n"
                  ? "Automação visual para o Telegram"
                  : "Modelo pronto de resposta do bot"}
              </p>
              <Button className="mt-5" onClick={() => setEditingFlow(true)}>
                <Pencil className="mr-2 size-4" /> Abrir edição em tela cheia
              </Button>
            </div>
          ) : (
            <div className="flex h-full min-h-56 flex-col items-center justify-center text-center">
              <Workflow className="size-9 text-muted-foreground/50" />
              <p className="mt-3 font-medium">Selecione um fluxo para editar</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                A edição abre em tela cheia e funciona da mesma forma no celular e no computador.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
