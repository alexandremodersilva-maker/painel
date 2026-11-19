import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { b8tDocumentSchema } from "./functions";

const aiInputSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  current: z.unknown().optional(),
});

type AiProviderSettings = { provider: string; model: string | null; api_key: string | null };
type SettingsQuery = {
  select(columns: string): SettingsQuery;
  eq(column: string, value: number): SettingsQuery;
  maybeSingle(): Promise<{ data: AiProviderSettings | null; error: { message: string } | null }>;
};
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
- Cada node precisa de id único, type suportado, position numérica e data como objeto. Tipos: start, message, image, video, audio, document, buttons, condition, wait, input, action, redirect.
- Crie pelo menos um node start, distribua os nodes em posições diferentes e conecte apenas ids existentes.
- Use data.text para mensagens e legendas; para image, video, audio e document use também data.url.
- Em buttons, data.buttons é uma string com uma opção por linha e data.text é a mensagem. Rotule cada ligação de saída com o texto exato da opção.
- Em condition, use data.variable, data.operator (equals, notEquals, contains ou startsWith) e data.value; rotule as saídas como true e false.
- Em input, use data.text para perguntar e data.variable para salvar a resposta. Em wait, use data.seconds entre 1 e 60.
- Para cobrança Pix, use type action com data.action="create_payment", data.provider="pix", data.amountCents (inteiro >= 100) e data.description.
- Para redirect, use data.url. Não invente integrações, código executável ou tipos de bloco fora da lista.`;

function providerError(provider: string, status: number, body: string) {
  const detail = body.trim().slice(0, 600);
  return `Erro da ${provider} (${status})${detail ? `: ${detail}` : "."}`;
}

export const generateB8tWithAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof aiInputSchema>) => aiInputSchema.parse(d))
  .handler(async ({ data }) => {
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
      throw new Error("O provedor de IA configurado não é compatível com o gerador de fluxos.");
    }

    const userPrompt = JSON.stringify({
      request: data.prompt,
      currentFlow: data.current ?? null,
    });
    if (userPrompt.length > 120_000) {
      throw new Error(
        "O fluxo atual é grande demais para enviar à IA. Exporte uma cópia menor ou gere um fluxo novo.",
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    let response: Response;
    let resultText = "";
    try {
      if (settings.provider === "gemini") {
        const model = encodeURIComponent(
          String(settings.model || "gemini-2.5-flash").replace(/^models\//, ""),
        );
        response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(settings.api_key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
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
          throw new Error(
            `A Gemini não retornou um fluxo${reason}. Tente encurtar o pedido ou verificar o modelo configurado.`,
          );
        }
      } else {
        response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${settings.api_key}`,
            "Content-Type": "application/json",
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: settings.model || "llama-3.3-70b-versatile",
            temperature: 0.2,
            max_tokens: 8192,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
        });
        if (!response.ok)
          throw new Error(providerError("Groq", response.status, await response.text()));
        const json = (await response.json()) as GroqResponse;
        resultText = json.choices?.[0]?.message?.content ?? "";
        if (!resultText)
          throw new Error(
            "A Groq não retornou o conteúdo do fluxo. Tente novamente ou confira o modelo configurado.",
          );
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(
          "A geração de fluxo excedeu 45 segundos. Tente novamente com um pedido mais curto.",
        );
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    let parsed: unknown;
    try {
      const jsonText = resultText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error("A IA respondeu, mas não gerou JSON válido. Tente reformular o pedido.");
    }
    try {
      return b8tDocumentSchema.parse(parsed);
    } catch (error) {
      throw new Error(
        `A IA respondeu, mas o fluxo não é válido: ${error instanceof Error ? error.message : "estrutura incompatível"}`,
      );
    }
  });
