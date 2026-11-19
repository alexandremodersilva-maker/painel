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
  type NodeChange,
  type EdgeChange,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Copy,
  Download,
  Image,
  LayoutGrid,
  MessageSquare,
  Plus,
  Play,
  Save,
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
  type B8tDocument,
} from "@/lib/b8t/functions";
import { generateB8tWithAI } from "@/lib/b8t/ai.functions";

export const Route = createFileRoute("/_authenticated/fluxos")({
  head: () => ({ meta: [{ title: "Fluxo B8T — TigerBot" }] }),
  component: FluxosPage,
});

type FlowType = "start" | "message" | "image" | "video" | "audio" | "document" | "buttons" | "condition" | "wait" | "input" | "action" | "redirect";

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

function B8tNode({ data, selected }: { data: any; selected?: boolean }) {
  const meta = blockTypes.find((item) => item.type === data.kind) ?? blockTypes[1];
  const Icon = meta.icon;
  return (
    <div className={`min-w-[190px] rounded-xl border bg-card px-3 py-2.5 shadow-lg ${selected ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
      {data.kind !== "start" && <Handle type="target" position={Position.Top} className="!h-4 !w-4 !border-2 !border-background !bg-primary transition-transform hover:!scale-125" />}
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{meta.label}</p>
          <p className="max-w-[150px] truncate text-sm font-semibold">{data.title || data.text || data.label || "Sem conteúdo"}</p>
        </div>
      </div>
      {data.kind !== "redirect" && <Handle type="source" position={Position.Bottom} className="!h-4 !w-4 !border-2 !border-background !bg-primary transition-transform hover:!scale-125" />}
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

  const { data: flows = [] } = useQuery({ queryKey: ["b8t-flows"], queryFn: () => listFn() });
  const [botId, setBotId] = useState("");
  const [bots, setBots] = useState<any[]>([]);
  const [flowId, setFlowId] = useState<string | null>(null);
  const [name, setName] = useState("Meu fluxo");
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testStep, setTestStep] = useState(0);
  const currentFlow = flows.find((flow: any) => flow.id === flowId);

  useEffect(() => {
    supabase.from("bots").select("id,name,username").order("created_at").then(({ data }) => {
      setBots(data ?? []);
      setBotId((current) => current || data?.[0]?.id || "");
    });
  }, []);

  useEffect(() => {
    if (!flowId && flows.length) openFlow(flows[0]);
  }, [flows, flowId]);

  function openFlow(flow: any) {
    const doc = flow.data as B8tDocument;
    setFlowId(flow.id);
    setBotId(flow.bot_id);
    setName(flow.name);
    setNodes((doc.nodes ?? []).map((n) => ({ id: n.id, type: "b8t", position: n.position, data: { ...n.data, kind: n.type } })));
    setEdges((doc.edges ?? []).map((e) => ({ ...e, type: e.type || "smoothstep" })) as Edge[]);
    setSelectedNode(null);
    setSelectedEdge(null);
    setDirty(false);
  }

  function newFlow() {
    setFlowId(null);
    setName("Novo fluxo");
    setNodes([{ id: crypto.randomUUID(), type: "b8t", position: { x: 250, y: 80 }, data: { kind: "start", title: "Início", text: "" } }]);
    setEdges([]);
    setSelectedNode(null);
    setSelectedEdge(null);
    setDirty(true);
  }

  function markDirty() { setDirty(true); }

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((items) => {
      let next = [...items];
      for (const change of changes) {
        if (change.type === "remove") next = next.filter((node) => node.id !== change.id);
        else if (change.type === "select") next = next.map((node) => node.id === change.id ? { ...node, selected: change.selected } : node);
        else if (change.type === "position" && change.position) next = next.map((node) => node.id === change.id ? { ...node, position: change.position! } : node);
        else if (change.type === "dimensions" && change.dimensions) next = next.map((node) => node.id === change.id ? { ...node, width: change.dimensions?.width, height: change.dimensions?.height } : node);
        else if (change.type === "replace") next = next.map((node) => node.id === change.id ? change.item : node);
      }
      return next;
    });
    if (changes.some((change) => change.type === "remove" && change.id === selectedNode?.id)) {
      setSelectedNode(null);
    }
    if (changes.some((c) => c.type !== "select")) markDirty();
  }, [selectedNode]);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((items) => {
      let next = [...items];
      for (const change of changes) {
        if (change.type === "remove") next = next.filter((edge) => edge.id !== change.id);
        else if (change.type === "select") next = next.map((edge) => edge.id === change.id ? { ...edge, selected: change.selected } : edge);
        else if (change.type === "replace") next = next.map((edge) => edge.id === change.id ? change.item : edge);
      }
      return next;
    });
    if (changes.some((change) => change.type === "remove" && change.id === selectedEdge?.id)) {
      setSelectedEdge(null);
    }
    if (changes.some((c) => c.type !== "select")) markDirty();
  }, [selectedEdge]);
  const onConnect = useCallback((connection: Connection) => {
    setEdges((items) => addEdge({ ...connection, id: crypto.randomUUID(), type: "smoothstep", animated: true }, items));
    markDirty();
  }, []);

  function addBlock(type: FlowType) {
    const id = crypto.randomUUID();
    setNodes((items) => [...items, { id, type: "b8t", position: { x: 180 + items.length * 30, y: 160 + items.length * 90 }, data: { kind: type, title: blockTypes.find((b) => b.type === type)?.label, text: "", label: blockTypes.find((b) => b.type === type)?.label } }]);
    setDirty(true);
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
    setNodes((items) => [...items, { ...selectedNode, id, selected: false, position: { x: selectedNode.position.x + 40, y: selectedNode.position.y + 80 } }]);
    setDirty(true);
  }

  async function autoLayout() {
    if (!nodes.length) return;
    const graph = await elk.layout({
      id: "root",
      layoutOptions: { "elk.algorithm": "layered", "elk.direction": "DOWN", "elk.spacing.nodeNode": "70" },
      children: nodes.map((n) => ({ id: n.id, width: 190, height: 90 })),
      edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
    });
    setNodes((items) => items.map((node) => {
      const layout = graph.children?.find((item) => item.id === node.id);
      return { ...node, position: { x: layout?.x ?? node.position.x, y: layout?.y ?? node.position.y } };
    }));
    setDirty(true);
  }

  function documentFromEditor(): B8tDocument {
    return b8tDocumentSchema.parse({
      format: "b8t",
      version: "1.0",
      name,
      nodes: nodes.map((n) => ({ id: n.id, type: n.data.kind as FlowType, position: n.position, data: n.data })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null, label: typeof e.label === "string" ? e.label : null, type: e.type ?? "smoothstep" })),
      metadata: { updatedAt: new Date().toISOString(), editor: "Fluxo B8T" },
    });
  }

  async function save() {
    if (!botId) { toast.error("Selecione um bot antes de salvar."); return; }
    setSaving(true);
    try {
      const doc = documentFromEditor();
      const saved = await saveFn({ data: { id: flowId ?? undefined, botId, name, data: doc } });
      setFlowId(saved.id);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo salvo no banco.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível salvar."); }
    finally { setSaving(false); }
  }

  async function removeFlow(id: string, flowName: string) {
    if (!window.confirm(`Excluir o fluxo "${flowName}" permanentemente?`)) return;
    try {
      await deleteFn({ data: { id } });
      if (flowId === id) { setFlowId(null); setNodes([]); setEdges([]); setSelectedNode(null); setSelectedEdge(null); }
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo excluído.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível excluir."); }
  }

  async function duplicateFlow(flow: any) {
    if (!botId) return;
    try {
      const doc = { ...flow.data, name: `${flow.name} (cópia)` };
      const saved = await saveFn({ data: { botId: flow.bot_id, name: doc.name, data: doc } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      openFlow(saved);
      toast.success("Fluxo duplicado.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível duplicar."); }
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
    } catch (error) { toast.error(error instanceof Error ? error.message : "Fluxo inválido para exportação."); }
  }

  async function importFlow(file: File) {
    if (file.size > 2 * 1024 * 1024) { toast.error("O arquivo excede o limite de 2 MB."); return; }
    try {
      const text = await file.text();
      if (text.length > 2 * 1024 * 1024) throw new Error("Arquivo excessivamente grande.");
      const parsed = b8tDocumentSchema.parse(JSON.parse(text));
      setName(parsed.name);
      setNodes(parsed.nodes.map((n) => ({ id: n.id, type: "b8t", position: n.position, data: { ...n.data, kind: n.type } })));
      setEdges(parsed.edges.map((e) => ({ ...e, type: e.type || "smoothstep" })) as Edge[]);
      setFlowId(null);
      setSelectedNode(null);
      setSelectedEdge(null);
      setDirty(true);
      toast.success("Fluxo importado. Salve para persistir.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Arquivo .b8t inválido."); }
  }

  async function runAI() {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    try {
      const doc = await aiFn({ data: { prompt: aiPrompt, current: nodes.length ? documentFromEditor() : null } });
      setName(doc.name);
      setNodes(doc.nodes.map((n) => ({ id: n.id, type: "b8t", position: n.position, data: { ...n.data, kind: n.type } })));
      setEdges(doc.edges.map((e) => ({ ...e, type: e.type || "smoothstep" })) as Edge[]);
      setSelectedNode(null);
      setSelectedEdge(null);
      setDirty(true);
      setAiOpen(false);
      toast.success("Fluxo criado pela IA.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível criar com IA."); }
    finally { setAiBusy(false); }
  }

  async function activate() {
    if (!flowId) { toast.error("Salve o fluxo antes de ativar."); return; }
    if (!botId) return;
    try {
      await activateFn({ data: { id: flowId, botId } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo ativo. O fluxo padrão deste bot foi suspenso.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível ativar."); }
  }
  async function restoreDefault() {
    if (!botId) return;
    try {
      await deactivateFn({ data: { botId } });
      await qc.invalidateQueries({ queryKey: ["b8t-flows"] });
      toast.success("Fluxo padrão restaurado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível restaurar o fluxo padrão.");
    }
  }

  const testMessages = useMemo(() => nodes.filter((n) => ["start", "message", "buttons", "condition", "wait", "input", "action"].includes(n.data.kind)).map((n) => n.data.text || n.data.title || n.data.kind), [nodes]);

  function updateSelected(changes: Record<string, unknown>) {
    if (!selectedNode) return;
    setNodes((items) => items.map((node) => node.id === selectedNode.id ? { ...node, data: { ...node.data, ...changes } } : node));
    setSelectedNode((node) => node ? { ...node, data: { ...node.data, ...changes } } : node);
    setDirty(true);
  }

  function updateSelectedEdge(label: string) {
    if (!selectedEdge) return;
    setEdges((items) => items.map((edge) => edge.id === selectedEdge.id ? { ...edge, label } : edge));
    setSelectedEdge((edge) => edge ? { ...edge, label } : edge);
    setDirty(true);
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <header className="flex shrink-0 items-center gap-2 overflow-x-auto rounded-xl border bg-card p-2">
        <strong className="shrink-0 px-1 text-sm">Fluxo B8T</strong>
        <select
          aria-label="Selecionar fluxo"
          className="h-9 max-w-44 rounded-lg border border-border bg-background px-2 text-xs"
          value={flowId ?? "__new__"}
          onChange={(event) => {
            if (event.target.value === "__new__") newFlow();
            else {
              const flow = flows.find((item: any) => item.id === event.target.value);
              if (flow) openFlow(flow);
            }
          }}
        >
          <option value="__new__">{flowId ? "Novo fluxo…" : "Novo fluxo"}</option>
          {flows.map((flow: any) => (
            <option key={flow.id} value={flow.id}>{flow.active ? `● ${flow.name} (ativo)` : flow.name}</option>
          ))}
        </select>
        <Button size="sm" variant="outline" onClick={newFlow}><Plus className="size-4" /> Novo</Button>
        {currentFlow && <>
          <Button size="icon" variant="outline" title="Duplicar fluxo" onClick={() => void duplicateFlow(currentFlow)}><Copy className="size-4" /></Button>
          <Button size="icon" variant="outline" title="Excluir fluxo" onClick={() => void removeFlow(currentFlow.id, currentFlow.name)}><Trash2 className="size-4" /></Button>
        </>}
        <Input
          aria-label="Nome do fluxo"
          className="h-9 w-36 shrink-0"
          value={name}
          onChange={(event) => { setName(event.target.value); setDirty(true); }}
        />
        <select
          aria-label="Bot deste fluxo"
          className="h-9 max-w-40 shrink-0 rounded-lg border border-border bg-background px-2 text-xs"
          value={botId}
          onChange={(event) => { setBotId(event.target.value); setDirty(true); }}
        >
          <option value="">Selecione o bot</option>
          {bots.map((bot) => <option key={bot.id} value={bot.id}>@{bot.username || bot.name}</option>)}
        </select>
        <div className="ml-auto flex shrink-0 gap-1">
          <Button variant="outline" size="sm" onClick={() => void activate()} title="Ativar este fluxo no bot"><Play className="size-4" /><span className="hidden lg:inline">Ativar</span></Button>
          <Button variant="outline" size="sm" onClick={() => void restoreDefault()} title="Usar o fluxo padrão"><CircleStop className="size-4" /><span className="hidden lg:inline">Padrão</span></Button>
          <Button variant="outline" size="sm" onClick={() => setAiOpen(true)}><WandSparkles className="size-4" /><span className="hidden sm:inline">Criar com IA</span></Button>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} title="Importar fluxo"><Upload className="size-4" /></Button>
          <Button variant="outline" size="sm" onClick={exportFlow} title="Exportar fluxo"><Download className="size-4" /></Button>
          <Button size="sm" onClick={() => void save()} disabled={saving}><Save className="size-4" /><span className="hidden sm:inline">{saving ? "Salvando…" : "Salvar"}</span></Button>
        </div>
        <input ref={fileRef} type="file" accept=".b8t,application/json" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFlow(file); event.currentTarget.value = ""; }} />
      </header>

      <nav aria-label="Adicionar bloco ao fluxo" className="flex shrink-0 gap-1 overflow-x-auto rounded-xl border bg-card p-1.5">
        {blockTypes.map((block) => (
          <button
            key={block.type}
            title={`Adicionar bloco: ${block.label}`}
            onClick={() => addBlock(block.type)}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-foreground"
          >
            <block.icon className="size-4 text-primary" />{block.label}
          </button>
        ))}
      </nav>

      <div className="relative flex min-h-0 flex-1 gap-2">
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border bg-[#090d15]">
          <div className="absolute left-3 top-3 z-10 flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void autoLayout()}><LayoutGrid className="size-4" /><span className="hidden sm:inline">Organizar</span></Button>
            <Button size="sm" variant="secondary" onClick={() => { setTestStep(0); setTestOpen(true); }}><Play className="size-4" /><span className="hidden sm:inline">Testar</span></Button>
          </div>
          {dirty && <span className="absolute right-3 top-3 z-10 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-400">NÃO SALVO</span>}
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            defaultEdgeOptions={{ type: "smoothstep", animated: true, style: { stroke: "#9b87f5", strokeWidth: 2 } }}
            connectionLineStyle={{ stroke: "#9b87f5", strokeWidth: 2 }}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => { setSelectedNode(node); setSelectedEdge(null); }}
            onEdgeClick={(_, edge) => { setSelectedEdge(edge); setSelectedNode(null); }}
            onPaneClick={() => { setSelectedNode(null); setSelectedEdge(null); }}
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

        <aside className={`absolute bottom-2 right-2 z-20 max-h-[55%] w-[min(20rem,calc(100%-1rem))] overflow-y-auto rounded-xl border bg-card/95 p-3 shadow-xl backdrop-blur lg:static lg:max-h-none lg:w-[280px] lg:shrink-0 lg:rounded-2xl lg:bg-card lg:shadow-none ${selectedNode || selectedEdge ? "" : "hidden lg:block"}`}>
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Editar {blockTypes.find((block) => block.type === selectedNode.data.kind)?.label ?? "bloco"}</p>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" title="Duplicar bloco" onClick={duplicateSelection}><Copy className="size-4" /></Button>
                  <Button size="icon" variant="ghost" title="Excluir bloco" onClick={deleteSelection}><Trash2 className="size-4 text-destructive" /></Button>
                </div>
              </div>
              <div className="space-y-1"><Label>Título</Label><Input value={String(selectedNode.data.title ?? "")} onChange={(event) => updateSelected({ title: event.target.value })} /></div>

              {selectedNode.data.kind === "message" && (
                <div className="space-y-1"><Label>Texto da mensagem</Label><Textarea rows={5} value={String(selectedNode.data.text ?? "")} onChange={(event) => updateSelected({ text: event.target.value })} placeholder="Digite a mensagem enviada pelo bot" /></div>
              )}
              {["image", "video", "audio", "document"].includes(String(selectedNode.data.kind)) && (
                <>
                  <div className="space-y-1"><Label>URL da mídia</Label><Input type="url" value={String(selectedNode.data.url ?? "")} onChange={(event) => updateSelected({ url: event.target.value })} placeholder="https://..." /></div>
                  <div className="space-y-1"><Label>Legenda</Label><Textarea rows={3} value={String(selectedNode.data.text ?? "")} onChange={(event) => updateSelected({ text: event.target.value })} placeholder="Texto enviado junto com a mídia" /></div>
                </>
              )}
              {selectedNode.data.kind === "buttons" && (
                <>
                  <div className="space-y-1"><Label>Mensagem acima dos botões</Label><Textarea rows={3} value={String(selectedNode.data.text ?? "")} onChange={(event) => updateSelected({ text: event.target.value })} /></div>
                  <div className="space-y-1"><Label>Opções (uma por linha)</Label><Textarea rows={4} value={String(selectedNode.data.buttons ?? "")} onChange={(event) => updateSelected({ buttons: event.target.value })} placeholder={"Ver planos\nFalar com suporte"} /></div>
                  <p className="text-[11px] text-muted-foreground">Conecte uma saída para cada opção e edite o rótulo da ligação para corresponder ao botão.</p>
                </>
              )}
              {selectedNode.data.kind === "input" && (
                <>
                  <div className="space-y-1"><Label>Pergunta</Label><Textarea rows={3} value={String(selectedNode.data.text ?? "")} onChange={(event) => updateSelected({ text: event.target.value })} /></div>
                  <div className="space-y-1"><Label>Salvar resposta na variável</Label><Input value={String(selectedNode.data.variable ?? "answer")} onChange={(event) => updateSelected({ variable: event.target.value })} /></div>
                </>
              )}
              {selectedNode.data.kind === "condition" && (
                <>
                  <div className="space-y-1"><Label>Variável (vazio = mensagem recebida)</Label><Input value={String(selectedNode.data.variable ?? "")} onChange={(event) => updateSelected({ variable: event.target.value })} /></div>
                  <div className="space-y-1"><Label>Comparação</Label><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={String(selectedNode.data.operator ?? "equals")} onChange={(event) => updateSelected({ operator: event.target.value })}><option value="equals">Igual a</option><option value="notEquals">Diferente de</option><option value="contains">Contém</option><option value="startsWith">Começa com</option></select></div>
                  <div className="space-y-1"><Label>Valor esperado</Label><Input value={String(selectedNode.data.value ?? "")} onChange={(event) => updateSelected({ value: event.target.value })} /></div>
                  <p className="text-[11px] text-muted-foreground">Rotule as ligações de saída como <code>true</code> e <code>false</code>.</p>
                </>
              )}
              {selectedNode.data.kind === "wait" && <div className="space-y-1"><Label>Segundos de espera</Label><Input type="number" min="1" max="60" value={String(selectedNode.data.seconds ?? 5)} onChange={(event) => updateSelected({ seconds: Math.min(60, Math.max(1, Number(event.target.value) || 1)) })} /></div>}
              {selectedNode.data.kind === "action" && (
                <>
                  <div className="space-y-1"><Label>Ação</Label><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={String(selectedNode.data.action ?? "create_payment")} onChange={(event) => updateSelected({ action: event.target.value, provider: "pix" })}><option value="create_payment">Criar cobrança Pix</option></select></div>
                  <div className="space-y-1"><Label>Valor em centavos</Label><Input type="number" min="100" value={String(selectedNode.data.amountCents ?? 1000)} onChange={(event) => updateSelected({ amountCents: Math.max(100, Number(event.target.value) || 100) })} /></div>
                  <div className="space-y-1"><Label>Descrição da cobrança</Label><Input value={String(selectedNode.data.description ?? "")} onChange={(event) => updateSelected({ description: event.target.value })} /></div>
                </>
              )}
              {selectedNode.data.kind === "redirect" && <div className="space-y-1"><Label>Link de destino</Label><Input type="url" value={String(selectedNode.data.url ?? "")} onChange={(event) => updateSelected({ url: event.target.value })} placeholder="https://..." /></div>}
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between"><p className="text-sm font-semibold">Editar ligação</p><Button size="icon" variant="ghost" title="Excluir ligação" onClick={deleteSelectedEdge}><Trash2 className="size-4 text-destructive" /></Button></div>
              <div className="space-y-1"><Label>Rótulo da saída</Label><Input value={String(selectedEdge.label ?? "")} onChange={(event) => updateSelectedEdge(event.target.value)} placeholder="Ex.: true, false ou texto do botão" /></div>
              <p className="text-[11px] text-muted-foreground">Arraste de um ponto de saída até outro bloco para criar uma ligação.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">Selecione um bloco para editar o conteúdo ou uma ligação para configurar a saída.</p>
            </div>
          )}
          <div className="mt-3 border-t pt-3">
            {flows.filter((flow: any) => flow.bot_id === botId && flow.active).map((flow: any) => <p key={flow.id} className="text-center text-[11px] font-medium text-emerald-500">Ativo: {flow.name}</p>)}
          </div>
        </aside>
      </div>

      <Dialog open={aiOpen} onOpenChange={setAiOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><WandSparkles className="size-5 text-primary" /> Criar fluxo com IA</DialogTitle></DialogHeader>
          <Textarea rows={7} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} placeholder="Ex.: Crie um bot de vendas com mensagem inicial, três planos, botão de pagamento Pix e confirmação..." />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setAiOpen(false)}>Cancelar</Button><Button disabled={aiBusy || aiPrompt.trim().length < 3} onClick={() => void runAI()}>{aiBusy ? "Criando…" : "Gerar fluxo"}</Button></div>
        </DialogContent>
      </Dialog>

      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Teste do fluxo</DialogTitle></DialogHeader>
          {testMessages.length ? (
            <div className="space-y-3"><div className="rounded-xl border bg-muted/30 p-4"><p className="text-xs uppercase text-muted-foreground">Etapa {testStep + 1} de {testMessages.length}</p><p className="mt-2 whitespace-pre-wrap text-sm">{testMessages[testStep]}</p></div><div className="flex justify-between"><Button variant="outline" disabled={testStep === 0} onClick={() => setTestStep((v) => v - 1)}>Anterior</Button><Button disabled={testStep >= testMessages.length - 1} onClick={() => setTestStep((v) => v + 1)}>Próxima</Button></div></div>
          ) : <p className="text-sm text-muted-foreground">Adicione blocos ao fluxo para testar.</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
