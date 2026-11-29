import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Bot as BotIcon,
  Download,
  Eye,
  Layers,
  Link2,
  Plus,
  PowerOff,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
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
  refreshBotPhoto,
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

type BotSummary = {
  id: string;
  active: boolean;
  name?: string | null;
  username?: string | null;
  photo_data?: string | null;
};
type BotSpoiler = Database["public"]["Tables"]["spoilers"]["Row"];

function Avatar({ bot, size = 40 }: { bot: any; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [bot.photo_data]);
  return bot.photo_data && !failed ? (
    <img
      src={bot.photo_data}
      alt={bot.name}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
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
  previewButtonEnabled,
}: {
  bot: PreviewBot;
  settings: PreviewSettings;
  plans: PreviewPlan[];
  previewButtonEnabled: boolean;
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
                  {previewButtonEnabled && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("danger")}`}
                    >
                      {botCopy(locale, "freePreview")}
                    </div>
                  )}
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
              {previewButtonEnabled && template !== "button_reveal" && (
                <div
                  className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${buttonStyle("danger")}`}
                >
                  {botCopy(locale, "freePreview")}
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
  const refreshBotPhotoFn = useServerFn(refreshBotPhoto);
  const { data: bots = [] } = useQuery({
    queryKey: ["bots"],
    queryFn: async () => {
      const { data, error } = await sb.from("bots").select("*").order("created_at");
      if (error) throw error;
      return Promise.all(
        (data ?? []).map(async (bot: any) => {
          if (bot.photo_data) return bot;
          try {
            const { photo } = await refreshBotPhotoFn({ data: { botId: bot.id } });
            return photo ? { ...bot, photo_data: photo } : bot;
          } catch (error) {
            console.error(`Could not load the profile photo for bot ${bot.id}`, error);
            return bot;
          }
        }),
      );
    },
    staleTime: 30_000,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [workspace, setWorkspace] = useState<"overview" | "flow" | "media" | "link-bio">(
    "overview",
  );
  useEffect(() => {
    if (!bots.length) setSelected(null);
    else if (!selected || !bots.some((b: BotSummary) => b.id === selected)) {
      const activeBot = bots.find((b: BotSummary) => b.active);
      setSelected((activeBot ?? bots[0]).id);
    }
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
      setCreateOpen(false);
      setWorkspace("overview");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 py-4">
      {bot ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BotIcon className="size-5 text-primary" />
              <h1 className="text-2xl font-bold">Meu bot</h1>
              {workspace === "overview" && bots.length > 1 && (
                <select
                  aria-label="Selecionar bot"
                  className="h-9 max-w-56 rounded-md border bg-background px-2 text-sm"
                  value={bot.id}
                  disabled={workspace !== "overview"}
                  onChange={(event) => {
                    setSelected(event.target.value);
                    setWorkspace("overview");
                  }}
                >
                  {bots.map((item: BotSummary) => (
                    <option key={item.id} value={item.id}>
                      @{item.username || item.name || "bot"}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {workspace === "overview" && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => setWorkspace("link-bio")}>
                  <Link2 className="size-4" /> Link Bio
                </Button>
                <Button variant="outline" onClick={() => setWorkspace("media")}>
                  <Layers className="size-4" /> Mídias e spoilers
                </Button>
                <Button onClick={() => setWorkspace("flow")}>
                  <Plus className="size-4" /> Criar meu fluxo
                </Button>
                {canAddBot(bots.length) && (
                  <Button variant="ghost" onClick={() => setCreateOpen(true)}>
                    <Plus className="size-4" /> Criar bot
                  </Button>
                )}
              </div>
            )}
          </div>
          <BotStatusCard
            bot={bot}
            onRemoved={async () => {
              await qc.invalidateQueries({ queryKey: ["bots"] });
              setWorkspace("overview");
            }}
          />
          <BotWorkspace
            key={bot.id}
            bot={bot}
            view={workspace}
            onBack={() => setWorkspace("overview")}
          />
        </>
      ) : (
        <div className="flex min-h-40 items-center justify-center">
          <Button onClick={() => setCreateOpen(true)} disabled={!canAddBot(0)}>
            <Plus className="size-4" /> Criar bot
          </Button>
        </div>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!busy) setCreateOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Conectar bot do Telegram</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="new-bot-token">Token do bot</Label>
            <Input
              id="new-bot-token"
              type="password"
              autoComplete="new-password"
              placeholder="Token fornecido pelo @BotFather"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
            <Button className="w-full" disabled={busy || !token.trim()} onClick={add}>
              {busy ? "Conectando…" : "Conectar bot"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BotStatusCard({
  bot,
  onRemoved,
}: {
  bot: BotSummary;
  onRemoved: () => void | Promise<void>;
}) {
  const qc = useQueryClient();
  const statusFn = useServerFn(botStatus);
  const activateFn = useServerFn(activateBot);
  const deactivateFn = useServerFn(deactivateBot);
  const status = useQuery({
    queryKey: ["bot-status", bot.id],
    queryFn: () => statusFn({ data: { botId: bot.id } }),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const isOnline = Boolean(bot.active && status.data?.webhookUrl);

  async function run(action: () => Promise<unknown>, successMessage: string, removed = false) {
    setBusy(true);
    try {
      await action();
      toast.success(successMessage);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["bots"] }),
        qc.invalidateQueries({ queryKey: ["bot-status", bot.id] }),
      ]);
      if (removed) await onRemoved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o bot.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar bot={bot} size={44} />
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {bot.name || "Meu bot"}{" "}
            <a
              className="text-sm font-normal text-primary"
              href={`https://t.me/${bot.username}`}
              target="_blank"
              rel="noreferrer"
            >
              @{bot.username}
            </a>
          </p>
          <p className={`text-sm ${isOnline ? "text-success" : "text-muted-foreground"}`}>
            {status.isLoading ? "Verificando status…" : isOnline ? "Online" : "Offline"}
            {status.data?.lastError ? ` · ${status.data.lastError}` : ""}
          </p>
          {status.error && (
            <p className="text-xs text-destructive">
              Não foi possível consultar o status: {(status.error as Error).message}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(
              () => activateFn({ data: { botId: bot.id, origin: window.location.origin } }),
              bot.active ? "Bot reiniciado." : "Bot ligado.",
            )
          }
        >
          <RefreshCw className="size-4" /> {bot.active ? "Reiniciar" : "Ligar"}
        </Button>
        {bot.active && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(() => deactivateFn({ data: { botId: bot.id } }), "Bot desligado.")}
          >
            <PowerOff className="size-4" /> Desligar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          aria-label="Excluir bot"
          onClick={() => {
            if (confirm(`Excluir @${bot.username} do painel?`)) {
              void run(
                () => deactivateFn({ data: { botId: bot.id, remove: true } }),
                "Bot excluído.",
                true,
              );
            }
          }}
        >
          <Trash2 className="size-4" /> Excluir
        </Button>
      </div>
    </section>
  );
}

function BotWorkspace({
  bot,
  view,
  onBack,
}: {
  bot: any;
  view: "overview" | "flow" | "media" | "link-bio";
  onBack: () => void;
}) {
  if (view === "overview") return null;
  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft className="size-4" /> Voltar
      </Button>
      {view === "link-bio" ? (
        <LinkBioManager bot={bot} />
      ) : (
        <BotEditor key={bot.id} bot={bot} initialStep={view === "media" ? "media" : "setup"} />
      )}
    </div>
  );
}

function BotEditor({ bot, initialStep = "setup" }: { bot: any; initialStep?: string }) {
  const qc = useQueryClient();
  const refreshFn = useServerFn(refreshChat);
  const testFn = useServerFn(sendTestStart);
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
  const [previewMediaAutoDelete, setPreviewMediaAutoDelete] = useState(
    bot.preview_media_auto_delete !== false,
  );
  const [previewButtonEnabled, setPreviewButtonEnabled] = useState(
    bot.preview_button_enabled !== false,
  );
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
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["bot-chats", bot.id] }),
        qc.invalidateQueries({ queryKey: ["bots"] }),
      ]);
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
        preview_button_enabled: previewButtonEnabled,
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
  async function savePreviewSettings() {
    try {
      const { error } = await sb
        .from("bots")
        .update({
          preview_media_auto_delete: previewMediaAutoDelete,
          updated_at: new Date().toISOString(),
        })
        .eq("id", bot.id);
      if (error) {
        toast.error(`Não foi possível salvar a configuração da prévia: ${error.message}`);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["bots"] });
      toast.success("Configuração da prévia salva.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível salvar a configuração da prévia: ${error.message}`
          : "Não foi possível salvar a configuração da prévia.",
      );
    }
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
          .select("stage, media_type, media_url, telegram_file_id, position")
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
          settings: { ...s, preview_button_enabled: previewButtonEnabled },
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
  const [activeStep, setActiveStep] = useState(initialStep);
  const steps = [
    ["setup", "1. Conexão"],
    ["welcome", "2. Mensagens"],
    ["media", "3. Mídias e spoilers"],
    ["plans", "4. Planos"],
    ["payment", "5. Pagamento"],
    ["recovery", "6. Fluxos"],
    ["automation", "7. Automações"],
  ] as const;

  return (
    <div className="space-y-6">
      <nav
        aria-label="Etapas da configuração do fluxo"
        className="sticky top-0 z-10 flex gap-2 overflow-x-auto rounded-xl border bg-background/95 p-2 backdrop-blur"
      >
        {steps.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={activeStep === id ? "step" : undefined}
            onClick={() => setActiveStep(id)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition ${
              activeStep === id
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:border-primary/40 hover:bg-primary/5"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeStep === "setup" && (
        <>
          <div className="rounded-xl border bg-card p-4">
            <p className="mb-3 font-semibold">Grupos e canais deste bot</p>
            <p className="mb-3 text-sm text-muted-foreground">
              Adicione @{bot.username} como <b>administrador</b> (com permissão de convidar) no
              grupo/canal VIP. Ele aparece aqui sozinho; se não aparecer, cole o ID (ex: -100123…)
              ou @usuario. Os planos ligados a estes grupos aparecem neste bot.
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

          <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-4">
            <div className="min-w-52 flex-1">
              <Label htmlFor="test-start-id">Enviar prévia pelo Telegram</Label>
              <Input
                id="test-start-id"
                placeholder="Seu ID do Telegram"
                value={testId}
                onChange={(event) => setTestId(event.target.value)}
              />
            </div>
            <Button
              variant="outline"
              disabled={busy || !testId}
              onClick={() =>
                run(
                  () => testFn({ data: { botId: bot.id, tgUserId: Number(testId) } }),
                  "Enviado! Confira o Telegram.",
                )
              }
            >
              <Send className="size-4" /> Testar /start
            </Button>
          </div>
        </>
      )}

      {activeStep === "welcome" && (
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
                    A prévia terá um botão para comprar esse plano e outro para ver os demais
                    planos.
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
          </div>
          <aside className="space-y-4 xl:sticky xl:top-4">
            <TelegramFlowPreview
              bot={bot}
              settings={s}
              plans={botPlans}
              previewButtonEnabled={previewButtonEnabled}
            />
          </aside>
        </div>
      )}
      {activeStep === "media" && (
        <div className="space-y-4">
          <BotMessageMediaEditor bot={bot} stage="start" label="Mídia principal do /start" />
          <section className="flex items-center justify-between gap-4 rounded-xl border bg-card p-4">
            <div>
              <Label htmlFor={`preview-button-${bot.id}`}>Botão “Prévia grátis”</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Disponível em todos os modelos. Desative se não quiser oferecer os spoilers na
                mensagem inicial.
              </p>
            </div>
            <Switch
              id={`preview-button-${bot.id}`}
              checked={previewButtonEnabled}
              onCheckedChange={setPreviewButtonEnabled}
            />
          </section>
          <section className="space-y-4 rounded-xl border bg-card p-4">
            <div>
              <h2 className="font-semibold">Prévia grátis · @{bot.username}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Adicione fotos, vídeos e áudios enviados quando o lead tocar em “Prévia grátis”. A
                mídia principal do /start continua configurada na etapa Mensagens.
              </p>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Apagar mídia da prévia após 10 segundos</p>
                <p className="text-xs text-muted-foreground">
                  Desative para manter a prévia na conversa. Salve a configuração para aplicar.
                </p>
              </div>
              <Switch
                checked={previewMediaAutoDelete}
                onCheckedChange={setPreviewMediaAutoDelete}
                aria-label="Apagar mídia da prévia após 10 segundos"
              />
            </div>
            <div className="flex justify-end">
              <Button onClick={savePreviewSettings}>Salvar configuração</Button>
            </div>
          </section>
          <BotSpoilersEditor bot={bot} />
        </div>
      )}
      {activeStep === "plans" && (
        <section className="rounded-2xl border bg-card p-4">
          <PlanosPanel key={bot.id} botId={bot.id} embedded />
        </section>
      )}
      {activeStep === "payment" && (
        <section className="space-y-4 rounded-2xl border bg-card p-4">
          <div>
            <Label>Mensagem após pagamento</Label>
            <Textarea
              value={s.after_payment_text}
              onChange={(event) => setS({ ...s, after_payment_text: event.target.value })}
            />
          </div>
          <PixValidity />
        </section>
      )}
      {activeStep === "recovery" && (
        <section className="rounded-2xl border bg-card p-4">
          <RecoveryFunnelsPanel key={bot.id} botId={bot.id} embedded />
        </section>
      )}
      {activeStep === "automation" && (
        <>
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <div>
              <h3 className="font-semibold">Integração n8n disponível</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Crie, importe e edite fluxos n8n na etapa 6. Fluxos. Para sincronizar e ativar um
                fluxo, configure a conexão com o n8n.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => setActiveStep("recovery")}>
              Abrir fluxos
            </Button>
          </section>
          <section className="rounded-2xl border bg-card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">Fluxo humanizado</h3>
              <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-warning">
                Em desenvolvimento
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Configure conversas naturais e acompanhamento personalizado.
            </p>
          </section>
          <div className="space-y-3 rounded-2xl border bg-card p-4">
            <p className="font-semibold">Notificação de venda</p>
            <p className="text-sm text-muted-foreground">
              Informe seu ID do Telegram para receber um aviso quando uma compra for aprovada.
            </p>
            <div className="flex gap-2">
              <Input
                value={notify}
                onChange={(event) => setNotify(event.target.value)}
                placeholder="Seu ID do Telegram"
                inputMode="numeric"
              />
              <Button onClick={saveNotify}>Salvar</Button>
            </div>
          </div>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={exporting} onClick={exportBotConfig}>
          <Download className="size-4" />
          {exporting ? "Preparando exportação…" : "Exportar configuração"}
        </Button>
        <Button onClick={saveTexts}>Salvar mensagens</Button>
      </div>
    </div>
  );
}

function BotMessageMediaEditor({ bot, stage, label }: { bot: any; stage: "start"; label: string }) {
  const qc = useQueryClient();
  const {
    data: media = [],
    error,
    isLoading,
  } = useQuery({
    queryKey: ["bot-message-media", bot.id, stage],
    queryFn: async () => {
      const { data, error } = await sb
        .from("bot_message_media")
        .select("id, media_type, media_url, position, created_at")
        .eq("bot_id", bot.id)
        .eq("stage", stage)
        .order("position")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const [uploading, setUploading] = useState(false);

  async function upload(files: File[]) {
    if (!files.length) return;
    const uploads = files.map((file) => {
      const type = ["image/jpeg", "image/png"].includes(file.type)
        ? "photo"
        : file.type === "video/mp4"
          ? "video"
          : ["audio/mpeg", "audio/mp4"].includes(file.type)
            ? "audio"
            : null;
      return { file, type };
    });
    const invalidType = uploads.find((item) => !item.type);
    if (invalidType) {
      toast.error("Use imagens JPG/PNG, vídeos MP4 ou áudios MP3/M4A.");
      return;
    }
    const oversized = uploads.find(
      ({ file, type }) => file.size > (type === "photo" ? 5 : 20) * 1024 * 1024,
    );
    if (oversized) {
      const limit = oversized.type === "photo" ? 5 : 20;
      toast.error(`Cada arquivo deve ter no máximo ${limit} MB.`);
      return;
    }

    setUploading(true);
    const uploadedPaths: string[] = [];
    try {
      for (const { file } of uploads) {
        const path = `${bot.owner_id}/bot-messages/${bot.id}/${stage}-${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, "_")}`;
        const { error: uploadError } = await supabase.storage.from("bot-media").upload(path, file);
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      }
      const firstPosition =
        media.reduce(
          (highest: number, item: { position: number }) => Math.max(highest, item.position),
          -1,
        ) + 1;
      const { error: saveError } = await sb.from("bot_message_media").insert(
        uploads.map(({ type }, index) => ({
          bot_id: bot.id,
          owner_id: bot.owner_id,
          stage,
          media_type: type,
          media_url: uploadedPaths[index],
          position: firstPosition + index,
          telegram_file_id: null,
          updated_at: new Date().toISOString(),
        })),
      );
      if (saveError) throw saveError;
      toast.success(`${files.length} mídia(s) adicionada(s) à mensagem`);
      await qc.invalidateQueries({ queryKey: ["bot-message-media", bot.id, stage] });
    } catch (error) {
      const { error: cleanupError } = uploadedPaths.length
        ? await supabase.storage.from("bot-media").remove(uploadedPaths)
        : { error: null };
      const message =
        error instanceof Error
          ? error.message
          : error && typeof error === "object" && "message" in error
            ? String(error.message)
            : String(error);
      toast.error(
        cleanupError
          ? `${message}; também não foi possível limpar os arquivos enviados: ${cleanupError.message}`
          : message,
      );
    } finally {
      setUploading(false);
    }
  }

  async function remove(item: (typeof media)[number]) {
    const { error: rowError } = await sb
      .from("bot_message_media")
      .delete()
      .eq("id", item.id)
      .eq("bot_id", bot.id)
      .eq("stage", stage);
    if (rowError) {
      toast.error(rowError.message);
      return;
    }
    const { data: mediaReference, error: referenceError } = await sb
      .from("bot_message_media")
      .select("id")
      .eq("media_url", item.media_url)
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
        .remove([item.media_url]);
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
            Adicione várias imagens, vídeos e áudios. JPG/PNG até 5 MB; MP4 ou MP3/M4A até 20 MB
            cada.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="file"
            accept="image/jpeg,image/png,video/mp4,audio/mpeg,audio/mp4"
            multiple
            disabled={uploading || isLoading}
            className="max-w-56"
            onChange={(event) => {
              void upload(Array.from(event.currentTarget.files ?? []));
              event.target.value = "";
            }}
          />
        </div>
      </div>
      {isLoading && <p className="mt-2 text-xs text-muted-foreground">Carregando mídia…</p>}
      {error && <p className="mt-2 text-xs text-destructive">{error.message}</p>}
      {media.map((item: (typeof media)[number]) => (
        <div
          key={item.id}
          className="mt-2 flex items-center justify-between gap-3 rounded-lg border bg-background/50 px-3 py-2"
        >
          <p className="min-w-0 break-all text-xs text-muted-foreground">
            {item.media_type === "photo"
              ? "Imagem"
              : item.media_type === "video"
                ? "Vídeo"
                : "Áudio"}
            : {item.media_url.split("/").pop()}
          </p>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={uploading}
            onClick={() => void remove(item)}
            aria-label="Remover mídia da mensagem"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}

function BotSpoilersEditor({ bot }: { bot: Pick<BotSummary, "id"> }) {
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [captionEn, setCaptionEn] = useState("");
  const [captionEs, setCaptionEs] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCaptions, setEditingCaptions] = useState({
    caption: "",
    caption_en: "",
    caption_es: "",
  });
  const {
    data: spoilers = [],
    error,
    isPending,
  } = useQuery({
    queryKey: ["bot-spoilers", bot.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("spoilers")
        .select("*")
        .or(`bot_id.is.null,bot_id.eq.${bot.id}`)
        .order("position")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  async function add() {
    if (!file) {
      toast.error("Selecione uma foto, vídeo ou áudio para enviar.");
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) throw new Error("Sua sessão expirou. Entre novamente.");
      const form = new FormData();
      form.set("file", file);
      form.set("caption", caption);
      form.set("captionEn", captionEn);
      form.set("captionEs", captionEs);
      form.set("botId", bot.id);
      form.set("position", String(spoilers.length + 1));
      const response = await fetch("/api/media/spoilers", {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
        body: form,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível enviar a mídia.");
      setFile(null);
      setCaption("");
      setCaptionEn("");
      setCaptionEs("");
      if (fileInput.current) fileInput.current.value = "";
      await qc.invalidateQueries({ queryKey: ["bot-spoilers", bot.id] });
      if (result.status === "partial") {
        toast.error("Mídia salva, mas houve falha ao sincronizar com o canal do bot.");
      } else {
        toast.success("Mídia adicionada à prévia grátis.");
      }
    } catch (uploadError) {
      toast.error(
        uploadError instanceof Error ? uploadError.message : "Não foi possível enviar a mídia.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggle(spoiler: BotSpoiler, active: boolean) {
    try {
      const { error } = await supabase
        .from("spoilers")
        .update({ active })
        .eq("id", spoiler.id)
        .eq("bot_id", bot.id);
      if (error) {
        toast.error(`Não foi possível atualizar a mídia: ${error.message}`);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["bot-spoilers", bot.id] });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível atualizar a mídia: ${error.message}`
          : "Não foi possível atualizar a mídia.",
      );
    }
  }

  async function remove(spoiler: BotSpoiler) {
    try {
      const { error } = await supabase
        .from("spoilers")
        .delete()
        .eq("id", spoiler.id)
        .eq("bot_id", bot.id);
      if (error) {
        toast.error(`Não foi possível remover a mídia: ${error.message}`);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["bot-spoilers", bot.id] });
      toast.success("Mídia removida da prévia.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível remover a mídia: ${error.message}`
          : "Não foi possível remover a mídia.",
      );
    }
  }

  async function saveCaptions(spoiler: BotSpoiler) {
    try {
      const { error } = await supabase
        .from("spoilers")
        .update(editingCaptions)
        .eq("id", spoiler.id)
        .eq("bot_id", bot.id);
      if (error) {
        toast.error(`Não foi possível salvar as traduções: ${error.message}`);
        return;
      }
      setEditingId(null);
      await qc.invalidateQueries({ queryKey: ["bot-spoilers", bot.id] });
      toast.success("Legendas da prévia salvas.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível salvar as traduções: ${error.message}`
          : "Não foi possível salvar as traduções.",
      );
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div>
        <h2 className="font-semibold">Mídias secundárias da prévia</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Estas mídias são enviadas ao tocar em “Prévia grátis”. Fotos, vídeos e áudios são
          compatíveis; itens compartilhados com todos os bots continuam gerenciados em{" "}
          <a className="text-primary underline underline-offset-4" href="/conteudo">
            Conteúdo
          </a>
          .
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`bot-spoiler-file-${bot.id}`}>Foto, vídeo ou áudio</Label>
          <Input
            ref={fileInput}
            id={`bot-spoiler-file-${bot.id}`}
            type="file"
            accept="image/*,video/*,audio/mpeg,audio/mp4"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`bot-spoiler-caption-${bot.id}`}>Legenda em português (opcional)</Label>
          <Input
            id={`bot-spoiler-caption-${bot.id}`}
            maxLength={1024}
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            placeholder="Legenda da mídia"
          />
        </div>
      </div>
      {file && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`bot-spoiler-caption-en-${bot.id}`}>Legenda em inglês (opcional)</Label>
            <Input
              id={`bot-spoiler-caption-en-${bot.id}`}
              maxLength={1024}
              value={captionEn}
              onChange={(event) => setCaptionEn(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`bot-spoiler-caption-es-${bot.id}`}>
              Legenda em espanhol (opcional)
            </Label>
            <Input
              id={`bot-spoiler-caption-es-${bot.id}`}
              maxLength={1024}
              value={captionEs}
              onChange={(event) => setCaptionEs(event.target.value)}
            />
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <Button disabled={busy || !file} onClick={() => void add()}>
          <Plus className="size-4" />
          {busy ? "Enviando…" : "Adicionar mídia"}
        </Button>
      </div>
      <div className="divide-y rounded-lg border">
        {isPending ? (
          <p className="p-3 text-sm text-muted-foreground">Carregando mídias…</p>
        ) : error ? (
          <p className="p-3 text-sm text-destructive">
            Não foi possível carregar as mídias: {error.message}
          </p>
        ) : spoilers.length ? (
          spoilers.map((spoiler) => {
            const isBotSpecific = spoiler.bot_id === bot.id;
            const mediaLabel =
              spoiler.media_type === "photo"
                ? "Foto"
                : spoiler.media_type === "video"
                  ? "Vídeo"
                  : spoiler.media_type === "audio"
                    ? "Áudio"
                    : spoiler.media_type;
            return (
              <div key={spoiler.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {mediaLabel} · {spoiler.caption || spoiler.file_name || "Sem legenda"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {isBotSpecific ? "Somente neste bot" : "Compartilhada com todos os bots"}
                      {spoiler.sync_status === "partial" ? " · sincronização parcial" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!isBotSpecific}
                      onClick={() => {
                        setEditingId(editingId === spoiler.id ? null : spoiler.id);
                        setEditingCaptions({
                          caption: spoiler.caption ?? "",
                          caption_en: spoiler.caption_en ?? "",
                          caption_es: spoiler.caption_es ?? "",
                        });
                      }}
                    >
                      Legendas
                    </Button>
                    <Switch
                      checked={spoiler.active}
                      disabled={!isBotSpecific}
                      onCheckedChange={(active) => void toggle(spoiler, active)}
                      aria-label={`Ativar ${mediaLabel.toLowerCase()} na prévia`}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!isBotSpecific}
                      onClick={() => void remove(spoiler)}
                      aria-label="Remover mídia da prévia"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                {editingId === spoiler.id && (
                  <div className="grid gap-3 rounded-lg border bg-background p-3 md:grid-cols-3">
                    {(
                      [
                        ["caption", "Português"],
                        ["caption_en", "Inglês"],
                        ["caption_es", "Espanhol"],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key} className="space-y-2">
                        <Label htmlFor={`spoiler-${spoiler.id}-${key}`}>{label}</Label>
                        <Textarea
                          id={`spoiler-${spoiler.id}-${key}`}
                          maxLength={1024}
                          value={editingCaptions[key]}
                          onChange={(event) =>
                            setEditingCaptions({ ...editingCaptions, [key]: event.target.value })
                          }
                        />
                      </div>
                    ))}
                    <div className="md:col-span-3">
                      <Button size="sm" onClick={() => void saveCaptions(spoiler)}>
                        Salvar legendas
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="p-3 text-sm text-muted-foreground">
            Nenhuma mídia secundária cadastrada para este bot.
          </p>
        )}
      </div>
    </section>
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
