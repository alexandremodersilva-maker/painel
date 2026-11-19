import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(jsonValueSchema),
  ]),
);

const nodeSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum([
    "start",
    "message",
    "image",
    "video",
    "audio",
    "document",
    "buttons",
    "products",
    "condition",
    "wait",
    "input",
    "action",
    "redirect",
  ]),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  data: z.record(jsonValueSchema).default({}),
});

const edgeSchema = z.object({
  id: z.string().min(1).max(150),
  source: z.string().min(1).max(100),
  target: z.string().min(1).max(100),
  sourceHandle: z.string().nullish(),
  targetHandle: z.string().nullish(),
  label: z.string().max(200).nullish(),
  type: z.string().nullish(),
});

export const b8tDocumentSchema = z
  .object({
    format: z.literal("b8t"),
    version: z.literal("1.0"),
    name: z.string().trim().min(1).max(120),
    nodes: z.array(nodeSchema).max(500),
    edges: z.array(edgeSchema).max(1500),
    metadata: z.record(jsonValueSchema).default({}),
  })
  .strict()
  .superRefine((document, context) => {
    const nodeIds = new Set<string>();
    for (const [index, node] of document.nodes.entries()) {
      if (nodeIds.has(node.id)) {
        context.addIssue({
          code: "custom",
          path: ["nodes", index, "id"],
          message: `ID de bloco duplicado: ${node.id}`,
        });
      }
      nodeIds.add(node.id);
    }

    const edgeIds = new Set<string>();
    for (const [index, edge] of document.edges.entries()) {
      if (edgeIds.has(edge.id)) {
        context.addIssue({
          code: "custom",
          path: ["edges", index, "id"],
          message: `ID de conexão duplicado: ${edge.id}`,
        });
      }
      edgeIds.add(edge.id);
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
        context.addIssue({
          code: "custom",
          path: ["edges", index],
          message: "A conexão precisa apontar para blocos existentes.",
        });
      }
    }
  });

export type B8tDocument = z.infer<typeof b8tDocumentSchema>;

export function validateRunnableB8tFlow(document: B8tDocument): string[] {
  const issues: string[] = [];
  const starts = document.nodes.filter((node) => node.type === "start");
  if (starts.length !== 1) {
    issues.push("O fluxo precisa ter exatamente um bloco Início.");
  }

  const outgoing = new Map<string, typeof document.edges>();
  for (const edge of document.edges) {
    const edges = outgoing.get(edge.source) ?? [];
    edges.push(edge);
    outgoing.set(edge.source, edges);
  }

  for (const node of document.nodes) {
    const edges = outgoing.get(node.id) ?? [];
    const labels = new Set(
      edges.map((edge) =>
        String(edge.label ?? "")
          .trim()
          .toLowerCase(),
      ),
    );
    if (node.type === "buttons") {
      const options = String(node.data["buttons"] ?? "")
        .split(/\r?\n/)
        .map((option) => option.trim())
        .filter(Boolean);
      if (!options.length) {
        issues.push(`O bloco "${node.data["title"] ?? node.id}" não tem opções de botão.`);
      }
      for (const option of options) {
        if (!labels.has(option.toLowerCase())) {
          issues.push(
            `Falta ligar a opção "${option}" do bloco "${node.data["title"] ?? node.id}".`,
          );
        }
      }
    } else if (node.type === "condition") {
      if (!labels.has("true") || !labels.has("false")) {
        issues.push(
          `A condição "${node.data["title"] ?? node.id}" precisa de saídas true e false conectadas.`,
        );
      }
    } else if (node.type === "action" && node.data["action"] === "create_plan_checkout") {
      if (!labels.has("success") || !labels.has("error")) {
        issues.push(
          `O checkout "${node.data["title"] ?? node.id}" precisa de saídas success e error.`,
        );
      }
    }
  }

  const start = starts[0];
  if (start) {
    const reachable = new Set<string>();
    const pending = [start.id];
    while (pending.length) {
      const current = pending.pop();
      if (!current || reachable.has(current)) continue;
      reachable.add(current);
      for (const edge of outgoing.get(current) ?? []) pending.push(edge.target);
    }
    const disconnected = document.nodes.filter((node) => !reachable.has(node.id));
    if (disconnected.length) {
      issues.push(
        `Há blocos sem caminho desde o Início: ${disconnected.map((node) => String(node.data["title"] ?? node.id)).join(", ")}.`,
      );
    }
  }

  return issues;
}

async function dbAndOwner(context: { userId: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, ownerId: context.userId };
}

async function assertBotOwner(
  db: Awaited<ReturnType<typeof dbAndOwner>>["db"],
  ownerId: string,
  botId: string,
) {
  const { data, error } = await db
    .from("bots")
    .select("id")
    .eq("id", botId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível verificar o bot: ${error.message}`);
  if (!data) throw new Error("O bot não pertence à sua conta.");
}

export const listB8tFlows = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, ownerId } = await dbAndOwner(context);
    const { data, error } = await db
      .from("b8t_flows")
      .select("id,bot_id,name,active,data,created_at,updated_at")
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false });
    if (error) throw new Error(`Não foi possível listar os fluxos: ${error.message}`);
    return (data ?? []).map((flow) => ({
      ...flow,
      data: b8tDocumentSchema.parse(flow.data),
    }));
  });

export const saveB8tFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; botId: string; name: string; data: unknown }) =>
    z
      .object({
        id: z.string().uuid().optional(),
        botId: z.string().uuid(),
        name: z.string().trim().min(1).max(120),
        data: z.unknown(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    let document: B8tDocument;
    try {
      document = b8tDocumentSchema.parse({ ...(data.data as object), name: data.name });
    } catch (error) {
      throw new Error(
        error instanceof Error
          ? `Arquivo de fluxo inválido: ${error.message}`
          : "Arquivo de fluxo inválido.",
      );
    }
    const payload = {
      owner_id: ownerId,
      bot_id: data.botId,
      name: data.name,
      data: document,
      updated_at: new Date().toISOString(),
    };
    const result = data.id
      ? await db
          .from("b8t_flows")
          .update(payload)
          .eq("id", data.id)
          .eq("owner_id", ownerId)
          .select("*")
          .single()
      : await db.from("b8t_flows").insert(payload).select("*").single();
    if (result.error) throw new Error(`Não foi possível salvar o fluxo: ${result.error.message}`);
    return { ...result.data, data: document };
  });

export const deleteB8tFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    const { error } = await db.from("b8t_flows").delete().eq("id", data.id).eq("owner_id", ownerId);
    if (error) throw new Error(`Não foi possível excluir o fluxo: ${error.message}`);
    return { ok: true };
  });

export const activateB8tFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; botId: string }) =>
    z.object({ id: z.string().uuid(), botId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    const { data: flow, error: flowError } = await db
      .from("b8t_flows")
      .select("id,name")
      .eq("id", data.id)
      .eq("owner_id", ownerId)
      .eq("bot_id", data.botId)
      .maybeSingle();
    if (flowError) throw new Error(`Não foi possível verificar o fluxo: ${flowError.message}`);
    if (!flow) throw new Error("Fluxo não encontrado.");
    await db
      .from("b8t_flows")
      .update({ active: false })
      .eq("bot_id", data.botId)
      .eq("owner_id", ownerId);
    const { error } = await db
      .from("b8t_flows")
      .update({ active: true, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("owner_id", ownerId);
    if (error) throw new Error(`Não foi possível ativar o fluxo: ${error.message}`);
    return { ok: true, name: flow.name };
  });

export const deactivateB8tFlows = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { botId: string }) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    const { error } = await db
      .from("b8t_flows")
      .update({ active: false })
      .eq("bot_id", data.botId)
      .eq("owner_id", ownerId);
    if (error) throw new Error(`Não foi possível restaurar o fluxo padrão: ${error.message}`);
    return { ok: true };
  });
