import { useEffect, useMemo, useRef, useState } from "react";
import {
  addEdge,
  Background,
  Controls,
  Handle,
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
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { N8nWorkflowDocument, N8nWorkflowNode } from "@/lib/backend/n8n.server";

type CanvasNodeData = {
  name: string;
  n8nType: string;
  typeVersion: number;
  parameters: Record<string, unknown>;
  original: N8nWorkflowNode;
  [key: string]: unknown;
};
type CanvasNode = Node<CanvasNodeData, "tigerFlowNode">;

const availableNodes = [
  { type: "n8n-nodes-base.webhook", label: "Evento TigerBot", version: 2 },
  { type: "n8n-nodes-base.set", label: "Preparar dados", version: 3.4 },
  { type: "n8n-nodes-base.if", label: "Condição", version: 2.2 },
  { type: "n8n-nodes-base.switch", label: "Escolher caminho", version: 3.2 },
  { type: "n8n-nodes-base.wait", label: "Aguardar", version: 1.1 },
  { type: "n8n-nodes-base.merge", label: "Unir caminhos", version: 3.2 },
  { type: "n8n-nodes-base.noOp", label: "Fim", version: 1 },
  { type: "tigerbot.sendMessage", label: "Enviar mensagem Telegram", version: 1 },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function N8nCanvasNode({ data, selected }: NodeProps<CanvasNode>) {
  const label = availableNodes.find((item) => item.type === data.n8nType)?.label ?? data.n8nType;
  return (
    <div
      className={`min-w-52 rounded-xl border bg-card px-3 py-2 shadow-lg ${
        selected ? "border-primary ring-2 ring-primary/30" : "border-border"
      }`}
    >
      <Handle type="target" position={Position.Top} />
      <div className="text-xs font-medium text-primary">{label}</div>
      <div className="max-w-56 truncate text-sm font-semibold">{data.name}</div>
      {data.n8nType === "n8n-nodes-base.if" || data.n8nType === "n8n-nodes-base.switch" ? (
        <>
          <Handle id="0" type="source" position={Position.Bottom} style={{ left: "30%" }} />
          <Handle id="1" type="source" position={Position.Bottom} style={{ left: "70%" }} />
        </>
      ) : (
        <Handle id="0" type="source" position={Position.Bottom} />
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
      name: node.data.name.trim(),
      type: node.data.n8nType,
      typeVersion: node.data.typeVersion,
      position: [node.position.x, node.position.y] as [number, number],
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
}: {
  workflow: N8nWorkflowDocument;
  onChange: (value: N8nWorkflowDocument) => void;
}) {
  const initial = useMemo(() => toCanvas(workflow), [workflow]);
  return (
    <ReactFlowProvider>
      <N8nWorkflowCanvas
        key={workflow.nodes.map((node) => `${node.id ?? node.name}:${node.type}`).join("|")}
        workflow={workflow}
        initialNodes={initial.nodes}
        initialEdges={initial.edges}
        onChange={onChange}
      />
    </ReactFlowProvider>
  );
}

function N8nWorkflowCanvas({
  workflow,
  initialNodes,
  initialEdges,
  onChange,
}: {
  workflow: N8nWorkflowDocument;
  initialNodes: CanvasNode[];
  initialEdges: Edge[];
  onChange: (value: N8nWorkflowDocument) => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [parametersText, setParametersText] = useState("{}");
  const [parametersError, setParametersError] = useState<string | null>(null);
  const selectedNode = nodes.find((node) => node.id === selectedId) ?? null;
  const workflowRef = useRef(workflow);
  const onChangeRef = useRef(onChange);
  workflowRef.current = workflow;
  onChangeRef.current = onChange;

  useEffect(() => {
    onChangeRef.current(fromCanvas(nodes, edges, workflowRef.current));
  }, [nodes, edges]);

  useEffect(() => {
    setParametersText(JSON.stringify(selectedNode?.data.parameters ?? {}, null, 2));
    setParametersError(null);
  }, [selectedNode?.id, selectedNode?.data.parameters]);

  function commit(nextNodes: CanvasNode[], nextEdges = edges) {
    setNodes(nextNodes);
    setEdges(nextEdges);
  }

  function addNode(type: string) {
    const spec = availableNodes.find((item) => item.type === type);
    if (!spec) return;
    const name = `${spec.label} ${nodes.length}`;
    const node: CanvasNode = {
      id: name,
      type: "tigerFlowNode",
      position: { x: 120 + (nodes.length % 3) * 260, y: 180 + Math.floor(nodes.length / 3) * 170 },
      data: {
        name,
        n8nType: spec.type,
        typeVersion: spec.version,
        parameters:
          spec.type === "n8n-nodes-base.wait"
            ? { resume: "timeInterval", amount: 1, unit: "minutes" }
            : spec.type === "tigerbot.sendMessage"
              ? { chatId: "={{$json.chat_id}}", text: "Sua mensagem aqui" }
              : {},
        original: {
          name,
          type: spec.type,
          typeVersion: spec.version,
          position: [120, 120],
          parameters: {},
        },
      },
    };
    commit([...nodes, node]);
    setSelectedId(node.id);
  }

  function updateSelected(changes: Partial<CanvasNodeData>) {
    if (!selectedNode) return;
    const next = nodes.map((node) =>
      node.id === selectedNode.id
        ? { ...node, id: changes.name?.trim() || node.id, data: { ...node.data, ...changes } }
        : node,
    );
    const renamed = next.find((node) => node.id !== selectedNode.id);
    if (renamed) {
      const oldId = selectedNode.id;
      const nextId = renamed.id;
      const nextEdges = edges.map((edge) => ({
        ...edge,
        source: edge.source === oldId ? nextId : edge.source,
        target: edge.target === oldId ? nextId : edge.target,
      }));
      setEdges(nextEdges);
      setSelectedId(nextId);
      commit(next, nextEdges);
      return;
    }
    commit(next);
  }

  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <div className="flex flex-wrap gap-2 border-b p-3">
        {availableNodes.map((item) => (
          <Button
            key={item.type}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => addNode(item.type)}
          >
            + {item.label}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={!selectedNode}
          onClick={() => {
            if (!selectedNode) return;
            const nextNodes = nodes.filter((node) => node.id !== selectedNode.id);
            const nextEdges = edges.filter(
              (edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id,
            );
            setEdges(nextEdges);
            setSelectedId(null);
            commit(nextNodes, nextEdges);
          }}
        >
          Remover nó selecionado
        </Button>
      </div>
      <div className="h-[460px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={(connection: Connection) => {
            setEdges(addEdge(connection, edges));
          }}
          onNodeClick={(_event, node) => setSelectedId(node.id)}
          onPaneClick={() => setSelectedId(null)}
          fitView
          deleteKeyCode={["Backspace", "Delete"]}
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>
      {selectedNode && (
        <section className="grid gap-3 border-t p-3 md:grid-cols-2">
          <div>
            <Label htmlFor="n8n-node-name">Nome do nó</Label>
            <input
              id="n8n-node-name"
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={selectedNode.data.name}
              onChange={(event) => updateSelected({ name: event.target.value })}
            />
            <Label htmlFor="n8n-node-type" className="mt-3 block">
              Tipo
            </Label>
            <select
              id="n8n-node-type"
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={selectedNode.data.n8nType}
              onChange={(event) => {
                const spec = availableNodes.find((item) => item.type === event.target.value);
                if (!spec) return;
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
          <div>
            <Label htmlFor="n8n-node-parameters">Parâmetros do nó (JSON)</Label>
            <Textarea
              id="n8n-node-parameters"
              className="mt-1 min-h-32 font-mono text-xs"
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
          </div>
        </section>
      )}
    </div>
  );
}
