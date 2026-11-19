import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { currentBot, tg } from "./telegram.server";
import { createCharge } from "./payments.server";

type B8tNode = { id: string; type: string; data: Record<string, any>; position: { x: number; y: number } };
type B8tEdge = { id: string; source: string; target: string; sourceHandle?: string | null; label?: string | null };

function chatAndUser(update: any) {
  const message = update.message;
  const callback = update.callback_query;
  const chatId = Number(message?.chat?.id ?? callback?.message?.chat?.id ?? 0);
  const tgUserId = Number(message?.from?.id ?? callback?.from?.id ?? 0);
  const text = String(message?.text ?? callback?.data ?? "");
  return { chatId, tgUserId, text };
}

function compare(actual: unknown, operator: string, expected: unknown) {
  const a = String(actual ?? "");
  const b = String(expected ?? "");
  if (operator === "equals") return a === b;
  if (operator === "contains") return a.toLowerCase().includes(b.toLowerCase());
  if (operator === "startsWith") return a.toLowerCase().startsWith(b.toLowerCase());
  if (operator === "notEquals") return a !== b;
  return false;
}

export async function handleB8tUpdate(update: any): Promise<boolean> {
  const db = supabaseAdmin as any;
  const bot = currentBot();
  const { chatId, tgUserId, text } = chatAndUser(update);
  if (!chatId) return false;

  const { data: flow } = await db
    .from("b8t_flows")
    .select("id,data")
    .eq("bot_id", bot.id)
    .eq("owner_id", bot.row.owner_id)
    .eq("active", true)
    .maybeSingle();
  if (!flow?.data) return false;

  const document = flow.data as { nodes: B8tNode[]; edges: B8tEdge[] };
  const nodes = Array.isArray(document.nodes) ? document.nodes : [];
  const edges = Array.isArray(document.edges) ? document.edges : [];
  if (!nodes.length) return true;

  let { data: session } = await db
    .from("b8t_flow_sessions")
    .select("*")
    .eq("flow_id", flow.id)
    .eq("bot_id", bot.id)
    .eq("chat_id", chatId)
    .maybeSingle();
  if (!session) {
    const start = nodes.find((n) => n.type === "start") ?? nodes[0];
    const inserted = await db.from("b8t_flow_sessions").insert({
      flow_id: flow.id,
      bot_id: bot.id,
      chat_id: chatId,
      tg_user_id: tgUserId,
      current_node_id: start.id,
      variables: {},
    }).select("*").single();
    if (inserted.error) throw inserted.error;
    session = inserted.data;
  }

  let currentId = session.current_node_id as string | null;
  let variables = (session.variables ?? {}) as Record<string, unknown>;
  const visited = new Set<string>();

  async function outgoing(nodeId: string, conditionResult?: boolean): Promise<string | null> {
    const outgoingEdges = edges.filter((edge) => edge.source === nodeId);
    if (!outgoingEdges.length) return null;
    if (conditionResult !== undefined) {
      const targetLabel = conditionResult ? "true" : "false";
      const labeled = outgoingEdges.find((edge) => String(edge.label ?? "").toLowerCase() === targetLabel);
      if (labeled) return labeled.target;
    }
    return outgoingEdges[0]?.target ?? null;
  }

  async function execute(nodeId: string) {
    currentId = nodeId;
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = nodes.find((item) => item.id === nodeId);
    if (!node) return;
    const data = node.data ?? {};
    let next: string | null = await outgoing(nodeId);

    if (node.type === "message") {
      await tg("sendMessage", { chat_id: chatId, text: String(data.text ?? data.title ?? ""), parse_mode: "HTML" });
    } else if (node.type === "image" && data.url) {
      await tg("sendPhoto", { chat_id: chatId, photo: data.url, caption: data.text ?? "" });
    } else if (node.type === "video" && data.url) {
      await tg("sendVideo", { chat_id: chatId, video: data.url, caption: data.text ?? "" });
    } else if (node.type === "audio" && data.url) {
      await tg("sendAudio", { chat_id: chatId, audio: data.url, caption: data.text ?? "" });
    } else if (node.type === "document" && data.url) {
      await tg("sendDocument", { chat_id: chatId, document: data.url, caption: data.text ?? "" });
    } else if (node.type === "buttons") {
      const labels = String(data.buttons ?? "").split("\n").map((item) => item.trim()).filter(Boolean).slice(0, 100);
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data.text ?? data.title ?? "Escolha uma opção"),
        reply_markup: { inline_keyboard: labels.map((label) => [{ text: label, callback_data: `b8t:${label}` }]) },
      });
      if (update.callback_query) await tg("answerCallbackQuery", { callback_query_id: update.callback_query.id });
      next = null;
    } else if (node.type === "wait") {
      const seconds = Math.min(60, Math.max(0, Math.round(Number(data.seconds) || 0)));
      if (seconds) await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    } else if (node.type === "input") {
      if (update.message?.text) {
        variables[String(data.variable ?? "answer")] = text;
        const afterInput = await outgoing(nodeId);
        next = afterInput;
      } else {
        await tg("sendMessage", { chat_id: chatId, text: String(data.text ?? "Digite sua resposta.") });
        next = nodeId;
      }
    } else if (node.type === "condition") {
      const actual = data.variable ? variables[data.variable] : text;
      const result = compare(actual, String(data.operator ?? "equals"), data.value);
      next = await outgoing(nodeId, result);
    } else if (node.type === "action") {
      if (data.action === "create_payment" || data.provider === "pix") {
        const amount = Math.round(Number(data.amountCents ?? 0));
        if (amount >= 100) {
          const charge = await createCharge({
            kind: "sale",
            ownerId: bot.row.owner_id,
            amountCents: amount,
            description: String(data.description ?? "Pagamento via Fluxo B8T"),
            planId: data.planId,
            tgUserId,
            botId: bot.id,
            baseHint: process.env.PUBLIC_BASE_URL,
          });
          await tg("sendMessage", { chat_id: chatId, text: charge.pix_code ? "Pagamento Pix criado. Copie o código abaixo:" : "Não foi possível gerar o Pix.", parse_mode: "HTML" });
          if (charge.pix_code) await tg("sendMessage", { chat_id: chatId, text: `<code>${charge.pix_code}</code>`, parse_mode: "HTML" });
        }
      }
    } else if (node.type === "redirect" && data.url) {
      await tg("sendMessage", { chat_id: chatId, text: data.url });
    }

    if (next && next !== nodeId) await execute(next);
  }

  if (text === "/start" || !currentId) {
    const start = nodes.find((n) => n.type === "start") ?? nodes[0];
    currentId = start.id;
  } else {
    const current = nodes.find((n) => n.id === currentId);
    if (current?.type === "buttons") {
      const callbackText = text.replace(/^b8t:/, "");
      const buttonEdge = edges.find((edge) => edge.source === currentId && String(edge.label ?? "").toLowerCase() === callbackText.toLowerCase());
      if (buttonEdge) currentId = buttonEdge.target;
      else currentId = await outgoing(currentId);
    }
  }
  await execute(currentId!);
  const updated = await db.from("b8t_flow_sessions").update({
    current_node_id: currentId,
    tg_user_id: tgUserId,
    variables,
    updated_at: new Date().toISOString(),
  }).eq("id", session.id);
  if (updated.error) throw updated.error;
  return true;
}
