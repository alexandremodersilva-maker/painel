import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { currentBot, tg } from "./telegram.server";
import { createCharge } from "./payments.server";
import { createB8tPlanCheckout, startB8tRecovery } from "./bot.server";

type B8tNodeData = Record<string, unknown> & {
  text?: unknown;
  title?: unknown;
  url?: unknown;
  buttons?: unknown;
  seconds?: unknown;
  variable?: unknown;
  operator?: unknown;
  value?: unknown;
  action?: unknown;
  provider?: unknown;
  amountCents?: unknown;
  description?: unknown;
  planId?: unknown;
  planName?: unknown;
  expectedPriceCents?: unknown;
  buttonText?: unknown;
  startRecovery?: unknown;
};
type B8tNode = { id: string; type: string; data: B8tNodeData; position: { x: number; y: number } };
type B8tEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  label?: string | null;
};
type TelegramUpdate = {
  message?: {
    chat?: { id?: number };
    from?: { id?: number };
    text?: string;
  };
  callback_query?: {
    id?: string;
    message?: { chat?: { id?: number } };
    from?: { id?: number };
    data?: string;
  };
};

function chatAndUser(update: TelegramUpdate) {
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

export async function handleB8tUpdate(update: TelegramUpdate): Promise<boolean> {
  const db = supabaseAdmin;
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
    if (!start) return true;
    const inserted = await db
      .from("b8t_flow_sessions")
      .insert({
        flow_id: flow.id,
        bot_id: bot.id,
        chat_id: chatId,
        tg_user_id: tgUserId,
        current_node_id: start.id,
        variables: {},
      })
      .select("*")
      .single();
    if (inserted.error) throw inserted.error;
    session = inserted.data;
  }

  let currentId = session.current_node_id as string | null;
  const variables: Record<string, Json | undefined> =
    session.variables && typeof session.variables === "object" && !Array.isArray(session.variables)
      ? session.variables
      : {};
  const visited = new Set<string>();

  async function outgoing(nodeId: string, branch?: boolean | string): Promise<string | null> {
    const outgoingEdges = edges.filter((edge) => edge.source === nodeId);
    if (!outgoingEdges.length) return null;
    if (typeof branch === "string") {
      return (
        outgoingEdges.find((edge) =>
          [edge.label, edge.sourceHandle].some(
            (value) => String(value ?? "").toLowerCase() === branch.toLowerCase(),
          ),
        )?.target ?? null
      );
    }
    if (typeof branch === "boolean") {
      const targetLabel = branch ? "true" : "false";
      const labeled = outgoingEdges.find((edge) =>
        [edge.label, edge.sourceHandle].some(
          (value) => String(value ?? "").toLowerCase() === targetLabel,
        ),
      );
      if (labeled) return labeled.target;
      const fallback = outgoingEdges.find(
        (edge) =>
          !["true", "false"].includes(String(edge.label ?? "").toLowerCase()) &&
          !["true", "false"].includes(String(edge.sourceHandle ?? "").toLowerCase()),
      );
      return fallback?.target ?? null;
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
      if (data.startRecovery === true) {
        try {
          await startB8tRecovery(tgUserId, chatId);
        } catch (error) {
          console.error("B8T recovery scheduling failed", error);
        }
      }
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data.text ?? data.title ?? ""),
        parse_mode: "HTML",
      });
    } else if (node.type === "image" && data.url) {
      await tg("sendPhoto", { chat_id: chatId, photo: data.url, caption: data.text ?? "" });
    } else if (node.type === "video" && data.url) {
      await tg("sendVideo", { chat_id: chatId, video: data.url, caption: data.text ?? "" });
    } else if (node.type === "audio" && data.url) {
      await tg("sendAudio", { chat_id: chatId, audio: data.url, caption: data.text ?? "" });
    } else if (node.type === "document" && data.url) {
      await tg("sendDocument", { chat_id: chatId, document: data.url, caption: data.text ?? "" });
    } else if (node.type === "buttons") {
      next = null;
      const labels = String(data.buttons ?? "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 100);
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data.text ?? data.title ?? "Escolha uma opção"),
        reply_markup: {
          inline_keyboard: labels.map((label) => [{ text: label, callback_data: `b8t:${label}` }]),
        },
      });
    } else if (node.type === "input") {
      if (update.message?.text) {
        const variableName =
          typeof data.variable === "string" && data.variable ? data.variable : "answer";
        variables[variableName] = text;
        const afterInput = await outgoing(nodeId);
        next = afterInput;
      } else {
        await tg("sendMessage", {
          chat_id: chatId,
          text: String(data.text ?? "Digite sua resposta."),
        });
        next = nodeId;
      }
    } else if (node.type === "condition") {
      const actual =
        typeof data.variable === "string" && data.variable ? variables[data.variable] : text;
      const result = compare(actual, String(data.operator ?? "equals"), data.value);
      next = await outgoing(nodeId, result);
    } else if (node.type === "action") {
      if (data.action === "create_plan_checkout") {
        try {
          const planName = String(data.planName ?? "").trim();
          if (!planName) throw new Error("Escolha o plano associado a esta cobrança.");
          const expectedPriceCents = Number(data.expectedPriceCents);
          await createB8tPlanCheckout({
            chatId,
            tgUserId,
            planName,
            ...(Number.isInteger(expectedPriceCents) && expectedPriceCents > 0
              ? { expectedPriceCents }
              : {}),
          });
          next = await outgoing(nodeId, "success");
        } catch (error) {
          console.error("B8T plan checkout failed", error);
          next = await outgoing(nodeId, "error");
          if (!next) {
            await tg("sendMessage", {
              chat_id: chatId,
              text: "Não foi possível concluir o checkout. Se recebeu um link de pagamento, confira-o antes de tentar novamente; se não recebeu, fale com o suporte.",
            });
          }
        }
      } else if (data.action === "create_payment" || data.provider === "pix") {
        const amount = Math.round(Number(data.amountCents ?? 0));
        if (!Number.isFinite(amount) || amount < 100)
          throw new Error("Configure um valor de pagamento de pelo menos R$ 1,00.");
        const charge = await createCharge({
          kind: "sale",
          ownerId: bot.row.owner_id,
          amountCents: amount,
          description: String(data.description ?? "Pagamento pelo bot"),
          ...(typeof data.planId === "string" && data.planId ? { planId: data.planId } : {}),
          tgUserId,
          botId: bot.id,
          ...(process.env["PUBLIC_BASE_URL"] ? { baseHint: process.env["PUBLIC_BASE_URL"] } : {}),
        });
        if (charge.pix_code) {
          await tg("sendMessage", {
            chat_id: chatId,
            text: "Pagamento Pix criado. Copie o código abaixo:",
          });
          await tg("sendMessage", {
            chat_id: chatId,
            text: `<code>${String(charge.pix_code).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</code>`,
            parse_mode: "HTML",
          });
        } else if (charge.checkout_url) {
          await tg("sendMessage", {
            chat_id: chatId,
            text: `Finalize o pagamento pelo link: ${charge.checkout_url}`,
          });
        } else {
          throw new Error(
            "A cobrança foi criada, mas o provedor não retornou um código Pix ou link de pagamento.",
          );
        }
      }
    } else if (node.type === "redirect" && data.url) {
      const url = new URL(String(data.url));
      if (url.protocol !== "https:")
        throw new Error("Os links de redirecionamento devem usar HTTPS.");
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data.text ?? "Acesse o link abaixo:"),
        reply_markup: {
          inline_keyboard: [
            [{ text: String(data.buttonText ?? "Abrir link"), url: url.toString() }],
          ],
        },
      });
    }

    if (next && next !== nodeId) await execute(next);
  }

  if (text === "/start" || !currentId) {
    const start = nodes.find((n) => n.type === "start") ?? nodes[0];
    currentId = start?.id ?? null;
    if (!currentId) return true;
  } else {
    const current = nodes.find((n) => n.id === currentId);
    if (current?.type === "buttons") {
      const callbackText = text.replace(/^b8t:/, "");
      const buttonEdge = edges.find(
        (edge) =>
          edge.source === currentId &&
          String(edge.label ?? "").toLowerCase() === callbackText.toLowerCase(),
      );
      if (buttonEdge) currentId = buttonEdge.target;
      else currentId = current.id;
    }
  }
  if (update.callback_query?.id)
    await tg("answerCallbackQuery", { callback_query_id: update.callback_query.id });
  await execute(currentId!);
  const updated = await db
    .from("b8t_flow_sessions")
    .update({
      current_node_id: currentId,
      tg_user_id: tgUserId,
      variables,
      updated_at: new Date().toISOString(),
    })
    .eq("id", session.id);
  if (updated.error) throw updated.error;
  return true;
}
