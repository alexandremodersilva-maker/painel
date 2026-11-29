import { useEffect, useMemo, useRef, useState } from "react";
import {
  addEdge,
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Bold,
  Bot,
  ChevronDown,
  GitBranch,
  Image,
  MapPin,
  MessageCircle,
  Moon,
  Plus,
  ShoppingBag,
  Sun,
  Trash2,
  Workflow,
  X,
  FileUp,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { OFFER_TEMPLATES } from "@/lib/bot-offer";
import type { N8nWorkflowDocument, N8nWorkflowNode } from "@/lib/backend/n8n.server";
import { toast } from "sonner";

type CanvasNodeData = {
  name: string;
  n8nType: string;
  typeVersion: number;
  parameters: Record<string, unknown>;
  original: N8nWorkflowNode;
  [key: string]: unknown;
};
type CanvasNode = Node<CanvasNodeData, "tigerFlowNode">;
type PaletteNode = {
  type: string;
  label: string;
  version: number;
  group: string;
  description: string;
  icon: LucideIcon;
  formatting?: boolean;
};

const availableNodes: PaletteNode[] = [
  {
    type: "n8n-nodes-base.webhook",
    label: "Start",
    version: 2,
    group: "Início",
    description: "Ponto inicial que recebe atualizações do bot.",
    icon: Bot,
  },
  {
    type: "n8n-nodes-base.if",
    label: "Condição",
    version: 2.2,
    group: "Lógica",
    description: "Escolhe uma saída conforme uma regra.",
    icon: GitBranch,
  },
  {
    type: "n8n-nodes-base.switch",
    label: "Escolher caminho",
    version: 3.2,
    group: "Lógica",
    description: "Direciona o fluxo por diferentes saídas.",
    icon: GitBranch,
  },
  {
    type: "n8n-nodes-base.set",
    label: "Preparar dados",
    version: 3.4,
    group: "Lógica",
    description: "Organiza os dados recebidos pelo fluxo.",
    icon: Workflow,
  },
  {
    type: "n8n-nodes-base.wait",
    label: "Aguardar",
    version: 1.1,
    group: "Controle",
    description: "Adiciona uma pausa entre etapas.",
    icon: ChevronDown,
  },
  {
    type: "n8n-nodes-base.merge",
    label: "Unir caminhos",
    version: 3.2,
    group: "Controle",
    description: "Reúne caminhos separados em uma etapa.",
    icon: Workflow,
  },
  {
    type: "n8n-nodes-base.noOp",
    label: "Fim",
    version: 1,
    group: "Controle",
    description: "Encerra este caminho do fluxo.",
    icon: Workflow,
  },
  {
    type: "tigerbot.sendMessage",
    label: "Texto",
    version: 1,
    group: "Telegram",
    description: "Responde ao chat com texto pelo bot conectado.",
    icon: MessageCircle,
    formatting: true,
  },
  {
    type: "tigerbot.sendOffer",
    label: "Planos e checkout",
    version: 1,
    group: "Loja TigerBot",
    description: "Mostra os planos ativos do bot e usa o checkout e a entrega TigerBot.",
    icon: ShoppingBag,
  },
  {
    type: "tigerbot.sendPhoto",
    label: "Foto",
    version: 1,
    group: "Telegram",
    description: "Envia uma imagem escolhida no seu dispositivo com legenda opcional.",
    icon: Image,
    formatting: true,
  },
  {
    type: "tigerbot.sendLocation",
    label: "Enviar localização",
    version: 1,
    group: "Telegram",
    description: "Reenvia a localização recebida ou usa coordenadas que você informar.",
    icon: MapPin,
  },
];

const nodeGroups = ["Início", "Loja TigerBot", "Telegram", "Lógica", "Controle"];

const parameterFields: Record<
  string,
  Array<{
    key: string;
    label: string;
    placeholder: string;
    multiline?: boolean;
    formatting?: boolean;
    options?: Array<{ value: string; label: string }>;
  }>
> = {
  "tigerbot.sendMessage": [
    {
      key: "text",
      label: "Texto que o bot vai enviar",
      placeholder: "Escreva a mensagem que o bot vai enviar.",
      multiline: true,
      formatting: true,
    },
    {
      key: "triggerMode",
      label: "Quando responder",
      placeholder: "",
      options: [
        { value: "always", label: "Toda mensagem recebida" },
        { value: "start", label: "Somente no /start" },
        { value: "hot_lead", label: "Somente quando detectar intenção de compra" },
        { value: "start_or_hot_lead", label: "/start ou intenção de compra" },
      ],
    },
  ],
  "tigerbot.sendOffer": [
    {
      key: "introText",
      label: "Texto antes dos planos (opcional)",
      placeholder: "Escreva a chamada para o lead.",
      multiline: true,
    },
    {
      key: "offerTemplate",
      label: "Modelo de apresentação",
      placeholder: "",
      options: OFFER_TEMPLATES.map((template) => ({
        value: template.id,
        label: template.label,
      })),
    },
    {
      key: "triggerMode",
      label: "Quando mostrar os planos",
      placeholder: "",
      options: [
        { value: "start", label: "Somente no /start" },
        { value: "hot_lead", label: "Somente quando detectar intenção de compra" },
        { value: "start_or_hot_lead", label: "/start ou intenção de compra" },
      ],
    },
  ],
  "tigerbot.sendPhoto": [
    {
      key: "photo",
      label: "Imagem do produto",
      placeholder: "Escolha um arquivo abaixo. Não precisa colar link.",
    },
    {
      key: "caption",
      label: "Legenda (opcional)",
      placeholder: "Escreva uma legenda para a foto.",
      multiline: true,
      formatting: true,
    },
  ],
  "tigerbot.sendLocation": [
    {
      key: "latitude",
      label: "Latitude",
      placeholder: "={{$json.body.update.message.location.latitude}}",
    },
    {
      key: "longitude",
      label: "Longitude",
      placeholder: "={{$json.body.update.message.location.longitude}}",
    },
  ],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function N8nCanvasNode({ data, selected }: NodeProps<CanvasNode>) {
  const spec = availableNodes.find((item) => item.type === data.n8nType);
  const Icon = spec?.icon ?? Workflow;
  const isBranch = data.n8nType === "n8n-nodes-base.if" || data.n8nType === "n8n-nodes-base.switch";

  return (
    <div
      className={`tiger-flow-node relative min-w-52 rounded-xl border px-4 py-3 text-card-foreground shadow-lg transition-shadow ${
        selected ? "tiger-flow-node--selected" : ""
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="tiger-flow-handle !size-3 !border-2 !border-background"
        isConnectableEnd
      />
      <div className="flex items-center gap-2 text-xs font-medium text-primary">
        <Icon className="size-3.5" />
        <span>{spec?.label ?? data.n8nType}</span>
      </div>
      <div className="mt-1 max-w-56 truncate text-sm font-semibold">{data.name}</div>
      {isBranch ? (
        <div className="mt-2 flex justify-between pr-0.5 text-[10px] text-muted-foreground">
          <span>Sim</span>
          <span>Não</span>
        </div>
      ) : null}
      {isBranch ? (
        <>
          <Handle
            id="0"
            type="source"
            position={Position.Right}
            style={{ top: "38%" }}
            className="tiger-flow-handle !size-3 !border-2 !border-background"
            isConnectableStart
          />
          <Handle
            id="1"
            type="source"
            position={Position.Right}
            style={{ top: "72%" }}
            className="tiger-flow-handle !size-3 !border-2 !border-background"
            isConnectableStart
          />
        </>
      ) : (
        <Handle
          id="0"
          type="source"
          position={Position.Right}
          className="tiger-flow-handle !size-3 !border-2 !border-background"
          isConnectableStart
        />
      )}
    </div>
  );
}

const nodeTypes = { tigerFlowNode: N8nCanvasNode };

function toCanvas(workflow: N8nWorkflowDocument | null) {
  if (!workflow) return { nodes: [] as CanvasNode[], edges: [] as Edge[] };
  const nodes: CanvasNode[] = workflow.nodes.map((node) => ({
    id: node.name,
    type: "tigerFlowNode",
    position: { x: node.position[0], y: node.position[1] },
    data: {
      name: node.name,
      n8nType: node.type,
      typeVersion: node.typeVersion,
      parameters: node.parameters,
      original: node,
    },
  }));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: Edge[] = [];
  for (const [source, outputs] of Object.entries(workflow.connections)) {
    if (!isRecord(outputs) || !Array.isArray(outputs["main"])) continue;
    for (const [outputIndex, connections] of outputs["main"].entries()) {
      if (!Array.isArray(connections)) continue;
      for (const [index, rawEdge] of connections.entries()) {
        if (!isRecord(rawEdge) || typeof rawEdge["node"] !== "string") continue;
        if (!nodeIds.has(source) || !nodeIds.has(rawEdge["node"])) continue;
        edges.push({
          id: `${source}-${outputIndex}-${rawEdge["node"]}-${index}`,
          source,
          target: rawEdge["node"],
          sourceHandle: String(outputIndex),
          label: outputIndex > 0 ? `Saída ${outputIndex + 1}` : undefined,
          type: "smoothstep",
          animated: true,
          markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-accent)" },
          style: { stroke: "var(--flow-accent)", strokeWidth: 2.5 },
        });
      }
    }
  }
  return { nodes, edges };
}

function fromCanvas(nodes: CanvasNode[], edges: Edge[], original: N8nWorkflowDocument | null) {
  const originalByName = new Map((original?.nodes ?? []).map((node) => [node.name, node]));
  const workflowNodes: N8nWorkflowNode[] = nodes.map((node) => {
    const prior = originalByName.get(node.data.name) ?? node.data.original;
    return {
      ...prior,
      name: node.data.name.trim() || node.id,
      type: node.data.n8nType,
      typeVersion: node.data.typeVersion,
      position: [node.position.x, node.position.y],
      parameters: node.data.parameters,
    };
  });
  const connections: Record<
    string,
    { main: Array<Array<{ node: string; type: string; index: number }>> }
  > = {};
  for (const node of workflowNodes) connections[node.name] = { main: [] };
  for (const edge of edges) {
    const outputIndex = Number(edge.sourceHandle ?? 0);
    if (!Number.isInteger(outputIndex) || outputIndex < 0) continue;
    const outputs = connections[edge.source];
    if (!outputs) continue;
    while (outputs.main.length <= outputIndex) outputs.main.push([]);
    outputs.main[outputIndex]?.push({ node: edge.target, type: "main", index: 0 });
  }
  return {
    ...(original ?? {}),
    name: original?.name ?? "Novo fluxo n8n",
    nodes: workflowNodes,
    connections,
    settings: original?.settings ?? {},
  } as N8nWorkflowDocument;
}

export function N8nWorkflowEditor({
  workflow,
  onChange,
  studio = false,
}: {
  workflow: N8nWorkflowDocument;
  onChange: (value: N8nWorkflowDocument) => void;
  studio?: boolean;
}) {
  const initial = useMemo(() => toCanvas(workflow), [workflow]);
  return (
    <ReactFlowProvider>
      <N8nWorkflowCanvas
        workflow={workflow}
        initialNodes={initial.nodes}
        initialEdges={initial.edges}
        onChange={onChange}
        studio={studio}
      />
    </ReactFlowProvider>
  );
}

function N8nWorkflowCanvas({
  workflow,
  initialNodes,
  initialEdges,
  onChange,
  studio,
}: {
  workflow: N8nWorkflowDocument;
  initialNodes: CanvasNode[];
  initialEdges: Edge[];
  onChange: (value: N8nWorkflowDocument) => void;
  studio: boolean;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [parametersText, setParametersText] = useState("{}");
  const [parametersError, setParametersError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectSource, setConnectSource] = useState("");
  const [connectTarget, setConnectTarget] = useState("");
  const [connectOutput, setConnectOutput] = useState("0");
  const [connectionFeedback, setConnectionFeedback] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const selectedNode = nodes.find((node) => node.id === selectedId) ?? null;
  const workflowRef = useRef(workflow);
  const onChangeRef = useRef(onChange);
  const isFirstRender = useRef(true);
  workflowRef.current = workflow;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    onChangeRef.current(fromCanvas(nodes, edges, workflowRef.current));
  }, [nodes, edges]);

  useEffect(() => {
    if (!nodes.some((node) => node.id === connectSource)) setConnectSource(nodes[0]?.id ?? "");
    if (!nodes.some((node) => node.id === connectTarget)) {
      setConnectTarget(nodes.find((node) => node.id !== connectSource)?.id ?? "");
    }
  }, [connectSource, connectTarget, nodes]);

  function addNode(type: string) {
    const spec = availableNodes.find((item) => item.type === type);
    if (!spec) return;
    let suffix = 2;
    let name = spec.label;
    while (nodes.some((node) => node.id === name)) {
      name = `${spec.label} ${suffix}`;
      suffix += 1;
    }
    const parameters =
      spec.type === "n8n-nodes-base.wait"
        ? { resume: "timeInterval", amount: 1, unit: "minutes" }
        : spec.type === "tigerbot.sendMessage"
          ? { text: "", bold: false, triggerMode: "always" }
          : spec.type === "tigerbot.sendOffer"
            ? {
                introText: "",
                offerTemplate: "button_reveal",
                triggerMode: "start_or_hot_lead",
              }
            : spec.type === "tigerbot.sendPhoto"
              ? { photo: "", caption: "", bold: false }
              : spec.type === "tigerbot.sendLocation"
                ? {
                    latitude: "={{$json.body.update.message.location.latitude}}",
                    longitude: "={{$json.body.update.message.location.longitude}}",
                  }
                : {};
    const previousNode =
      nodes.find((existing) => existing.id === selectedId) ??
      [...nodes].reverse().find((existing) => !edges.some((edge) => edge.source === existing.id));
    const position = previousNode
      ? { x: previousNode.position.x + 300, y: previousNode.position.y }
      : { x: 120 + (nodes.length % 2) * 280, y: 120 + Math.floor(nodes.length / 2) * 190 };
    const node: CanvasNode = {
      id: name,
      type: "tigerFlowNode",
      position,
      data: {
        name,
        n8nType: spec.type,
        typeVersion: spec.version,
        parameters,
        original: {
          name,
          type: spec.type,
          typeVersion: spec.version,
          position: [position.x, position.y],
          parameters,
        },
      },
    };
    setNodes((current) => [...current, node]);
    if (previousNode) {
      setEdges((current) =>
        addEdge(
          {
            id: `next-${previousNode.id}-${node.id}`,
            source: previousNode.id,
            sourceHandle: "0",
            target: node.id,
            type: "smoothstep" as const,
            animated: true,
            markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-accent)" },
            style: { stroke: "var(--flow-accent)", strokeWidth: 2.5 },
          },
          current,
        ),
      );
      setConnectionFeedback(
        `"${node.data.name}" adicionado depois de "${previousNode.data.name}".`,
      );
    } else {
      setConnectionFeedback(`"${node.data.name}" foi adicionado ao fluxo.`);
    }
    setSelectedId(node.id);
    setParametersText(JSON.stringify(parameters, null, 2));
    setParametersError(null);
    setPaletteOpen(false);
  }

  function updateSelected(changes: Partial<CanvasNodeData>) {
    if (!selectedNode) return;
    const requestedName = changes.name?.trim();
    const nextId =
      requestedName && requestedName !== selectedNode.id ? requestedName : selectedNode.id;
    if (nextId !== selectedNode.id && nodes.some((node) => node.id === nextId)) {
      setConnectionFeedback("Já existe um nó com esse nome. Escolha outro nome para continuar.");
      return;
    }
    const nextNodes = nodes.map((node) =>
      node.id === selectedNode.id
        ? { ...node, id: nextId, data: { ...node.data, ...changes } }
        : node,
    );
    if (nextId !== selectedNode.id) {
      const nextEdges = edges.map((edge) => ({
        ...edge,
        source: edge.source === selectedNode.id ? nextId : edge.source,
        target: edge.target === selectedNode.id ? nextId : edge.target,
      }));
      setEdges(nextEdges);
      setSelectedId(nextId);
    }
    setNodes(nextNodes);
    setConnectionFeedback(null);
  }

  function updateParameter(key: string, value: unknown) {
    if (!selectedNode) return;
    updateSelected({
      parameters: { ...selectedNode.data.parameters, [key]: value },
    });
  }

  async function uploadPhoto(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Escolha um arquivo de imagem.");
      return;
    }
    if (file.size > 9_500_000) {
      toast.error("A imagem precisa ter menos de 9,5 MB para o Telegram.");
      return;
    }

    setUploadingPhoto(true);
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Entre novamente para enviar uma imagem ao fluxo.");
      const extension =
        file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${user.id}/n8n/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage
        .from("bot-media")
        .upload(path, file, { contentType: file.type });
      if (error) throw new Error(`Não foi possível salvar a imagem: ${error.message}`);
      updateParameter("photo", path);
      toast.success("Imagem anexada ao fluxo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a imagem.");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  }

  function addManualConnection() {
    if (!connectSource || !connectTarget) {
      setConnectionFeedback("Adicione pelo menos dois nós antes de conectá-los.");
      return;
    }
    if (connectSource === connectTarget) {
      setConnectionFeedback("Escolha dois nós diferentes para criar uma conexão.");
      return;
    }
    if (
      edges.some(
        (edge) =>
          edge.source === connectSource &&
          edge.target === connectTarget &&
          (edge.sourceHandle ?? "0") === connectOutput,
      )
    ) {
      setConnectionFeedback("Essas etapas já estão conectadas por essa saída.");
      return;
    }
    setEdges((current) =>
      addEdge(
        {
          id: `manual-${connectSource}-${connectOutput}-${connectTarget}`,
          source: connectSource,
          sourceHandle: connectOutput,
          target: connectTarget,
          type: "smoothstep" as const,
          animated: true,
          markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-accent)" },
          style: { stroke: "var(--flow-accent)", strokeWidth: 2.5 },
        },
        current,
      ),
    );
    setConnectionFeedback("Conexão adicionada ao fluxo.");
  }

  const editorFields = selectedNode ? parameterFields[selectedNode.data.n8nType] : undefined;

  return (
    <div
      className={`n8n-workflow-editor relative overflow-hidden rounded-2xl border text-foreground ${
        isDark ? "" : "n8n-workflow-editor--light"
      } ${studio ? "n8n-workflow-editor--studio" : ""}`}
    >
      <div className="n8n-workflow-editor__toolbar flex flex-wrap items-center justify-between gap-3 border-b px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Workflow className="size-5" />
          </span>
          <div>
            <p className="text-sm font-semibold">Fluxo do Telegram</p>
            <p className="text-xs text-muted-foreground">
              {nodes.length} etapas · {edges.length} ligações
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setConnectOpen((open) => !open)}
            disabled={nodes.length < 2}
          >
            <GitBranch className="mr-1.5 size-4" />
            Ligar etapas
          </Button>
          <Button
            type="button"
            size="icon"
            variant="outline"
            onClick={() => setIsDark((current) => !current)}
            aria-label={isDark ? "Ativar tema claro" : "Ativar tema escuro"}
            title={isDark ? "Ativar tema claro" : "Ativar tema escuro"}
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Button
            type="button"
            size="icon"
            className="n8n-add-node-button n8n-tiger-menu-trigger"
            onClick={() => setPaletteOpen((open) => !open)}
            aria-expanded={paletteOpen}
            aria-label="Abrir opções TigerBot"
            title="Adicionar etapa TigerBot"
          >
            <span className="n8n-tiger-menu-trigger__mark">
              <img src="/tigerbot-logo.png" alt="" />
              <span aria-hidden="true">+</span>
            </span>
          </Button>
        </div>
      </div>

      {connectionFeedback && !connectOpen && (
        <p className="border-b bg-muted/30 px-4 py-2 text-xs text-muted-foreground" role="status">
          {connectionFeedback}
        </p>
      )}

      {connectOpen && (
        <div className="grid gap-3 border-b bg-muted/30 p-3 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
          <div>
            <Label htmlFor="connect-source">De</Label>
            <select
              id="connect-source"
              className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={connectSource}
              onChange={(event) => {
                setConnectSource(event.target.value);
                setConnectionFeedback(null);
              }}
            >
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.data.name}
                </option>
              ))}
            </select>
          </div>
          <div className="hidden pb-2 text-muted-foreground sm:block" aria-hidden="true">
            →
          </div>
          <div>
            <Label htmlFor="connect-target">Para</Label>
            <select
              id="connect-target"
              className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={connectTarget}
              onChange={(event) => {
                setConnectTarget(event.target.value);
                setConnectionFeedback(null);
              }}
            >
              {nodes
                .filter((node) => node.id !== connectSource)
                .map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.data.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex gap-2">
            {nodes.find((node) => node.id === connectSource)?.data.n8nType ===
              "n8n-nodes-base.if" && (
              <select
                aria-label="Saída da condição"
                className="h-10 rounded-md border bg-background px-3 text-sm"
                value={connectOutput}
                onChange={(event) => setConnectOutput(event.target.value)}
              >
                <option value="0">Sim</option>
                <option value="1">Não</option>
              </select>
            )}
            <Button type="button" onClick={addManualConnection}>
              Conectar
            </Button>
          </div>
          {connectionFeedback && (
            <p className="text-xs text-muted-foreground sm:col-span-full" role="status">
              {connectionFeedback}
            </p>
          )}
        </div>
      )}

      <div className={`n8n-workflow-canvas ${studio ? "n8n-workflow-canvas--studio" : ""}`}>
        <div className="relative h-full min-h-0 w-full">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={(connection: Connection) => {
              if (
                edges.some(
                  (edge) =>
                    edge.source === connection.source &&
                    edge.target === connection.target &&
                    edge.sourceHandle === connection.sourceHandle,
                )
              ) {
                setConnectionFeedback("Essas etapas já estão conectadas por essa saída.");
                return;
              }
              setEdges((current) =>
                addEdge(
                  {
                    id: `edge-${connection.source}-${connection.sourceHandle ?? "0"}-${connection.target}`,
                    ...connection,
                    type: "smoothstep" as const,
                    animated: true,
                    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-accent)" },
                    style: { stroke: "var(--flow-accent)", strokeWidth: 2.5 },
                  },
                  current,
                ),
              );
              setConnectionFeedback("Conexão adicionada.");
            }}
            isValidConnection={(connection) => connection.source !== connection.target}
            onNodeClick={(_event, node) => {
              setSelectedId(node.id);
              setParametersText(JSON.stringify(node.data.parameters, null, 2));
              setParametersError(null);
              setConnectionFeedback(null);
            }}
            onPaneClick={() => setSelectedId(null)}
            connectionMode={ConnectionMode.Loose}
            connectionRadius={56}
            connectionLineStyle={{ stroke: "var(--flow-accent)", strokeWidth: 2.5 }}
            style={{ colorScheme: isDark ? "dark" : "light" }}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.2}
            maxZoom={2}
            deleteKeyCode={["Backspace", "Delete"]}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.2}
              color="rgba(226, 36, 132, 0.2)"
            />
            <Controls position="bottom-right" />
          </ReactFlow>
        </div>

        {paletteOpen && (
          <>
            <button
              type="button"
              className="n8n-node-palette__backdrop"
              aria-label="Fechar menu de etapas"
              onClick={() => setPaletteOpen(false)}
            />
            <aside className="n8n-node-palette animate-in fade-in-0 slide-in-from-left-2">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Opções TigerBot</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Escolha o que adicionar ao seu estúdio de vendas.
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Fechar lista de etapas"
                  onClick={() => setPaletteOpen(false)}
                >
                  <X className="size-4" />
                </Button>
              </div>
              <div className="space-y-4">
                {nodeGroups.map((group) => (
                  <div key={group}>
                    <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {group}
                    </p>
                    <div className="space-y-1">
                      {availableNodes
                        .filter((item) => item.group === group)
                        .map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.type}
                              type="button"
                              onClick={() => addNode(item.type)}
                              disabled={
                                item.type === "n8n-nodes-base.webhook" &&
                                nodes.some((node) => node.data.n8nType === item.type)
                              }
                              className="n8n-node-palette__item group flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition disabled:pointer-events-none disabled:opacity-40"
                            >
                              <span className="n8n-node-palette__icon mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl">
                                <Icon className="size-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs font-semibold">{item.label}</span>
                                <span className="mt-0.5 block text-[10px] leading-4 text-muted-foreground">
                                  {item.description}
                                </span>
                              </span>
                              <Plus className="mt-1 size-3.5 shrink-0 text-primary opacity-70 transition group-hover:scale-110" />
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          </>
        )}
      </div>

      {selectedNode && (
        <section
          className={`n8n-node-settings ${
            studio
              ? "n8n-node-settings--studio"
              : "grid gap-4 border-t bg-card p-4 md:grid-cols-[minmax(200px,0.7fr)_minmax(0,1.3fr)]"
          }`}
        >
          <div className="space-y-3">
            {studio && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Configurar etapa
                </p>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Fechar configurações da etapa"
                  onClick={() => setSelectedId(null)}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )}
            <div>
              <Label htmlFor="n8n-node-name">Nome da etapa</Label>
              <Input
                id="n8n-node-name"
                className="mt-1"
                value={selectedNode.data.name}
                onChange={(event) => updateSelected({ name: event.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="n8n-node-type">Tipo da etapa</Label>
              <select
                id="n8n-node-type"
                className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={selectedNode.data.n8nType}
                onChange={(event) => {
                  const spec = availableNodes.find((item) => item.type === event.target.value);
                  if (!spec) return;
                  setParametersText("{}");
                  setParametersError(null);
                  updateSelected({
                    n8nType: spec.type,
                    typeVersion: spec.version,
                    parameters: {},
                  });
                }}
              >
                {availableNodes.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                setNodes((current) => current.filter((node) => node.id !== selectedNode.id));
                setEdges((current) =>
                  current.filter(
                    (edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id,
                  ),
                );
                setSelectedId(null);
              }}
            >
              <Trash2 className="mr-1.5 size-4" />
              Remover etapa
            </Button>
          </div>
          <div className="min-w-0">
            {editorFields ? (
              <div className="space-y-3">
                {editorFields.map((field) => {
                  const value = selectedNode.data.parameters[field.key];
                  const stringValue =
                    typeof value === "string" || typeof value === "number" ? String(value) : "";
                  const uploadedPhoto = field.key === "photo" && /\/n8n\/[^/]+$/.test(stringValue);
                  const fieldValue = uploadedPhoto ? "Imagem anexada no TigerBot" : stringValue;
                  const boldEnabled = selectedNode.data.parameters["bold"] === true;
                  return (
                    <div key={field.key}>
                      <Label htmlFor={`n8n-param-${field.key}`}>{field.label}</Label>
                      {field.formatting && (
                        <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
                          <span className="text-xs text-muted-foreground">
                            Aplicar negrito ao texto inteiro
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant={boldEnabled ? "default" : "outline"}
                            aria-pressed={boldEnabled}
                            onClick={() => updateParameter("bold", !boldEnabled)}
                          >
                            <Bold className="mr-1.5 size-4" />
                            {boldEnabled ? "Negrito ligado" : "Negrito desligado"}
                          </Button>
                        </div>
                      )}
                      {field.options ? (
                        <select
                          id={`n8n-param-${field.key}`}
                          className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                          value={stringValue || field.options[0]?.value || ""}
                          onChange={(event) => updateParameter(field.key, event.target.value)}
                        >
                          {field.options.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      ) : field.key === "photo" ? (
                        <div className="mt-1 space-y-2">
                          <Input
                            id={`n8n-param-${field.key}`}
                            value={fieldValue}
                            placeholder={field.placeholder}
                            readOnly={uploadedPhoto}
                            onChange={(event) => updateParameter(field.key, event.target.value)}
                          />
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(event) => void uploadPhoto(event.target.files?.[0])}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={uploadingPhoto}
                            onClick={() => photoInputRef.current?.click()}
                          >
                            {uploadingPhoto ? (
                              <Bot className="mr-1.5 size-4 animate-pulse" />
                            ) : (
                              <FileUp className="mr-1.5 size-4" />
                            )}
                            {uploadedPhoto ? "Trocar imagem" : "Escolher imagem"}
                          </Button>
                          {uploadedPhoto && (
                            <p className="text-xs text-muted-foreground">
                              Arquivo privado do seu fluxo; o TigerBot envia pelo Telegram.
                            </p>
                          )}
                        </div>
                      ) : field.multiline ? (
                        <Textarea
                          id={`n8n-param-${field.key}`}
                          className="mt-1 min-h-24"
                          value={fieldValue}
                          placeholder={field.placeholder}
                          onChange={(event) => updateParameter(field.key, event.target.value)}
                        />
                      ) : (
                        <Input
                          id={`n8n-param-${field.key}`}
                          className="mt-1"
                          value={fieldValue}
                          placeholder={field.placeholder}
                          onChange={(event) => updateParameter(field.key, event.target.value)}
                        />
                      )}
                    </div>
                  );
                })}
                <p className="text-xs text-muted-foreground">
                  {selectedNode.data.n8nType === "tigerbot.sendOffer"
                    ? "Os planos, valores, gateways e confirmação de pagamento vêm da loja deste bot."
                    : "O TigerBot envia esta resposta ao chat que iniciou a conversa com o bot."}
                </p>
              </div>
            ) : (
              <>
                <Label htmlFor="n8n-node-parameters">Parâmetros do nó (JSON)</Label>
                <Textarea
                  id="n8n-node-parameters"
                  className="mt-1 min-h-40 font-mono text-xs"
                  value={parametersText}
                  onChange={(event) => {
                    const text = event.target.value;
                    setParametersText(text);
                    try {
                      const parsed: unknown = JSON.parse(text);
                      if (!isRecord(parsed)) {
                        setParametersError("Os parâmetros precisam ser um objeto JSON.");
                        return;
                      }
                      setParametersError(null);
                      updateSelected({ parameters: parsed });
                    } catch {
                      setParametersError("JSON incompleto ou inválido.");
                    }
                  }}
                />
                {parametersError && (
                  <p className="mt-1 text-xs text-destructive" role="alert">
                    {parametersError}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  O TigerBot valida os tipos de nó permitidos antes de publicar no n8n.
                </p>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
