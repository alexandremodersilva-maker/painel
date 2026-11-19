import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { b8tDocumentSchema, validateRunnableB8tFlow, type B8tDocument } from "./functions";

const aiInputSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  botId: z.string().uuid(),
  current: z.unknown().optional(),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(6000) }))
    .max(12)
    .optional(),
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

const flowBotSettingsPatchSchema = z
  .object({
    offer_button_style: z.enum(["primary", "success", "danger"]).optional(),
    featured_button_style: z.enum(["primary", "success", "danger"]).optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0);

const generatedFlowResponseSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("clarification"),
      question: z.string().trim().min(1).max(600),
      options: z.array(z.string().trim().min(1).max(100)).max(5).default([]),
    })
    .strict(),
  z
    .object({
      status: z.literal("flow"),
      flow: b8tDocumentSchema,
      botSettings: flowBotSettingsPatchSchema.optional(),
    })
    .strict(),
]);
export type GeneratedFlowResponse = z.infer<typeof generatedFlowResponseSchema>;

type GeminiResponse = {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
};
type GroqResponse = { choices?: Array<{ message?: { content?: string | null } }> };

const systemPrompt = `Você é uma arquiteta de automações conversacionais para Telegram. Crie fluxos específicos, completos e executáveis com os blocos do Fluxo B8T v1.0.
Responda APENAS JSON válido em um destes formatos:
{"status":"clarification","question":"Pergunta curta e necessária","options":["Opção A","Opção B"]}
ou
{"status":"flow","flow":{"format":"b8t","version":"1.0","name":"Nome","nodes":[...],"edges":[...],"metadata":{"summary":"Resumo"}},"botSettings":{"offer_button_style":"success"}}
O objeto botSettings é opcional e só pode conter offer_button_style ou featured_button_style, usando primary, success ou danger; use-o apenas quando o usuário pedir explicitamente uma cor para botões de oferta/destaque.

Como projetar:
- Entenda o objetivo de negócio, o público, os produtos e o estado atual do fluxo antes de gerar. Não devolva um menu genérico se o pedido pedir um sistema completo.
- Se faltar uma decisão que altere comportamento (por exemplo: qual produto/ordem, regra de qualificação, destino de suporte ou cor do botão de oferta), pergunte UMA coisa por vez usando status clarification. Inclua opções quando ajudar. Não pergunte detalhes cosméticos que possam usar um padrão profissional.
- Se existir currentFlow, trate-o como fonte principal: preserve tudo que não foi pedido para mudar, faça alterações localizadas e mantenha as rotas que já funcionam.
- Use availableFlowModels como exemplos reais do próprio bot; aproveite padrões úteis sem copiar caminhos que não atendem ao pedido.
- Em fluxo novo, desenhe uma jornada coerente: entrada, explicação, decisão/ação, resultado e tratamento de erro/suporte. Use condições e variáveis quando houver regras reais; não crie blocos decorativos ou caminhos falsos.
- Crie exatamente um bloco start. Cada bloco deve ser alcançável por uma ligação a partir dele. Use posições espaçadas e ligações simples, sem sobreposição.
- Tipos suportados: start, message, image, video, audio, document, buttons, products, condition, wait, input, action, redirect.
- Cada bloco precisa de id único, type suportado, position numérica e data objeto. Ligue todos os destinos usando ids existentes.
- Em buttons, data.buttons contém uma opção por linha; crie uma ligação para CADA opção e use como label o texto correspondente, sem variações. data.text é a mensagem acima dos botões.
- Em condition, use data.variable, data.operator (equals, notEquals, contains ou startsWith) e data.value; crie as saídas true e false.
- Em action com data.action="create_plan_checkout", use um produto real via data.planId (ou nome real via data.planName) e conecte saídas success e error.
- Em products, use data.planIds na ordem pedida, escolhendo somente ids do catálogo ativo recebido. O bloco exibe nome, descrição e preço reais e inicia o checkout; nunca invente produto ou preço. Conecte as saídas de resultado quando o fluxo precisar continuar.
- Em input, use data.text e uma variável simples em data.variable; em wait, use data.seconds entre 1 e 60.
- Para cobrança Pix, use action create_payment, provider pix, amountCents inteiro >= 100 e description. Nunca use preço inventado para um produto existente.
- Para image/video/audio/document, NUNCA invente URLs. Se o usuário não forneceu arquivo/URL, use data.url="" como espaço para upload e informe isso no resumo. O editor permite upload depois.
- O Telegram não permite personalizar a cor de botões inline comuns. Só proponha botSettings para a cor suportada de botão de oferta/destaque; não finja que uma cor será aplicada aos botões inline.
- redirect usa data.url. Não gere código executável, chamadas externas inventadas, tokens, links fictícios ou campos fora da especificação.`;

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
        "id,name,username,updated_at,welcome_text,start_help_text,cta_text,after_payment_text,offer_template,offer_button_style,featured_button_style,featured_button_text",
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
    const { data: savedFlows, error: savedFlowsError } = await context.supabase
      .from("b8t_flows")
      .select("name,data")
      .eq("owner_id", context.userId)
      .eq("bot_id", data.botId)
      .order("updated_at", { ascending: false })
      .limit(3);
    if (savedFlowsError)
      throw new Error(`Não foi possível carregar os modelos de fluxo: ${savedFlowsError.message}`);
    const availableFlowModels = (savedFlows ?? []).flatMap((savedFlow) => {
      const parsed = b8tDocumentSchema.safeParse(savedFlow.data);
      if (!parsed.success) return [];
      return [
        {
          name: savedFlow.name,
          summary: String(parsed.data.metadata["summary"] ?? "").slice(0, 300),
          nodes: parsed.data.nodes.map((node) => ({
            id: node.id,
            type: node.type,
            title: String(node.data["title"] ?? "").slice(0, 100),
            buttons:
              node.type === "buttons"
                ? String(node.data["buttons"] ?? "").slice(0, 300)
                : undefined,
          })),
          edges: parsed.data.edges.map((edge) => ({
            source: edge.source,
            target: edge.target,
            label: edge.label,
          })),
        },
      ];
    });
    const { id: selectedBotId, ...safeBotContext } = bot;
    const requestContext = {
      request: data.prompt,
      conversation: data.history ?? [],
      bot: safeBotContext,
      availableProducts: availablePlans,
      availableFlowModels,
      currentFlow: data.current ?? null,
    };
    const userPrompt = JSON.stringify(requestContext);
    if (userPrompt.length > 120_000) {
      throw new Error(
        "O fluxo atual é grande demais para enviar à IA. Exporte uma cópia menor ou gere um fluxo novo.",
      );
    }

    const parseResponse = (parsed: unknown) => generatedFlowResponseSchema.safeParse(parsed);
    let response = parseResponse(await askConfiguredAi(systemPrompt, userPrompt));
    if (!response.success) {
      throw new Error(
        `A IA não retornou uma proposta válida: ${response.error.issues.map((issue) => issue.message).join("; ")}`,
      );
    }
    if (response.data.status === "clarification") return response.data;

    let flowResponse = response.data;
    let issues = validateRunnableB8tFlow(flowResponse.flow);
    if (issues.length) {
      const repairSystemPrompt = `${systemPrompt}\nEsta é uma tentativa de correção. Não faça perguntas agora: corrija todos os erros de estrutura e conexão indicados.`;
      const repairPrompt = JSON.stringify({
        ...requestContext,
        previousFlow: flowResponse.flow,
        validationErrors: issues,
      });
      response = parseResponse(await askConfiguredAi(repairSystemPrompt, repairPrompt));
      if (!response.success) {
        throw new Error(
          `A correção da IA retornou uma resposta inválida: ${response.error.issues.map((issue) => issue.message).join("; ")}`,
        );
      }
      if (response.data.status === "clarification") return response.data;
      flowResponse = response.data;
      issues = validateRunnableB8tFlow(flowResponse.flow);
      if (issues.length) {
        throw new Error(`O fluxo ainda está incompleto: ${issues.join(" ")}`);
      }
    }

    return {
      status: "flow" as const,
      flow: flowResponse.flow,
      ...(flowResponse.botSettings
        ? {
            settingsProposal: {
              botId: selectedBotId,
              expectedUpdatedAt: bot.updated_at,
              changes: flowResponse.botSettings,
            },
          }
        : {}),
    };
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
