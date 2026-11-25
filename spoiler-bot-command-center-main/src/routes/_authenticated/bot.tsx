import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Bot as BotIcon,
  Copy,
  Download,
  Eye,
  Link2,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LinkBioManager } from "@/components/link-bio-manager";
import { RecoveryFunnelsPanel } from "./funis";
import { PlanosPanel } from "./planos";
import {
  OFFER_TEMPLATES,
  PLAN_BUTTON_STYLES,
  botCopy,
  formatBotCurrency,
  localizedBotMessage,
  localizedPlanField,
  type BotLocale,
} from "@/lib/bot-offer";
import {
  activateBot,
  addBot,
  botStatus,
  deactivateBot,
  refreshChat,
  saveMediaSettings,
  sendTestStart,
  syncSpoilerMedia,
  translateBotPreview,
} from "@/lib/panel.functions";
import { Switch } from "@/components/ui/switch";
import { canAddBot } from "@/lib/limits";
import { fmtDate } from "@/components/admin/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/bot")({
  head: () => ({
    meta: [
      { title: "Bots & Grupos — TigerBot" },
      {
        name: "description",
        content: "Cadastre seus bots pelo token, edite mensagens e grupos VIP.",
      },
      { property: "og:title", content: "Bots & Grupos — TigerBot" },
      {
        property: "og:description",
        content: "Cadastre seus bots pelo token, edite mensagens e grupos VIP.",
      },
    ],
  }),
  component: BotPage,
});

const sb = supabase as any;

function Avatar({ bot, size = 40 }: { bot: any; size?: number }) {
  return bot.photo_data ? (
    <img
      src={bot.photo_data}
      alt={bot.name}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
      style={{ width: size, height: size }}
    >
      <BotIcon className="size-5" />
    </div>
  );
}

function BotButtonStyleSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <Label>{label}</Label>
      <select
        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {PLAN_BUTTON_STYLES.map((style) => (
          <option key={style.value} value={style.value}>
            {style.label}
          </option>
        ))}
      </select>
      <span
        className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-xs ${PLAN_BUTTON_STYLES.find((style) => style.value === value)?.className ?? PLAN_BUTTON_STYLES[1].className}`}
      >
        Prévia: {PLAN_BUTTON_STYLES.find((style) => style.value === value)?.label ?? "Azul"}
      </span>
    </div>
  );
}

type PreviewBot = {
  id: string;
  name?: string | null;
  username?: string | null;
  photo_data?: string | null;
};
type PreviewPlan = Record<string, unknown> & {
  id: string;
  name: string;
  name_en?: string | null;
  name_es?: string | null;
  price_cents: number;
  duration_days?: number | null;
  button_style?: string | null;
};
type PreviewSettings = Record<string, string> & {
  offer_template: string;
  featured_plan_id: string;
  offer_button_style: string;
  access_button_text: string;
  featured_button_style: string;
  featured_button_text: string;
};
type ExportFunnelStep = {
  id: string;
  funnel_id: string;
  position: number;
  delay_minutes: number;
  message_text: string;
  media_type: string | null;
  media_url: string | null;
};
type ExportFunnelMedia = {
  funnel_step_id: string;
  position: number;
  media_type: string;
  media_url: string;
};
type ExportMedia = { position?: number; media_type: string; media_url: string };

function TelegramFlowPreview({
  bot,
  settings,
  plans,
}: {
  bot: PreviewBot;
  settings: PreviewSettings;
  plans: PreviewPlan[];
}) {
  const [locale, setLocale] = useState<BotLocale>("pt");
  const [stage, setStage] = useState<"welcome" | "plans" | "payment">("welcome");
  const translatePreviewFn = useServerFn(translateBotPreview);
  const previewTexts = [
    settings.welcome_text,
    settings.start_help_text,
    settings.cta_text,
    settings.after_payment_text,
    ...plans.map((plan) => plan.name),
    settings.access_button_text,
    settings.featured_button_text,
  ];
  const translationQuery = useQuery({
    queryKey: ["bot-preview-translations", bot.id, locale, previewTexts],
    enabled: locale !== "pt" && previewTexts.some((text) => Boolean(text?.trim())),
    queryFn: () =>
      translatePreviewFn({
        data: {
          botId: bot.id,
          locale: locale as "en" | "es",
          texts: previewTexts,
        },
      }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const translationsEnabled = translationQuery.data?.enabled === true;
  const translatedAt = (index: number) =>
    translationsEnabled ? translationQuery.data?.translations[index] : undefined;
  const messageText = (
    field: "welcome_text" | "start_help_text" | "cta_text" | "after_payment_text",
    index: number,
  ) => {
    const saved = locale === "pt" ? settings[field] : settings[`${field}_${locale}`];
    return (
      saved?.trim() || translatedAt(index)?.trim() || localizedBotMessage(settings, field, locale)
    );
  };
  const welcomeText = messageText("welcome_text", 0);
  const helpText = messageText("start_help_text", 1);
  const ctaText = messageText("cta_text", 2);
  const paymentText = messageText("after_payment_text", 3);
  const planName = (plan: PreviewPlan) => {
    const index = plans.findIndex((item) => item.id === plan.id);
    const saved = locale === "pt" ? plan.name : plan[`name_${locale}`];
    return (
      (typeof saved === "string" && saved.trim()) ||
      translatedAt(index + 4)?.trim() ||
      localizedPlanField(plan, "name", locale)
    );
  };
  const accessButtonText =
    (locale === "pt"
      ? settings.access_button_text
      : settings[`access_button_text_${locale}`]
    )?.trim() ||
    translatedAt(plans.length + 4)?.trim() ||
    (locale === "pt" ? settings.access_button_text : botCopy(locale, "choosePlan"));
  const featuredButtonText =
    (locale === "pt"
      ? settings.featured_button_text
      : settings[`featured_button_text_${locale}`]
    )?.trim() || translatedAt(plans.length + 5)?.trim();
  const message =
    stage === "payment"
      ? paymentText
      : stage === "plans"
        ? plans.length
          ? botCopy(locale, "choosePlan")
          : botCopy(locale, "noPlans")
        : [welcomeText, helpText, ctaText, ...(plans.length ? [] : [botCopy(locale, "noPlans")])]
            .filter(Boolean)
            .join("\n\n");
  const template = settings.offer_template;
  const buttonStyle = (value?: string) =>
    PLAN_BUTTON_STYLES.find((style) => style.value === value)?.className ??
    PLAN_BUTTON_STYLES[1].className;
  const planButton = (plan: PreviewPlan) => (
    <div
      key={plan.id}
      className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle(plan.button_style ?? "primary")}`}
    >
      {planName(plan)} · {formatBotCurrency(Number(plan.price_cents ?? 0), "BRL")}
    </div>
  );
  const featuredPlan: PreviewPlan | undefined =
    plans.find((plan) => plan.id === settings.featured_plan_id) ?? plans[0];
  const missingCustomTranslations =
    locale !== "pt" &&
    (
      [
        "welcome_text",
        "start_help_text",
        "cta_text",
        "after_payment_text",
        "access_button_text",
        "featured_button_text",
      ] as const
    ).some((field) => Boolean(settings[field]?.trim()) && !settings[`${field}_${locale}`]?.trim());
  const missingPlanTranslations =
    locale !== "pt" &&
    plans.some((plan) => {
      const translatedName = plan[`name_${locale}`];
      return (
        Boolean(plan.name.trim()) && !(typeof translatedName === "string" && translatedName.trim())
      );
    });

  return (
    <section className="rounded-2xl border bg-card p-4" aria-label="Prévia do Telegram">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <Eye className="size-4 text-primary" />
          Prévia ao vivo do Telegram
        </div>
        <select
          aria-label="Idioma da prévia"
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={locale}
          onChange={(event) => setLocale(event.target.value as BotLocale)}
        >
          <option value="pt">Português</option>
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </div>
      <div className="mb-3 flex gap-1 rounded-lg bg-muted/50 p-1">
        {(
          [
            ["welcome", "Início"],
            ["plans", "Planos"],
            ["payment", "Pagamento"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={stage === value}
            onClick={() => setStage(value)}
            className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium ${
              stage === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rounded-[1.4rem] border border-sky-900/50 bg-[#17212b] p-3 text-white shadow-inner">
        <div className="mb-3 flex items-center gap-2 border-b border-white/10 pb-2">
          {bot.photo_data ? (
            <img src={bot.photo_data} alt="" className="size-8 rounded-full object-cover" />
          ) : (
            <span className="flex size-8 items-center justify-center rounded-full bg-primary/30">
              <BotIcon className="size-4" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{bot.name || "Bot"}</p>
            <p className="truncate text-[10px] text-slate-400">@{bot.username || "bot"}</p>
          </div>
          <span className="ml-auto text-[10px] text-slate-400">agora</span>
        </div>
        <div className="space-y-2 rounded-xl rounded-tl-sm bg-[#263442] p-3 text-sm leading-relaxed">
          <p className="whitespace-pre-wrap break-words">{message}</p>
          {stage === "welcome" && template === "featured" && featuredPlan && (
            <p className="border-t border-white/10 pt-2 text-xs">
              ✨ {locale === "en" ? "Featured" : locale === "es" ? "Destacado" : "Em destaque"}
              <br />
              {planName(featuredPlan)} ·{" "}
              {featuredPlan.duration_days
                ? `${featuredPlan.duration_days} ${locale === "en" ? "days" : locale === "es" ? "días" : "dias"}`
                : botCopy(locale, "lifetime")}
            </p>
          )}
          {stage === "welcome" && (
            <>
              {!plans.length && (
                <div
                  className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("danger")}`}
                >
                  {botCopy(locale, "takeOffer")}
                </div>
              )}
              {plans.length > 0 && template === "button_reveal" && (
                <div className="grid gap-1.5">
                  <div
                    className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle(settings.offer_button_style)}`}
                  >
                    {accessButtonText}
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("danger")}`}
                  >
                    {botCopy(locale, "freePreview")}
                  </div>
                </div>
              )}
              {plans.length > 0 && template === "compact" && (
                <div
                  className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("danger")}`}
                >
                  {botCopy(locale, "takeOffer")}
                </div>
              )}
              {plans.length > 0 && template === "featured" && featuredPlan && (
                <div className="grid gap-1.5">
                  <div
                    className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle(settings.featured_button_style)}`}
                  >
                    {featuredButtonText ||
                      (locale === "en"
                        ? `Buy ${planName(featuredPlan)}`
                        : `Comprar ${planName(featuredPlan)}`)}
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle(settings.offer_button_style)}`}
                  >
                    {accessButtonText}
                  </div>
                </div>
              )}
              {plans.length > 0 && (template === "classic" || template === "catalog_grid") && (
                <div className={`grid gap-1.5 ${template === "catalog_grid" ? "grid-cols-2" : ""}`}>
                  {plans.map(planButton)}
                </div>
              )}
            </>
          )}
          {stage === "plans" &&
            (plans.length ? (
              <div className="grid gap-1.5">{plans.map(planButton)}</div>
            ) : (
              <p className="text-xs text-slate-300">{botCopy(locale, "noPlans")}</p>
            ))}
          {stage === "payment" && (
            <div
              className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("success")}`}
            >
              {accessButtonText || botCopy(locale, "accessLink")}
            </div>
          )}
          <p className="text-right text-[9px] text-slate-400">prévia local · 12:00</p>
        </div>
      </div>
      {(missingCustomTranslations || missingPlanTranslations) && (
        <p className="mt-2 rounded-lg border border-warning/30 bg-warning/5 p-2 text-xs text-muted-foreground">
          {translationQuery.isPending
            ? "Gerando traduções automáticas para a prévia…"
            : translationsEnabled
              ? "Os textos sem tradução salva estão sendo traduzidos automaticamente."
              : translationQuery.isError
                ? "Não foi possível gerar a tradução automática. Verifique a configuração do DeepL; a prévia usa o texto original ou o padrão do idioma."
                : "Configure DEEPL_AUTH_KEY no servidor para traduzir automaticamente os textos personalizados e nomes dos planos."}
        </p>
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">
        A prévia acompanha as alterações não salvas e mostra traduções automáticas quando
        habilitadas.
      </p>
    </section>
  );
}

function BotPage() {
  const qc = useQueryClient();
  const addFn = useServerFn(addBot);
  const { data: bots = [] } = useQuery({
    queryKey: ["bots"],
    queryFn: async () => (await sb.from("bots").select("*").order("created_at")).data ?? [],
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneToken, setCloneToken] = useState("");
  useEffect(() => {
    if (!bots.length) setSelected(null);
    else if (!selected || !bots.some((b: any) => b.id === selected)) setSelected(bots[0].id);
  }, [bots, selected]);
  const bot = bots.find((b: any) => b.id === selected);

  async function add() {
    setBusy(true);
    try {
      const r = await addFn({ data: { token: token.trim(), origin: window.location.origin } });
      toast.success(`@${r.username} conectado e ligado!`);
      setToken("");
      await qc.invalidateQueries({ queryKey: ["bots"] });
      setSelected(r.id);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clone() {
    if (!bot) return;
    setBusy(true);
    try {
      const result = await addFn({
        data: {
          token: cloneToken.trim(),
          origin: window.location.origin,
          cloneFromBotId: bot.id,
        },
      });
      toast.success(`@${result.username} conectado com as configurações e produtos clonados.`);
      setCloneToken("");
      setCloneOpen(false);
      await qc.invalidateQueries({ queryKey: ["bots"] });
      setSelected(result.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível clonar o bot.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 py-4">
      <div className="rounded-[28px] border border-border bg-card p-5 shadow-xl shadow-primary/5 sm:p-7">
        <div className="mb-8 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-16 items-center justify-center rounded-2xl border border-primary/15 bg-primary/10 text-2xl text-primary">
              $
            </div>
            <div>
              <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                <span className="inline-flex size-2 rounded-full bg-success" />
                faturamento
              </div>
              <div className="text-4xl font-black tracking-[-0.06em] text-foreground">R$ 0,00</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button className="inline-flex items-center justify-center rounded-xl border border-primary/25 bg-primary/10 px-5 py-3 text-sm font-semibold text-primary transition hover:border-primary/45 hover:bg-primary/15">
              <Plus className="mr-2 size-4" /> Criar automaticamente
            </button>
            <button className="inline-flex items-center justify-center rounded-xl border border-border bg-background px-5 py-3 text-sm font-semibold text-foreground transition hover:border-primary/30 hover:bg-primary/5">
              Conectar Bot (2/50)
            </button>
          </div>
        </div>

        <div className="mb-8">
          <h1 className="text-4xl font-black tracking-[-0.06em] text-foreground sm:text-5xl">
            Meus bots
          </h1>
          <p className="mt-2 text-base text-muted-foreground">
            Gerencie seus bots do Telegram em um só lugar.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-background p-5">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <BotIcon className="size-4" />
              </span>
              Total bots
            </div>
            <div className="text-5xl font-black tracking-[-0.08em] text-foreground">
              {bots.length}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-background p-5">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <span className="flex size-8 items-center justify-center rounded-lg bg-success/10 text-success">
                <Power className="size-4" />
              </span>
              Bots ativos
            </div>
            <div className="text-5xl font-black tracking-[-0.08em] text-foreground">
              {bots.filter((b: any) => b.active && b.webhook_url).length}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-background p-5">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <span className="flex size-8 items-center justify-center rounded-lg bg-warning/15 text-warning">
                <PowerOff className="size-4" />
              </span>
              Bots inativos
            </div>
            <div className="text-5xl font-black tracking-[-0.08em] text-foreground">
              {Math.max(0, bots.length - bots.filter((b: any) => b.active && b.webhook_url).length)}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[repeat(2,minmax(0,1fr))]">
        {bots.map((b: any, index: number) => (
          <button
            key={b.id}
            onClick={() => setSelected(b.id)}
            className={`group rounded-[22px] border bg-card p-4 text-left transition-all duration-200 hover:-translate-y-1 hover:border-primary/35 hover:shadow-lg hover:shadow-primary/5 ${
              b.id === selected
                ? "border-primary/45 shadow-[0_0_0_1px_var(--primary)]"
                : "border-border"
            }`}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
                  <Avatar bot={b} size={46} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-foreground">
                    {b.name || "Bot"}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">@{b.username || "bot"}</p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-success/20 bg-success/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-success">
                <span className="size-1.5 rounded-full bg-success" />
                Online
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Leads
                </div>
                <div className="mt-1 text-2xl font-bold text-foreground">{7 + index}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Vendas
                </div>
                <div className="mt-1 text-2xl font-bold text-foreground">{index === 0 ? 0 : 0}</div>
              </div>
            </div>
          </button>
        ))}

        {canAddBot(bots.length) ? (
          <div className="flex min-h-[300px] items-center justify-center rounded-[22px] border border-dashed border-border bg-card/60 p-4">
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex size-16 items-center justify-center rounded-2xl border border-primary/15 bg-primary/8 text-4xl text-primary">
                +
              </div>
              <div>
                <p className="text-xl font-semibold text-foreground">Conectar novo bot</p>
              </div>
              <div className="w-full max-w-xs">
                <Input
                  type="password"
                  placeholder="Token do bot"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="rounded-xl border-input bg-background text-foreground"
                />
                <Button
                  className="mt-3 w-full rounded-xl"
                  disabled={busy || !token.trim()}
                  onClick={add}
                >
                  <Plus className="mr-2 size-4" /> {busy ? "Validando…" : "Adicionar bot"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[300px] items-center justify-center rounded-[22px] border border-dashed border-border bg-card/60 p-4 text-center text-muted-foreground">
            Limite de bots atingido.
          </div>
        )}
      </div>

      {bot && (
        <>
          <BotWorkspace key={bot.id} bot={bot} />
          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold">Usar esta configuração em outro bot</h2>
              <p className="text-sm text-muted-foreground">
                Copia mensagens, produtos, mídias e ofertas. Os dados e as vendas continuam
                separados.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setCloneOpen(true)}
              disabled={!canAddBot(bots.length)}
            >
              <Copy className="size-4" /> Clonar bot
            </Button>
          </section>
          <Dialog
            open={cloneOpen}
            onOpenChange={(open) => {
              if (!busy) setCloneOpen(open);
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Clonar @{bot.username}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Cole o token de um bot novo criado pelo @BotFather. Ele receberá uma cópia
                  independente dos produtos e das configurações deste bot.
                </p>
                <Label htmlFor="clone-bot-token">Token do novo bot</Label>
                <Input
                  id="clone-bot-token"
                  type="password"
                  autoComplete="new-password"
                  value={cloneToken}
                  onChange={(event) => setCloneToken(event.target.value)}
                  placeholder="123456789:ABC..."
                />
                <Button className="w-full" disabled={busy || !cloneToken.trim()} onClick={clone}>
                  {busy ? "Validando e clonando..." : "Validar token e clonar"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}

function BotWorkspace({ bot }: { bot: any }) {
  const [tab, setTab] = useState<"settings" | "link-bio">("settings");
  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={`Configuração de @${bot.username}`}
        className="inline-flex rounded-xl border bg-card p-1"
      >
        <button
          id="bot-settings-tab"
          type="button"
          role="tab"
          aria-selected={tab === "settings"}
          aria-controls="bot-settings-panel"
          tabIndex={tab === "settings" ? 0 : -1}
          onClick={() => setTab("settings")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "settings"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground"
          }`}
        >
          <BotIcon className="size-4" />
          Configuração do bot
        </button>
        <button
          id="bot-link-bio-tab"
          type="button"
          role="tab"
          aria-selected={tab === "link-bio"}
          aria-controls="bot-link-bio-panel"
          tabIndex={tab === "link-bio" ? 0 : -1}
          onClick={() => setTab("link-bio")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "link-bio"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground"
          }`}
        >
          <Link2 className="size-4" />
          Link Bio
        </button>
      </div>
      <div
        id="bot-settings-panel"
        role="tabpanel"
        aria-labelledby="bot-settings-tab"
        hidden={tab !== "settings"}
      >
        <BotEditor bot={bot} />
      </div>
      <div
        id="bot-link-bio-panel"
        role="tabpanel"
        aria-labelledby="bot-link-bio-tab"
        hidden={tab !== "link-bio"}
      >
        <LinkBioManager bot={bot} />
      </div>
    </div>
  );
}

function BotEditor({ bot }: { bot: any }) {
  const qc = useQueryClient();
  const statusFn = useServerFn(botStatus);
  const activateFn = useServerFn(activateBot);
  const deactivateFn = useServerFn(deactivateBot);
  const refreshFn = useServerFn(refreshChat);
  const testFn = useServerFn(sendTestStart);
  const status = useQuery({
    queryKey: ["bot-status", bot.id],
    queryFn: () => statusFn({ data: { botId: bot.id } }),
    retry: false,
  });
  const { data: chats = [] } = useQuery({
    queryKey: ["bot-chats", bot.id],
    queryFn: async () =>
      (
        await sb
          .from("telegram_chats")
          .select("*")
          .eq("bot_id", bot.id)
          .order("updated_at", { ascending: false })
      ).data ?? [],
  });
  const { data: botPlans = [] } = useQuery({
    queryKey: ["bot-customization-plans", bot.id, chats.map((chat: any) => chat.chat_id)],
    enabled: chats.length > 0,
    queryFn: async () => {
      const { data, error } = await sb
        .from("plans")
        .select(
          "id, name, name_en, name_es, description, description_en, description_es, price_cents, fanvue_price_cents, lustify_price_cents, lustify_price_eur_cents, duration_days, button_style, chat_id, all_bots, bot_ids",
        )
        .eq("owner_id", bot.owner_id)
        .eq("active", true)
        .in(
          "chat_id",
          chats.map((chat: any) => chat.chat_id),
        )
        .order("position")
        .order("price_cents");
      if (error) throw error;
      return (data ?? []).filter((plan: any) => (plan.bot_ids ?? []).includes(bot.id));
    },
  });
  const [s, setS] = useState({
    welcome_text: bot.welcome_text,
    welcome_text_en: bot.welcome_text_en ?? "",
    welcome_text_es: bot.welcome_text_es ?? "",
    start_help_text: bot.start_help_text ?? "",
    start_help_text_en: bot.start_help_text_en ?? "",
    start_help_text_es: bot.start_help_text_es ?? "",
    cta_text: bot.cta_text,
    cta_text_en: bot.cta_text_en ?? "",
    cta_text_es: bot.cta_text_es ?? "",
    after_payment_text: bot.after_payment_text,
    after_payment_text_en: bot.after_payment_text_en ?? "",
    after_payment_text_es: bot.after_payment_text_es ?? "",
    access_button_text: bot.access_button_text ?? "🔓 Liberar acesso",
    access_button_text_en: bot.access_button_text_en ?? "",
    access_button_text_es: bot.access_button_text_es ?? "",
    offer_button_style: bot.offer_button_style ?? "primary",
    offer_template: bot.offer_template ?? "button_reveal",
    featured_plan_id: bot.featured_plan_id ?? "",
    featured_button_text: bot.featured_button_text ?? "Comprar em destaque",
    featured_button_text_en: bot.featured_button_text_en ?? "",
    featured_button_text_es: bot.featured_button_text_es ?? "",
    featured_button_style: bot.featured_button_style ?? "success",
  });
  const [notify, setNotify] = useState(bot.notify_chat_id ? String(bot.notify_chat_id) : "");
  const [exporting, setExporting] = useState(false);
  async function saveNotify() {
    const v = notify.trim();
    if (v && !/^-?\d+$/.test(v)) {
      toast.error("O ID do chat é só número (ex: 123456789)");
      return;
    }
    const { error } = await sb
      .from("bots")
      .update({ notify_chat_id: v ? Number(v) : null })
      .eq("id", bot.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(v ? "Notificações ativadas" : "Notificações desligadas");
    await qc.invalidateQueries({ queryKey: ["bots"] });
  }
  const [chatId, setChatId] = useState("");
  const [testId, setTestId] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<any>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function saveTexts() {
    const { error } = await sb
      .from("bots")
      .update({
        ...s,
        featured_plan_id: s.featured_plan_id || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", bot.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Mensagens salvas");
    await qc.invalidateQueries({ queryKey: ["bots"] });
  }
  async function exportBotConfig() {
    setExporting(true);
    try {
      const [plansResult, upsellsResult, mediaResult, assignmentsResult] = await Promise.all([
        sb
          .from("plans")
          .select(
            "id, name, name_en, name_es, description, description_en, description_es, price_cents, fanvue_price_cents, lustify_price_cents, lustify_price_eur_cents, duration_days, button_style, chat_id, active, position, bot_ids, benefits, benefits_en, benefits_es, content_included, content_included_en, content_included_es, image_url",
          )
          .eq("owner_id", bot.owner_id)
          .contains("bot_ids", [bot.id])
          .order("position"),
        sb
          .from("bot_upsells")
          .select(
            "id, name, name_en, name_es, description, description_en, description_es, content, content_en, content_es, price_cents, fanvue_price_cents, lustify_price_cents, lustify_price_eur_cents, active",
          )
          .eq("bot_id", bot.id),
        sb
          .from("bot_message_media")
          .select("stage, media_type, media_url, telegram_file_id")
          .eq("bot_id", bot.id)
          .order("stage"),
        sb.from("recovery_funnel_bots").select("funnel_id").eq("bot_id", bot.id),
      ]);
      for (const result of [plansResult, upsellsResult, mediaResult, assignmentsResult]) {
        if (result.error) throw result.error;
      }

      const funnelIds = (assignmentsResult.data ?? []).map(
        (assignment: { funnel_id: string }) => assignment.funnel_id,
      );
      let recoveryFunnels: {
        name: string;
        steps: {
          position: number;
          delay_minutes: number;
          message_text: string;
          media: ExportMedia[];
        }[];
      }[] = [];
      if (funnelIds.length) {
        const [funnelsResult, stepsResult] = await Promise.all([
          sb.from("recovery_funnels").select("id, name").in("id", funnelIds).order("created_at"),
          sb
            .from("recovery_funnel_steps")
            .select("id, funnel_id, position, delay_minutes, message_text, media_type, media_url")
            .in("funnel_id", funnelIds)
            .order("position"),
        ]);
        if (funnelsResult.error) throw funnelsResult.error;
        if (stepsResult.error) throw stepsResult.error;
        const stepIds = (stepsResult.data ?? []).map(
          (step: Pick<ExportFunnelStep, "id">) => step.id,
        );
        const stepMediaResult = stepIds.length
          ? await sb
              .from("recovery_funnel_step_media")
              .select("funnel_step_id, position, media_type, media_url")
              .in("funnel_step_id", stepIds)
              .order("position")
          : { data: [], error: null };
        if (stepMediaResult.error) throw stepMediaResult.error;
        recoveryFunnels = (funnelsResult.data ?? []).map(
          (funnel: { id: string; name: string }) => ({
            name: funnel.name,
            steps: (stepsResult.data ?? [])
              .filter((step: ExportFunnelStep) => step.funnel_id === funnel.id)
              .map((step: ExportFunnelStep) => {
                const media = (stepMediaResult.data ?? [])
                  .filter(
                    (item: Pick<ExportFunnelMedia, "funnel_step_id">) =>
                      item.funnel_step_id === step.id,
                  )
                  .map((item: ExportFunnelMedia) => ({
                    position: item.position,
                    media_type: item.media_type,
                    media_url: item.media_url,
                  }));
                if (!media.length && step.media_type && step.media_url) {
                  media.push({ media_type: step.media_type, media_url: step.media_url });
                }
                return {
                  position: step.position,
                  delay_minutes: step.delay_minutes,
                  message_text: step.message_text,
                  media,
                };
              }),
          }),
        );
      }

      const exportData = {
        format: "tigerbot-flow",
        version: 1,
        exported_at: new Date().toISOString(),
        bot: {
          name: bot.name,
          username: bot.username,
          settings: s,
          media: {
            channel_id: bot.media_chat_id,
            group_photos: bot.group_photos,
            group_videos: bot.group_videos,
            messages: mediaResult.data ?? [],
          },
        },
        plans: plansResult.data ?? [],
        upsells: upsellsResult.data ?? [],
        recovery_funnels: recoveryFunnels,
      };
      const file = new Blob([JSON.stringify(exportData, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `tigerbot-${bot.username || bot.id}-config.json`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success("Configuração do bot exportada.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível exportar a configuração: ${error.message}`
          : "Não foi possível exportar a configuração do bot.",
      );
    } finally {
      setExporting(false);
    }
  }
  const on = bot.active && !!status.data?.webhookUrl;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Avatar bot={bot} size={56} />
            <div>
              <p className="font-semibold">
                {bot.name}{" "}
                <a
                  className="text-sm font-normal text-primary"
                  href={`https://t.me/${bot.username}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  @{bot.username}
                </a>
              </p>
              <p className={`text-sm ${on ? "text-success" : "text-warning"}`}>
                {status.isLoading
                  ? "Verificando…"
                  : on
                    ? "● Ligado — recebendo mensagens"
                    : "● Desligado"}
              </p>
              {status.data?.lastError && (
                <p className="text-xs text-destructive">
                  Último erro do Telegram: {status.data.lastError}
                </p>
              )}
              {status.data?.webhookUrl && (
                <p className="max-w-2xl break-all text-xs text-muted-foreground">
                  Webhook: {status.data.webhookUrl}
                </p>
              )}
              {status.error && (
                <p className="text-xs text-destructive">{(status.error as Error).message}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() =>
                run(
                  () => activateFn({ data: { botId: bot.id, origin: window.location.origin } }),
                  "Bot ligado!",
                )
              }
            >
              <Power className="size-4" /> {on ? "Religar" : "Ligar"}
            </Button>
            {on && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  run(() => deactivateFn({ data: { botId: bot.id } }), "Bot desligado")
                }
              >
                <PowerOff className="size-4" /> Desligar
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                confirm(`Remover @${bot.username} do painel?`) &&
                run(() => deactivateFn({ data: { botId: bot.id, remove: true } }), "Bot removido")
              }
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <Input
            placeholder="Seu ID do Telegram (para testar /start)"
            value={testId}
            onChange={(e) => setTestId(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={busy || !testId}
            onClick={() =>
              run(
                () => testFn({ data: { botId: bot.id, tgUserId: Number(testId) } }),
                "Enviado! Veja no Telegram",
              )
            }
          >
            <Send className="size-4" /> Testar
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Você precisa ter mandado /start pro bot antes. Descubra seu ID com o @userinfobot.
        </p>
      </div>

      <div className="rounded-xl border bg-card p-4">
        <p className="mb-3 font-semibold">Grupos e canais deste bot</p>
        <p className="mb-3 text-sm text-muted-foreground">
          Adicione @{bot.username} como <b>administrador</b> (com permissão de convidar) no
          grupo/canal VIP. Ele aparece aqui sozinho; se não aparecer, cole o ID (ex: -100123…) ou
          @usuario. Os planos ligados a estes grupos aparecem neste bot.
        </p>
        <div className="flex gap-2">
          <Input
            placeholder="-1001234567890 ou @canal"
            value={chatId}
            onChange={(e) => setChatId(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={busy || !chatId}
            onClick={() =>
              run(
                () => refreshFn({ data: { botId: bot.id, chatId: chatId.trim() } }),
                "Grupo atualizado",
              )
            }
          >
            Cadastrar
          </Button>
        </div>
        <div className="mt-4 divide-y">
          {chats.map((c: any) => (
            <div key={c.id} className="flex items-center justify-between py-2 text-sm">
              <div>
                <p className="font-medium">{c.title}</p>
                <p className="text-xs text-muted-foreground">
                  {c.type} · {c.chat_id} · {fmtDate(c.updated_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${c.is_admin ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}
                >
                  {c.is_admin ? "Bot admin" : "Sem admin"}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    run(
                      () => refreshFn({ data: { botId: bot.id, chatId: String(c.chat_id) } }),
                      "Atualizado",
                    )
                  }
                >
                  <RefreshCw className="size-4" />
                </Button>
              </div>
            </div>
          ))}
          {chats.length === 0 && (
            <p className="py-2 text-sm text-muted-foreground">Nenhum grupo ainda.</p>
          )}
        </div>
      </div>

      <MediaChannel bot={bot} chats={chats} />

      <nav
        aria-label="Etapas da configuração do fluxo"
        className="flex flex-wrap gap-2 rounded-xl border bg-card p-3"
      >
        {[
          ["flow-welcome", "1. Boas-vindas"],
          ["flow-plans", "2. Oferta e planos"],
          ["flow-payment", "3. Pagamento"],
          ["flow-recovery", "4. Recuperação"],
          ["flow-automations", "5. Integrações"],
        ].map(([target, label]) => (
          <a
            key={target}
            href={`#${target}`}
            className="rounded-lg border px-3 py-2 text-sm font-medium transition hover:border-primary/40 hover:bg-primary/5"
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.85fr)]">
        <div id="flow-messages" className="space-y-3 rounded-xl border bg-card p-4">
          <p className="font-semibold">Mensagens de @{bot.username}</p>
          <p className="text-sm text-muted-foreground">
            A cada /start, o bot pergunta o idioma. No modelo Aproveitar, os preços só aparecem
            depois que a pessoa escolhe a moeda; uma oferta adicional pode ser aceita ou recusada
            antes do pagamento. As mídias são enviadas em paralelo para responder mais rápido.
          </p>
          <div id="flow-welcome">
            <Label>Título da chamada</Label>
            <Textarea
              value={s.welcome_text}
              onChange={(e) => setS({ ...s, welcome_text: e.target.value })}
            />
          </div>
          <div>
            <Label>Como começar (aparece em negrito no Telegram)</Label>
            <Textarea
              value={s.start_help_text}
              onChange={(e) => setS({ ...s, start_help_text: e.target.value })}
              placeholder="Explique como consultar planos, acessos e comprovantes."
            />
          </div>
          <div>
            <Label>Texto da chamada</Label>
            <Textarea
              value={s.cta_text}
              onChange={(e) => setS({ ...s, cta_text: e.target.value })}
            />
          </div>
          <details className="rounded-xl border bg-background/40 p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Traduções em inglês e espanhol
            </summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {(["en", "es"] as const).map((locale) => (
                <div key={locale} className="space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {locale === "en" ? "English" : "Español"}
                  </p>
                  <div>
                    <Label>Boas-vindas</Label>
                    <Textarea
                      value={s[`welcome_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`welcome_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label>Texto da chamada</Label>
                    <Textarea
                      value={s[`cta_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`cta_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label>Texto do botão de acesso</Label>
                    <Input
                      maxLength={64}
                      value={s[`access_button_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`access_button_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label>Texto do botão de destaque</Label>
                    <Input
                      maxLength={64}
                      value={s[`featured_button_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`featured_button_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label>Ajuda inicial</Label>
                    <Textarea
                      value={s[`start_help_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`start_help_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label>Mensagem após o pagamento</Label>
                    <Textarea
                      value={s[`after_payment_text_${locale}`]}
                      onChange={(event) =>
                        setS({ ...s, [`after_payment_text_${locale}`]: event.target.value })
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Se algum campo ficar vazio, o bot usa a mensagem padrão traduzida.
            </p>
          </details>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Texto do botão Liberar acesso</Label>
              <Input
                maxLength={64}
                value={s.access_button_text}
                onChange={(e) => setS({ ...s, access_button_text: e.target.value })}
                placeholder="🔓 Liberar acesso"
              />
            </div>
            <BotButtonStyleSelect
              label="Cor do botão Liberar acesso"
              value={s.offer_button_style}
              onChange={(value) => setS({ ...s, offer_button_style: value })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            O Telegram controla a transparência e oferece cores predefinidas; a prévia acima
            representa os tons disponíveis no painel.
          </p>
          <div id="flow-offer" className="space-y-2">
            <Label>Modelo de envio pelo Telegram</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {OFFER_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => setS({ ...s, offer_template: template.id })}
                  className={`rounded-xl border p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
                    s.offer_template === template.id
                      ? "border-primary bg-primary/10 shadow-sm"
                      : "bg-background/50 hover:border-primary/40"
                  }`}
                >
                  <span className="text-sm font-semibold">{template.label}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {template.description}
                  </span>
                </button>
              ))}
            </div>
          </div>
          {s.offer_template === "featured" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Plano em destaque antes de revelar os outros</Label>
                <select
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={s.featured_plan_id}
                  onChange={(e) => setS({ ...s, featured_plan_id: e.target.value })}
                >
                  <option value="">Destacar o primeiro plano da lista</option>
                  {botPlans.map((plan: any) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  A prévia terá um botão para comprar esse plano e outro para ver os demais planos.
                </p>
              </div>
              <div>
                <Label>Texto do botão de compra</Label>
                <Input
                  maxLength={64}
                  value={s.featured_button_text}
                  onChange={(e) => setS({ ...s, featured_button_text: e.target.value })}
                  placeholder="Comprar em destaque"
                />
              </div>
              <BotButtonStyleSelect
                label="Cor do botão em destaque"
                value={s.featured_button_style}
                onChange={(value) => setS({ ...s, featured_button_style: value })}
              />
            </div>
          )}
          <BotMessageMediaEditor bot={bot} stage="start" label="Mídia do /start" />
          <div id="flow-payment">
            <Label>Mensagem após pagamento</Label>
            <Textarea
              value={s.after_payment_text}
              onChange={(e) => setS({ ...s, after_payment_text: e.target.value })}
            />
          </div>
        </div>
        <aside className="space-y-4 xl:sticky xl:top-4">
          <TelegramFlowPreview bot={bot} settings={s} plans={botPlans} />
        </aside>
      </div>
      <section id="flow-plans" className="scroll-mt-4 rounded-2xl border bg-card p-4">
        <PlanosPanel key={bot.id} botId={bot.id} embedded />
      </section>
      <section id="flow-recovery" className="scroll-mt-4 rounded-2xl border bg-card p-4">
        <RecoveryFunnelsPanel key={bot.id} botId={bot.id} embedded />
      </section>
      <section id="flow-automations" className="grid scroll-mt-4 gap-3 md:grid-cols-2">
        {[
          {
            title: "Integração n8n",
            text: "Conecte etapas e serviços externos ao seu fluxo de vendas.",
          },
          {
            title: "Fluxo humanizado",
            text: "Configure conversas naturais e acompanhamento personalizado.",
          },
        ].map((flow) => (
          <div key={flow.title} className="rounded-xl border bg-card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">{flow.title}</h3>
              <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-warning">
                Em desenvolvimento
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{flow.text}</p>
          </div>
        ))}
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={exporting} onClick={exportBotConfig}>
          <Download className="size-4" />
          {exporting ? "Preparando exportação…" : "Exportar configuração"}
        </Button>
        <Button onClick={saveTexts}>Salvar mensagens</Button>
      </div>
      <div className="space-y-3 rounded-2xl border bg-card p-4">
        <p className="font-semibold">🔔 Notificação de venda</p>
        <p className="text-sm text-muted-foreground">
          Cole o ID do seu chat no Telegram. A cada compra aprovada, @{bot.username} te avisa lá.
          Antes, mande /start para o bot no seu privado. Para descobrir seu ID, fale com
          @userinfobot.
        </p>
        <div className="flex gap-2">
          <Input
            value={notify}
            onChange={(e) => setNotify(e.target.value)}
            placeholder="Ex: 123456789"
            inputMode="numeric"
          />
          <Button onClick={saveNotify}>Salvar</Button>
        </div>
      </div>
      <PixValidity />
    </div>
  );
}

function BotMessageMediaEditor({ bot, stage, label }: { bot: any; stage: "start"; label: string }) {
  const qc = useQueryClient();
  const {
    data: media,
    error,
    isLoading,
  } = useQuery({
    queryKey: ["bot-message-media", bot.id, stage],
    queryFn: async () => {
      const { data, error } = await sb
        .from("bot_message_media")
        .select("media_type, media_url")
        .eq("bot_id", bot.id)
        .eq("stage", stage)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [uploading, setUploading] = useState(false);

  async function upload(file?: File) {
    if (!file) return;
    const type = ["image/jpeg", "image/png"].includes(file.type)
      ? "photo"
      : file.type === "video/mp4"
        ? "video"
        : ["audio/mpeg", "audio/mp4"].includes(file.type)
          ? "audio"
          : null;
    if (!type) {
      toast.error("Use uma imagem JPG/PNG, vídeo MP4 ou áudio MP3/M4A.");
      return;
    }
    const maxSize = (type === "photo" ? 5 : 20) * 1024 * 1024;
    if (file.size > maxSize) {
      toast.error(`Esse tipo de mídia deve ter no máximo ${type === "photo" ? 5 : 20} MB.`);
      return;
    }
    const path = `${bot.owner_id}/bot-messages/${bot.id}/${stage}-${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, "_")}`;
    setUploading(true);
    try {
      const { error: uploadError } = await supabase.storage.from("bot-media").upload(path, file);
      if (uploadError) throw uploadError;
      const { error: saveError } = await sb.from("bot_message_media").upsert(
        {
          bot_id: bot.id,
          owner_id: bot.owner_id,
          stage,
          media_type: type,
          media_url: path,
          telegram_file_id: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "bot_id,stage" },
      );
      if (saveError) {
        const { error: cleanupError } = await supabase.storage.from("bot-media").remove([path]);
        throw new Error(
          cleanupError
            ? `${saveError.message}; também não foi possível limpar o arquivo enviado: ${cleanupError.message}`
            : saveError.message,
        );
      }
      if (media?.media_url) {
        const { data: mediaReference, error: referenceError } = await sb
          .from("bot_message_media")
          .select("id")
          .eq("media_url", media.media_url)
          .limit(1)
          .maybeSingle();
        if (referenceError) {
          toast.error(
            `Mídia atualizada, mas não foi possível verificar o arquivo antigo: ${referenceError.message}`,
          );
        } else if (!mediaReference) {
          const { error: removeError } = await supabase.storage
            .from("bot-media")
            .remove([media.media_url]);
          if (removeError)
            toast.error(
              `Mídia atualizada, mas não foi possível remover o arquivo antigo: ${removeError.message}`,
            );
        }
      }
      toast.success("Mídia da mensagem salva");
      await qc.invalidateQueries({ queryKey: ["bot-message-media", bot.id, stage] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    if (!media) return;
    const { error: rowError } = await sb
      .from("bot_message_media")
      .delete()
      .eq("bot_id", bot.id)
      .eq("stage", stage);
    if (rowError) {
      toast.error(rowError.message);
      return;
    }
    const { data: mediaReference, error: referenceError } = await sb
      .from("bot_message_media")
      .select("id")
      .eq("media_url", media.media_url)
      .limit(1)
      .maybeSingle();
    if (referenceError) {
      toast.error(
        `Configuração removida, mas não foi possível verificar o arquivo: ${referenceError.message}`,
      );
    } else if (mediaReference) {
      toast.success("Configuração removida");
    } else {
      const { error: storageError } = await supabase.storage
        .from("bot-media")
        .remove([media.media_url]);
      if (storageError)
        toast.error(
          `Configuração removida, mas o arquivo não foi apagado: ${storageError.message}`,
        );
      else toast.success("Mídia removida");
    }
    await qc.invalidateQueries({ queryKey: ["bot-message-media", bot.id, stage] });
  }

  return (
    <div className="mt-3 rounded-lg border border-dashed p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label>{label} (opcional)</Label>
          <p className="text-xs text-muted-foreground">
            JPG/PNG até 5 MB; MP4 ou MP3/M4A até 20 MB.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="file"
            accept="image/jpeg,image/png,video/mp4,audio/mpeg,audio/mp4"
            disabled={uploading}
            className="max-w-56"
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          {media && (
            <Button type="button" size="sm" variant="ghost" disabled={uploading} onClick={remove}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {isLoading && <p className="mt-2 text-xs text-muted-foreground">Carregando mídia…</p>}
      {error && <p className="mt-2 text-xs text-destructive">{error.message}</p>}
      {media && (
        <p className="mt-2 break-all text-xs text-muted-foreground">
          {media.media_type === "photo"
            ? "Imagem"
            : media.media_type === "video"
              ? "Vídeo"
              : "Áudio"}
          : {media.media_url.split("/").pop()}
        </p>
      )}
    </div>
  );
}

function MediaChannel({ bot, chats }: { bot: any; chats: any[] }) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveMediaSettings);
  const syncFn = useServerFn(syncSpoilerMedia);
  const admins = chats.filter((c: any) => c.is_admin);
  const [chat, setChat] = useState(bot.media_chat_id ? String(bot.media_chat_id) : "");
  const [photos, setPhotos] = useState(bot.group_photos !== false);
  const [videos, setVideos] = useState(bot.group_videos !== false);
  const [busy, setBusy] = useState<"" | "save" | "sync">("");

  async function sync(silent = false) {
    setBusy("sync");
    try {
      const r = await syncFn({ data: { botId: bot.id } });
      qc.invalidateQueries({ queryKey: ["content"] });
      if (r.failed) toast.error(`${r.failed} mídia(s) não foram pro canal: ${r.lastError}`);
      else if (!silent || r.sent)
        toast.success(
          r.sent ? `${r.sent} mídia(s) salvas no canal ⚡` : "Todas as mídias já estão prontas ⚡",
        );
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy("");
    }
  }
  async function save() {
    setBusy("save");
    try {
      await saveFn({
        data: {
          botId: bot.id,
          mediaChatId: chat ? Number(chat) : null,
          groupPhotos: photos,
          groupVideos: videos,
        },
      });
      toast.success("Configuração de mídia salva");
      await qc.invalidateQueries({ queryKey: ["bots"] });
      setBusy("");
      if (chat) await sync(true);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4">
      <div>
        <p className="font-semibold">📦 Canal de mídias</p>
        <p className="text-sm text-muted-foreground">
          Escolha um grupo ou canal onde @{bot.username} é admin. As fotos e vídeos dos spoilers
          ficam guardados lá no Telegram, aí o bot manda tudo na hora, sem carregar de novo.
        </p>
      </div>
      <select
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value={chat}
        onChange={(e) => setChat(e.target.value)}
      >
        <option value="">Nenhum (mais lento no primeiro envio)</option>
        {admins.map((c: any) => (
          <option key={c.chat_id} value={String(c.chat_id)}>
            {c.title} · {c.type}
          </option>
        ))}
      </select>
      {admins.length === 0 && (
        <p className="text-xs text-warning">
          Nenhum grupo/canal com o bot como admin ainda. Adicione o bot como admin num canal privado
          e cadastre ele em "Grupos e canais".
        </p>
      )}

      <div className="space-y-3 rounded-lg bg-muted/40 p-3">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>🖼️ Agrupar fotos em álbum</span>
          <Switch checked={photos} onCheckedChange={setPhotos} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>🎬 Agrupar vídeos em álbum</span>
          <Switch checked={videos} onCheckedChange={setVideos} />
        </label>
        <p className="text-xs text-muted-foreground">
          Com as duas ligadas, fotos e vídeos seguidos vão juntos no mesmo álbum (até 10 por álbum).
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button disabled={!!busy} onClick={save}>
          {busy === "save" ? "Salvando…" : "Salvar"}
        </Button>
        {bot.media_chat_id && (
          <Button variant="outline" disabled={!!busy} onClick={() => sync()}>
            <RefreshCw className={`size-4 ${busy === "sync" ? "animate-spin" : ""}`} />{" "}
            {busy === "sync" ? "Enviando…" : "Mandar mídias pro canal"}
          </Button>
        )}
      </div>
    </div>
  );
}

function PixValidity() {
  const { data } = useQuery({
    queryKey: ["owner-settings"],
    queryFn: async () =>
      (await sb.from("owner_settings").select("*").maybeSingle()).data ?? {
        charge_expiration_minutes: 30,
      },
  });
  const [v, setV] = useState("");
  useEffect(() => {
    if (data && !v) setV(String(data.charge_expiration_minutes));
  }, [data, v]);
  async function save() {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await sb.from("owner_settings").upsert(
      {
        owner_id: u.user?.id,
        charge_expiration_minutes: Math.min(1440, Math.max(5, Number(v) || 30)),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id" },
    );
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Salvo");
  }
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4">
      <Label>Validade do Pix (minutos) — vale para todos os seus bots</Label>
      <div className="flex gap-2">
        <Input inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} />
        <Button variant="outline" onClick={save}>
          Salvar
        </Button>
      </div>
    </div>
  );
}
