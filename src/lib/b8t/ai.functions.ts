import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { b8tDocumentSchema } from "./functions";

const aiInputSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  botId: z.string().uuid(),
  current: z.unknown().optional(),
});

type AiProviderSettings = { provider: string; model: string | null; api_key: string | null };
type SettingsQuery = {
  select(columns: string): SettingsQuery;
  eq(column: string, value: number): SettingsQuery;
  maybeSingle(): Promise<{ data: AiProviderSettings | null; error: { message: string } | null }>;
};
export const botSettingsPatchSchema = z
  .object({
    welcome_text: z.string().max(4096).optional(),
    welcome_text_en: z.string().max(4096).nullable().optional(),
    welcome_text_es: z.string().max(4096).nullable().optional(),
    start_help_text: z.string().max(4096).optional(),
    start_help_text_en: z.string().max(4096).nullable().optional(),
    start_help_text_es: z.string().max(4096).nullable().optional(),
    cta_text: z.string().max(4096).optional(),
    cta_text_en: z.string().max(4096).nullable().optional(),
    cta_text_es: z.string().max(4096).nullable().optional(),
    after_payment_text: z.string().max(4096).optional(),
    after_payment_text_en: z.string().max(4096).nullable().optional(),
    after_payment_text_es: z.string().max(4096).nullable().optional(),
    access_button_text: z.string().max(64).optional(),
    access_button_text_en: z.string().max(64).nullable().optional(),
    access_button_text_es: z.string().max(64).nullable().optional(),
    featured_button_text: z.string().max(64).optional(),
    featured_button_text_en: z.string().max(64).nullable().optional(),
    featured_button_text_es: z.string().max(64).nullable().optional(),
    offer_button_text: z.string().max(64).optional(),
    offer_button_style: z.enum(["primary", "success", "danger"]).optional(),
    offer_template: z
      .enum(["button_reveal", "classic", "catalog_grid", "featured", "compact"])
      .optional(),
    featured_button_style: z.enum(["primary", "success", "danger"]).optional(),
    featured_plan_id: z.string().uuid().nullable().optional(),
    follow_up_enabled: z.boolean().optional(),
    follow_up_1_text: z.string().max(4096).optional(),
    follow_up_2_text: z.string().max(4096).optional(),
    follow_up_3_text: z.string().max(4096).optional(),
    follow_up_1_delay_minutes: z.number().int().min(1).max(525600).optional(),
    follow_up_2_delay_minutes: z.number().int().min(1).max(525600).optional(),
    follow_up_3_delay_minutes: z.number().int().min(1).max(525600).optional(),
    follow_up_1_button_text: z.string().max(64).optional(),
    follow_up_2_button_text: z.string().max(64).optional(),
    follow_up_3_button_text: z.string().max(64).optional(),
    follow_up_1_button_style: z.enum(["primary", "success", "danger"]).optional(),
    follow_up_2_button_style: z.enum(["primary", "success", "danger"]).optional(),
    follow_up_3_button_style: z.enum(["primary", "success", "danger"]).optional(),
    group_photos: z.boolean().optional(),
    group_videos: z.boolean().optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, {
    message: "A IA não propôs nenhuma alteração compatível.",
  });
export type BotSettingsPatch = z.infer<typeof botSettingsPatchSchema>;

type GeminiResponse = {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
};
type GroqResponse = { choices?: Array<{ message?: { content?: string | null } }> };

const systemPrompt = `Você cria fluxos visuais para bots do Telegram no formato Fluxo B8T v1.0.
Retorne somente um objeto JSON válido, sem markdown nem texto antes ou depois, com esta estrutura:
{"format":"b8t","version":"1.0","name":"Nome do fluxo","nodes":[{"id":"inicio","type":"start","position":{"x":250,"y":50},"data":{"title":"Início"}},{"id":"mensagem","type":"message","position":{"x":250,"y":200},"data":{"title":"Boas-vindas","text":"Olá!"}}],"edges":[{"id":"ligacao-1","source":"inicio","target":"mensagem","sourceHandle":null,"targetHandle":null,"label":null,"type":"smoothstep"}],"metadata":{"summary":"Resumo curto"}}
Regras obrigatórias:
- Cada node precisa de id único, type suportado, position numérica e data como objeto. Tipos: start, message, image, video, audio, document, buttons, products, condition, wait, input, action, redirect.
- Se currentFlow estiver preenchido, edite esse fluxo e preserve os blocos e configurações não mencionados no pedido.
- Crie pelo menos um node start, distribua os nodes em posições diferentes e conecte apenas ids existentes.
- Use data.text para mensagens e legendas; para image, video, audio e document use também data.url.
- Em buttons, data.buttons é uma string com uma opção por linha e data.text é a mensagem. Rotule cada ligação de saída com o texto exato da opção.
- Em products, use data.text para instruções e data.planIds para selecionar e ordenar produtos reais do catálogo fornecido. O bloco já exibe nome, descrição e preço e inicia o checkout; nunca invente produtos ou preços.
- Em condition, use data.variable, data.operator (equals, notEquals, contains ou startsWith) e data.value; rotule as saídas como true e false.
- Em input, use data.text para perguntar e data.variable para salvar a resposta. Em wait, use data.seconds entre 1 e 60.
- Para cobrança Pix, use type action com data.action="create_payment", data.provider="pix", data.amountCents (inteiro >= 100) e data.description.
- Para redirect, use data.url. Não invente integrações, código executável ou tipos de bloco fora da lista.`;

const botSettingsSystemPrompt = `Você ajuda a administrar as configurações não sensíveis de um bot do Telegram.
Retorne somente JSON válido no formato {"changes":{"campo":"novo valor"}}.
Use somente campos de texto, apresentação e follow-up presentes no botSettings recebido. Nunca altere valores que o usuário não pediu.
Para featured_plan_id, escolha somente um id de availableProducts ou null. Não invente produtos, preços, links, IDs ou dados da conta.
Campos de botão aceitam até 64 caracteres; offer_template aceita button_reveal, classic, catalog_grid, featured ou compact; estilos de botão aceitam primary, success ou danger; atrasos de follow-up devem ser inteiros entre 1 e 525600.
Não retorne tokens, credenciais, webhook, id, owner_id, status de ativação, configurações de pagamento, nem campos fora da lista permitida.
Se o pedido exigir uma dessas ações não permitidas, retorne {"changes":{}}.`;

function providerError(provider: string, status: number, body: string) {
  const detail = body.trim().slice(0, 600);
  return `Erro da ${provider} (${status})${detail ? `: ${detail}` : "."}`;
}

async function configuredAiProvider() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as { from: (table: string) => SettingsQuery };
  const { data: settings, error } = await db
    .from("ai_provider_settings")
    .select("provider,model,api_key")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível carregar a configuração de IA: ${error.message}`);
  if (!settings?.api_key) throw new Error("Configure o provedor de IA no painel administrativo.");
  if (settings.provider !== "gemini" && settings.provider !== "groq") {
    throw new Error("O provedor de IA configurado não é compatível com o gerador.");
  }
  return settings;
}

async function askConfiguredAi(system: string, prompt: string): Promise<unknown> {
  const settings = await configuredAiProvider();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  let resultText = "";
  try {
    let response: Response;
    if (settings.provider === "gemini") {
      const model = encodeURIComponent(
        String(settings.model || "gemini-2.5-flash").replace(/^models\//, ""),
      );
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(settings.api_key!)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
              maxOutputTokens: 8192,
            },
          }),
        },
      );
      if (!response.ok)
        throw new Error(providerError("Gemini", response.status, await response.text()));
      const json = (await response.json()) as GeminiResponse;
      const candidate = json.candidates?.[0];
      resultText = candidate?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      if (!resultText) {
        const reason = candidate?.finishReason ? ` (${candidate.finishReason})` : "";
        throw new Error(`A Gemini não retornou conteúdo${reason}. Confira o modelo configurado.`);
      }
    } else {
      response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.api_key!}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: settings.model || "llama-3.3-70b-versatile",
          temperature: 0.2,
          max_tokens: 8192,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!response.ok)
        throw new Error(providerError("Groq", response.status, await response.text()));
      const json = (await response.json()) as GroqResponse;
      resultText = json.choices?.[0]?.message?.content ?? "";
      if (!resultText)
        throw new Error("A Groq não retornou conteúdo. Confira o modelo configurado.");
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        "A solicitação à IA excedeu 45 segundos. Tente novamente com um pedido mais curto.",
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  try {
    const jsonText = resultText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    return JSON.parse(jsonText);
  } catch {
    throw new Error("A IA respondeu, mas não gerou JSON válido. Tente reformular o pedido.");
  }
}

export const generateB8tWithAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof aiInputSchema>) => aiInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: bot, error: botError } = await context.supabase
      .from("bots")
      .select(
        "id,name,username,welcome_text,start_help_text,cta_text,after_payment_text,offer_template",
      )
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível carregar o bot: ${botError.message}`);
    if (!bot) throw new Error("O bot selecionado não pertence à sua conta.");
    const { data: plans, error: plansError } = await context.supabase
      .from("plans")
      .select("id,name,description,price_cents,duration_days,position,bot_ids,active")
      .eq("owner_id", context.userId)
      .eq("active", true)
      .order("position")
      .order("price_cents");
    if (plansError) throw new Error(`Não foi possível carregar os produtos: ${plansError.message}`);
    const availablePlans = (plans ?? [])
      .filter((plan) => (plan.bot_ids ?? []).includes(data.botId))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        description: plan.description,
        priceCents: plan.price_cents,
        durationDays: plan.duration_days,
      }));
    const userPrompt = JSON.stringify({
      request: data.prompt,
      bot,
      availableProducts: availablePlans,
      currentFlow: data.current ?? null,
    });
    if (userPrompt.length > 120_000) {
      throw new Error(
        "O fluxo atual é grande demais para enviar à IA. Exporte uma cópia menor ou gere um fluxo novo.",
      );
    }
    const parsed = await askConfiguredAi(systemPrompt, userPrompt);
    try {
      return b8tDocumentSchema.parse(parsed);
    } catch (error) {
      throw new Error(
        `A IA respondeu, mas o fluxo não é válido: ${error instanceof Error ? error.message : "estrutura incompatível"}`,
      );
    }
  });

const botSettingsInputSchema = z.object({
  botId: z.string().uuid(),
  prompt: z.string().trim().min(3).max(4000),
});

export const generateBotSettingsWithAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof botSettingsInputSchema>) => botSettingsInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: bot, error: botError } = await context.supabase
      .from("bots")
      .select(
        "id,name,username,updated_at,welcome_text,welcome_text_en,welcome_text_es,start_help_text,start_help_text_en,start_help_text_es,cta_text,cta_text_en,cta_text_es,after_payment_text,after_payment_text_en,after_payment_text_es,access_button_text,access_button_text_en,access_button_text_es,featured_button_text,featured_button_text_en,featured_button_text_es,offer_button_text,offer_button_style,offer_template,featured_button_style,featured_plan_id,follow_up_enabled,follow_up_1_text,follow_up_2_text,follow_up_3_text,follow_up_1_delay_minutes,follow_up_2_delay_minutes,follow_up_3_delay_minutes,follow_up_1_button_text,follow_up_2_button_text,follow_up_3_button_text,follow_up_1_button_style,follow_up_2_button_style,follow_up_3_button_style,group_photos,group_videos",
      )
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError)
      throw new Error(`Não foi possível carregar as configurações do bot: ${botError.message}`);
    if (!bot) throw new Error("O bot selecionado não pertence à sua conta.");

    const { data: plans, error: plansError } = await context.supabase
      .from("plans")
      .select("id,name,description,price_cents,duration_days,bot_ids,active")
      .eq("owner_id", context.userId)
      .eq("active", true)
      .order("position")
      .order("price_cents");
    if (plansError) throw new Error(`Não foi possível carregar os produtos: ${plansError.message}`);
    const availableProducts = (plans ?? [])
      .filter((plan) => (plan.bot_ids ?? []).includes(data.botId))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        description: plan.description,
        priceCents: plan.price_cents,
        durationDays: plan.duration_days,
      }));

    const { id: botId, updated_at: expectedUpdatedAt, name, username, ...currentSettings } = bot;
    const userPrompt = JSON.stringify({
      request: data.prompt,
      bot: { name, username },
      botSettings: currentSettings,
      availableProducts,
    });
    const parsed = await askConfiguredAi(botSettingsSystemPrompt, userPrompt);
    const response = z.object({ changes: botSettingsPatchSchema }).strict().safeParse(parsed);
    if (!response.success) {
      throw new Error(
        `A IA retornou alterações inválidas: ${response.error.issues.map((issue) => issue.message).join("; ")}`,
      );
    }

    return {
      botId,
      expectedUpdatedAt,
      changes: response.data.changes,
    };
  });

const applyBotSettingsInputSchema = z.object({
  botId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime(),
  changes: botSettingsPatchSchema,
});

export const applyBotSettingsFromAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof applyBotSettingsInputSchema>) =>
    applyBotSettingsInputSchema.parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: bot, error: botError } = await context.supabase
      .from("bots")
      .select("id,updated_at")
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível validar o bot: ${botError.message}`);
    if (!bot) throw new Error("O bot selecionado não pertence à sua conta.");
    if (bot.updated_at !== data.expectedUpdatedAt) {
      throw new Error(
        "As configurações deste bot mudaram desde a proposta. Gere uma nova proposta.",
      );
    }

    const featuredPlanId = data.changes.featured_plan_id;
    if (featuredPlanId) {
      const { data: plan, error: planError } = await context.supabase
        .from("plans")
        .select("id,bot_ids,active")
        .eq("id", featuredPlanId)
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (planError) throw new Error(`Não foi possível validar o produto: ${planError.message}`);
      if (!plan?.active || !(plan.bot_ids ?? []).includes(data.botId)) {
        throw new Error("O produto em destaque precisa estar ativo e associado a este bot.");
      }
    }

    const changes = Object.fromEntries(
      Object.entries(data.changes).filter(([, value]) => value !== undefined),
    ) as { [K in keyof BotSettingsPatch]?: Exclude<BotSettingsPatch[K], undefined> };
    const { data: updatedBot, error: updateError } = await context.supabase
      .from("bots")
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .eq("updated_at", data.expectedUpdatedAt)
      .select("id")
      .maybeSingle();
    if (updateError)
      throw new Error(`Não foi possível aplicar as alterações: ${updateError.message}`);
    if (!updatedBot) throw new Error("As configurações do bot mudaram. Gere uma nova proposta.");
    return { success: true };
  });
