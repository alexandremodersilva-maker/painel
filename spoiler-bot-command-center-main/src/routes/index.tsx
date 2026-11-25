import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CreditCard,
  Crown,
  type LucideIcon,
  LockKeyhole,
  MessageCircle,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { publicCommunityStats, publicSiteSettings } from "@/lib/admin.functions";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "TigerBot — Venda no Telegram sem complicação" },
      {
        name: "description",
        content:
          "Automatize vendas, pagamentos via Pix e entrega de acesso VIP no Telegram em um só painel.",
      },
      { property: "og:title", content: "TigerBot — Venda no Telegram sem complicação" },
      {
        property: "og:description",
        content:
          "Automatize vendas, pagamentos via Pix e entrega de acesso VIP no Telegram em um só painel.",
      },
    ],
  }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/dashboard" });
  },
  component: LandingPage,
});

const features = [
  {
    icon: Bot,
    title: "Bots trabalhando por você",
    description: "Organize seus bots, planos e clientes em um painel feito para sua operação.",
  },
  {
    icon: CreditCard,
    title: "Pix e pagamentos automáticos",
    description: "Receba, acompanhe cada venda e libere o acesso sem trabalho manual.",
  },
  {
    icon: Crown,
    title: "Crescimento com transparência",
    description: "Acompanhe resultados e dispute posições no ranking com vendas aprovadas reais.",
  },
];

function LandingPage() {
  const settingsFn = useServerFn(publicSiteSettings);
  const statsFn = useServerFn(publicCommunityStats);
  const settings = useQuery({
    queryKey: ["public-site-settings"],
    queryFn: () => settingsFn(),
    staleTime: 60_000,
  });
  const stats = useQuery({
    queryKey: ["public-community-stats"],
    queryFn: () => statsFn(),
    staleTime: 60_000,
  });

  return (
    <main className="landing-page relative min-h-dvh overflow-hidden text-foreground">
      <div
        aria-hidden
        className="pointer-events-none absolute -left-48 -top-56 size-[34rem] rounded-full bg-primary/15 blur-[120px] animate-blob"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-52 top-56 size-[32rem] rounded-full bg-aurora-2/10 blur-[130px] animate-blob [animation-delay:-5s]"
      />

      <header className="landing-header relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-5 px-5 py-5 sm:px-8 lg:px-10">
        <Link to="/" aria-label="TigerBot — início" className="landing-brand rounded-xl">
          <img
            src="/tigerbot-brand-horizontal.png"
            alt="TigerBot"
            className="h-10 w-auto object-contain"
          />
        </Link>
        <nav className="ml-auto hidden items-center gap-8 text-sm text-muted-foreground md:flex">
          <a href="#recursos" className="transition-colors hover:text-foreground">
            Recursos
          </a>
          <a href="#taxas" className="transition-colors hover:text-foreground">
            Taxas
          </a>
          <a href="#comunidade" className="transition-colors hover:text-foreground">
            Comunidade
          </a>
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            to="/auth"
            search={{ mode: "signin" }}
            className="rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-4"
          >
            Entrar
          </Link>
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:-translate-y-0.5 hover:shadow-primary/30 sm:px-5"
          >
            Criar conta <ArrowUpRight className="size-4" />
          </Link>
        </div>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-12 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-10 lg:pb-28 lg:pt-24">
        <div className="animate-rise">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.08] px-3.5 py-2 text-xs font-medium text-primary">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-50" />
              <span className="relative inline-flex size-2 rounded-full bg-primary" />
            </span>
            AUTOMAÇÃO DE VENDAS PARA TELEGRAM
          </div>
          <h1 className="mt-7 max-w-3xl text-5xl font-bold leading-[0.98] tracking-[-0.06em] sm:text-6xl lg:text-7xl">
            Venda no Telegram.
            <span className="mt-3 block bg-gradient-to-r from-primary via-aurora-2 to-primary bg-clip-text pb-2 text-transparent">
              Sem virar refém da operação.
            </span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            Bots, planos, Pix e entrega de acesso VIP em um só painel. Você cuida do crescimento; o
            TigerBot mantém a operação em movimento.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/auth"
              search={{ mode: "signup" }}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-xl shadow-primary/20 transition hover:-translate-y-0.5"
            >
              Começar agora <ArrowRight className="size-4" />
            </Link>
            <a
              href="#recursos"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card/60 px-6 text-sm font-medium transition hover:border-primary/40 hover:bg-card"
            >
              Explorar recursos <ArrowDownRight className="size-4" />
            </a>
          </div>
          <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            {["Bots em um só lugar", "Pix automatizado", "Vendas em tempo real"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-primary" /> {item}
              </span>
            ))}
          </div>
        </div>

        <div
          className="relative mx-auto w-full max-w-[34rem] animate-rise"
          style={{ animationDelay: "120ms" }}
        >
          <div aria-hidden className="absolute inset-10 rounded-[2rem] bg-primary/20 blur-[80px]" />
          <div className="relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-card/90 p-4 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-6">
            <div className="flex items-center justify-between gap-4 border-b border-border/70 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Zap className="size-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Central de operações</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Tudo conectado em um lugar</p>
                </div>
              </div>
              <span className="rounded-full border border-primary/25 bg-primary/[0.08] px-2.5 py-1 text-[10px] font-semibold text-primary">
                TIGERBOT · AO VIVO
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <PreviewCard
                icon={Bot}
                title="Bots conectados"
                detail="Configuração em um só lugar"
              />
              <PreviewCard
                icon={CreditCard}
                title="Cobranças"
                detail="Pix e acesso automatizados"
              />
            </div>

            <div className="landing-chart mt-3 overflow-hidden rounded-2xl p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground">
                    PRÉVIA ILUSTRATIVA
                  </p>
                  <p className="mt-1 text-sm font-semibold">Atividade ao longo do tempo</p>
                </div>
                <span className="rounded-full border border-primary/20 bg-primary/[0.08] px-2.5 py-1 text-[10px] font-medium text-primary">
                  Painel
                </span>
              </div>
              <svg
                aria-label="Gráfico ilustrativo de atividade"
                role="img"
                viewBox="0 0 520 132"
                className="mt-3 h-28 w-full overflow-visible sm:h-32"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="landing-chart-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 22H520M0 62H520M0 102H520"
                  stroke="var(--border)"
                  strokeDasharray="3 7"
                />
                <path
                  d="M0 106C35 99 40 77 78 84S125 94 156 66 203 77 235 59 276 68 309 42 356 55 388 33 434 43 463 22 496 31 520 14V132H0Z"
                  fill="url(#landing-chart-fill)"
                />
                <path
                  className="landing-chart__line"
                  d="M0 106C35 99 40 77 78 84S125 94 156 66 203 77 235 59 276 68 309 42 356 55 388 33 434 43 463 22 496 31 520 14"
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle
                  className="landing-chart__dot"
                  cx="520"
                  cy="14"
                  r="5"
                  fill="var(--primary)"
                />
              </svg>
            </div>

            <div className="mt-3 rounded-2xl border border-border/70 bg-background/60 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">COMUNIDADE TIGERBOT</p>
                  <p className="mt-1 text-lg font-semibold">Criadores em movimento</p>
                </div>
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MessageCircle className="size-5" />
                </div>
              </div>
              <div className="mt-5 flex items-end justify-between gap-3">
                <div>
                  <p className="text-3xl font-bold tracking-tight">
                    {stats.isPending
                      ? "..."
                      : stats.error
                        ? "—"
                        : stats.data.userCount.toLocaleString("pt-BR")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">contas reais cadastradas</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-primary">
                    {settings.data?.community_goal.toLocaleString("pt-BR") ?? "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">meta da comunidade</p>
                </div>
              </div>
              {stats.error && (
                <p role="alert" className="mt-3 text-xs text-destructive">
                  Não foi possível carregar a contagem real de contas.
                </p>
              )}
              {stats.data && settings.data && (
                <div
                  className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted"
                  aria-label={`Meta de ${settings.data.community_goal.toLocaleString("pt-BR")} contas`}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary to-aurora-2"
                    style={{
                      width: `${Math.min(
                        100,
                        (stats.data.userCount / settings.data.community_goal) * 100,
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center gap-3 rounded-xl border border-primary/15 bg-primary/[0.06] p-3.5">
              <LockKeyhole className="size-4 shrink-0 text-primary" />
              <p className="text-xs leading-5 text-muted-foreground">
                Seus dados e pagamentos protegidos em um painel simples de usar.
              </p>
            </div>
            {settings.error && (
              <p role="alert" className="mt-3 text-xs text-destructive">
                Não foi possível carregar as configurações públicas da comunidade.
              </p>
            )}
          </div>
          <div className="absolute -bottom-5 -left-5 hidden rounded-2xl border border-white/10 bg-card p-3 shadow-xl sm:block">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-xl bg-aurora-2/10 text-aurora-2">
                <Zap className="size-4" />
              </div>
              <div>
                <p className="text-xs font-semibold">Automação inteligente</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Menos tarefas. Mais foco.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="taxas" className="relative z-10 px-5 pb-12 sm:px-8 lg:px-10">
        <div className="mx-auto grid max-w-7xl items-center gap-6 rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/[0.12] via-card/90 to-aurora-2/[0.08] p-6 shadow-xl shadow-black/10 sm:p-8 md:grid-cols-[1fr_auto]">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <CreditCard className="size-6" />
            </div>
            <div>
              <p className="text-xs font-bold tracking-[0.16em] text-primary">
                TRANSPARÊNCIA NOS REPASSES
              </p>
              <h2 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
                Uma taxa fixa por cobrança Pix paga
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                O split fixo também se aplica aos pagamentos do Bot-Taxa. A cobrança própria do
                Bot-Taxa permanece inalterada; o split não é somado ao valor exibido no checkout.
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-primary/20 bg-background/70 px-6 py-4 text-center md:min-w-52">
            <p className="text-xs font-medium text-muted-foreground">VALOR FIXO DO SPLIT</p>
            <p className="mt-1 text-4xl font-bold tracking-tight text-primary">R$ 0,50</p>
            <p className="mt-1 text-xs text-muted-foreground">por cobrança Pix aprovada</p>
          </div>
        </div>
      </section>

      <section
        id="recursos"
        className="relative z-10 border-y border-border/60 bg-card/30 px-5 py-16 sm:px-8 sm:py-20 lg:px-10"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold tracking-[0.18em] text-primary">FEITO PARA CRESCER</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              Menos operação manual. Mais resultado.
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
              As ferramentas essenciais para vender e gerenciar sua comunidade no Telegram.
            </p>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {features.map(({ icon: Icon, title, description }, index) => (
              <article
                key={title}
                className="group rounded-2xl border border-border/70 bg-card/70 p-5 transition duration-300 hover:-translate-y-1 hover:border-primary/30 hover:bg-card hover:shadow-xl hover:shadow-primary/[0.06] sm:p-6"
              >
                <div className="flex items-center justify-between">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="size-5" />
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">0{index + 1}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="comunidade" className="relative z-10 px-5 py-16 sm:px-8 sm:py-20 lg:px-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-7 rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/[0.12] via-card to-aurora-2/[0.08] p-6 sm:p-10 md:flex-row md:items-center">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-[0.18em] text-primary">PRONTO PARA COMEÇAR?</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              Tire sua operação do manual.
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
              Crie sua conta e comece a organizar suas vendas e bots em poucos passos.
            </p>
          </div>
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:-translate-y-0.5"
          >
            Criar minha conta <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="relative z-10 border-t border-border/60 px-5 py-6 sm:px-8 lg:px-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-center sm:flex-row sm:text-left">
          <img
            src="/tigerbot-brand-horizontal.png"
            alt="TigerBot"
            className="h-10 w-auto object-contain"
          />
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} TigerBot. Sua operação, mais simples.
          </p>
          <Link
            to="/privacidade"
            className="text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Privacidade
          </Link>
        </div>
      </footer>
    </main>
  );
}

function PreviewCard({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-background/50 p-3.5 sm:p-4">
      <Icon className="size-4 text-primary" />
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{detail}</p>
    </div>
  );
}
