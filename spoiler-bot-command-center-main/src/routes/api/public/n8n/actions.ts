import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { shouldRunN8nStep } from "@/lib/n8n-workflow-templates";

const actionBaseSchema = {
  flowId: z.string().uuid(),
  botId: z.string().uuid(),
  chatId: z.string().regex(/^-?\d{1,20}$/),
};
const coordinateSchema = z
  .union([
    z.number().finite(),
    z
      .string()
      .trim()
      .min(1)
      .regex(/^-?(?:\d+|\d*\.\d+)$/)
      .transform(Number),
  ])
  .refine((value) => value >= -180 && value <= 180);
const boldSchema = z
  .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
  .optional();
const triggerModeSchema = z.enum(["always", "start", "hot_lead", "start_or_hot_lead"]).optional();
const actionSchema = z.discriminatedUnion("action", [
  z.object({
    ...actionBaseSchema,
    action: z.literal("sendMessage"),
    text: z.string().trim().min(1).max(4096),
    bold: boldSchema,
    triggerMode: triggerModeSchema,
    update: z.unknown().optional(),
  }),
  z.object({
    ...actionBaseSchema,
    action: z.literal("sendPhoto"),
    photo: z.string().trim().min(1).max(2048),
    caption: z.string().max(1024).optional(),
    bold: boldSchema,
  }),
  z.object({
    ...actionBaseSchema,
    action: z.literal("sendLocation"),
    latitude: coordinateSchema.refine((value) => value >= -90 && value <= 90),
    longitude: coordinateSchema,
  }),
  z.object({
    ...actionBaseSchema,
    action: z.literal("sendOffer"),
    tgUserId: z.coerce.number().int().positive(),
    update: z.unknown(),
    introText: z.string().trim().max(4096).optional(),
    offerTemplate: z
      .enum(["button_reveal", "classic", "catalog_grid", "featured", "compact"])
      .optional(),
    triggerMode: triggerModeSchema,
  }),
]);

function escapeTelegramHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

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
        const { data: automationFlow, error: automationError } = await supabaseAdmin
          .from("bot_automation_flows")
          .select("id, owner_id, bot_id, n8n_action_token_hash, active")
          .eq("id", parsed.data.flowId)
          .eq("flow_type", "n8n")
          .maybeSingle();
        if (automationError) {
          console.error("n8n bot automation lookup failed", automationError);
          return new Response("Could not validate workflow", { status: 500 });
        }
        let flow: {
          id: string;
          owner_id: string;
          bot_id: string | null;
          n8n_action_token_hash: string | null;
          active: boolean;
        } | null = automationFlow
          ? {
              id: automationFlow.id,
              owner_id: automationFlow.owner_id,
              bot_id: automationFlow.bot_id,
              n8n_action_token_hash: automationFlow.n8n_action_token_hash,
              active: automationFlow.active,
            }
          : null;
        if (!flow) {
          const { data: recoveryFlow, error: recoveryError } = await supabaseAdmin
            .from("recovery_funnels")
            .select("id, owner_id, n8n_action_token_hash, n8n_active")
            .eq("id", parsed.data.flowId)
            .eq("flow_type", "n8n")
            .maybeSingle();
          if (recoveryError) {
            console.error("n8n recovery flow lookup failed", recoveryError);
            return new Response("Could not validate workflow", { status: 500 });
          }
          if (recoveryFlow) {
            flow = {
              id: recoveryFlow.id,
              owner_id: recoveryFlow.owner_id,
              bot_id: null,
              n8n_action_token_hash: recoveryFlow.n8n_action_token_hash,
              active: recoveryFlow.n8n_active,
            };
          }
        }
        const actualHash = Buffer.from(hashN8nActionToken(token));
        const expectedHash = Buffer.from(flow?.n8n_action_token_hash ?? "");
        if (
          !flow?.active ||
          !flow.n8n_action_token_hash ||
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
          flow.bot_id
            ? Promise.resolve({
                data: flow.bot_id === parsed.data.botId ? { bot_id: flow.bot_id } : null,
                error: null,
              })
            : supabaseAdmin
                .from("recovery_funnel_bots")
                .select("bot_id")
                .eq("funnel_id", flow.id)
                .eq("bot_id", parsed.data.botId)
                .eq("owner_id", flow.owner_id)
                .maybeSingle(),
          supabaseAdmin
            .from("bots")
            .select("id, owner_id, active")
            .eq("id", parsed.data.botId)
            .eq("owner_id", flow.owner_id)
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
            flowId: flow.id,
            botId: parsed.data.botId,
          });
          return new Response("Could not validate bot", { status: 500 });
        }
        if (!assignment || !bot || !secret?.token || !bot.active)
          return new Response("Bot is not assigned to this workflow", { status: 403 });
        if (parsed.data.action === "sendOffer" && !flow.bot_id)
          return new Response("Sales offers are only available to bot workflows", { status: 403 });
        if (
          (parsed.data.action === "sendMessage" || parsed.data.action === "sendOffer") &&
          !shouldRunN8nStep(parsed.data.triggerMode, parsed.data.update)
        )
          return Response.json({ ok: true, skipped: true });

        const actionData = parsed.data;
        try {
          await runWithBot({ id: bot.id, token: secret.token, row: bot }, () => {
            switch (actionData.action) {
              case "sendMessage":
                return tg("sendMessage", {
                  chat_id: actionData.chatId,
                  text: actionData.bold
                    ? `<b>${escapeTelegramHtml(actionData.text)}</b>`
                    : actionData.text,
                  ...(actionData.bold ? { parse_mode: "HTML" } : {}),
                });
              case "sendPhoto": {
                const photo = actionData.photo.startsWith(`${flow.owner_id}/n8n/`)
                  ? supabaseAdmin.storage
                      .from("bot-media")
                      .createSignedUrl(actionData.photo, 300)
                      .then(({ data, error }) => {
                        if (error)
                          throw new Error(`Não foi possível carregar a imagem: ${error.message}`);
                        return data.signedUrl;
                      })
                  : Promise.resolve(actionData.photo);
                return photo.then((photoUrl) =>
                  tg("sendPhoto", {
                    chat_id: actionData.chatId,
                    photo: photoUrl,
                    ...(actionData.caption
                      ? {
                          caption: actionData.bold
                            ? `<b>${escapeTelegramHtml(actionData.caption)}</b>`
                            : actionData.caption,
                        }
                      : {}),
                    ...(actionData.bold && actionData.caption ? { parse_mode: "HTML" } : {}),
                  }),
                );
              }
              case "sendOffer":
                return import("@/lib/backend/bot.server").then(({ sendN8nBotOffer }) =>
                  sendN8nBotOffer(Number(actionData.chatId), actionData.tgUserId, {
                    ...(actionData.introText ? { introText: actionData.introText } : {}),
                    ...(actionData.offerTemplate
                      ? { offerTemplate: actionData.offerTemplate }
                      : {}),
                  }),
                );
              case "sendLocation":
                return tg("sendLocation", {
                  chat_id: actionData.chatId,
                  latitude: actionData.latitude,
                  longitude: actionData.longitude,
                });
            }
          });
        } catch (error) {
          console.error("n8n Telegram action failed", {
            flowId: flow.id,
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
