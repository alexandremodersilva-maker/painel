import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeChangeset,
  type EdgeChangeset,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Image,
  LayoutGrid,
  MessageSquare,
  Plus,
  Play,
  Save,
  ShoppingBag,
  Settings2,
  Trash2,
  Upload,
  WandSparkles,
  X,
  CircleStop,
  Clock3,
  GitBranch,
  Link as LinkIcon,
  FileText,
  Volume2,
  Video,
  MousePointerClick,
  TextCursorInput,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  activateB8tFlow,
  deactivateB8tFlows,
  deleteB8tFlow,
  listB8tFlows,
  saveB8tFlow,
  b8tDocumentSchema,
  validateRunnableB8tFlow,
  type B8tDocument,
} from "@/lib/b8t/functions";
import {
  applyBotSettingsFromAI,
  generateB8tWithAI,
  generateBotSettingsWithAI,
  type BotSettingsPatch,
} from "@/lib/b8t/ai.functions";

export const Route = createFileRoute("/_authenticated/fluxos")({
  head: () => ({ meta: [{ title: "Fluxo B8T — TigerBot" }] }),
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
  | "products"
  | "condition"
  | "wait"
  | "input"
  | "action"
  | "redirect";
type FlowNodeData = Record<string, unknown> & {
  kind: FlowType;
  title?: unknown;
  text?: unknown;
  label?: unknown;
  url?: unknown;
  buttons?: unknown;
  planIds?: unknown;
  variable?: unknown;
  operator?: unknown;
  value?: unknown;
  seconds?: unknown;
  action?: unknown;
  amountCents?: unknown;
  description?: unknown;
  provider?: unknown;
};
type FlowNode = Node<FlowNodeData>;
type AiHistoryTurn = { role: "user" | "assistant"; content: string };
type B8tFlowRecord = {
  id: string;
  bot_id: string;
  name: string;
  active: boolean;
  data: B8tDocument;
  created_at: string;
  updated_at: string;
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
  { type: "products", label: "Produtos", icon: ShoppingBag, color: "emerald" },
  { type: "condition", label: "Condição", icon: GitBranch, color: "orange" },
  { type: "wait", label: "Espera", icon: Clock3, color: "slate" },
  { type: "input", label: "Entrada", icon: TextCursorInput, color: "pink" },
  { type: "action", label: "Ação", icon: Zap, color: "yellow" },
  { type: "redirect", label: "Redirecionar", icon: LinkIcon, color: "teal" },
];

function B8tNode({ data, selected }: { data: FlowNodeData; selected?: boolean }) {
  const meta = blockTypes.find((item) => item.type === data.kind) ?? blockTypes[0];
  if (!meta) return null;
  const Icon = meta.icon;
  const accent = {
    start: "#34d399",
    message: "#60a5fa",
    image: "#a78bfa",
    video: "#fb7185",
    audio: "#fbbf24",
    document: "#22d3ee",
    buttons: "#818cf8",
    products: "#34d399",
    condition: "#fb923c",
    wait: "#94a3b8",
    input: "#f472b6",
    action: "#facc15",
    redirect: "#2dd4bf",
  }[data.kind];
  return (
    <div
      className={`b8t-node min-w-[210px] rounded-xl border border-l-[3px] bg-card px-3 py-2.5 text-card-foreground shadow-xl ${selected ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
      style={{ borderLeftColor: accent }}
    >
      {data.kind !== "start" && (
        <Handle
          type="target"
          position={Position.Top}
          className="!h-5 !w-5 !border-[3px] !border-[#11151c] !bg-primary transition-transform hover:!scale-125"
        />
      )}
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {meta.label}
          </p>
          <p className="max-w-[170px] truncate text-sm font-semibold text-slate-100">
            {String(data.title || data.text || data.label || "Sem conteúdo")}
          </p>
        </div>
      </div>
      {data.kind !== "redirect" && (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!h-5 !w-5 !border-[3px] !border-[#11151c] !bg-primary transition-transform hover:!scale-125"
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
  const botSettingsAiFn = useServerFn(generateBotSettingsWithAI);
  const applyBotSettingsFn = useServerFn(applyBotSettingsFromAI);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaFileRef = useRef<HTMLInputElement>(null);

  const { data: flows = [], error: flowsError } = useQuery<B8tFlowRecord[]>({
    queryKey: ["b8t-flows"],
    queryFn: () => listFn(),
  });
  const [botId, setBotId] = useState("");
  const [bots, setBots] = useState<BotOption[]>([]);
  const [flowId, setFlowId] = useState<string | null>(null);
  const [name, setName] = useState("Meu fluxo");
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<FlowNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [connectionMode, setConnectionMode] = useState(false);
  const [connectionSourceId, setConnectionSourceId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMode, setAiMode] = useState<"flow" | "settings">("flow");
  const [aiHistory, setAiHistory] = useState<AiHistoryTurn[]>([]);
  const [aiClarification, setAiClarification] = useState<{
    question: string;
    options: string[];
  } | null>(null);
  const [settingsProposal, setSettingsProposal] = useState<{
    botId: string;
    expectedUpdatedAt: string;
    changes: BotSettingsPatch;
  } | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testStep, setTestStep] = useState(0);
  const { data: availableProducts = [], error: productsError } = useQuery({
    queryKey: ["b8t-flow-products", botId],
    enabled: Boolean(botId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("plans")
        .select("id,name,description,price_cents,duration_days,position,bot_ids")
        .eq("active", true)
        .contains("bot_ids", [botId])
        .order("position")
        .order("price_cents");
      if (error) throw error;
      return data ?? [];
    },
  });
  const currentFlow = flows.find((flow) => flow.id === flowId);

  useEffect(() => {
    supabase
      .from("bots")
      .select("id,name,username")
      .order("created_at")
      .then(({ data, error }) => {
        if (error) {
          toast.error(`Não foi possível carregar os bots: ${error.message}`);
          return;
        }
        setBots(data ?? []);
        setBotId((current) => current || data?.[0]?.id || "");
      });
  }, []);

  useEffect(() => {
    if (flowsError) toast.error(`Não foi possível carregar os fluxos: ${flowsError.message}`);
  }, [flowsError]);

  useEffect(() => {
    if (productsError)
      toast.error(`Não foi possível carregar os produtos: ${productsError.message}`);
  }, [productsError]);

  useEffect(() => {
    const firstFlow = flows[0];
    if (!flowId && firstFlow) openFlow(firstFlow);
  }, [flows, flowId]);

  useEffect(() => {
    if (!connectionMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConnectionMode(false);
        setConnectionSourceId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [connectionMode]);

  function openFlow(flow: B8tFlowRecord) {
    const doc = flow.data;
    setFlowId(flow.id);
    setBotId(flow.bot_id);
    setName(flow.name);
    setNodes(
      (doc.nodes ?? []).map((n) => ({
        id: n.id,
        type: "b8t",
        position: n.position,
        data: { ...n.data, kind: n.type },
      })),
    );
    setEdges(
      (doc.edges ?? []).map((edge) => ({
        ...edge,
        type: edge.type || "smoothstep",
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
      })) as Edge[],
    );
    setSelectedNode(null);
    setSelectedEdge(null);
    setConnectionMode(false);
    setConnectionSourceId(null);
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
    setConnectionMode(false);
    setConnectionSourceId(null);
    setDirty(true);
  }

  function loadHotTemplate() {
    if (
      dirty &&
      !window.confirm("Descartar as alterações não salvas e carregar o modelo HOT PREMIUM?")
    )
      return;
    const doc: B8tDocument = {
      format: "b8t",
      version: "1.0",
      name: "HOT PREMIUM — Vendas",
      metadata: {
        locale: "pt-BR",
        template: "hot-premium-sales",
        note: "Configure os produtos reais, o checkout e o atendimento antes de ativar.",
      },
      nodes: [
        { id: "start", type: "start", position: { x: 300, y: 0 }, data: { title: "Início" } },
        {
          id: "age_gate",
          type: "buttons",
          position: { x: 300, y: 140 },
          data: {
            title: "Acesso 18+",
            text: "Bem-vindo(a)! Este espaço é exclusivo para maiores de 18 anos. Confirme sua idade para continuar.",
            buttons: "Tenho 18 anos ou mais\nSou menor de 18",
          },
        },
        {
          id: "age_denied",
          type: "message",
          position: { x: 650, y: 300 },
          data: { title: "Acesso encerrado", text: "Este espaço é restrito a maiores de 18 anos." },
        },
        {
          id: "welcome",
          type: "message",
          position: { x: 300, y: 300 },
          data: {
            title: "Boas-vindas",
            text: "Uma experiência privada, curada com atenção aos detalhes. A confirmação de idade é autodeclaração e não substitui qualquer verificação exigida. Conheça as opções e escolha a que combina com você.",
          },
        },
        {
          id: "products",
          type: "products",
          position: { x: 300, y: 460 },
          data: {
            title: "Planos disponíveis",
            text: "Selecione um produto para ver o checkout seguro:",
            ...(availableProducts.length
              ? { planIds: availableProducts.map((product) => product.id) }
              : {}),
          },
        },
        {
          id: "checkout_next",
          type: "message",
          position: { x: 300, y: 640 },
          data: {
            title: "Próximo passo",
            text: "O acesso só é liberado após a confirmação do pagamento. Se precisar de ajuda, fale com o suporte oficial.",
          },
        },
      ],
      edges: [
        { id: "e-start-age", source: "start", target: "age_gate", type: "smoothstep" },
        {
          id: "e-age-yes",
          source: "age_gate",
          target: "welcome",
          label: "Tenho 18 anos ou mais",
          type: "smoothstep",
        },
        {
          id: "e-age-no",
          source: "age_gate",
          target: "age_denied",
          label: "Sou menor de 18",
          type: "smoothstep",
        },
        { id: "e-welcome-products", source: "welcome", target: "products", type: "smoothstep" },
        { id: "e-products-next", source: "products", target: "checkout_next", type: "smoothstep" },
      ],
    };
    setFlowId(null);
    setName(doc.name);
    setNodes(
      doc.nodes.map((node) => ({
        id: node.id,
        type: "b8t",
        position: node.position,
        data: { ...node.data, kind: node.type },
      })),
    );
    setEdges(
      doc.edges.map((edge) => ({
        ...edge,
        type: edge.type || "smoothstep",
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
      })) as Edge[],
    );
    setSelectedNode(null);
    setSelectedEdge(null);
    setDirty(true);
    setAiPrompt("");
  }

  function markDirty() {
    setDirty(true);
  }

  const onNodesChange = useCallback(
    (changes: NodeChangeset<FlowNode>) => {
      const changeList = Array.from(changes);
      setNodes((items) => changes.applyTo(items));
      if (changeList.some((change) => change.type === "remove" && change.id === selectedNode?.id)) {
        setSelectedNode(null);
      }
      if (changeList.some((change) => change.type !== "select")) markDirty();
    },
    [selectedNode],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<Edge>) => {
      const changeList = Array.from(changes);
      setEdges((items) => changes.applyTo(items));
      if (changeList.some((change) => change.type === "remove" && change.id === selectedEdge?.id)) {
        setSelectedEdge(null);
      }
      if (changeList.some((change) => change.type !== "select")) markDirty();
    },
    [selectedEdge],
  );
  const onConnect = useCallback((connection: Connection) => {
    const edge: Edge = {
      ...connection,
      id: crypto.randomUUID(),
      type: "smoothstep",
      animated: true,
      style: { stroke: "#a78bfa", strokeWidth: 2.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
    };
    setEdges((items) => addEdge(edge, items));
    markDirty();
  }, []);

  function addBlock(type: FlowType) {
    const id = crypto.randomUUID();
    const newNode: FlowNode = {
      id,
      type: "b8t",
      position: { x: 180 + nodes.length * 30, y: 160 + nodes.length * 90 },
      data: {
        kind: type,
        title: blockTypes.find((block) => block.type === type)?.label,
        text: "",
        label: blockTypes.find((block) => block.type === type)?.label,
      },
    };
    setNodes((items) => [...items, newNode]);
    setSelectedNode(newNode);
    setSelectedEdge(null);
    setDirty(true);
  }

  function connectClickedNode(node: FlowNode) {
    if (!connectionMode) return false;
    if (!connectionSourceId) {
      setConnectionSourceId(node.id);
      setSelectedNode(node);
      setSelectedEdge(null);
      toast.info("Origem selecionada. Agora clique no bloco de destino.");
      return true;
    }
    if (connectionSourceId === node.id) {
      toast.error("Escolha outro bloco como destino.");
      return true;
    }
    const edge: Edge = {
      id: crypto.randomUUID(),
      source: connectionSourceId,
      target: node.id,
      type: "smoothstep",
      animated: true,
      style: { stroke: "#a78bfa", strokeWidth: 2.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
    };
    setEdges((items) => addEdge(edge, items));
    setSelectedEdge(edge);
    setSelectedNode(null);
    setConnectionSourceId(null);
    setConnectionMode(false);
    setDirty(true);
    toast.success("Ligação criada. Se necessário, ajuste o rótulo no painel.");
    return true;
  }

  function deleteSelection() {
    if (selectedNode) {
      const id = selectedNode.id;
      setNodes((items) => items.filter((node) => node.id !== id));
      setEdges((items) => items.filter((edge) => edge.source !== id && edge.target !== id));
    }
    setSelectedNode(null);
    setSelectedEdge(null);
    setDirty(true);
  }

  function deleteSelectedEdge() {
    if (!selectedEdge) return;
    setEdges((items) => items.filter((edge) => edge.id !== selectedEdge.id));
    setSelectedEdge(null);
    setDirty(true);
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
    setDirty(true);
  }

  async function autoLayout() {
    if (!nodes.length) return;
    const graph = await elk.layout({
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "DOWN",
        "elk.spacing.nodeNode": "70",
      },
      children: nodes.map((n) => ({ id: n.id, width: 190, height: 90 })),
      edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
    });
    setNodes((items) =>
      items.map((node) => {
        const layout = graph.children?.find((item) => item.id === node.id);
        return {
          ...node,
          position: { x: layout?.x ?? node.position.x, y: layout?.y ?? node.position.y },
        };
      }),
    );
    setDirty(true);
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
        label: typeof e.label === "string" ? e.label : null,
        type: e.type ?? "smoothstep",
      })),
      metadata: { updatedAt: new Date().toISOString(), editor: "Fluxo B8T" },
    });
  }

  async function save() {
    if (!botId) {
      toast.error("Selecione um bot antes de salvar.");
      return;
    }
    setSaving(true);
    try {
      const doc = documentFromEditor();
      const saved = await saveFn({
        data: { ...(flowId ? { id: flowId } : {}), botId, name, data: doc },
      });
      setFlowId(saved.id);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo salvo no banco.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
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
        setSelectedNode(null);
        setSelectedEdge(null);
      }
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo excluído.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir.");
    }
  }

  async function duplicateFlow(flow: B8tFlowRecord) {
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
      setEdges(
        parsed.edges.map((edge) => ({
          ...edge,
          type: edge.type || "smoothstep",
          animated: true,
          markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
        })) as Edge[],
      );
      setFlowId(null);
      setSelectedNode(null);
      setSelectedEdge(null);
      setDirty(true);
      toast.success("Fluxo importado. Salve para persistir.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Arquivo .b8t inválido.");
    }
  }

  async function runAI() {
    if (!aiPrompt.trim()) return;
    if (!botId) {
      toast.error("Selecione o bot para a IA consultar os produtos disponíveis.");
      return;
    }
    const userMessage = aiPrompt.trim();
    setAiBusy(true);
    try {
      const response = await aiFn({
        data: {
          prompt: userMessage,
          botId,
          current: nodes.length ? documentFromEditor() : null,
          history: aiHistory,
        },
      });
      if (response.status === "clarification") {
        const nextHistory: AiHistoryTurn[] = [
          ...aiHistory,
          { role: "user", content: userMessage },
          { role: "assistant", content: response.question },
        ];
        setAiHistory(nextHistory.slice(-12));
        setAiClarification({ question: response.question, options: response.options });
        setAiPrompt("");
        return;
      }
      const doc = response.flow;
      setName(doc.name);
      setNodes(
        doc.nodes.map((n) => ({
          id: n.id,
          type: "b8t",
          position: n.position,
          data: { ...n.data, kind: n.type },
        })),
      );
      setEdges(
        doc.edges.map((edge) => ({
          ...edge,
          type: edge.type || "smoothstep",
          animated: true,
          markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
        })) as Edge[],
      );
      setSelectedNode(null);
      setSelectedEdge(null);
      setDirty(true);
      setAiClarification(null);
      setAiHistory([]);
      setAiPrompt("");
      if (response.settingsProposal) {
        setSettingsProposal(response.settingsProposal);
        toast.success("Fluxo pronto. Revise também a proposta de botão antes de aplicá-la.");
      } else {
        setAiOpen(false);
        toast.success("Fluxo completo criado pela IA.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar com IA.");
    } finally {
      setAiBusy(false);
    }
  }

  async function proposeBotSettings() {
    if (!aiPrompt.trim()) return;
    if (!botId) {
      toast.error("Selecione o bot que a IA deve configurar.");
      return;
    }
    setAiBusy(true);
    try {
      const proposal = await botSettingsAiFn({ data: { prompt: aiPrompt, botId } });
      setSettingsProposal(proposal);
      toast.success("Proposta pronta. Revise as alterações antes de aplicar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar a proposta.");
    } finally {
      setAiBusy(false);
    }
  }

  async function applyBotSettingsProposal() {
    if (!settingsProposal || settingsProposal.botId !== botId) {
      toast.error("A proposta não corresponde ao bot selecionado. Gere outra proposta.");
      return;
    }
    if (!window.confirm("Aplicar estas alterações nas configurações deste bot?")) return;
    setAiBusy(true);
    try {
      await applyBotSettingsFn({ data: settingsProposal });
      await qc.invalidateQueries({ queryKey: ["bots"] });
      setSettingsProposal(null);
      setAiOpen(false);
      toast.success("Configurações do bot atualizadas.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível aplicar as alterações.",
      );
    } finally {
      setAiBusy(false);
    }
  }

  function formatSettingsProposalValue(key: string, value: unknown) {
    if (key === "featured_plan_id") {
      if (value === null) return "Remover o produto em destaque";
      const product = availableProducts.find((item) => item.id === value);
      return product ? `${product.name} (${product.id})` : String(value);
    }
    if (typeof value === "boolean") return value ? "Ativado" : "Desativado";
    if (key.endsWith("_button_style")) {
      return (
        ({ primary: "Azul", success: "Verde", danger: "Vermelho" } as Record<string, string>)[
          String(value)
        ] ?? String(value)
      );
    }
    return value === null ? "Limpar campo" : String(value);
  }

  async function activate() {
    if (!flowId) {
      toast.error("Salve o fluxo antes de ativar.");
      return;
    }
    if (!botId) return;
    try {
      const issues = validateRunnableB8tFlow(documentFromEditor());
      if (issues.length) {
        toast.error(`Não é possível ativar: ${issues[0]}`);
        return;
      }
      await activateFn({ data: { id: flowId, botId } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo ativo. O fluxo padrão deste bot foi suspenso.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ativar.");
    }
  }
  async function restoreDefault() {
    if (!botId) return;
    try {
      await deactivateFn({ data: { botId } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo padrão restaurado.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível restaurar o fluxo padrão.",
      );
    }
  }

  const testMessages = useMemo(
    () =>
      nodes
        .filter((node) =>
          [
            "start",
            "message",
            "buttons",
            "products",
            "condition",
            "wait",
            "input",
            "action",
          ].includes(node.data.kind),
        )
        .map((node) => String(node.data.text || node.data.title || node.data.kind)),
    [nodes],
  );

  function updateSelected(changes: Partial<FlowNodeData>) {
    if (!selectedNode) return;
    setNodes((items) =>
      items.map((node) =>
        node.id === selectedNode.id ? { ...node, data: { ...node.data, ...changes } } : node,
      ),
    );
    setSelectedNode((node) => (node ? { ...node, data: { ...node.data, ...changes } } : node));
    setDirty(true);
  }

  function updateSelectedEdge(label: string) {
    if (!selectedEdge) return;
    setEdges((items) =>
      items.map((edge) => (edge.id === selectedEdge.id ? { ...edge, label } : edge)),
    );
    setSelectedEdge((edge) => (edge ? { ...edge, label } : edge));
    setDirty(true);
  }

  async function uploadMedia(file?: File) {
    if (!file || !selectedNode) return;
    const kind = String(selectedNode.data.kind);
    const rules: Record<string, { types: string[]; maxBytes: number; message: string }> = {
      image: {
        types: ["image/jpeg", "image/png", "image/webp"],
        maxBytes: 10 * 1024 * 1024,
        message: "Use JPG, PNG ou WebP de até 10 MB.",
      },
      video: {
        types: ["video/mp4", "video/webm"],
        maxBytes: 50 * 1024 * 1024,
        message: "Use MP4 ou WebM de até 50 MB.",
      },
      audio: {
        types: ["audio/mpeg", "audio/mp3", "audio/ogg", "audio/mp4", "audio/wav"],
        maxBytes: 50 * 1024 * 1024,
        message: "Use MP3, OGG, M4A ou WAV de até 50 MB.",
      },
      document: {
        types: [],
        maxBytes: 50 * 1024 * 1024,
        message: "O documento deve ter até 50 MB.",
      },
    };
    const rule = rules[kind];
    if (
      !rule ||
      (rule.types.length > 0 && !rule.types.includes(file.type)) ||
      file.size > rule.maxBytes
    ) {
      toast.error(rule?.message ?? "Tipo de mídia não suportado.");
      return;
    }
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Entre na sua conta para enviar mídia.");
      const extension = file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? "";
      const path = `${userData.user.id}/flows/${crypto.randomUUID()}${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("bot-media")
        .upload(path, file, { contentType: file.type || "application/octet-stream" });
      if (uploadError) throw uploadError;
      const previousPath = String(selectedNode.data.url ?? "");
      updateSelected({ url: path });
      if (previousPath.startsWith(`${userData.user.id}/flows/`) && previousPath !== path) {
        const { error: removeError } = await supabase.storage
          .from("bot-media")
          .remove([previousPath]);
        if (removeError) {
          console.error("Could not remove replaced flow media", removeError);
          toast.error("Mídia enviada, mas não foi possível remover o arquivo anterior.");
        }
      }
      toast.success("Mídia enviada para o fluxo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a mídia.");
    }
  }

  return (
    <div className="b8t-studio flex h-full min-h-0 flex-col gap-2 rounded-xl p-2 text-foreground">
      <header className="flex shrink-0 items-center gap-2 overflow-x-auto rounded-xl border border-border bg-card p-2 text-card-foreground shadow-sm">
        <strong className="shrink-0 px-1 text-sm font-bold tracking-wide">FLUXO STUDIO</strong>
        <select
          aria-label="Selecionar fluxo"
          className="h-9 max-w-44 rounded-lg border border-border bg-background px-2 text-xs"
          value={flowId ?? "__new__"}
          onChange={(event) => {
            if (event.target.value === "__new__") newFlow();
            else {
              const flow = flows.find((item) => item.id === event.target.value);
              if (flow) openFlow(flow);
            }
          }}
        >
          <option value="__new__">{flowId ? "Novo fluxo…" : "Novo fluxo"}</option>
          {flows.map((flow) => (
            <option key={flow.id} value={flow.id}>
              {flow.active ? `● ${flow.name} (ativo)` : flow.name}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" onClick={newFlow}>
          <Plus className="size-4" /> Novo
        </Button>
        <Button size="sm" variant="outline" onClick={loadHotTemplate}>
          Modelo HOT
        </Button>
        {currentFlow && (
          <>
            <Button
              size="icon"
              variant="outline"
              title="Duplicar fluxo"
              onClick={() => void duplicateFlow(currentFlow)}
            >
              <Copy className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              title="Excluir fluxo"
              onClick={() => void removeFlow(currentFlow.id, currentFlow.name)}
            >
              <Trash2 className="size-4" />
            </Button>
          </>
        )}
        <Input
          aria-label="Nome do fluxo"
          className="h-9 w-36 shrink-0"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setDirty(true);
          }}
        />
        <select
          aria-label="Bot deste fluxo"
          className="h-9 max-w-40 shrink-0 rounded-lg border border-border bg-background px-2 text-xs"
          value={botId}
          onChange={(event) => {
            setBotId(event.target.value);
            setSettingsProposal(null);
            setDirty(true);
          }}
        >
          <option value="">Selecione o bot</option>
          {bots.map((bot) => (
            <option key={bot.id} value={bot.id}>
              @{bot.username || bot.name}
            </option>
          ))}
        </select>
        <div className="ml-auto flex shrink-0 gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void activate()}
            title="Ativar este fluxo no bot"
          >
            <Play className="size-4" />
            <span className="hidden lg:inline">Ativar</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void restoreDefault()}
            title="Usar o fluxo padrão"
          >
            <CircleStop className="size-4" />
            <span className="hidden lg:inline">Padrão</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!botId}
            onClick={() => {
              setAiMode("flow");
              setAiHistory([]);
              setAiClarification(null);
              setSettingsProposal(null);
              setAiOpen(true);
            }}
          >
            <WandSparkles className="size-4" />
            <span className="hidden sm:inline">Criar com IA</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!botId}
            onClick={() => {
              setAiMode("settings");
              setAiHistory([]);
              setAiClarification(null);
              setSettingsProposal(null);
              setAiOpen(true);
            }}
          >
            <Settings2 className="size-4" />
            <span className="hidden sm:inline">Configurar bot</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            title="Importar fluxo"
          >
            <Upload className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={exportFlow} title="Exportar fluxo">
            <Download className="size-4" />
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={saving}>
            <Save className="size-4" />
            <span className="hidden sm:inline">{saving ? "Salvando…" : "Salvar"}</span>
          </Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".b8t,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFlow(file);
            event.currentTarget.value = "";
          }}
        />
      </header>

      <nav
        aria-label="Adicionar bloco ao fluxo"
        className="flex shrink-0 gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5"
      >
        {blockTypes.map((block) => (
          <button
            key={block.type}
            title={`Adicionar bloco: ${block.label}`}
            onClick={() => addBlock(block.type)}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-foreground"
          >
            <block.icon className="size-4 text-primary" />
            {block.label}
          </button>
        ))}
      </nav>

      <div className="relative flex min-h-0 flex-1 gap-2">
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#293241] bg-[#090b10]">
          <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void autoLayout()}>
              <LayoutGrid className="size-4" />
              <span className="hidden sm:inline">Organizar</span>
            </Button>
            <Button
              size="sm"
              variant={connectionMode ? "default" : "secondary"}
              onClick={() => {
                setConnectionMode((active) => !active);
                setConnectionSourceId(null);
                if (!connectionMode) toast.info("Clique no bloco de origem e depois no destino.");
              }}
            >
              <LinkIcon className="size-4" />
              <span className="hidden sm:inline">
                {connectionMode
                  ? connectionSourceId
                    ? "Escolha o destino"
                    : "Escolha a origem"
                  : "Conectar"}
              </span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setTestStep(0);
                setTestOpen(true);
              }}
            >
              <Play className="size-4" />
              <span className="hidden sm:inline">Testar</span>
            </Button>
          </div>
          {connectionMode && (
            <div className="absolute left-3 top-[3.6rem] z-10 rounded-lg border border-primary/40 bg-[#171326] px-3 py-2 text-xs font-medium text-violet-100 shadow-lg">
              {connectionSourceId
                ? "Agora clique no bloco que receberá a conexão. Esc cancela."
                : "Clique primeiro no bloco de origem. Esc cancela."}
            </div>
          )}
          {dirty && (
            <span className="absolute right-3 top-3 z-10 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-400">
              NÃO SALVO
            </span>
          )}
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            defaultEdgeOptions={{
              type: "smoothstep",
              animated: true,
              style: { stroke: "#a78bfa", strokeWidth: 2.5 },
              markerEnd: { type: MarkerType.ArrowClosed, color: "#a78bfa" },
            }}
            connectionLineStyle={{ stroke: "#c4b5fd", strokeWidth: 3 }}
            connectionRadius={36}
            isValidConnection={(connection) => connection.source !== connection.target}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              if (connectClickedNode(node)) return;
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
              setConnectionSourceId(null);
            }}
            fitView
            multiSelectionKeyCode="Shift"
            deleteKeyCode={["Delete", "Backspace"]}
            snapToGrid
            snapGrid={[15, 15]}
          >
            <Background gap={18} size={1} color="#263042" />
            <MiniMap className="!hidden sm:!block" />
            <Controls />
          </ReactFlow>
        </div>

        <aside
          className={`absolute bottom-2 right-2 z-20 max-h-[55%] w-[min(20rem,calc(100%-1rem))] overflow-y-auto rounded-xl border border-border bg-card/95 p-3 text-card-foreground shadow-xl backdrop-blur lg:static lg:max-h-none lg:w-[300px] lg:shrink-0 lg:rounded-2xl lg:bg-card lg:shadow-none ${selectedNode || selectedEdge ? "" : "hidden lg:block"}`}
        >
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">
                  Editar{" "}
                  {blockTypes.find((block) => block.type === selectedNode.data.kind)?.label ??
                    "bloco"}
                </p>
                <div className="flex gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Duplicar bloco"
                    onClick={duplicateSelection}
                  >
                    <Copy className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Excluir bloco"
                    onClick={deleteSelection}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Título</Label>
                <Input
                  value={String(selectedNode.data.title ?? "")}
                  onChange={(event) => updateSelected({ title: event.target.value })}
                />
              </div>

              {selectedNode.data.kind === "message" && (
                <div className="space-y-1">
                  <Label>Texto da mensagem</Label>
                  <Textarea
                    rows={5}
                    value={String(selectedNode.data.text ?? "")}
                    onChange={(event) => updateSelected({ text: event.target.value })}
                    placeholder="Digite a mensagem enviada pelo bot"
                  />
                </div>
              )}
              {["image", "video", "audio", "document"].includes(String(selectedNode.data.kind)) && (
                <>
                  <div className="space-y-1">
                    <Label>URL ou arquivo de mídia</Label>
                    <Input
                      type="url"
                      value={
                        String(selectedNode.data.url ?? "").startsWith("http")
                          ? String(selectedNode.data.url)
                          : ""
                      }
                      onChange={(event) => updateSelected({ url: event.target.value })}
                      placeholder="https://..."
                    />
                    <input
                      ref={mediaFileRef}
                      type="file"
                      accept={
                        selectedNode.data.kind === "image"
                          ? "image/jpeg,image/png,image/webp"
                          : selectedNode.data.kind === "video"
                            ? "video/mp4,video/webm"
                            : selectedNode.data.kind === "audio"
                              ? "audio/*"
                              : undefined
                      }
                      className="hidden"
                      onChange={(event) => {
                        void uploadMedia(event.target.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => mediaFileRef.current?.click()}
                    >
                      <Upload className="size-4" /> Enviar arquivo
                    </Button>
                    {String(selectedNode.data.url ?? "").startsWith("http") === false &&
                      Boolean(selectedNode.data.url) && (
                        <p className="break-all text-[10px] text-muted-foreground">
                          Arquivo armazenado: {String(selectedNode.data.url)}
                        </p>
                      )}
                  </div>
                  <div className="space-y-1">
                    <Label>Legenda</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(event) => updateSelected({ text: event.target.value })}
                      placeholder="Texto enviado junto com a mídia"
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "buttons" && (
                <>
                  <div className="space-y-1">
                    <Label>Mensagem acima dos botões</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(event) => updateSelected({ text: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Opções (uma por linha)</Label>
                    <Textarea
                      rows={4}
                      value={String(selectedNode.data.buttons ?? "")}
                      onChange={(event) => updateSelected({ buttons: event.target.value })}
                      placeholder={"Ver planos\nFalar com suporte"}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Conecte uma saída para cada opção e edite o rótulo da ligação para corresponder
                    ao botão.
                  </p>
                </>
              )}
              {selectedNode.data.kind === "products" && (
                <>
                  <div className="space-y-1">
                    <Label>Texto antes do catálogo</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(event) => updateSelected({ text: event.target.value })}
                      placeholder="Escolha um produto para continuar:"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Produtos exibidos (ordem no bot)</Label>
                    {productsError ? (
                      <p className="text-xs text-destructive">
                        Erro ao carregar produtos: {productsError.message}
                      </p>
                    ) : availableProducts.length ? (
                      availableProducts.map((product) => {
                        const planIds = Array.isArray(selectedNode.data.planIds)
                          ? selectedNode.data.planIds.filter((id: unknown) =>
                              availableProducts.some((item) => item.id === id),
                            )
                          : availableProducts.map((item) => item.id);
                        const index = planIds.indexOf(product.id);
                        const selected = index !== -1;
                        const price = (Number(product.price_cents) / 100).toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        });
                        return (
                          <div
                            key={product.id}
                            className="flex items-center gap-1 rounded-lg border p-2"
                          >
                            <input
                              type="checkbox"
                              aria-label={`Exibir ${product.name}`}
                              checked={selected}
                              onChange={(event) => {
                                const next = event.target.checked
                                  ? [...planIds, product.id]
                                  : planIds.filter((id: string) => id !== product.id);
                                updateSelected({ planIds: next });
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate text-xs">
                              {product.name} · {price}
                            </span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title="Mover para cima"
                              disabled={!selected || index === 0}
                              onClick={() => {
                                const next = [...planIds];
                                [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                                updateSelected({ planIds: next });
                              }}
                            >
                              <ArrowUp className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title="Mover para baixo"
                              disabled={!selected || index === planIds.length - 1}
                              onClick={() => {
                                const next = [...planIds];
                                [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                                updateSelected({ planIds: next });
                              }}
                            >
                              <ArrowDown className="size-3" />
                            </Button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Nenhum produto ativo associado a este bot. Cadastre os produtos na página
                        Planos.
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Ao selecionar um item, o bot inicia o checkout seguro do preço cadastrado.
                      Conecte a saída para continuar o fluxo depois da compra.
                    </p>
                  </div>
                </>
              )}
              {selectedNode.data.kind === "input" && (
                <>
                  <div className="space-y-1">
                    <Label>Pergunta</Label>
                    <Textarea
                      rows={3}
                      value={String(selectedNode.data.text ?? "")}
                      onChange={(event) => updateSelected({ text: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Salvar resposta na variável</Label>
                    <Input
                      value={String(selectedNode.data.variable ?? "answer")}
                      onChange={(event) => updateSelected({ variable: event.target.value })}
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "condition" && (
                <>
                  <div className="space-y-1">
                    <Label>Variável (vazio = mensagem recebida)</Label>
                    <Input
                      value={String(selectedNode.data.variable ?? "")}
                      onChange={(event) => updateSelected({ variable: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Comparação</Label>
                    <select
                      className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                      value={String(selectedNode.data.operator ?? "equals")}
                      onChange={(event) => updateSelected({ operator: event.target.value })}
                    >
                      <option value="equals">Igual a</option>
                      <option value="notEquals">Diferente de</option>
                      <option value="contains">Contém</option>
                      <option value="startsWith">Começa com</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Valor esperado</Label>
                    <Input
                      value={String(selectedNode.data.value ?? "")}
                      onChange={(event) => updateSelected({ value: event.target.value })}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Rotule as ligações de saída como <code>true</code> e <code>false</code>.
                  </p>
                </>
              )}
              {selectedNode.data.kind === "wait" && (
                <div className="space-y-1">
                  <Label>Segundos de espera</Label>
                  <Input
                    type="number"
                    min="1"
                    max="60"
                    value={String(selectedNode.data.seconds ?? 5)}
                    onChange={(event) =>
                      updateSelected({
                        seconds: Math.min(60, Math.max(1, Number(event.target.value) || 1)),
                      })
                    }
                  />
                </div>
              )}
              {selectedNode.data.kind === "action" && (
                <>
                  <div className="space-y-1">
                    <Label>Ação</Label>
                    <select
                      className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                      value={String(selectedNode.data.action ?? "create_payment")}
                      onChange={(event) =>
                        updateSelected({ action: event.target.value, provider: "pix" })
                      }
                    >
                      <option value="create_payment">Criar cobrança Pix</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Valor em centavos</Label>
                    <Input
                      type="number"
                      min="100"
                      value={String(selectedNode.data.amountCents ?? 1000)}
                      onChange={(event) =>
                        updateSelected({
                          amountCents: Math.max(100, Number(event.target.value) || 100),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Descrição da cobrança</Label>
                    <Input
                      value={String(selectedNode.data.description ?? "")}
                      onChange={(event) => updateSelected({ description: event.target.value })}
                    />
                  </div>
                </>
              )}
              {selectedNode.data.kind === "redirect" && (
                <div className="space-y-1">
                  <Label>Link de destino</Label>
                  <Input
                    type="url"
                    value={String(selectedNode.data.url ?? "")}
                    onChange={(event) => updateSelected({ url: event.target.value })}
                    placeholder="https://..."
                  />
                </div>
              )}
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Editar ligação</p>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Excluir ligação"
                  onClick={deleteSelectedEdge}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
              <div className="space-y-1">
                <Label>Rótulo da saída</Label>
                <Input
                  value={String(selectedEdge.label ?? "")}
                  onChange={(event) => updateSelectedEdge(event.target.value)}
                  placeholder="Ex.: true, false ou texto do botão"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Arraste de um ponto de saída até outro bloco para criar uma ligação.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Selecione um bloco para editar o conteúdo ou uma ligação para configurar a saída.
              </p>
            </div>
          )}
          <div className="mt-3 border-t pt-3">
            {flows
              .filter((flow) => flow.bot_id === botId && flow.active)
              .map((flow) => (
                <p key={flow.id} className="text-center text-[11px] font-medium text-emerald-500">
                  Ativo: {flow.name}
                </p>
              ))}
          </div>
        </aside>
      </div>

      <Dialog
        open={aiOpen}
        onOpenChange={(open) => {
          setAiOpen(open);
          if (!open) {
            setAiHistory([]);
            setAiClarification(null);
            setSettingsProposal(null);
          }
        }}
      >
        <DialogContent className="b8t-ai-dialog max-w-2xl border-[#303745] bg-[#11151c] text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {aiMode === "flow" ? (
                <WandSparkles className="size-5 text-primary" />
              ) : (
                <Settings2 className="size-5 text-primary" />
              )}
              {aiMode === "flow" ? "Criar fluxo com IA" : "Configurar bot com IA"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {aiMode === "flow"
              ? "A IA considera o fluxo atual, os produtos ativos e as regras reais do executor. Se faltar uma decisão importante, ela pergunta antes de montar."
              : "A IA pode propor textos, apresentação, follow-ups e opções de mídia deste bot. Você revisa e confirma antes de salvar. Tokens, webhook, pagamentos e configurações globais ficam protegidos."}
          </p>
          {aiMode === "flow" && aiHistory.length > 0 && (
            <div className="max-h-48 space-y-2 overflow-auto rounded-xl border border-[#303745] bg-[#0b0e13] p-3">
              {aiHistory.map((turn, index) => (
                <div
                  key={`${turn.role}-${index}`}
                  className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
                    turn.role === "user"
                      ? "ml-auto bg-violet-500/15 text-violet-100"
                      : "bg-[#1a202a] text-slate-200"
                  }`}
                >
                  {turn.content}
                </div>
              ))}
            </div>
          )}
          {aiMode === "flow" && aiClarification && aiClarification.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {aiClarification.options.map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAiPrompt(option)}
                >
                  {option}
                </Button>
              ))}
            </div>
          )}
          <Textarea
            rows={7}
            value={aiPrompt}
            onChange={(event) => {
              setAiPrompt(event.target.value);
              setSettingsProposal(null);
            }}
            placeholder={
              aiMode === "flow"
                ? aiClarification
                  ? "Responda à pergunta para a IA continuar o fluxo..."
                  : "Descreva objetivo, etapas, produtos, regras, suporte e exceções. Ex.: Quero um fluxo de venda com qualificação, catálogo real, checkout e suporte..."
                : "Ex.: Reescreva a mensagem de boas-vindas em tom profissional, ative os follow-ups e use o modelo de catálogo em grade..."
            }
          />
          {settingsProposal && settingsProposal.botId === botId && (
            <div className="max-h-64 space-y-2 overflow-auto rounded-lg border border-[#303745] bg-[#0b0e13] p-3">
              <p className="text-sm font-semibold">
                {aiMode === "flow"
                  ? "A IA também propôs esta configuração de botão:"
                  : "Revise a proposta para este bot:"}
              </p>
              <ul className="space-y-2 text-sm">
                {Object.entries(settingsProposal.changes).map(([key, value]) => (
                  <li key={key} className="break-words">
                    <span className="font-medium">{key.replaceAll("_", " ")}:</span>{" "}
                    <span className="whitespace-pre-wrap text-muted-foreground">
                      {formatSettingsProposalValue(key, value)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setAiOpen(false)}>
              Cancelar
            </Button>
            {settingsProposal && settingsProposal.botId === botId && (
              <Button disabled={aiBusy} onClick={() => void applyBotSettingsProposal()}>
                {aiBusy ? "Aplicando…" : "Confirmar e aplicar"}
              </Button>
            )}
            <Button
              disabled={aiBusy || aiPrompt.trim().length < 3}
              onClick={() => void (aiMode === "flow" ? runAI() : proposeBotSettings())}
            >
              {aiBusy
                ? "Processando…"
                : aiMode === "flow"
                  ? aiClarification
                    ? "Responder e continuar"
                    : "Projetar fluxo"
                  : "Gerar proposta"}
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
