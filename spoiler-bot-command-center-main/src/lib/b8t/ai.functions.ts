import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { b8tDocumentSchema } from "./functions";

const aiInputSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  current: z.unknown().optional(),
});

export const generateB8tWithAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof aiInputSchema>) => aiInputSchema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: settings, error } = await db.from("ai_provider_settings").select("provider,model,api_key").eq("id", 1).maybeSingle();
    if (error) throw new Error(`Não foi possível carregar a configuração de IA: ${error.message}`);
    if (!settings?.api_key) throw new Error("Configure o provedor de IA no painel administrativo.");

    const system = `Você é o planejador de um fluxo visual Fluxo B8T v1.0.
Responda APENAS com JSON válido no formato: {"format":"b8t","version":"1.0","name":"...","nodes":[{"id":"n1","type":"start|message|image|video|audio|document|buttons|condition|wait|input|action|redirect","position":{"x":0,"y":0},"data":{}}],"edges":[{"id":"e1","source":"n1","target":"n2","sourceHandle":"default","targetHandle":"default","label":"","type":"smoothstep"}],"metadata":{"summary":"..."}}.
Use conexões válidas entre ids existentes. Não use código, URLs arbitrárias ou ações não suportadas. Para pagamentos e Pix, use nodes type action com data.provider="pix" e data.action="create_payment".`;

    const bodyText = JSON.stringify({
      provider: settings.provider,
      model: settings.model,
      prompt: data.prompt,
      current: data.current ?? null,
    });
    let resultText = "";
    if (settings.provider === "gemini") {
      const model = encodeURIComponent(settings.model || "gemini-2.5-flash");
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(settings.api_key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: bodyText }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      });
      if (!response.ok) throw new Error(`Erro da Gemini: ${response.status} ${await response.text()}`);
      const json: any = await response.json();
      resultText = json.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    } else {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${settings.api_key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: settings.model || "llama-3.3-70b-versatile",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: bodyText }],
        }),
      });
      if (!response.ok) throw new Error(`Erro da Groq: ${response.status} ${await response.text()}`);
      const json: any = await response.json();
      resultText = json.choices?.[0]?.message?.content ?? "";
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(resultText.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim());
    } catch {
      throw new Error("A IA retornou JSON inválido. Tente reformular o pedido.");
    }
    try {
      return b8tDocumentSchema.parse(parsed);
    } catch (error) {
      throw new Error(`A IA gerou uma estrutura inválida: ${error instanceof Error ? error.message : "validação falhou"}`);
    }
  });
