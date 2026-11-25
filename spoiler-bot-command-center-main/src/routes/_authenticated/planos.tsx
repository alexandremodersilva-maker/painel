import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  CircleDollarSign,
  ImagePlus,
  Layers3,
  Pencil,
  Plus,
  Sparkles,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/admin/ui-bits";
import { brl } from "@/lib/providers-meta";
import { PLAN_BUTTON_STYLES } from "@/lib/bot-offer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fanvueStatus } from "@/lib/fanvue.functions";

export const Route = createFileRoute("/_authenticated/planos")({
  head: () => ({
    meta: [
      { title: "Planos — TigerBot" },
      { name: "description", content: "Crie e edite os planos VIP vendidos no bot." },
      { property: "og:title", content: "Planos — TigerBot" },
      { property: "og:description", content: "Crie e edite os planos VIP vendidos no bot." },
    ],
  }),
  component: Planos,
});

const sb = supabase as any;
const MAX_PLAN_IMAGE_WIDTH = 1600;
const MAX_PLAN_IMAGE_HEIGHT = 2000;

async function compressPlanImage(image: File): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(
      1,
      MAX_PLAN_IMAGE_WIDTH / bitmap.width,
      MAX_PLAN_IMAGE_HEIGHT / bitmap.height,
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível preparar a imagem do produto.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const compressed = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result
            ? resolve(result)
            : reject(new Error("Não foi possível compactar a imagem do produto.")),
        "image/webp",
        0.82,
      );
    });
    if (compressed.type !== "image/webp")
      throw new Error("Este navegador não conseguiu compactar a imagem do produto.");
    return compressed;
  } finally {
    bitmap.close();
  }
}

const empty = {
  name: "",
  name_en: "",
  name_es: "",
  description: "",
  description_en: "",
  description_es: "",
  price: "",
  fanvue_price: "",
  lustify_price: "",
  lustify_price_eur: "",
  duration_days: "30",
  image_url: "",
  benefits_text: "",
  benefits_en_text: "",
  benefits_es_text: "",
  content_included: "",
  content_included_en: "",
  content_included_es: "",
  chat_id: "",
  active: true,
  position: 0,
  all_bots: false,
  bot_ids: [] as string[],
  button_style: "primary",
};

function Planos() {
  return <PlanosPanel />;
}

export function PlanosPanel({
  botId: initialBotId,
  embedded = false,
}: {
  botId?: string;
  embedded?: boolean;
} = {}) {
  const qc = useQueryClient();
  const [section, setSection] = useState<"plans" | "upsells">("plans");
  const [selectedBotId, setSelectedBotId] = useState(initialBotId ?? "");
  const fanvueStatusFn = useServerFn(fanvueStatus);
  const fanvueAccess = useQuery({
    queryKey: ["fanvue-status"],
    queryFn: () => fanvueStatusFn(),
  });
  const { data } = useQuery({
    queryKey: ["plans"],
    queryFn: async () => {
      const [p, c, b] = await Promise.all([
        sb.from("plans").select("*").order("position").order("price_cents"),
        sb
          .from("telegram_chats")
          .select("*, bots(username)")
          .not("bot_id", "is", null)
          .order("title"),
        sb.from("bots").select("id, username, name").order("created_at"),
      ]);
      for (const result of [p, c, b]) {
        if (result.error) throw result.error;
      }
      const plans = await Promise.all(
        (p.data ?? []).map(async (plan: any) => {
          if (!plan.image_url || /^https:\/\//i.test(plan.image_url))
            return { ...plan, image_preview: plan.image_url };
          const { data: preview, error } = await supabase.storage
            .from("bot-media")
            .createSignedUrl(plan.image_url, 3600);
          if (error) throw error;
          return { ...plan, image_preview: preview.signedUrl };
        }),
      );
      return { plans, chats: c.data ?? [], bots: b.data ?? [] };
    },
  });
  useEffect(() => {
    if (initialBotId) {
      if (data?.bots.some((bot: any) => bot.id === initialBotId)) {
        setSelectedBotId(initialBotId);
      }
      return;
    }
    if (!data?.bots.length) {
      setSelectedBotId("");
    } else if (!data.bots.some((bot: any) => bot.id === selectedBotId)) {
      setSelectedBotId(data.bots[0].id);
    }
  }, [data?.bots, selectedBotId, initialBotId]);
  const visiblePlans = (data?.plans ?? []).filter((plan: any) =>
    Boolean(selectedBotId && (plan.bot_ids ?? []).includes(selectedBotId)),
  );
  const [form, setForm] = useState<any>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [imageFilePreview, setImageFilePreview] = useState<string | null>(null);

  useEffect(() => {
    if (!form?.image_file) {
      setImageFilePreview(null);
      return;
    }
    const preview = URL.createObjectURL(form.image_file);
    setImageFilePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [form?.image_file]);

  async function editPlan(plan: any) {
    let imagePreview = plan.image_url ?? "";
    if (imagePreview && !/^https:\/\//i.test(imagePreview)) {
      const { data: preview, error } = await supabase.storage
        .from("bot-media")
        .createSignedUrl(imagePreview, 3600);
      if (error) {
        toast.error(`Não foi possível carregar a foto do plano: ${error.message}`);
        return;
      }
      imagePreview = preview.signedUrl;
    }
    setForm({
      ...plan,
      image_preview: imagePreview,
      image_file: null,
      price: (plan.price_cents / 100).toFixed(2),
      fanvue_price: plan.fanvue_price_cents ? (plan.fanvue_price_cents / 100).toFixed(2) : "",
      lustify_price: plan.lustify_price_cents ? (plan.lustify_price_cents / 100).toFixed(2) : "",
      lustify_price_eur: plan.lustify_price_eur_cents
        ? (plan.lustify_price_eur_cents / 100).toFixed(2)
        : "",
      duration_days: plan.duration_days ?? "",
      image_url: plan.image_url ?? "",
      remove_image: false,
      benefits_text: (plan.benefits ?? []).join("\n"),
      benefits_en_text: (plan.benefits_en ?? []).join("\n"),
      benefits_es_text: (plan.benefits_es ?? []).join("\n"),
      content_included: plan.content_included ?? "",
      content_included_en: plan.content_included_en ?? "",
      content_included_es: plan.content_included_es ?? "",
      chat_id: String(plan.chat_id),
      description: plan.description ?? "",
      name_en: plan.name_en ?? "",
      name_es: plan.name_es ?? "",
      description_en: plan.description_en ?? "",
      description_es: plan.description_es ?? "",
      all_bots: false,
      bot_ids: plan.bot_ids?.length ? plan.bot_ids : selectedBotId ? [selectedBotId] : [],
      button_style: plan.button_style ?? "primary",
    });
  }

  async function save() {
    let uploadedPath: string | null = null;
    let savedPlan = false;
    let ownerId: string | null = null;
    const previousImage = form.image_url;
    try {
      const price = Math.round(parseFloat(String(form.price).replace(",", ".")) * 100);
      const fanvuePrice = form.fanvue_price
        ? Math.round(parseFloat(String(form.fanvue_price).replace(",", ".")) * 100)
        : null;
      const lustifyPrice = form.lustify_price
        ? Math.round(parseFloat(String(form.lustify_price).replace(",", ".")) * 100)
        : null;
      const lustifyEuroPrice = form.lustify_price_eur
        ? Math.round(parseFloat(String(form.lustify_price_eur).replace(",", ".")) * 100)
        : null;
      if (!form.name || !price || !form.chat_id) {
        toast.error("Preencha nome, preço e grupo VIP");
        return;
      }
      if (form.fanvue_price && (!fanvuePrice || fanvuePrice < 300 || fanvuePrice > 1_000_000)) {
        toast.error("O preço Fanvue deve ficar entre US$ 3,00 e US$ 10.000,00.");
        return;
      }
      if (form.lustify_price && (!lustifyPrice || lustifyPrice < 100 || lustifyPrice > 70_000)) {
        toast.error("O preço Lustify deve ficar entre US$ 1,00 e US$ 700,00.");
        return;
      }
      if (
        form.lustify_price_eur &&
        (!lustifyEuroPrice || lustifyEuroPrice < 100 || lustifyEuroPrice > 70_000)
      ) {
        toast.error("O preço Lustify em euros deve ficar entre € 1,00 e € 700,00.");
        return;
      }
      if (form.image_file) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(form.image_file.type)) {
          toast.error("Escolha uma imagem JPG, PNG ou WebP.");
          return;
        }
        if (form.image_file.size > 8 * 1024 * 1024) {
          toast.error("A imagem do plano deve ter até 8 MB.");
          return;
        }
      } else if (form.image_url && /^https:\/\//i.test(form.image_url)) {
        try {
          const imageUrl = new URL(form.image_url);
          if (imageUrl.protocol !== "https:") throw new Error();
        } catch {
          toast.error("A imagem precisa usar um endereço HTTPS válido.");
          return;
        }
      }
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Entre na sua conta para salvar o plano.");
      ownerId = userData.user.id;
      if (
        form.image_url &&
        !/^https:\/\//i.test(form.image_url) &&
        !form.image_url.startsWith(`${ownerId}/storefront/`)
      )
        throw new Error("A foto do plano não pertence à sua loja.");
      const assignedBotIds = (form.bot_ids ?? []).includes(selectedBotId)
        ? form.bot_ids
        : selectedBotId
          ? [...(form.bot_ids ?? []), selectedBotId]
          : [];
      if (!assignedBotIds.length) {
        toast.error("Conecte e selecione um bot antes de criar produtos.");
        return;
      }
      const chatBotIds = (data?.chats ?? [])
        .filter(
          (c: any) =>
            c.bot_id === selectedBotId && String(c.chat_id) === String(form.chat_id) && c.is_admin,
        )
        .map((c: any) => c.bot_id);
      if (!assignedBotIds.every((id: string) => chatBotIds.includes(id))) {
        toast.error(
          "Cadastre o grupo VIP em cada bot selecionado e confirme que todos são administradores.",
        );
        return;
      }
      if (form.image_file) {
        const compressedImage = await compressPlanImage(form.image_file);
        uploadedPath = `${ownerId}/storefront/${crypto.randomUUID()}.webp`;
        const { error: uploadError } = await supabase.storage
          .from("bot-media")
          .upload(uploadedPath, compressedImage, { contentType: "image/webp" });
        if (uploadError) throw uploadError;
      }
      const row: Record<string, unknown> = {
        name: form.name,
        name_en: form.name_en?.trim() || null,
        name_es: form.name_es?.trim() || null,
        description: form.description || null,
        description_en: form.description_en?.trim() || null,
        description_es: form.description_es?.trim() || null,
        price_cents: price,
        lustify_price_cents: lustifyPrice,
        lustify_price_eur_cents: lustifyEuroPrice,
        duration_days: form.duration_days ? Number(form.duration_days) : null,
        image_url: uploadedPath ?? (form.remove_image ? null : form.image_url?.trim() || null),
        benefits: String(form.benefits_text ?? "")
          .split("\n")
          .map((benefit: string) => benefit.trim())
          .filter(Boolean)
          .slice(0, 20),
        benefits_en: String(form.benefits_en_text ?? "")
          .split("\n")
          .map((benefit: string) => benefit.trim())
          .filter(Boolean)
          .slice(0, 20),
        benefits_es: String(form.benefits_es_text ?? "")
          .split("\n")
          .map((benefit: string) => benefit.trim())
          .filter(Boolean)
          .slice(0, 20),
        content_included: form.content_included?.trim() || null,
        content_included_en: form.content_included_en?.trim() || null,
        content_included_es: form.content_included_es?.trim() || null,
        chat_id: Number(form.chat_id),
        active: form.active,
        position: Number(form.position) || 0,
        all_bots: false,
        bot_ids: assignedBotIds,
        button_style: form.button_style ?? "primary",
      };
      if (fanvueAccess.data?.allowed) row["fanvue_price_cents"] = fanvuePrice;
      const { error } = form.id
        ? await sb.from("plans").update(row).eq("id", form.id)
        : await sb.from("plans").insert(row);
      if (error) {
        throw new Error(error.message);
      }
      savedPlan = true;
      if (
        (uploadedPath || form.remove_image) &&
        previousImage &&
        previousImage !== uploadedPath &&
        previousImage.startsWith(`${ownerId}/storefront/`)
      ) {
        const { data: imageReference, error: referenceError } = await sb
          .from("plans")
          .select("id")
          .eq("image_url", previousImage)
          .limit(1)
          .maybeSingle();
        if (referenceError) {
          console.error("Could not check plan image references", referenceError);
          toast.error(
            "Plano salvo, mas não foi possível verificar se a imagem antiga ainda é usada.",
          );
        } else if (!imageReference) {
          const { error: removeError } = await supabase.storage
            .from("bot-media")
            .remove([previousImage]);
          if (removeError) {
            console.error("Could not remove replaced plan image", removeError);
            toast.error("Plano salvo, mas não foi possível remover a imagem antiga.");
          }
        }
      }
      toast.success("Plano salvo");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["plans"] });
      qc.invalidateQueries({ queryKey: ["bot-customization-plans"] });
    } catch (error) {
      if (uploadedPath && !savedPlan) {
        const { error: cleanupError } = await supabase.storage
          .from("bot-media")
          .remove([uploadedPath]);
        if (cleanupError) console.error("Could not clean failed plan image upload", cleanupError);
      }
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o plano.");
    }
  }
  async function del(id: string) {
    if (!confirm("Excluir este plano?")) return;
    const { error } = await sb.from("plans").delete().eq("id", id);
    if (error) {
      await sb.from("plans").update({ active: false }).eq("id", id);
      toast.message("Plano tem vendas — foi desativado em vez de excluído");
    }
    qc.invalidateQueries({ queryKey: ["plans"] });
  }
  const availableChats = (data?.chats ?? []).filter((chat: any) => chat.bot_id === selectedBotId);
  const chatName = (id: number) =>
    availableChats.find((chat: any) => chat.chat_id === id)?.title ?? id;

  return (
    <div>
      <PageHeader
        title={section === "plans" ? "Planos" : "Upsell"}
        desc={
          section === "plans"
            ? "Aparecem como cartões no bot. Após o pagamento, o cliente recebe o link do grupo VIP."
            : "Configure uma oferta adicional por bot; o valor é somado ao plano antes do pagamento."
        }
        actions={
          section === "plans" ? (
            <Button
              onClick={() => setForm({ ...empty, bot_ids: selectedBotId ? [selectedBotId] : [] })}
              disabled={!selectedBotId}
            >
              <Plus className="size-4" /> Novo plano
            </Button>
          ) : undefined
        }
      />
      {!embedded && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
          <Label htmlFor="plans-bot-filter" className="shrink-0">
            Gerenciar produtos do bot
          </Label>
          <select
            id="plans-bot-filter"
            className="h-10 min-w-48 flex-1 rounded-md border bg-background px-3 text-sm"
            value={selectedBotId}
            disabled={!!form}
            onChange={(event) => setSelectedBotId(event.target.value)}
          >
            {(data?.bots ?? []).map((bot: any) => (
              <option key={bot.id} value={bot.id}>
                {bot.name} · @{bot.username}
              </option>
            ))}
          </select>
          {!data?.bots.length && (
            <span className="text-sm text-muted-foreground">
              Conecte um bot para gerenciar produtos.
            </span>
          )}
        </div>
      )}
      <div className="mb-5 flex gap-2 rounded-xl border bg-card p-1">
        <Button
          variant={section === "plans" ? "default" : "ghost"}
          onClick={() => setSection("plans")}
        >
          <Layers3 className="size-4" /> Planos
        </Button>
        <Button
          variant={section === "upsells" ? "default" : "ghost"}
          onClick={() => setSection("upsells")}
        >
          <Sparkles className="size-4" /> Upsell
        </Button>
      </div>
      {section === "plans" ? (
        <>
          <section className="relative mb-6 overflow-hidden rounded-[1.75rem] border bg-gradient-cover p-6 shadow-float sm:p-8">
            <div className="pointer-events-none absolute inset-0 bg-grid opacity-20" />
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl">
                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-glass-border bg-glass px-3 py-1 text-xs font-medium text-primary">
                  <ShieldCheck className="size-3.5" /> Preços claros, cobrança em etapas separadas
                </div>
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  Seu catálogo de planos, organizado.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Os valores exibidos correspondem somente ao preço de cada plano. Quando aplicável,
                  o Bot-Taxa processa sua cobrança separadamente após o pagamento do plano.
                </p>
              </div>
              <div className="flex size-14 shrink-0 items-center justify-center self-start rounded-2xl border border-primary/20 bg-primary/10 text-primary sm:self-center">
                <Layers3 className="size-7" />
              </div>
            </div>
          </section>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="group rounded-2xl border bg-card/80 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Planos cadastrados
                </p>
                <Layers3 className="size-4 text-primary" />
              </div>
              <p className="num mt-3 text-2xl font-semibold">{visiblePlans.length}</p>
            </div>
            <div className="group rounded-2xl border bg-card/80 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-success/30 hover:shadow-lg">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Planos ativos
                </p>
                <BadgeCheck className="size-4 text-success" />
              </div>
              <p className="num mt-3 text-2xl font-semibold text-success">
                {visiblePlans.filter((p: any) => p.active).length}
              </p>
            </div>
            <div className="group rounded-2xl border bg-card/80 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Menor preço de plano
                </p>
                <CircleDollarSign className="size-4 text-primary" />
              </div>
              <p className="num mt-3 text-2xl font-semibold text-primary">
                {visiblePlans.length
                  ? brl(Math.min(...visiblePlans.map((p: any) => p.price_cents)))
                  : "—"}
              </p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visiblePlans.map((p: any, i: number) => (
              <div
                key={p.id}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-card/90 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-xl ${i === 0 && p.active ? "border-primary/40 shadow-glow" : ""} ${p.active ? "" : "opacity-60"}`}
              >
                <div className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full bg-primary/10 blur-2xl transition-colors group-hover:bg-primary/20" />
                <div className="relative flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                      Plano {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary">
                      {p.duration_days ? `${p.duration_days} dias` : "Vitalício"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-1 text-xs font-medium ${PLAN_BUTTON_STYLES.find((style) => style.value === p.button_style)?.className ?? PLAN_BUTTON_STYLES[1].className}`}
                    >
                      {PLAN_BUTTON_STYLES.find((style) => style.value === p.button_style)?.label ??
                        "Azul"}
                    </span>
                    <Switch
                      checked={p.active}
                      onCheckedChange={async (v) => {
                        await sb.from("plans").update({ active: v }).eq("id", p.id);
                        qc.invalidateQueries({ queryKey: ["plans"] });
                      }}
                    />
                  </div>
                </div>
                <p className="relative mt-5 text-lg font-semibold tracking-tight">{p.name}</p>
                {p.image_url && (
                  <img
                    src={p.image_preview ?? p.image_url}
                    alt=""
                    className="mt-3 h-32 w-full rounded-xl object-cover"
                    loading="lazy"
                  />
                )}
                <p className="mt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Valor do plano
                </p>
                <p className="num mt-1 text-4xl font-bold tracking-tight text-primary">
                  {brl(p.price_cents)}
                </p>
                {fanvueAccess.data?.allowed && p.fanvue_price_cents && (
                  <p className="mt-1 text-sm font-medium text-[#00a875]">
                    Fanvue ·{" "}
                    {(p.fanvue_price_cents / 100).toLocaleString("en-US", {
                      style: "currency",
                      currency: "USD",
                    })}
                  </p>
                )}
                {p.lustify_price_cents && (
                  <p className="mt-1 text-sm font-medium text-sky-600">
                    Lustify ·{" "}
                    {(p.lustify_price_cents / 100).toLocaleString("en-US", {
                      style: "currency",
                      currency: "USD",
                    })}
                  </p>
                )}
                {p.lustify_price_eur_cents && (
                  <p className="mt-1 text-sm font-medium text-sky-600">
                    Lustify ·{" "}
                    {(p.lustify_price_eur_cents / 100).toLocaleString("de-DE", {
                      style: "currency",
                      currency: "EUR",
                    })}
                  </p>
                )}
                {p.duration_days && p.duration_days >= 30 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    ≈ {brl(Math.round(p.price_cents / (p.duration_days / 30)))} / mês
                  </p>
                )}
                {p.description && (
                  <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">{p.description}</p>
                )}
                {p.benefits?.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                    {p.benefits.slice(0, 3).map((benefit: string) => (
                      <li key={benefit}>• {benefit}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  🔐 Libera: <span className="truncate text-foreground">{chatName(p.chat_id)}</span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {`Disponível em ${(p.bot_ids ?? []).map((id: string) => `@${data?.bots.find((bot: any) => bot.id === id)?.username ?? "bot"}`).join(", ") || `@${data?.bots.find((bot: any) => bot.id === selectedBotId)?.username ?? "bot"}`}`}
                </p>
                <div className="mt-4 flex gap-2 pt-1">
                  <Button className="flex-1" variant="outline" onClick={() => void editPlan(p)}>
                    <Pencil className="size-4" /> Editar
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => del(p.id)}
                    aria-label="Excluir"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
            <button
              onClick={() => setForm({ ...empty, bot_ids: selectedBotId ? [selectedBotId] : [] })}
              disabled={!selectedBotId}
              className="flex min-h-56 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed bg-card/40 text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              <Plus className="size-6" /> Criar novo plano
            </button>
          </div>

          <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
            <DialogContent className="flex max-h-[calc(100dvh-1rem)] min-h-0 w-[calc(100%-1rem)] flex-col overflow-hidden p-4 sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:p-6">
              <DialogHeader className="shrink-0 pr-8">
                <DialogTitle>{form?.id ? "Editar plano" : "Novo plano"}</DialogTitle>
              </DialogHeader>
              {form && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="min-h-0 flex-1 touch-pan-y space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain pb-4 pr-1">
                    <div>
                      <Label>Nome</Label>
                      <Input
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="VIP Mensal"
                      />
                    </div>
                    <details className="rounded-xl border bg-background/40 p-3">
                      <summary className="cursor-pointer text-sm font-medium">
                        Traduções internacionais
                      </summary>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-muted-foreground">Inglês</p>
                          <div>
                            <Label htmlFor="plan-name-en">Nome do produto</Label>
                            <Input
                              id="plan-name-en"
                              value={form.name_en ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, name_en: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-description-en">Descrição</Label>
                            <Textarea
                              id="plan-description-en"
                              value={form.description_en ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, description_en: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-benefits-en">Benefícios (um por linha)</Label>
                            <Textarea
                              id="plan-benefits-en"
                              value={form.benefits_en_text ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, benefits_en_text: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-content-en">Conteúdo incluído</Label>
                            <Textarea
                              id="plan-content-en"
                              value={form.content_included_en ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, content_included_en: event.target.value })
                              }
                            />
                          </div>
                        </div>
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-muted-foreground">Espanhol</p>
                          <div>
                            <Label htmlFor="plan-name-es">Nombre del producto</Label>
                            <Input
                              id="plan-name-es"
                              value={form.name_es ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, name_es: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-description-es">Descripción</Label>
                            <Textarea
                              id="plan-description-es"
                              value={form.description_es ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, description_es: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-benefits-es">Beneficios (uno por línea)</Label>
                            <Textarea
                              id="plan-benefits-es"
                              value={form.benefits_es_text ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, benefits_es_text: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <Label htmlFor="plan-content-es">Contenido incluido</Label>
                            <Textarea
                              id="plan-content-es"
                              value={form.content_included_es ?? ""}
                              onChange={(event) =>
                                setForm({ ...form, content_included_es: event.target.value })
                              }
                            />
                          </div>
                        </div>
                      </div>
                      <p className="mt-3 text-xs text-muted-foreground">
                        Si una tradução ficar vazia, a loja mostrará o texto original.
                      </p>
                    </details>
                    <div className="space-y-2">
                      <Label>Imagem do produto</Label>
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(event) => {
                          const imageFile = event.target.files?.[0] ?? null;
                          event.target.value = "";
                          setForm({
                            ...form,
                            image_file: imageFile,
                            remove_image: false,
                          });
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <ImagePlus className="size-4" />
                        {form.image_preview || imageFilePreview
                          ? "Trocar imagem"
                          : "Escolher imagem"}
                      </Button>
                      {imageFilePreview || form.image_preview ? (
                        <img
                          src={imageFilePreview ?? form.image_preview}
                          alt=""
                          className="h-36 w-full rounded-xl object-contain"
                        />
                      ) : null}
                      {(form.image_preview || imageFilePreview) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (imageInputRef.current) imageInputRef.current.value = "";
                            setForm({
                              ...form,
                              image_file: null,
                              image_preview: "",
                              image_url: "",
                              remove_image: true,
                            });
                          }}
                        >
                          <X className="size-4" /> Remover foto
                        </Button>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Esta imagem aparece no produto da sua loja pública. JPG, PNG ou WebP, até 8
                        MB.
                      </p>
                    </div>
                    <div>
                      <Label>Descrição (aparece no cartão)</Label>
                      <Textarea
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Benefícios (um por linha)</Label>
                      <Textarea
                        value={form.benefits_text ?? ""}
                        onChange={(e) => setForm({ ...form, benefits_text: e.target.value })}
                        placeholder={"Acesso completo\nSuporte prioritário"}
                      />
                    </div>
                    <div>
                      <Label>Conteúdo incluído</Label>
                      <Textarea
                        value={form.content_included ?? ""}
                        onChange={(e) => setForm({ ...form, content_included: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Cor do botão no Telegram</Label>
                      <select
                        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
                        value={form.button_style ?? "primary"}
                        onChange={(e) => setForm({ ...form, button_style: e.target.value })}
                      >
                        {PLAN_BUTTON_STYLES.map((style) => (
                          <option key={style.value} value={style.value}>
                            {style.label}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`mt-2 inline-flex rounded-full border px-2 py-0.5 text-xs ${PLAN_BUTTON_STYLES.find((style) => style.value === form.button_style)?.className ?? PLAN_BUTTON_STYLES[1].className}`}
                      >
                        Prévia:{" "}
                        {PLAN_BUTTON_STYLES.find((style) => style.value === form.button_style)
                          ?.label ?? "Azul"}
                      </span>
                      <p className="mt-1 text-xs text-muted-foreground">
                        O Telegram aplica o tom e a transparência conforme o tema de cada pessoa.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Preço do plano (R$)</Label>
                        <Input
                          inputMode="decimal"
                          value={form.price}
                          onChange={(e) => setForm({ ...form, price: e.target.value })}
                          placeholder="29,90"
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          A cobrança do Bot-Taxa, quando aplicável, acontece separadamente.
                        </p>
                      </div>
                      <div>
                        <Label>Duração (dias, vazio = vitalício)</Label>
                        <Input
                          inputMode="numeric"
                          value={form.duration_days}
                          onChange={(e) => setForm({ ...form, duration_days: e.target.value })}
                        />
                      </div>
                    </div>
                    {fanvueAccess.data?.allowed && (
                      <div className="rounded-xl border border-primary/15 bg-primary/5 p-3">
                        <Label>Preço base Fanvue (USD, opcional)</Label>
                        <Input
                          className="mt-1"
                          inputMode="decimal"
                          value={form.fanvue_price}
                          onChange={(event) =>
                            setForm({ ...form, fanvue_price: event.target.value })
                          }
                          placeholder="9,99"
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          O checkout oficial pode exibir valores locais e os meios de pagamento que
                          a Fanvue habilitar. Aceita de US$ 3 a US$ 10.000.
                        </p>
                      </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
                        <Label>Preço Lustify (USD, opcional)</Label>
                        <Input
                          className="mt-1"
                          inputMode="decimal"
                          value={form.lustify_price ?? ""}
                          onChange={(event) =>
                            setForm({ ...form, lustify_price: event.target.value })
                          }
                          placeholder="9,99"
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          US$ 1 a US$ 700. Exige gateway Lustify ativo.
                        </p>
                      </div>
                      <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
                        <Label>Preço Lustify (EUR, opcional)</Label>
                        <Input
                          className="mt-1"
                          inputMode="decimal"
                          value={form.lustify_price_eur ?? ""}
                          onChange={(event) =>
                            setForm({ ...form, lustify_price_eur: event.target.value })
                          }
                          placeholder="9,99"
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          € 1 a € 700. Só fica disponível quando EUR está ativado no gateway
                          Lustify.
                        </p>
                      </div>
                    </div>
                    <div>
                      <Label>Grupo/canal VIP liberado</Label>
                      <select
                        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
                        value={form.chat_id}
                        onChange={(e) => setForm({ ...form, chat_id: e.target.value })}
                      >
                        <option value="">Selecione…</option>
                        {availableChats.map((c: any) => (
                          <option key={c.chat_id} value={c.chat_id}>
                            {c.title} {c.is_admin ? "" : "(bot não é admin)"}
                          </option>
                        ))}
                      </select>
                      {availableChats.length === 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Adicione o bot como admin no grupo/canal e cadastre em "Bot & Grupos".
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border p-3">
                      <p className="text-sm font-medium">
                        Este produto pertence ao bot @
                        {data?.bots.find((bot: any) => bot.id === selectedBotId)?.username ?? "—"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Para vender em outro bot, crie uma cópia independente dos produtos.
                      </p>
                    </div>
                    <div className="flex items-center justify-between">
                      <Label>Ativo no bot</Label>
                      <Switch
                        checked={form.active}
                        onCheckedChange={(v) => setForm({ ...form, active: v })}
                      />
                    </div>
                    <div>
                      <Label>Ordem</Label>
                      <Input
                        inputMode="numeric"
                        value={form.position}
                        onChange={(e) => setForm({ ...form, position: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="sticky bottom-0 shrink-0 border-t bg-background/95 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur">
                    <Button className="w-full" onClick={save}>
                      Salvar
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <UpsellManager botId={selectedBotId} />
      )}
    </div>
  );
}

const emptyUpsell = {
  bot_id: "",
  name: "",
  name_en: "",
  name_es: "",
  description: "",
  description_en: "",
  description_es: "",
  content: "",
  content_en: "",
  content_es: "",
  price: "",
  fanvue_price: "",
  lustify_price: "",
  lustify_price_eur: "",
  active: true,
};

function UpsellManager({ botId }: { botId: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["bot-upsells", botId],
    queryFn: async () => {
      const [upsells, bots] = await Promise.all([
        sb.from("bot_upsells").select("*").order("created_at", { ascending: false }),
        sb.from("bots").select("id, username, name").order("created_at"),
      ]);
      if (upsells.error) throw upsells.error;
      if (bots.error) throw bots.error;
      return { upsells: upsells.data ?? [], bots: bots.data ?? [] };
    },
  });
  const [form, setForm] = useState<any>(null);
  const visibleUpsells = (data?.upsells ?? []).filter((upsell: any) => upsell.bot_id === botId);

  function toCents(value: unknown, required = false): number | null {
    const text = String(value ?? "").trim();
    if (!text) {
      if (required) throw new Error("Informe pelo menos um preço para o upsell.");
      return null;
    }
    const amount = Number(text.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0)
      throw new Error("Os preços precisam ser valores maiores que zero.");
    return Math.round(amount * 100);
  }

  async function save() {
    try {
      if (!form.bot_id || !form.name.trim()) {
        toast.error("Selecione o bot e informe o nome do upsell.");
        return;
      }
      const price = toCents(form.price);
      const fanvuePrice = toCents(form.fanvue_price);
      const lustifyPrice = toCents(form.lustify_price);
      const lustifyEuroPrice = toCents(form.lustify_price_eur);
      if (
        price === null &&
        fanvuePrice === null &&
        lustifyPrice === null &&
        lustifyEuroPrice === null
      )
        throw new Error("Informe pelo menos um preço para o upsell.");
      if (fanvuePrice !== null && (fanvuePrice < 300 || fanvuePrice > 1_000_000))
        throw new Error("O preço Fanvue deve ficar entre US$ 3,00 e US$ 10.000,00.");
      if (lustifyPrice !== null && (lustifyPrice < 100 || lustifyPrice > 70_000))
        throw new Error("O preço Lustify deve ficar entre US$ 1,00 e US$ 700,00.");
      if (lustifyEuroPrice !== null && (lustifyEuroPrice < 100 || lustifyEuroPrice > 70_000))
        throw new Error("O preço Lustify em euros deve ficar entre € 1,00 e € 700,00.");
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Entre na sua conta para salvar o upsell.");
      const row = {
        owner_id: userData.user.id,
        bot_id: form.bot_id,
        name: form.name.trim(),
        name_en: form.name_en.trim() || null,
        name_es: form.name_es.trim() || null,
        description: form.description.trim() || null,
        description_en: form.description_en.trim() || null,
        description_es: form.description_es.trim() || null,
        content: form.content.trim() || null,
        content_en: form.content_en.trim() || null,
        content_es: form.content_es.trim() || null,
        price_cents: price,
        fanvue_price_cents: fanvuePrice,
        lustify_price_cents: lustifyPrice,
        lustify_price_eur_cents: lustifyEuroPrice,
        active: form.active,
        updated_at: new Date().toISOString(),
      };
      const { error } = form.id
        ? await sb.from("bot_upsells").update(row).eq("id", form.id)
        : await sb.from("bot_upsells").insert(row);
      if (error) throw error;
      toast.success("Upsell salvo");
      setForm(null);
      await qc.invalidateQueries({ queryKey: ["bot-upsells"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o upsell.");
    }
  }

  async function editUpsell(upsell: any) {
    setForm({
      ...upsell,
      price: upsell.price_cents ? (upsell.price_cents / 100).toFixed(2) : "",
      fanvue_price: upsell.fanvue_price_cents ? (upsell.fanvue_price_cents / 100).toFixed(2) : "",
      lustify_price: upsell.lustify_price_cents
        ? (upsell.lustify_price_cents / 100).toFixed(2)
        : "",
      lustify_price_eur: upsell.lustify_price_eur_cents
        ? (upsell.lustify_price_eur_cents / 100).toFixed(2)
        : "",
    });
  }

  async function removeUpsell(id: string) {
    if (!confirm("Excluir este upsell?")) return;
    const { error } = await sb.from("bot_upsells").delete().eq("id", id);
    if (error) {
      toast.error(`Não foi possível excluir o upsell: ${error.message}`);
      return;
    }
    toast.success("Upsell excluído");
    await qc.invalidateQueries({ queryKey: ["bot-upsells"] });
  }

  return (
    <div>
      <section className="mb-5 flex flex-col gap-3 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">Oferta adicional no checkout</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O cliente pode aceitar ou recusar antes de pagar. O upsell ativo é mostrado apenas no
            bot escolhido.
          </p>
        </div>
        <Button onClick={() => setForm({ ...emptyUpsell, bot_id: botId })} disabled={!botId}>
          <Plus className="size-4" /> Novo upsell
        </Button>
      </section>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleUpsells.map((upsell: any) => (
          <article key={upsell.id} className="rounded-2xl border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{upsell.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Bot @{data?.bots.find((bot: any) => bot.id === upsell.bot_id)?.username ?? "—"}
                </p>
              </div>
              <Switch
                checked={upsell.active}
                onCheckedChange={async (active) => {
                  const { error } = await sb
                    .from("bot_upsells")
                    .update({ active, updated_at: new Date().toISOString() })
                    .eq("id", upsell.id);
                  if (error) toast.error(`Não foi possível atualizar o upsell: ${error.message}`);
                  else await qc.invalidateQueries({ queryKey: ["bot-upsells"] });
                }}
              />
            </div>
            <div className="mt-4 space-y-1 text-sm">
              {upsell.price_cents && <p>{brl(upsell.price_cents)} · Pix</p>}
              {upsell.fanvue_price_cents && (
                <p>US$ {(upsell.fanvue_price_cents / 100).toFixed(2)} · Fanvue</p>
              )}
              {upsell.lustify_price_cents && (
                <p>US$ {(upsell.lustify_price_cents / 100).toFixed(2)} · Lustify</p>
              )}
              {upsell.lustify_price_eur_cents && (
                <p>€ {(upsell.lustify_price_eur_cents / 100).toFixed(2)} · Lustify</p>
              )}
            </div>
            {upsell.description && (
              <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">
                {upsell.description}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <Button className="flex-1" variant="outline" onClick={() => void editUpsell(upsell)}>
                <Pencil className="size-4" /> Editar
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void removeUpsell(upsell.id)}
                aria-label="Excluir upsell"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </article>
        ))}
        {!visibleUpsells.length && (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">
            Nenhum upsell cadastrado. Crie uma oferta e associe ao bot em que ela será exibida.
          </div>
        )}
      </div>
      <Dialog open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar upsell" : "Novo upsell"}</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <div>
                <Label>Bot em que o upsell será exibido</Label>
                <select
                  className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={form.bot_id}
                  onChange={(event) => setForm({ ...form, bot_id: event.target.value })}
                >
                  <option value="">Selecione um bot</option>
                  {(data?.bots ?? []).map((bot: any) => (
                    <option key={bot.id} value={bot.id}>
                      @{bot.username}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Cada bot pode ter um único upsell ativo por vez.
                </p>
              </div>
              <div>
                <Label>Nome do upsell</Label>
                <Input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </div>
              <details className="rounded-xl border p-3">
                <summary className="cursor-pointer text-sm font-medium">Traduções</summary>
                <div className="mt-3 grid gap-3">
                  {(["en", "es"] as const).map((locale) => (
                    <div key={locale} className="space-y-2">
                      <p className="text-xs font-semibold">
                        {locale === "en" ? "English" : "Español"}
                      </p>
                      <Input
                        placeholder="Nome"
                        value={form[`name_${locale}`] ?? ""}
                        onChange={(event) =>
                          setForm({ ...form, [`name_${locale}`]: event.target.value })
                        }
                      />
                      <Textarea
                        placeholder="Descrição da oferta"
                        value={form[`description_${locale}`] ?? ""}
                        onChange={(event) =>
                          setForm({ ...form, [`description_${locale}`]: event.target.value })
                        }
                      />
                      <Textarea
                        placeholder="Conteúdo entregue após a compra"
                        value={form[`content_${locale}`] ?? ""}
                        onChange={(event) =>
                          setForm({ ...form, [`content_${locale}`]: event.target.value })
                        }
                      />
                    </div>
                  ))}
                </div>
              </details>
              <div>
                <Label>Descrição mostrada na oferta</Label>
                <Textarea
                  value={form.description}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                />
              </div>
              <div>
                <Label>Conteúdo/link entregue após o pagamento (opcional)</Label>
                <Textarea
                  value={form.content}
                  onChange={(event) => setForm({ ...form, content: event.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Preço em reais (Pix)</Label>
                  <Input
                    inputMode="decimal"
                    value={form.price}
                    onChange={(event) => setForm({ ...form, price: event.target.value })}
                  />
                </div>
                <div>
                  <Label>Preço USD (Fanvue, opcional)</Label>
                  <Input
                    inputMode="decimal"
                    value={form.fanvue_price}
                    onChange={(event) => setForm({ ...form, fanvue_price: event.target.value })}
                  />
                </div>
                <div>
                  <Label>Preço USD (Lustify, opcional)</Label>
                  <Input
                    inputMode="decimal"
                    value={form.lustify_price}
                    onChange={(event) => setForm({ ...form, lustify_price: event.target.value })}
                  />
                </div>
                <div>
                  <Label>Preço EUR (Lustify, opcional)</Label>
                  <Input
                    inputMode="decimal"
                    value={form.lustify_price_eur}
                    onChange={(event) =>
                      setForm({ ...form, lustify_price_eur: event.target.value })
                    }
                  />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <Label>Upsell ativo</Label>
                <Switch
                  checked={form.active}
                  onCheckedChange={(active) => setForm({ ...form, active })}
                />
              </div>
              <Button className="w-full" onClick={save}>
                Salvar upsell
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
