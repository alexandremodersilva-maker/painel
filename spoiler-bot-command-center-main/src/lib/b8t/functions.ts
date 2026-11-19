import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const nodeSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(["start","message","image","video","audio","document","buttons","condition","wait","input","action","redirect"]),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }),
  data: z.record(z.unknown()).default({}),
}).passthrough();

const edgeSchema = z.object({
  id: z.string().min(1).max(150),
  source: z.string().min(1).max(100),
  target: z.string().min(1).max(100),
  sourceHandle: z.string().nullish(),
  targetHandle: z.string().nullish(),
  label: z.string().max(200).nullish(),
  type: z.string().nullish(),
}).passthrough();

export const b8tDocumentSchema = z.object({
  format: z.literal("b8t"),
  version: z.literal("1.0"),
  name: z.string().trim().min(1).max(120),
  nodes: z.array(nodeSchema).max(500),
  edges: z.array(edgeSchema).max(1500),
  metadata: z.record(z.unknown()).default({}),
}).strict();

export type B8tDocument = z.infer<typeof b8tDocumentSchema>;

async function dbAndOwner(context: { userId: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin as any, ownerId: context.userId };
}

async function assertBotOwner(db: any, ownerId: string, botId: string) {
  const { data, error } = await db.from("bots").select("id").eq("id", botId).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error(`Não foi possível verificar o bot: ${error.message}`);
  if (!data) throw new Error("O bot não pertence à sua conta.");
}

export const listB8tFlows = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, ownerId } = await dbAndOwner(context);
    const { data, error } = await db.from("b8t_flows").select("id,bot_id,name,active,data,created_at,updated_at").eq("owner_id", ownerId).order("updated_at", { ascending: false });
    if (error) throw new Error(`Não foi possível listar os fluxos: ${error.message}`);
    return data ?? [];
  });

export const saveB8tFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; botId: string; name: string; data: unknown }) =>
    z.object({
      id: z.string().uuid().optional(),
      botId: z.string().uuid(),
      name: z.string().trim().min(1).max(120),
      data: z.unknown(),
    }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    let document: B8tDocument;
    try {
      document = b8tDocumentSchema.parse({ ...(data.data as object), name: data.name });
    } catch (error) {
      throw new Error(error instanceof Error ? `Arquivo de fluxo inválido: ${error.message}` : "Arquivo de fluxo inválido.");
    }
    const payload = { owner_id: ownerId, bot_id: data.botId, name: data.name, data: document, updated_at: new Date().toISOString() };
    const result = data.id
      ? await db.from("b8t_flows").update(payload).eq("id", data.id).eq("owner_id", ownerId).select("*").single()
      : await db.from("b8t_flows").insert(payload).select("*").single();
    if (result.error) throw new Error(`Não foi possível salvar o fluxo: ${result.error.message}`);
    return result.data;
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
  .inputValidator((d: { id: string; botId: string }) => z.object({ id: z.string().uuid(), botId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    const { data: flow, error: flowError } = await db.from("b8t_flows").select("id,name").eq("id", data.id).eq("owner_id", ownerId).eq("bot_id", data.botId).maybeSingle();
    if (flowError) throw new Error(`Não foi possível verificar o fluxo: ${flowError.message}`);
    if (!flow) throw new Error("Fluxo não encontrado.");
    await db.from("b8t_flows").update({ active: false }).eq("bot_id", data.botId).eq("owner_id", ownerId);
    const { error } = await db.from("b8t_flows").update({ active: true, updated_at: new Date().toISOString() }).eq("id", data.id).eq("owner_id", ownerId);
    if (error) throw new Error(`Não foi possível ativar o fluxo: ${error.message}`);
    return { ok: true, name: flow.name };
  });

export const deactivateB8tFlows = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { botId: string }) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, ownerId } = await dbAndOwner(context);
    await assertBotOwner(db, ownerId, data.botId);
    const { error } = await db.from("b8t_flows").update({ active: false }).eq("bot_id", data.botId).eq("owner_id", ownerId);
    if (error) throw new Error(`Não foi possível restaurar o fluxo padrão: ${error.message}`);
    return { ok: true };
  });
