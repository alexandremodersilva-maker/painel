import { createServerFn } from "@tanstack/react-start";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/);
const ticketIdSchema = z.string().uuid();
const localeSchema = z.enum(["pt-BR", "en", "es"]);
const messageSchema = z.string().trim().min(1).max(4000);
const whatsappSchema = z
  .string()
  .trim()
  .transform((value) => {
    const digits = value.replace(/\D/g, "");
    if (value.startsWith("+")) return `+${digits}`;
    if (/^[1-9]\d{9,10}$/.test(digits)) return `+55${digits}`;
    return "";
  })
  .refine((value) => /^\+[1-9]\d{7,14}$/.test(value), "Informe DDD e número válidos.");
const ticketCredentialSchema = z.object({
  ticketId: ticketIdSchema,
  accessToken: z.string().min(40).max(100),
});

function hashAccessToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function customerMessage(ticketId: string, body: string, createdAt: string) {
  return { id: ticketId, senderRole: "customer" as const, body, createdAt };
}

export const createStoreSupportTicket = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        slug: slugSchema,
        name: z.string().trim().min(1).max(100),
        email: z.string().trim().email().max(254),
        whatsapp: whatsappSchema,
        locale: localeSchema,
        message: messageSchema,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: store, error: storeError } = await supabaseAdmin
      .from("owner_stores")
      .select("owner_id, store_slug")
      .eq("store_slug", data.slug)
      .eq("store_enabled", true)
      .maybeSingle();
    if (storeError)
      throw new Error(`Não foi possível verificar a loja para atendimento: ${storeError.message}`);
    if (!store) throw new Error("Esta loja não está disponível para atendimento.");

    const accessToken = randomBytes(32).toString("base64url");
    const customerWhatsapp = data.whatsapp;
    const { data: ticket, error } = await supabaseAdmin
      .from("store_support_tickets")
      .insert({
        owner_id: store.owner_id,
        store_slug: store.store_slug ?? data.slug,
        customer_name: data.name,
        customer_email: data.email.toLowerCase(),
        customer_whatsapp: customerWhatsapp,
        locale: data.locale,
        access_token_hash: hashAccessToken(accessToken),
        initial_message: data.message,
        last_message: data.message,
      })
      .select("id, status, initial_message, created_at")
      .single();
    if (error) {
      if (["PGRST204", "42703"].includes(error.code) && /customer_whatsapp/i.test(error.message)) {
        console.error("Store-support WhatsApp migration is missing.", {
          code: error.code,
          message: error.message,
        });
        throw new Error("STORE_SUPPORT_MIGRATION_REQUIRED");
      }
      throw new Error(`Não foi possível abrir o chamado: ${error.message}`);
    }

    try {
      const { sendStoreSupportTicketPushNotification } = await import("@/lib/notifications.server");
      await sendStoreSupportTicketPushNotification({
        userId: store.owner_id,
        ticketId: ticket.id,
        storeSlug: store.store_slug ?? data.slug,
        customerName: data.name,
        customerWhatsapp,
      });
    } catch (notificationError) {
      console.error("Could not notify the store owner about a new support ticket.", {
        ticketId: ticket.id,
        error: notificationError,
      });
    }

    return {
      ticketId: ticket.id,
      accessToken,
      status: ticket.status,
      messages: [customerMessage(ticket.id, ticket.initial_message, ticket.created_at)],
    };
  });

export const getStoreSupportConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) => ticketCredentialSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ticket, error } = await supabaseAdmin
      .from("store_support_tickets")
      .select("id, status, initial_message, created_at")
      .eq("id", data.ticketId)
      .eq("access_token_hash", hashAccessToken(data.accessToken))
      .maybeSingle();
    if (error) throw new Error(`Não foi possível carregar o atendimento: ${error.message}`);
    if (!ticket) throw new Error("Chamado não encontrado. Verifique o link de atendimento.");

    const { data: messages, error: messagesError } = await supabaseAdmin
      .from("store_support_messages")
      .select("id, sender_role, body, created_at")
      .eq("ticket_id", ticket.id)
      .order("created_at");
    if (messagesError)
      throw new Error(`Não foi possível carregar as mensagens: ${messagesError.message}`);

    return {
      ticketId: ticket.id,
      status: ticket.status,
      messages: [
        customerMessage(ticket.id, ticket.initial_message, ticket.created_at),
        ...(messages ?? []).map((message) => ({
          id: message.id,
          senderRole: message.sender_role as "customer" | "admin",
          body: message.body,
          createdAt: message.created_at,
        })),
      ],
    };
  });

export const sendStoreSupportMessage = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    ticketCredentialSchema.extend({ message: messageSchema }).parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ticket, error: ticketError } = await supabaseAdmin
      .from("store_support_tickets")
      .select("id, owner_id, status")
      .eq("id", data.ticketId)
      .eq("access_token_hash", hashAccessToken(data.accessToken))
      .maybeSingle();
    if (ticketError)
      throw new Error(`Não foi possível verificar o atendimento: ${ticketError.message}`);
    if (!ticket) throw new Error("Chamado não encontrado. Verifique o link de atendimento.");
    if (ticket.status === "closed") throw new Error("Este atendimento já foi encerrado.");

    const { data: message, error } = await supabaseAdmin
      .from("store_support_messages")
      .insert({
        ticket_id: ticket.id,
        owner_id: ticket.owner_id,
        sender_role: "customer",
        body: data.message,
      })
      .select("id, sender_role, body, created_at")
      .single();
    if (error) throw new Error(`Não foi possível enviar a mensagem: ${error.message}`);

    const { error: updateError } = await supabaseAdmin
      .from("store_support_tickets")
      .update({ last_message: data.message, updated_at: message.created_at })
      .eq("id", ticket.id)
      .eq("owner_id", ticket.owner_id);
    if (updateError)
      throw new Error(
        `Mensagem enviada, mas não foi possível atualizar o chamado: ${updateError.message}`,
      );

    return {
      id: message.id,
      senderRole: message.sender_role as "customer",
      body: message.body,
      createdAt: message.created_at,
    };
  });

export const listStoreSupportTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("store_support_tickets")
      .select(
        "id, store_slug, customer_name, customer_email, customer_whatsapp, locale, status, initial_message, last_message, created_at, updated_at",
      )
      .eq("owner_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Não foi possível carregar os chamados: ${error.message}`);
    return data ?? [];
  });

export const getAdminStoreSupportConversation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ ticketId: ticketIdSchema }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ticket, error } = await supabaseAdmin
      .from("store_support_tickets")
      .select(
        "id, store_slug, customer_name, customer_email, customer_whatsapp, locale, status, initial_message, created_at",
      )
      .eq("id", data.ticketId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível carregar o chamado: ${error.message}`);
    if (!ticket) throw new Error("Chamado não encontrado.");

    const { data: messages, error: messagesError } = await supabaseAdmin
      .from("store_support_messages")
      .select("id, sender_role, body, created_at")
      .eq("ticket_id", ticket.id)
      .eq("owner_id", context.userId)
      .order("created_at");
    if (messagesError)
      throw new Error(`Não foi possível carregar as mensagens: ${messagesError.message}`);

    return {
      ticket,
      messages: [
        customerMessage(ticket.id, ticket.initial_message, ticket.created_at),
        ...(messages ?? []).map((message) => ({
          id: message.id,
          senderRole: message.sender_role as "customer" | "admin",
          body: message.body,
          createdAt: message.created_at,
        })),
      ],
    };
  });

export const updateStoreSupportTicketStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        ticketId: ticketIdSchema,
        status: z.enum(["accepted", "closed"]),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const updates =
      data.status === "accepted"
        ? { status: "accepted" as const, accepted_at: new Date().toISOString() }
        : { status: "closed" as const };
    const { data: ticket, error } = await supabaseAdmin
      .from("store_support_tickets")
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq("id", data.ticketId)
      .eq("owner_id", context.userId)
      .neq("status", "closed")
      .select("id, status")
      .maybeSingle();
    if (error) throw new Error(`Não foi possível atualizar o chamado: ${error.message}`);
    if (!ticket) throw new Error("Chamado não encontrado ou já encerrado.");
    return ticket;
  });

export const replyToStoreSupportTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ ticketId: ticketIdSchema, message: messageSchema }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ticket, error: ticketError } = await supabaseAdmin
      .from("store_support_tickets")
      .select("id, status")
      .eq("id", data.ticketId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (ticketError)
      throw new Error(`Não foi possível verificar o chamado: ${ticketError.message}`);
    if (!ticket) throw new Error("Chamado não encontrado.");
    if (ticket.status === "pending") throw new Error("Aceite o chamado antes de responder.");
    if (ticket.status === "closed") throw new Error("Este chamado já foi encerrado.");

    const { data: message, error } = await supabaseAdmin
      .from("store_support_messages")
      .insert({
        ticket_id: ticket.id,
        owner_id: context.userId,
        sender_role: "admin",
        body: data.message,
      })
      .select("id, sender_role, body, created_at")
      .single();
    if (error) throw new Error(`Não foi possível enviar a resposta: ${error.message}`);

    const { error: updateError } = await supabaseAdmin
      .from("store_support_tickets")
      .update({ last_message: data.message, updated_at: message.created_at })
      .eq("id", ticket.id)
      .eq("owner_id", context.userId);
    if (updateError)
      throw new Error(
        `Resposta enviada, mas não foi possível atualizar o chamado: ${updateError.message}`,
      );

    return {
      id: message.id,
      senderRole: message.sender_role as "admin",
      body: message.body,
      createdAt: message.created_at,
    };
  });
