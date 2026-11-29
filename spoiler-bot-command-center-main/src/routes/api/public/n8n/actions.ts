import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

const actionSchema = z.object({
  flowId: z.string().uuid(),
  action: z.literal("sendMessage"),
  botId: z.string().uuid(),
  chatId: z.string().regex(/^-?\d{1,20}$/),
  text: z.string().trim().min(1).max(4096),
});

export const Route = createFileRoute("/api/public/n8n/actions")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = request.headers
          .get("authorization")
          ?.match(/^Bearer ([A-Za-z0-9_-]{40,100})$/)?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const parsed = actionSchema.safeParse(body);
        if (!parsed.success) return new Response("Invalid action payload", { status: 400 });

        const { hashN8nActionToken } = await import("@/lib/backend/n8n.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { runWithBot, tg } = await import("@/lib/backend/telegram.server");
        const { data: funnel, error: funnelError } = await supabaseAdmin
          .from("recovery_funnels")
          .select("id, owner_id, n8n_action_token_hash, n8n_active")
          .eq("id", parsed.data.flowId)
          .eq("flow_type", "n8n")
          .maybeSingle();
        if (funnelError) {
          console.error("n8n action funnel lookup failed", funnelError);
          return new Response("Could not validate workflow", { status: 500 });
        }
        const actualHash = Buffer.from(hashN8nActionToken(token));
        const expectedHash = Buffer.from(funnel?.n8n_action_token_hash ?? "");
        if (
          !funnel?.n8n_active ||
          !funnel.n8n_action_token_hash ||
          actualHash.length !== expectedHash.length ||
          !timingSafeEqual(actualHash, expectedHash)
        ) {
          return new Response("Unauthorized", { status: 401 });
        }

        const [
          { data: assignment, error: assignmentError },
          { data: bot, error: botError },
          { data: secret, error: secretError },
        ] = await Promise.all([
          supabaseAdmin
            .from("recovery_funnel_bots")
            .select("bot_id")
            .eq("funnel_id", funnel.id)
            .eq("bot_id", parsed.data.botId)
            .eq("owner_id", funnel.owner_id)
            .maybeSingle(),
          supabaseAdmin
            .from("bots")
            .select("id, owner_id, active")
            .eq("id", parsed.data.botId)
            .eq("owner_id", funnel.owner_id)
            .maybeSingle(),
          supabaseAdmin
            .from("bot_secrets")
            .select("token")
            .eq("bot_id", parsed.data.botId)
            .maybeSingle(),
        ]);
        if (assignmentError || botError || secretError) {
          console.error("n8n action bot lookup failed", {
            assignmentError,
            botError,
            secretError,
            flowId: funnel.id,
            botId: parsed.data.botId,
          });
          return new Response("Could not validate bot", { status: 500 });
        }
        if (!assignment || !bot || !secret?.token || !bot.active)
          return new Response("Bot is not assigned to this workflow", { status: 403 });

        try {
          await runWithBot({ id: bot.id, token: secret.token, row: bot }, () =>
            tg("sendMessage", {
              chat_id: parsed.data.chatId,
              text: parsed.data.text,
            }),
          );
        } catch (error) {
          console.error("n8n Telegram action failed", {
            flowId: funnel.id,
            botId: bot.id,
            error,
          });
          return new Response("Telegram message could not be sent", { status: 502 });
        }
        return Response.json({ ok: true });
      },
    },
  },
});
