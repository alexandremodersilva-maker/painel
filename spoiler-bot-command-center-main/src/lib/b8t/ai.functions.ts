import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { b8tDocumentSchema } from "./functions";

const aiInputSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(20),
  current: b8tDocumentSchema.nullable().optional(),
});

const aiResponseSchema = z
  .object({
    reply: z.string().trim().min(1).max(4000),
    document: b8tDocumentSchema.nullable().optional(),
  })
  .strict();

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
};
type GroqResponse = { choices?: { message?: { content?: unknown } }[] };

export const generateB8tWithAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof aiInputSchema>) => aiInputSchema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: settings, error } = await supabaseAdmin
      .from("ai_provider_settings")
      .select("provider,model,api_key")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível carregar a configuração de IA: ${error.message}`);
    if (!settings || !settings.api_key)
      throw new Error("Configure o provedor de IA no painel administrativo.");
    const aiSettings = settings;

    const system = `Você é uma assistente conversacional que ajuda a criar e editar automações para bots no Telegram.
Converse sempre em português brasileiro, entenda pedidos em linguagem natural, faça perguntas quando faltar uma informação necessária e explique claramente o que consegue ou não fazer. Considere todo o histórico da conversa e o fluxo atual enviado pelo usuário.
Responda SEMPRE com um único objeto JSON válido neste formato: {"reply":"resposta natural para o usuário","document":null}.
Quando o usuário pedir para criar ou alterar um fluxo, responda com uma explicação breve em "reply" e inclua o fluxo completo em "document", no formato {"format":"b8t","version":"1.0","name":"...","nodes":[{"id":"n1","type":"start|message|image|video|audio|document|buttons|condition|wait|input|action|redirect","position":{"x":0,"y":0},"data":{}}],"edges":[{"id":"e1","source":"n1","target":"n2","sourceHandle":"default","targetHandle":"default","label":"","type":"smoothstep"}],"metadata":{"summary":"..."}}.
Todo documento deve ter posições numéricas finitas, IDs únicos, referências de conexão para IDs existentes e conexões que representem o caminho real do atendimento. Organize os blocos sem sobreposição: fluxo principal de cima para baixo, com cerca de 160 pixels entre etapas; coloque saídas paralelas lado a lado, separadas por pelo menos 280 pixels. Conecte as etapas na ordem correta e não deixe blocos soltos, exceto se o usuário pedir. Para condições use sourceHandle e label "true" e "false" nas saídas. Para pagamentos Pix use blocos action com provider="pix", action="create_payment" e amountCents como número inteiro em centavos; vincule um plano real quando houver um plano identificado na conversa. Para checkout EUR de plano use action="create_plan_checkout" e planName com o nome exato de um plano ativo; conecte as saídas com label "success" e "error". Redirecionamentos devem usar links HTTPS. Não trate autodeclaração como verificação documental de idade, nem afirme que existe uma integração não configurada. Não invente integrações ou recursos que não existem. Preserve o fluxo atual ao editar, exceto no que o usuário pediu para mudar. Nunca gere código executável. Se o usuário só estiver conversando, perguntando ou esclarecendo requisitos, retorne "document":null.`;

    const conversation = data.messages.map((message) => ({
      role: message.role,
      content: message.content,
    }));
    const context = data.current ? `\n\nFluxo atual (JSON): ${JSON.stringify(data.current)}` : "";
    const lastMessageIndex = conversation.length - 1;
    const lastMessage = conversation[lastMessageIndex];
    if (!lastMessage) throw new Error("A conversa não contém uma mensagem para enviar.");
    conversation[lastMessageIndex] = {
      ...lastMessage,
      content: `${lastMessage.content}${context}`,
    };

    async function requestModel(
      messages: typeof conversation,
      useJsonMode = true,
    ): Promise<string> {
      if (aiSettings.provider === "gemini") {
        const model = encodeURIComponent(aiSettings.model || "gemini-2.5-flash");
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(aiSettings.api_key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: messages.map((message) => ({
                role: message.role === "assistant" ? "model" : "user",
                parts: [{ text: message.content }],
              })),
              generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
            }),
          },
        );
        if (!response.ok)
          throw new Error(`Erro da Gemini: ${response.status} ${await response.text()}`);
        const json = (await response.json()) as GeminiResponse;
        const parts = json.candidates?.[0]?.content?.parts;
        return Array.isArray(parts)
          ? parts.map((part) => (typeof part.text === "string" ? part.text : "")).join("")
          : "";
      }

      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${aiSettings.api_key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: aiSettings.model || "llama-3.3-70b-versatile",
          temperature: 0.2,
          ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: system },
            ...messages.map((message) => ({ role: message.role, content: message.content })),
          ],
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        if (useJsonMode && response.status === 400 && detail.includes("Failed to validate JSON"))
          return requestModel(messages, false);
        throw new Error(`Erro da Groq: ${response.status} ${detail}`);
      }
      const json = (await response.json()) as GroqResponse;
      const content = json.choices?.[0]?.message?.content;
      return typeof content === "string" ? content : "";
    }

    function parseResponse(text: string) {
      const jsonText = text
        .replace(/^```(?:json)?/i, "")
        .replace(/```$/i, "")
        .trim();
      return aiResponseSchema.parse(JSON.parse(jsonText));
    }

    let resultText = await requestModel(conversation);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return parseResponse(resultText);
      } catch (error) {
        if (attempt === 1) {
          const reason = error instanceof Error ? error.message : "validação falhou";
          throw new Error(
            `A IA não conseguiu montar uma estrutura válida após uma tentativa de correção: ${reason}`,
          );
        }
        const reason = error instanceof Error ? error.message : "JSON inválido";
        resultText = await requestModel([
          ...conversation,
          { role: "assistant", content: resultText || "(resposta vazia)" },
          {
            role: "user",
            content: `Corrija a resposta anterior. O JSON foi rejeitado por este erro: ${reason}. Retorne somente o objeto JSON no formato definido, com IDs únicos e conexões válidas.`,
          },
        ]);
      }
    }
    throw new Error("Não foi possível gerar uma resposta válida.");
  });
