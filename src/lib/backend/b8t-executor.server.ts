import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { currentBot, esc, tg } from "./telegram.server";
import { createCharge } from "./payments.server";

type B8tNode = {
  id: string;
  type: string;
  data: Record<string, unknown>;
  position: { x: number; y: number };
};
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
    id: string;
    data?: string;
    from?: { id?: number };
    message?: { chat?: { id?: number } };
  };
};
type B8tProduct = {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  duration_days: number | null;
  bot_ids: string[] | null;
};
type FlowVariables = Record<string, Json | undefined>;

function chatAndUser(update: TelegramUpdate) {
  const message = update.message;
  const callback = update.callback_query;
  const chatId = Number(message?.chat?.id ?? callback?.message?.chat?.id ?? 0);
  const tgUserId = Number(message?.from?.id ?? callback?.from?.id ?? 0);
  const text = String(message?.text ?? callback?.data ?? "");
  return { chatId, tgUserId, text };
}

async function availableProducts(planIds?: unknown): Promise<B8tProduct[]> {
  const bot = currentBot();
  const { data: chats, error: chatsError } = await supabaseAdmin
    .from("telegram_chats")
    .select("chat_id")
    .eq("bot_id", bot.id);
  if (chatsError)
    throw new Error(`Não foi possível carregar os chats do bot: ${chatsError.message}`);
  const chatIds = (chats ?? []).map((chat) => chat.chat_id);
  if (!chatIds.length) return [];
  const { data, error } = await supabaseAdmin
    .from("plans")
    .select("id,name,description,price_cents,duration_days,bot_ids")
    .eq("owner_id", bot.row.owner_id)
    .eq("active", true)
    .in("chat_id", chatIds)
    .order("position")
    .order("price_cents");
  if (error) throw new Error(`Não foi possível carregar os produtos do fluxo: ${error.message}`);
  const products = (data ?? []).filter((plan) => (plan.bot_ids ?? []).includes(bot.id));
  if (!Array.isArray(planIds)) return products;
  const order = new Map(planIds.map((id, index) => [String(id), index]));
  return products
    .filter((product) => order.has(product.id))
    .sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

async function mediaSource(value: unknown): Promise<string> {
  const source = String(value ?? "").trim();
  if (!source) throw new Error("O bloco de mídia não tem arquivo configurado.");
  if (/^https?:\/\//i.test(source)) return source;
  const { data, error } = await supabaseAdmin.storage
    .from("bot-media")
    .createSignedUrl(source, 300);
  if (error || !data?.signedUrl)
    throw new Error(
      `Não foi possível acessar a mídia do fluxo: ${error?.message ?? "link indisponível"}`,
    );
  return data.signedUrl;
}

async function sendProductCheckout(product: B8tProduct, chatId: number, tgUserId: number) {
  const bot = currentBot();
  const charge = await createCharge({
    kind: "sale",
    ownerId: bot.row.owner_id,
    amountCents: Number(product.price_cents),
    description: `VIP ${product.name}`.slice(0, 100),
    planId: product.id,
    tgUserId,
    botId: bot.id,
    baseHint: bot.row.webhook_url ?? process.env["PUBLIC_BASE_URL"] ?? null,
  });
  const price = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(product.price_cents) / 100,
  );
  if (charge.checkout_url) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: `<b>${esc(product.name)}</b> — ${price}\nFinalize o pagamento pelo checkout seguro:`,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[{ text: "Abrir checkout seguro", url: charge.checkout_url }]],
      },
    });
  } else if (charge.pix_code) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: `<b>${esc(product.name)}</b> — ${price}\n\nCopie o código Pix para concluir o pagamento:\n<code>${esc(charge.pix_code)}</code>`,
      parse_mode: "HTML",
    });
  } else {
    throw new Error("O provedor não retornou um checkout ou código Pix para este produto.");
  }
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

  const { data: flow, error: flowError } = await db
    .from("b8t_flows")
    .select("id,data")
    .eq("bot_id", bot.id)
    .eq("owner_id", bot.row.owner_id)
    .eq("active", true)
    .maybeSingle();
  if (flowError) throw new Error(`Não foi possível carregar o fluxo ativo: ${flowError.message}`);
  if (!flow?.data) return false;

  const document = flow.data as { nodes: B8tNode[]; edges: B8tEdge[] };
  const nodes = Array.isArray(document.nodes) ? document.nodes : [];
  const edges = Array.isArray(document.edges) ? document.edges : [];
  if (!nodes.length) return true;

  const { data: existingSession, error: sessionError } = await db
    .from("b8t_flow_sessions")
    .select("*")
    .eq("flow_id", flow.id)
    .eq("bot_id", bot.id)
    .eq("chat_id", chatId)
    .maybeSingle();
  if (sessionError)
    throw new Error(`Não foi possível carregar a sessão do fluxo: ${sessionError.message}`);
  let session = existingSession;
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
    if (inserted.error)
      throw new Error(`Não foi possível iniciar a sessão do fluxo: ${inserted.error.message}`);
    if (!inserted.data) throw new Error("A sessão do fluxo não foi criada.");
    session = inserted.data;
  }

  let currentId = session.current_node_id;
  const isStartUpdate = text === "/start" || !currentId;
  let waitingInputNodeId = isStartUpdate ? null : currentId;
  const rawVariables = session.variables;
  const variables: FlowVariables =
    rawVariables && typeof rawVariables === "object" && !Array.isArray(rawVariables)
      ? rawVariables
      : {};
  const visited = new Set<string>();

  async function outgoing(nodeId: string, branch?: string | boolean): Promise<string | null> {
    const outgoingEdges = edges.filter((edge) => edge.source === nodeId);
    if (!outgoingEdges.length) return null;
    if (branch !== undefined) {
      const targetLabel = typeof branch === "boolean" ? (branch ? "true" : "false") : branch;
      const labeled = outgoingEdges.find(
        (edge) =>
          String(edge.label ?? "")
            .trim()
            .toLowerCase() === targetLabel,
      );
      if (labeled) return labeled.target;
      return outgoingEdges.find((edge) => !edge.label)?.target ?? null;
    }
    return outgoingEdges[0]?.target ?? null;
  }

  async function showProducts(node: B8tNode, requestedPage: number) {
    let products: B8tProduct[];
    try {
      products = await availableProducts(node.data["planIds"]);
    } catch (error) {
      console.error("B8T product catalog lookup failed", error);
      await tg("sendMessage", {
        chat_id: chatId,
        text: "Não foi possível carregar os produtos agora. Tente novamente em instantes.",
      });
      return;
    }
    if (!products.length) {
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(
          node.data["emptyText"] ?? "Não há produtos ativos disponíveis para este bot no momento.",
        ),
      });
      return;
    }
    const pageSize = 10;
    const pageCount = Math.ceil(products.length / pageSize);
    const page = Math.min(pageCount - 1, Math.max(0, requestedPage));
    const displayed = products.slice(page * pageSize, (page + 1) * pageSize);
    const price = (cents: number) =>
      new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
    const lines = displayed.map((product) => {
      const description = product.description ? `\n${esc(product.description).slice(0, 100)}` : "";
      const duration = product.duration_days ? ` · ${product.duration_days} dias` : "";
      return `<b>${esc(product.name)}</b> — ${price(Number(product.price_cents))}${duration}${description}`;
    });
    const keyboard: Array<Array<{ text: string; callback_data: string }>> = displayed.map(
      (product) => [
        {
          text: `Comprar · ${product.name} · ${price(Number(product.price_cents))}`.slice(0, 64),
          callback_data: `b8t:product:${product.id}`,
        },
      ],
    );
    if (pageCount > 1) {
      const navigation: Array<{ text: string; callback_data: string }> = [];
      if (page > 0)
        navigation.push({ text: "‹ Anterior", callback_data: `b8t:products:page:${page - 1}` });
      if (page < pageCount - 1)
        navigation.push({ text: "Próxima ›", callback_data: `b8t:products:page:${page + 1}` });
      keyboard.push(navigation);
    }
    await tg("sendMessage", {
      chat_id: chatId,
      text: `${String(node.data["text"] ?? "Escolha um produto para continuar:")}\n\n${lines.join("\n\n")}${pageCount > 1 ? `\n\nPágina ${page + 1} de ${pageCount}` : ""}`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: keyboard },
    });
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
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data["text"] ?? data["title"] ?? ""),
        parse_mode: "HTML",
      });
    } else if (["image", "video", "audio", "document"].includes(node.type)) {
      if (!data["url"]) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "Este bloco de mídia ainda não tem um arquivo configurado.",
        });
      } else {
        const media = await mediaSource(data["url"]);
        const caption = String(data["text"] ?? "");
        if (node.type === "image")
          await tg("sendPhoto", { chat_id: chatId, photo: media, caption });
        else if (node.type === "video")
          await tg("sendVideo", { chat_id: chatId, video: media, caption });
        else if (node.type === "audio")
          await tg("sendAudio", { chat_id: chatId, audio: media, caption });
        else await tg("sendDocument", { chat_id: chatId, document: media, caption });
      }
    } else if (node.type === "buttons") {
      const labels = String(data["buttons"] ?? "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 100);
      await tg("sendMessage", {
        chat_id: chatId,
        text: String(data["text"] ?? data["title"] ?? "Escolha uma opção"),
        reply_markup: {
          inline_keyboard: labels.map((label, index) => [
            { text: label, callback_data: `b8t:button:${index}` },
          ]),
        },
      });
      next = null;
    } else if (node.type === "products") {
      await showProducts(node, 0);
      next = null;
    } else if (node.type === "wait") {
      const seconds = Math.min(60, Math.max(0, Math.round(Number(data["seconds"]) || 0)));
      if (seconds) await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    } else if (node.type === "input") {
      if (node.id === waitingInputNodeId && update.message?.text) {
        variables[String(data["variable"] ?? "answer")] = text;
        waitingInputNodeId = null;
        const afterInput = await outgoing(nodeId);
        next = afterInput;
      } else {
        await tg("sendMessage", {
          chat_id: chatId,
          text: String(data["text"] ?? "Digite sua resposta."),
        });
        next = nodeId;
      }
    } else if (node.type === "condition") {
      const actual = data["variable"] ? variables[String(data["variable"])] : text;
      const result = compare(actual, String(data["operator"] ?? "equals"), data["value"]);
      next = await outgoing(nodeId, result);
    } else if (node.type === "action") {
      if (data["action"] === "create_plan_checkout") {
        let succeeded = false;
        try {
          const products = await availableProducts();
          const planId = typeof data["planId"] === "string" ? data["planId"] : undefined;
          const product = products.find(
            (item) =>
              (planId && item.id === planId) ||
              (!planId && item.name.toLowerCase() === String(data["planName"] ?? "").toLowerCase()),
          );
          if (!product)
            throw new Error("O produto configurado neste checkout não está ativo para o bot.");
          await sendProductCheckout(product, chatId, tgUserId);
          succeeded = true;
        } catch (error) {
          console.error("B8T plan checkout failed", error);
          await tg("sendMessage", {
            chat_id: chatId,
            text: "Não foi possível iniciar o checkout deste produto. Tente novamente ou fale com o suporte.",
          });
        }
        next =
          (await outgoing(nodeId, succeeded ? "success" : "error")) ?? (await outgoing(nodeId));
      } else if (data["action"] === "create_payment" || data["provider"] === "pix") {
        const amount = Math.round(Number(data["amountCents"] ?? 0));
        if (amount >= 100) {
          const charge = await createCharge({
            kind: "sale",
            ownerId: bot.row.owner_id,
            amountCents: amount,
            description: String(data["description"] ?? "Pagamento via Fluxo B8T"),
            ...(typeof data["planId"] === "string" ? { planId: data["planId"] } : {}),
            tgUserId,
            botId: bot.id,
            baseHint: process.env["PUBLIC_BASE_URL"] ?? null,
          });
          await tg("sendMessage", {
            chat_id: chatId,
            text: charge.pix_code
              ? "Pagamento Pix criado. Copie o código abaixo:"
              : "Não foi possível gerar o Pix.",
            parse_mode: "HTML",
          });
          if (charge.pix_code)
            await tg("sendMessage", {
              chat_id: chatId,
              text: `<code>${charge.pix_code}</code>`,
              parse_mode: "HTML",
            });
        } else {
          await tg("sendMessage", {
            chat_id: chatId,
            text: "O valor configurado para esta cobrança é inválido.",
          });
        }
      }
    } else if (node.type === "redirect" && data["url"]) {
      await tg("sendMessage", { chat_id: chatId, text: data["url"] });
    }

    if (next && next !== nodeId) await execute(next);
  }

  let executeCurrentNode = true;
  if (isStartUpdate) {
    const start = nodes.find((n) => n.type === "start") ?? nodes[0];
    if (!start) return true;
    currentId = start.id;
  } else {
    const current = nodes.find((n) => n.id === currentId);
    if (update.callback_query) {
      await tg("answerCallbackQuery", { callback_query_id: update.callback_query.id });
    }
    if (current?.type === "products" && update.callback_query) {
      executeCurrentNode = false;
      const page = /^b8t:products:page:(\d+)$/.exec(text);
      if (page) {
        await showProducts(current, Number(page[1]));
      } else {
        const productId = /^b8t:product:([0-9a-f-]{36})$/i.exec(text)?.[1];
        let product: B8tProduct | undefined;
        try {
          product = productId
            ? (await availableProducts(current.data["planIds"])).find(
                (item) => item.id === productId,
              )
            : undefined;
        } catch (error) {
          console.error("B8T product lookup failed", error);
          await tg("sendMessage", {
            chat_id: chatId,
            text: "Não foi possível confirmar a disponibilidade do produto. Tente novamente.",
          });
        }
        if (!product) {
          await tg("sendMessage", {
            chat_id: chatId,
            text: "Este produto não está mais disponível para compra.",
          });
        } else {
          let succeeded = false;
          try {
            await sendProductCheckout(product, chatId, tgUserId);
            succeeded = true;
            variables["selected_plan_id"] = product.id;
            variables["selected_plan_name"] = product.name;
          } catch (error) {
            console.error("B8T product checkout failed", error);
            await tg("sendMessage", {
              chat_id: chatId,
              text: "Não foi possível iniciar o checkout deste produto. Tente novamente ou fale com o suporte.",
            });
          }
          const next =
            (await outgoing(current.id, succeeded ? "success" : "error")) ??
            (await outgoing(current.id));
          if (next) {
            currentId = next;
            await execute(next);
          } else {
            currentId = current.id;
          }
        }
      }
    } else if (current?.type === "buttons") {
      const labels = String(current.data["buttons"] ?? "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean);
      const buttonIndex = /^b8t:button:(\d+)$/.exec(text);
      const callbackText = buttonIndex
        ? (labels[Number(buttonIndex[1])] ?? "")
        : text.replace(/^b8t:/, "");
      const buttonEdge = edges.find(
        (edge) =>
          edge.source === current.id &&
          String(edge.label ?? "")
            .trim()
            .toLowerCase() === callbackText.trim().toLowerCase(),
      );
      if (buttonEdge) currentId = buttonEdge.target;
      else currentId = await outgoing(current.id);
    }
  }
  if (executeCurrentNode) await execute(currentId!);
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
