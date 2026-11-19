import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  Handle,
  Position,
  type Edge,
  type Node,
  type Connection,
  type NodeChangeset,
  type EdgeChangeset,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Bot,
  Copy,
  Download,
  Edit3,
  Image,
  LayoutGrid,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Play,
  Save,
  Trash2,
  Upload,
  WandSparkles,
  X,
  CircleStop,
  Clock3,
  Type,
  GitBranch,
  Link as LinkIcon,
  FileText,
  Volume2,
  Video,
  MousePointerClick,
  TextCursorInput,
  Zap,
  Send,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/admin/ui-bits";
import {
  activateB8tFlow,
  deactivateB8tFlows,
  deleteB8tFlow,
  listB8tFlows,
  saveB8tFlow,
  b8tDocumentSchema,
  type B8tDocument,
} from "@/lib/b8t/functions";
import { generateB8tWithAI } from "@/lib/b8t/ai.functions";

export const Route = createFileRoute("/_authenticated/fluxos")({
  head: () => ({ meta: [{ title: "Automações — TigerBot" }] }),
  component: FluxosPage,
});

type FlowType =
  | "start"
  | "message"
  | "image"
  | "video"
  | "audio"
  | "document"
  | "buttons"
  | "condition"
  | "wait"
  | "input"
  | "action"
  | "redirect";
type AiMessage = { role: "user" | "assistant"; content: string };
type FlowNodeData = Record<string, unknown> & {
  kind: FlowType;
  title?: unknown;
  text?: unknown;
  label?: unknown;
  url?: unknown;
  variable?: unknown;
  operator?: unknown;
  value?: unknown;
  buttons?: unknown;
  seconds?: unknown;
  action?: unknown;
  provider?: unknown;
  amountCents?: unknown;
  description?: unknown;
  planId?: unknown;
  planName?: unknown;
  expectedPriceCents?: unknown;
  buttonText?: unknown;
};
type FlowNode = Node<FlowNodeData>;
type B8tFlowRow = {
  id: string;
  bot_id: string;
  name: string;
  active: boolean;
  data: B8tDocument;
};
type BotOption = { id: string; name: string; username: string | null };

const blockTypes: { type: FlowType; label: string; icon: typeof MessageSquare; color: string }[] = [
  { type: "start", label: "Início", icon: Play, color: "emerald" },
  { type: "message", label: "Mensagem", icon: MessageSquare, color: "blue" },
  { type: "image", label: "Imagem", icon: Image, color: "violet" },
  { type: "video", label: "Vídeo", icon: Video, color: "rose" },
  { type: "audio", label: "Áudio", icon: Volume2, color: "amber" },
  { type: "document", label: "Documento", icon: FileText, color: "cyan" },
  { type: "buttons", label: "Botões", icon: MousePointerClick, color: "indigo" },
  { type: "condition", label: "Condição", icon: GitBranch, color: "orange" },
  { type: "wait", label: "Espera", icon: Clock3, color: "slate" },
  { type: "input", label: "Entrada", icon: TextCursorInput, color: "pink" },
  { type: "action", label: "Ação", icon: Zap, color: "yellow" },
  { type: "redirect", label: "Redirecionar", icon: LinkIcon, color: "teal" },
];

function B8tNode({ data, selected }: { data: FlowNodeData; selected?: boolean }) {
  const meta = blockTypes.find((item) => item.type === data.kind);
  if (!meta) return null;
  const Icon = meta.icon;
  return (
    <div
      className={`relative min-w-[220px] rounded-xl border bg-card px-3 py-3 shadow-xl ${selected ? "border-primary ring-2 ring-primary/20" : "border-border"}`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-3.5 !w-3.5 !border-2 !border-background !bg-primary"
      />
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {meta.label}
          </p>
          <p className="max-w-[180px] truncate text-sm font-semibold">
            {String(data.title || data.text || data.label || "Sem conteúdo")}
          </p>
        </div>
      </div>
      {data.kind === "condition" ? (
        <>
          <span className="absolute -bottom-5 left-[27%] text-[10px] font-medium text-emerald-400">
            Sim
          </span>
          <span className="absolute -bottom-5 left-[64%] text-[10px] font-medium text-rose-400">
            Não
          </span>
          <Handle
            id="true"
            type="source"
            position={Position.Bottom}
            style={{ left: "35%" }}
            className="!h-3.5 !w-3.5 !border-2 !border-background !bg-emerald-400"
          />
          <Handle
            id="false"
            type="source"
            position={Position.Bottom}
            style={{ left: "70%" }}
            className="!h-3.5 !w-3.5 !border-2 !border-background !bg-rose-400"
          />
        </>
      ) : (
        <Handle
          id="default"
          type="source"
          position={Position.Bottom}
          className="!h-3.5 !w-3.5 !border-2 !border-background !bg-primary"
        />
      )}
    </div>
  );
}

const nodeTypes = { b8t: B8tNode };
const elk = new ELK();

function FluxosPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listB8tFlows);
  const saveFn = useServerFn(saveB8tFlow);
  const deleteFn = useServerFn(deleteB8tFlow);
  const activateFn = useServerFn(activateB8tFlow);
  const deactivateFn = useServerFn(deactivateB8tFlows);
  const aiFn = useServerFn(generateB8tWithAI);
  const fileRef = useRef<HTMLInputElement>(null);
  const initialFlowOpened = useRef(false);

  const { data: flows = [], isPending } = useQuery<B8tFlowRow[]>({
    queryKey: ["b8t-flows"],
    queryFn: () => listFn(),
  });
  const [botId, setBotId] = useState("");
  const [bots, setBots] = useState<BotOption[]>([]);
  const [plans, setPlans] = useState<{ id: string; name: string; price_cents: number }[]>([]);
  const [flowId, setFlowId] = useState<string | null>(null);
  const [name, setName] = useState("Meu fluxo");
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<FlowNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testStep, setTestStep] = useState(0);

  useEffect(() => {
    supabase
      .from("bots")
      .select("id,name,username")
      .order("created_at")
      .then(({ data }) => {
        setBots(data ?? []);
        setBotId((current) => current || data?.[0]?.id || "");
      });
  }, []);

  useEffect(() => {
    supabase
      .from("plans")
      .select("id,name,price_cents")
      .eq("active", true)
      .order("position")
      .then(({ data, error }) => {
        if (error) {
          toast.error(`Não foi possível carregar os planos: ${error.message}`);
          return;
        }
        setPlans(data ?? []);
      });
  }, []);

  useEffect(() => {
    if (isPending || initialFlowOpened.current) return;
    initialFlowOpened.current = true;
    const firstFlow = flows[0];
    if (firstFlow) openFlow(firstFlow);
  }, [flows, isPending]);

  function openFlow(flow: B8tFlowRow) {
    const doc = flow.data as B8tDocument;
    setFlowId(flow.id);
    setBotId(flow.bot_id);
    setName(flow.name);
    setNodes(
      (doc.nodes ?? []).map((n) => ({
        id: n.id,
        type: "b8t" as const,
        position: n.position,
        data: { ...n.data, kind: n.type },
      })),
    );
    setEdges((doc.edges ?? []).map((e) => ({ ...e, type: e.type || "smoothstep" })) as Edge[]);
    setSelectedNode(null);
    setSelectedEdge(null);
    setDirty(false);
  }

  function newFlow() {
    setFlowId(null);
    setName("Novo fluxo");
    setNodes([
      {
        id: crypto.randomUUID(),
        type: "b8t",
        position: { x: 250, y: 80 },
        data: { kind: "start", title: "Início", text: "" },
      },
    ]);
    setEdges([]);
    setSelectedNode(null);
    setSelectedEdge(null);
    markDirty();
  }

  function markDirty() {
    setDirty(true);
    setSaveError("");
  }

  const onNodesChange = useCallback((changeSet: NodeChangeset<FlowNode>) => {
    const changes = changeSet.toArray();
    const removedIds = new Set(
      changes.filter((change) => change.type === "remove").map((change) => change.id),
    );
    setNodes((items) => {
      let next = [...items];
      for (const change of changes) {
        if (change.type === "remove") next = next.filter((node) => node.id !== change.id);
        else if (change.type === "select")
          next = next.map((node) =>
            node.id === change.id ? { ...node, selected: change.selected } : node,
          );
        else if (change.type === "position" && change.position)
          next = next.map((node) =>
            node.id === change.id ? { ...node, position: change.position! } : node,
          );
        else if (
          change.type === "dimensions" &&
          change.dimensions?.width !== undefined &&
          change.dimensions.height !== undefined
        )
          next = next.map((node) =>
            node.id === change.id
              ? { ...node, width: change.dimensions!.width, height: change.dimensions!.height }
              : node,
          );
        else if (change.type === "replace")
          next = next.map((node) => (node.id === change.id ? change.item : node));
      }
      return next;
    });
    if (removedIds.size) {
      setEdges((current) =>
        current.filter((edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target)),
      );
      setSelectedNode((current) => (current && removedIds.has(current.id) ? null : current));
    }
    if (changes.some((change) => change.type !== "select" && change.type !== "dimensions"))
      markDirty();
  }, []);
  const onEdgesChange = useCallback((changeSet: EdgeChangeset<Edge>) => {
    const changes = changeSet.toArray();
    setEdges((items) => {
      let next = [...items];
      for (const change of changes) {
        if (change.type === "remove") next = next.filter((edge) => edge.id !== change.id);
        else if (change.type === "select")
          next = next.map((edge) =>
            edge.id === change.id ? { ...edge, selected: change.selected } : edge,
          );
        else if (change.type === "replace")
          next = next.map((edge) => (edge.id === change.id ? change.item : edge));
      }
      return next;
    });
    if (changes.some((change) => change.type === "remove")) setSelectedEdge(null);
    if (changes.some((c) => c.type !== "select")) markDirty();
  }, []);
  const onConnect = useCallback((connection: Connection) => {
    setEdges((items) =>
      addEdge(
        {
          ...connection,
          id: crypto.randomUUID(),
          type: "smoothstep",
          animated: true,
          label:
            connection.sourceHandle === "true" || connection.sourceHandle === "false"
              ? connection.sourceHandle
              : undefined,
        },
        items,
      ),
    );
    markDirty();
  }, []);

  function addBlock(type: FlowType) {
    const id = crypto.randomUUID();
    const label = blockTypes.find((block) => block.type === type)?.label ?? "Etapa";
    setNodes((items) => [
      ...items,
      {
        id,
        type: "b8t",
        position: { x: 180 + items.length * 30, y: 160 + items.length * 90 },
        data: {
          kind: type,
          title: label,
          text: "",
          label,
        },
      },
    ]);
    markDirty();
  }

  function deleteSelection() {
    if (selectedNode) {
      setNodes((items) => items.filter((node) => node.id !== selectedNode.id));
      setEdges((items) =>
        items.filter((edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id),
      );
    } else if (selectedEdge) {
      setEdges((items) => items.filter((edge) => edge.id !== selectedEdge.id));
    }
    setSelectedNode(null);
    setSelectedEdge(null);
    markDirty();
  }
  function duplicateSelection() {
    if (!selectedNode) return;
    const id = crypto.randomUUID();
    setNodes((items) => [
      ...items,
      {
        ...selectedNode,
        id,
        selected: false,
        position: { x: selectedNode.position.x + 40, y: selectedNode.position.y + 80 },
      },
    ]);
    markDirty();
  }

  async function layoutFlow(flowNodes: FlowNode[], flowEdges: Edge[]) {
    if (!flowNodes.length) return flowNodes;
    const graph = await elk.layout({
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "DOWN",
        "elk.spacing.nodeNode": "80",
        "elk.layered.spacing.nodeNodeBetweenLayers": "100",
      },
      children: flowNodes.map((node) => ({ id: node.id, width: 220, height: 96 })),
      edges: flowEdges.map((edge) => ({
        id: edge.id,
        sources: [edge.source],
        targets: [edge.target],
      })),
    });
    return flowNodes.map((node) => {
      const layout = graph.children?.find((item) => item.id === node.id);
      return {
        ...node,
        position: { x: layout?.x ?? node.position.x, y: layout?.y ?? node.position.y },
      };
    });
  }

  async function autoLayout() {
    if (!nodes.length) return;
    try {
      setNodes(await layoutFlow(nodes, edges));
      markDirty();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível organizar o fluxo: ${error.message}`
          : "Não foi possível organizar o fluxo.",
      );
    }
  }

  function documentFromEditor(): B8tDocument {
    return b8tDocumentSchema.parse({
      format: "b8t",
      version: "1.0",
      name,
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.data.kind as FlowType,
        position: n.position,
        data: n.data,
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        label:
          typeof e.label === "string"
            ? e.label
            : e.sourceHandle === "true" || e.sourceHandle === "false"
              ? e.sourceHandle
              : null,
        type: e.type ?? "smoothstep",
      })),
      metadata: { updatedAt: new Date().toISOString(), editor: "Fluxo B8T" },
    });
  }

  async function save() {
    if (!botId) {
      setSaveError("Selecione um bot antes de salvar.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const doc = documentFromEditor();
      const saved = await saveFn({
        data: { ...(flowId ? { id: flowId } : {}), botId, name, data: doc },
      });
      setFlowId(saved.id);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Não foi possível salvar o fluxo.");
    } finally {
      setSaving(false);
    }
  }

  async function removeFlow(id: string, flowName: string) {
    if (!window.confirm(`Excluir o fluxo "${flowName}" permanentemente?`)) return;
    try {
      await deleteFn({ data: { id } });
      if (flowId === id) {
        setFlowId(null);
        setNodes([]);
        setEdges([]);
      }
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo excluído.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir.");
    }
  }

  async function duplicateFlow(flow: B8tFlowRow) {
    if (!botId) return;
    try {
      const doc = { ...flow.data, name: `${flow.name} (cópia)` };
      const saved = await saveFn({ data: { botId: flow.bot_id, name: doc.name, data: doc } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      openFlow(saved);
      toast.success("Fluxo duplicado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível duplicar.");
    }
  }

  function exportFlow() {
    try {
      const doc = documentFromEditor();
      const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name.trim().replace(/[^a-z0-9-_]+/gi, "-") || "fluxo"}.b8t`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Fluxo inválido para exportação.");
    }
  }

  async function importFlow(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      toast.error("O arquivo excede o limite de 2 MB.");
      return;
    }
    try {
      const text = await file.text();
      if (text.length > 2 * 1024 * 1024) throw new Error("Arquivo excessivamente grande.");
      const parsed = b8tDocumentSchema.parse(JSON.parse(text));
      setName(parsed.name);
      setNodes(
        parsed.nodes.map((n) => ({
          id: n.id,
          type: "b8t",
          position: n.position,
          data: { ...n.data, kind: n.type },
        })),
      );
      setEdges(parsed.edges.map((e) => ({ ...e, type: e.type || "smoothstep" })) as Edge[]);
      setFlowId(null);
      setSelectedEdge(null);
      markDirty();
      toast.success("Fluxo importado. Salve para persistir.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Arquivo .b8t inválido.");
    }
  }

  async function runAI() {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    const requestMessages = [
      ...aiMessages.slice(-19),
      { role: "user" as const, content: aiPrompt.trim() },
    ];
    setAiMessages(requestMessages);
    setAiPrompt("");
    try {
      const result = await aiFn({
        data: { messages: requestMessages, current: nodes.length ? documentFromEditor() : null },
      });
      setAiMessages([...requestMessages, { role: "assistant", content: result.reply }]);
      if (result.document !== undefined && result.document !== null) {
        const doc = b8tDocumentSchema.parse(result.document);
        const generatedNodes = doc.nodes.map((node) => ({
          id: node.id,
          type: "b8t" as const,
          position: node.position,
          data: { ...node.data, kind: node.type },
        })) as FlowNode[];
        const generatedEdges = doc.edges.map((edge) => ({
          ...edge,
          type: edge.type || "smoothstep",
        })) as Edge[];
        setName(doc.name);
        setNodes(await layoutFlow(generatedNodes, generatedEdges));
        setEdges(generatedEdges);
        setSelectedNode(null);
        setSelectedEdge(null);
        markDirty();
      }
    } catch (error) {
      setAiMessages([
        ...requestMessages,
        {
          role: "assistant",
          content: error instanceof Error ? error.message : "Não consegui processar esse pedido.",
        },
      ]);
    } finally {
      setAiBusy(false);
    }
  }

  async function activate() {
    if (!flowId) {
      toast.error("Salve o fluxo antes de ativar.");
      return;
    }
    if (!botId) return;
    try {
      await activateFn({ data: { id: flowId, botId } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo ativo. O fluxo padrão deste bot foi suspenso.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ativar.");
    }
  }
  async function restoreDefault() {
    if (!botId) return;
    await deactivateFn({ data: { botId } });
    await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
    toast.success("Fluxo padrão restaurado.");
  }

  const testMessages = useMemo(
    () =>
      nodes
        .filter((n) =>
          ["start", "message", "buttons", "condition", "wait", "input", "action"].includes(
            n.data.kind,
          ),
        )
        .map((n) => String(n.data.text || n.data.title || n.data.kind)),
    [nodes],
  );

  function updateSelected(changes: Record<string, unknown>) {
    if (!selectedNode) return;
    setNodes((items) =>
      items.map((node) =>
        node.id === selectedNode.id ? { ...node, data: { ...node.data, ...changes } } : node,
      ),
    );
    setSelectedNode((node) => (node ? { ...node, data: { ...node.data, ...changes } } : node));
    markDirty();
    setSaveError("");
  }

  function updateSelectedEdge(label: string) {
    if (!selectedEdge) return;
    setEdges((items) =>
      items.map((edge) => (edge.id === selectedEdge.id ? { ...edge, label } : edge)),
    );
    setSelectedEdge((edge) => (edge ? { ...edge, label } : edge));
    markDirty();
  }

  return (
    <div className="flex h-[calc(100dvh-9.5rem)] min-h-[620px] flex-col gap-3">
      <PageHeader
        compact
        title="Automações"
        desc="Monte, conecte e teste o atendimento do seu bot."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setAiOpen(true)}>
              <WandSparkles className="size-4" /> Conversar com IA
            </Button>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" /> Importar
            </Button>
            <Button variant="outline" size="sm" onClick={exportFlow}>
              <Download className="size-4" /> Exportar
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              <Save className="size-4" /> {saving ? "Salvando…" : "Salvar"}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".b8t,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFlow(file);
                e.currentTarget.value = "";
              }}
            />
          </div>
        }
      />
      {(saveError || dirty || (!saving && flowId)) && (
        <p
          role={saveError ? "alert" : "status"}
          className={`-mt-2 text-sm ${saveError ? "text-destructive" : dirty ? "text-amber-500" : "text-emerald-500"}`}
        >
          {saveError
            ? `Erro ao salvar — ${saveError}`
            : dirty
              ? "Há alterações que ainda não foram salvas."
              : "Alterações salvas."}
        </p>
      )}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[270px_minmax(0,1fr)_320px] xl:grid-cols-[290px_minmax(0,1fr)_340px]">
        <aside className="min-h-0 max-h-40 overflow-y-auto rounded-2xl border bg-card p-3 lg:max-h-none">
          <p className="mb-3 hidden text-[11px] font-bold uppercase tracking-wider text-muted-foreground lg:block">
            Fluxos
          </p>
          <Button size="sm" className="mb-3 w-full" variant="outline" onClick={newFlow}>
            <Plus className="size-4" /> Novo fluxo
          </Button>
          <div className="hidden space-y-1 lg:block">
            {flows.map((flow) => (
              <div
                key={flow.id}
                className={`group flex items-center rounded-lg border p-2 ${flowId === flow.id ? "border-primary/30 bg-primary/10" : "border-transparent hover:bg-accent"}`}
              >
                <button className="min-w-0 flex-1 text-left" onClick={() => openFlow(flow)}>
                  <span className="block truncate text-sm font-medium">{flow.name}</span>
                  {flow.active && (
                    <span className="text-[10px] font-bold text-emerald-500">ATIVO</span>
                  )}
                </button>
                <button
                  title="Duplicar"
                  onClick={() => void duplicateFlow(flow)}
                  className="p-1 text-muted-foreground hover:text-primary"
                >
                  <Copy className="size-3.5" />
                </button>
                <button
                  title="Excluir"
                  onClick={() => void removeFlow(flow.id, flow.name)}
                  className="p-1 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            {!isPending && !flows.length && (
              <p className="p-3 text-xs text-muted-foreground">Nenhum fluxo criado.</p>
            )}
          </div>
          <p className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Blocos
          </p>
          <div className="grid grid-cols-4 gap-2 lg:grid-cols-2">
            {blockTypes.map((block) => (
              <button
                key={block.type}
                onClick={() => addBlock(block.type)}
                className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border bg-background/50 text-[10px] hover:border-primary/40 hover:bg-primary/5 lg:min-h-16 lg:text-[11px]"
              >
                <block.icon className="size-4 text-primary" />
                {block.label}
              </button>
            ))}
          </div>
        </aside>

        <div className="relative min-h-[55dvh] overflow-hidden rounded-2xl border bg-[#0b1019] lg:min-h-[480px]">
          <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-2">
            <select
              className="h-9 max-w-44 rounded-lg border border-border bg-card px-2 text-xs"
              value={botId}
              onChange={(e) => setBotId(e.target.value)}
            >
              <option value="">Selecione o bot</option>
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  @{bot.username}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" onClick={() => void autoLayout()}>
              <LayoutGrid className="size-4" /> Organizar
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setTestStep(0);
                setTestOpen(true);
              }}
            >
              <Play className="size-4" /> Testar
            </Button>
          </div>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              setSelectedNode(node);
              setSelectedEdge(null);
            }}
            onEdgeClick={(_, edge) => {
              setSelectedEdge(edge);
              setSelectedNode(null);
            }}
            onPaneClick={() => {
              setSelectedNode(null);
              setSelectedEdge(null);
            }}
            fitView
            multiSelectionKeyCode="Shift"
            deleteKeyCode={["Delete", "Backspace"]}
            snapToGrid
            snapGrid={[15, 15]}
            defaultEdgeOptions={{ type: "smoothstep", animated: true }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={18} size={1} color="#263042" />
            <MiniMap className="!hidden sm:!block" />
            <Controls />
          </ReactFlow>
        </div>

        <aside className="min-h-0 max-h-60 overflow-y-auto rounded-2xl border bg-card p-3 lg:max-h-none">
          <div className="mb-3">
            <Label htmlFor="flow-name">Nome do fluxo</Label>
            <Input
              id="flow-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                markDirty();
              }}
            />
          </div>
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Propriedades</p>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" onClick={duplicateSelection}>
                    <Copy className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" onClick={deleteSelection}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Título</Label>
                <Input
                  value={String(selectedNode.data.title ?? "")}
                  onChange={(e) => updateSelected({ title: e.target.value })}
                />
              </div>
              {["message", "input"].includes(String(selectedNode.data.kind)) && (
                <div className="space-y-1">
                  <Label>Mensagem</Label>
                  <Textarea
                    rows={4}
                    value={String(selectedNode.data.text ?? "")}
                    onChange={(e) => updateSelected({ text: e.target.value })}
                  />
                </div>
              )}
              {["image", "video", "audio", "document"].includes(String(selectedNode.data.kind)) && (
                <>
                  <div className="space-y-1">
                    <Label>URL do arquivo</Label>
                    <Input
                      type="url"
                      value={String(selectedNode.data.url ?? "")}
                      onChange={(e) => updateSelected({ url: e.target.value })}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Legenda</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(e) => updateSelected({ text: e.target.value })}
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "redirect" && (
                <>
                  <div className="space-y-1">
                    <Label>Mensagem</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(e) => updateSelected({ text: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Texto do botão</Label>
                    <Input
                      value={String(selectedNode.data.buttonText ?? "Abrir link")}
                      onChange={(e) => updateSelected({ buttonText: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Link HTTPS</Label>
                    <Input
                      type="url"
                      value={String(selectedNode.data.url ?? "")}
                      onChange={(e) => updateSelected({ url: e.target.value })}
                      placeholder="https://..."
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "input" && (
                <div className="space-y-1">
                  <Label>Salvar resposta na variável</Label>
                  <Input
                    value={String(selectedNode.data.variable ?? "answer")}
                    onChange={(e) => updateSelected({ variable: e.target.value })}
                  />
                </div>
              )}
              {selectedNode.data.kind === "condition" && (
                <>
                  <div className="space-y-1">
                    <Label>Variável a verificar</Label>
                    <Input
                      value={String(selectedNode.data.variable ?? "")}
                      onChange={(e) => updateSelected({ variable: e.target.value })}
                      placeholder="answer (vazio = mensagem recebida)"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Comparação</Label>
                    <select
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={String(selectedNode.data.operator ?? "equals")}
                      onChange={(e) => updateSelected({ operator: e.target.value })}
                    >
                      <option value="equals">É igual a</option>
                      <option value="notEquals">É diferente de</option>
                      <option value="contains">Contém</option>
                      <option value="startsWith">Começa com</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Valor esperado</Label>
                    <Input
                      value={String(selectedNode.data.value ?? "")}
                      onChange={(e) => updateSelected({ value: e.target.value })}
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "buttons" && (
                <div className="space-y-1">
                  <Label>Botões (um por linha)</Label>
                  <Textarea
                    rows={5}
                    value={String(selectedNode.data.buttons ?? "")}
                    onChange={(e) => updateSelected({ buttons: e.target.value })}
                  />
                </div>
              )}
              {selectedNode.data.kind === "wait" && (
                <div className="space-y-1">
                  <Label>Segundos</Label>
                  <Input
                    type="number"
                    min="1"
                    value={String(selectedNode.data.seconds ?? 5)}
                    onChange={(e) => updateSelected({ seconds: Number(e.target.value) })}
                  />
                </div>
              )}
              {selectedNode.data.kind === "action" && (
                <>
                  <div className="space-y-1">
                    <Label>Ação</Label>
                    <select
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={String(selectedNode.data.action ?? "create_payment")}
                      onChange={(e) =>
                        updateSelected({
                          action: e.target.value,
                          provider: e.target.value === "create_payment" ? "pix" : null,
                        })
                      }
                    >
                      <option value="create_payment">Criar cobrança Pix</option>
                      <option value="create_plan_checkout">Checkout de plano (EUR)</option>
                    </select>
                  </div>
                  {selectedNode.data.action === "create_plan_checkout" ? (
                    <>
                      <div className="space-y-1">
                        <Label>Plano (nome exato)</Label>
                        <select
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={String(selectedNode.data.planName ?? "")}
                          onChange={(e) => updateSelected({ planName: e.target.value })}
                        >
                          <option value="">Selecione um plano</option>
                          {plans.map((plan) => (
                            <option key={plan.id} value={plan.name}>
                              {plan.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label>Preço esperado (EUR)</Label>
                        <Input
                          type="number"
                          min="1"
                          step="0.01"
                          value={
                            selectedNode.data.expectedPriceCents == null
                              ? ""
                              : (Number(selectedNode.data.expectedPriceCents) / 100).toFixed(2)
                          }
                          onChange={(e) =>
                            updateSelected({
                              expectedPriceCents: e.target.value
                                ? Math.round(Number(e.target.value) * 100)
                                : null,
                            })
                          }
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Confere o preço configurado no plano e usa o gateway Lustify. O acesso é
                        liberado pelo webhook somente após a confirmação do pagamento.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <Label>Valor (R$)</Label>
                        <Input
                          type="number"
                          min="1"
                          step="0.01"
                          value={(Number(selectedNode.data.amountCents ?? 0) / 100).toFixed(2)}
                          onChange={(e) =>
                            updateSelected({
                              amountCents: Math.round(Number(e.target.value) * 100),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Descrição da cobrança</Label>
                        <Input
                          value={String(selectedNode.data.description ?? "")}
                          onChange={(e) => updateSelected({ description: e.target.value })}
                          placeholder="Acesso ao conteúdo premium"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Plano liberado após a confirmação</Label>
                        <select
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={String(selectedNode.data.planId ?? "")}
                          onChange={(e) => updateSelected({ planId: e.target.value || null })}
                        >
                          <option value="">Sem entrega automática</option>
                          {plans.map((plan) => (
                            <option key={plan.id} value={plan.id}>
                              {plan.name} · {(Number(plan.price_cents) / 100).toFixed(2)} R$
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold">Configurar conexão</p>
              <div className="space-y-1">
                <Label>Rótulo da saída</Label>
                <Input
                  value={String(selectedEdge.label ?? "")}
                  onChange={(e) => updateSelectedEdge(e.target.value)}
                  placeholder="Ex.: Quero o plano mensal"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Use o mesmo texto do botão para direcionar a resposta. Nas condições, mantenha
                “true” ou “false”.
              </p>
              <Button className="w-full" variant="outline" onClick={deleteSelection}>
                <Trash2 className="size-4" /> Excluir conexão
              </Button>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
              Selecione um bloco ou conexão para editar.
            </p>
          )}
          <div className="mt-4 space-y-2 border-t pt-4">
            <Button className="w-full" onClick={() => void activate()}>
              <Play className="size-4" /> Ativar neste bot
            </Button>
            <Button className="w-full" variant="outline" onClick={() => void restoreDefault()}>
              <CircleStop className="size-4" /> Restaurar fluxo padrão
            </Button>
          </div>
        </aside>
      </div>

      <Dialog open={aiOpen} onOpenChange={setAiOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <WandSparkles className="size-5 text-primary" /> Assistente de automações
            </DialogTitle>
          </DialogHeader>
          <div
            className="flex min-h-56 max-h-80 flex-col gap-3 overflow-y-auto rounded-xl border bg-muted/20 p-4"
            aria-live="polite"
          >
            {!aiMessages.length && (
              <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-card p-3 text-sm text-muted-foreground">
                Me conte o que você quer automatizar. Posso tirar dúvidas, criar um fluxo ou ajustar
                o que já está aberto. Vou manter o fluxo atual como contexto.
              </p>
            )}
            {aiMessages.map((message, index) => (
              <p
                key={`${index}-${message.role}`}
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl p-3 text-sm ${message.role === "user" ? "ml-auto rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm bg-card"}`}
              >
                {message.content}
              </p>
            ))}
            {aiBusy && (
              <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-card p-3 text-sm text-muted-foreground">
                Estou pensando no melhor jeito de montar isso…
              </p>
            )}
          </div>
          <Textarea
            rows={3}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void runAI();
            }}
            placeholder="Ex.: Quero vender um plano VIP, cobrar no Pix e liberar o conteúdo após a confirmação. (Ctrl + Enter para enviar)"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAiOpen(false)}>
              Fechar
            </Button>
            <Button disabled={aiBusy || aiPrompt.trim().length < 3} onClick={() => void runAI()}>
              {aiBusy ? (
                "Enviando…"
              ) : (
                <>
                  <Send className="size-4" /> Enviar
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Teste do fluxo</DialogTitle>
          </DialogHeader>
          {testMessages.length ? (
            <div className="space-y-3">
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-xs uppercase text-muted-foreground">
                  Etapa {testStep + 1} de {testMessages.length}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm">{testMessages[testStep]}</p>
              </div>
              <div className="flex justify-between">
                <Button
                  variant="outline"
                  disabled={testStep === 0}
                  onClick={() => setTestStep((v) => v - 1)}
                >
                  Anterior
                </Button>
                <Button
                  disabled={testStep >= testMessages.length - 1}
                  onClick={() => setTestStep((v) => v + 1)}
                >
                  Próxima
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Adicione blocos ao fluxo para testar.</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
