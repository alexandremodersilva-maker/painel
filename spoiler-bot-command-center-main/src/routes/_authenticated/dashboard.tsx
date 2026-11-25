import { createFileRoute } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  Activity,
  Bot as BotIcon,
  Bell,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  Crown,
  Globe2,
  Megaphone,
  QrCode,
  Receipt,
  RefreshCw,
  Rocket,
  ShoppingCart,
  TrendingUp,
  UserPlus,
  UsersRound,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fmtDate } from "@/components/admin/ui-bits";
import { AppDownloadCard } from "@/components/app-download-card";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useProfile } from "@/hooks/use-profile";
import { brl } from "@/lib/providers-meta";
import { cn } from "@/lib/utils";
import { publicGlobalAnnouncements } from "@/lib/admin.functions";
import type { Database } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — TigerBot" },
      { name: "description", content: "Vendas, conversão e desempenho dos seus bots." },
      { property: "og:title", content: "Dashboard — TigerBot" },
      { property: "og:description", content: "Vendas, conversão e desempenho dos seus bots." },
    ],
  }),
  component: Dashboard,
});

const periods = [
  { k: "7d", l: "7 dias" },
  { k: "30d", l: "30 dias" },
  { k: "90d", l: "90 dias" },
  { k: "1y", l: "1 ano" },
] as const;
type Period = (typeof periods)[number]["k"];
type DashboardTransaction = Pick<
  Database["public"]["Tables"]["transactions"]["Row"],
  | "id"
  | "status"
  | "amount_cents"
  | "provider_amount_minor"
  | "payment_currency"
  | "created_at"
  | "paid_at"
  | "bot_id"
  | "plan_id"
  | "tg_user_id"
  | "store_customer_id"
>;
type DashboardStartEvent = Pick<
  Database["public"]["Tables"]["bot_start_events"]["Row"],
  "id" | "bot_id" | "tg_user_id" | "first_name" | "username" | "created_at"
>;
type DashboardUser = Pick<
  Database["public"]["Tables"]["telegram_users"]["Row"],
  "tg_user_id" | "first_name" | "username" | "created_at" | "last_seen_at" | "bot_id"
>;
type DashboardBot = Pick<
  Database["public"]["Tables"]["bots"]["Row"],
  "id" | "name" | "username" | "active" | "webhook_url"
>;
type DashboardPlan = Pick<
  Database["public"]["Tables"]["plans"]["Row"],
  "id" | "name" | "price_cents" | "active"
>;
type DashboardGateway = Pick<
  Database["public"]["Tables"]["gateways"]["Row"],
  "id" | "status" | "last_balance_cents"
>;
type DashboardActivityClear = Pick<
  Database["public"]["Tables"]["admin_activity_clears"]["Row"],
  "scope_key" | "bot_id" | "cleared_at"
>;
type DashboardData = {
  transactions: DashboardTransaction[];
  startEvents: DashboardStartEvent[];
  users: DashboardUser[];
  bots: DashboardBot[];
  plans: DashboardPlan[];
  gateways: DashboardGateway[];
  activityClears: DashboardActivityClear[];
};

function range(period: Period): [number, number] {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === "7d") start.setDate(start.getDate() - 6);
  else if (period === "30d") start.setDate(start.getDate() - 29);
  else if (period === "90d") start.setDate(start.getDate() - 89);
  else {
    start.setDate(1);
    start.setMonth(start.getMonth() - 11);
  }
  const now = Date.now();
  return [start.getTime(), now];
}

function timeAgo(value: string) {
  const elapsedMinutes = Math.floor((Date.now() - new Date(value).getTime()) / 60_000);
  if (!Number.isFinite(elapsedMinutes) || elapsedMinutes < 0) return fmtDate(value);
  if (elapsedMinutes < 1) return "agora";
  if (elapsedMinutes < 60) return `há ${elapsedMinutes} min`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `há ${elapsedHours} h`;
  return fmtDate(value);
}

function formatInternational(minor: number, currency: "USD" | "EUR") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
}

function formatCompactBrl(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function Dashboard() {
  const { user } = Route.useRouteContext();
  const { data: profile } = useProfile(user.id);
  const queryClient = useQueryClient();
  const announcementsFn = useServerFn(publicGlobalAnnouncements);
  const [period, setPeriod] = useState<Period>("7d");
  const announcementsQuery = useQuery({
    queryKey: ["global-announcements"],
    queryFn: () => announcementsFn(),
    refetchInterval: 60_000,
  });
  const announcements = announcementsQuery.data ?? [];
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | undefined;

    void supabase.auth
      .getUser()
      .then(({ data, error }) => {
        if (error) throw error;
        if (!active || !data.user) return;
        const ownerId = data.user.id;
        channel = supabase
          .channel(`dashboard-activity-${ownerId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "transactions",
              filter: `owner_id=eq.${ownerId}`,
            },
            () => void queryClient.invalidateQueries({ queryKey: ["dashboard-v3"] }),
          )
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "bot_start_events",
              filter: `owner_id=eq.${ownerId}`,
            },
            () => void queryClient.invalidateQueries({ queryKey: ["dashboard-v3"] }),
          )
          .subscribe((status, error) => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
              console.error("Could not receive live dashboard activity", error);
          });
      })
      .catch((error: unknown) => {
        console.error("Could not start live dashboard activity updates", error);
      });

    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const { data, error, isPending, isFetching, refetch } = useQuery<DashboardData>({
    queryKey: ["dashboard-v3"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const [tx, starts, users, bots, plans, gateways, activityClears] = await Promise.all([
        supabase
          .from("transactions")
          .select(
            "id,status,amount_cents,provider_amount_minor,payment_currency,created_at,paid_at,bot_id,plan_id,tg_user_id,store_customer_id",
          )
          .eq("kind", "sale")
          .order("created_at", { ascending: false })
          .limit(5000),
        supabase
          .from("bot_start_events")
          .select("id,bot_id,tg_user_id,first_name,username,created_at")
          .order("created_at", { ascending: false })
          .limit(10000),
        supabase
          .from("telegram_users")
          .select("tg_user_id,first_name,username,created_at,last_seen_at,bot_id")
          .order("created_at", { ascending: false })
          .limit(5000),
        supabase.from("bots").select("id,name,username,active,webhook_url").order("created_at"),
        supabase.from("plans").select("id,name,price_cents,active").order("position"),
        supabase.from("gateways").select("id,status,last_balance_cents").neq("status", "removed"),
        supabase.from("admin_activity_clears").select("scope_key,bot_id,cleared_at"),
      ]);
      for (const result of [tx, starts, users, bots, plans, gateways, activityClears]) {
        if (result.error) throw result.error;
      }
      return {
        transactions: tx.data ?? [],
        startEvents: starts.data ?? [],
        users: users.data ?? [],
        bots: bots.data ?? [],
        plans: plans.data ?? [],
        gateways: gateways.data ?? [],
        activityClears: activityClears.data ?? [],
      };
    },
  });

  const [from, to] = range(period);
  const inRange = (value: string | null) => {
    if (!value) return false;
    const time = new Date(value).getTime();
    return time >= from && time <= to;
  };
  const globalClearAt = (data?.activityClears ?? []).find(
    (marker) => marker.scope_key === "*",
  )?.cleared_at;
  const botClearAt = new Map(
    (data?.activityClears ?? [])
      .filter((marker) => marker.bot_id)
      .map((marker) => [marker.bot_id, marker.cleared_at]),
  );
  const isAfterActivityClear = (botId: string | null, timestamp: string | null) => {
    if (!timestamp) return false;
    const clearAt = [globalClearAt, botId ? botClearAt.get(botId) : undefined]
      .filter(Boolean)
      .sort()
      .at(-1);
    return !clearAt || new Date(timestamp).getTime() > new Date(clearAt).getTime();
  };
  const transactionActivityAt = (tx: DashboardTransaction) =>
    tx.status === "paid" ? (tx.paid_at ?? tx.created_at) : tx.created_at;
  const transactions = data?.transactions ?? [];
  const visibleSales = transactions.filter(
    (tx) =>
      inRange(tx.created_at) &&
      (tx.status === "paid" || isAfterActivityClear(tx.bot_id, transactionActivityAt(tx))),
  );
  const paid = transactions.filter(
    (tx) => tx.status === "paid" && inRange(tx.paid_at ?? tx.created_at),
  );
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const paidToday = transactions.filter(
    (tx) =>
      tx.status === "paid" &&
      new Date(tx.paid_at ?? tx.created_at).getTime() >= todayStart.getTime(),
  );
  const activeClients = (data?.users ?? []).filter((user) => inRange(user.last_seen_at)).length;
  const pending = visibleSales.filter((tx) =>
    ["pending", "creating", "processing"].includes(tx.status),
  );
  const failed = visibleSales.filter((tx) => ["failed", "expired"].includes(tx.status));
  const startEvents = (data?.startEvents ?? []).filter(
    (event) => inRange(event.created_at) && isAfterActivityClear(event.bot_id, event.created_at),
  );
  const paidBrl = paid.filter((tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""));
  const paidUsd = paid.filter((tx) => tx.payment_currency === "USD");
  const paidEur = paid.filter((tx) => tx.payment_currency === "EUR");
  const revenue = paidBrl.reduce((sum: number, tx) => sum + Number(tx.amount_cents || 0), 0);
  const pendingBrl = pending.filter((tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""));
  const pendingAmount = pendingBrl.reduce(
    (sum: number, tx) => sum + Number(tx.amount_cents || 0),
    0,
  );
  const visiblePaid = paid.filter((tx) =>
    isAfterActivityClear(tx.bot_id, transactionActivityAt(tx)),
  );
  const chargeStatusData = [
    { name: "Pagas", value: visiblePaid.length },
    { name: "Pendentes", value: pending.length },
    { name: "Expiradas/falhas", value: failed.length },
  ] as const;
  const chargeStatusColors: Record<string, string> = {
    Pagas: "var(--success)",
    Pendentes: "var(--warning)",
    "Expiradas/falhas": "var(--destructive)",
  };
  const chargeCount = chargeStatusData.reduce((total, item) => total + item.value, 0);
  const conversionRate = startEvents.length
    ? Math.round((visiblePaid.length / startEvents.length) * 1000) / 10
    : 0;
  const ticket = paidBrl.length ? Math.round(revenue / paidBrl.length) : 0;
  const activeBots = (data?.bots ?? []).filter((bot) => bot.active && bot.webhook_url).length;
  const gatewayBalance = (data?.gateways ?? []).reduce(
    (sum: number, gateway) => sum + Number(gateway.last_balance_cents ?? 0),
    0,
  );

  const bucketCount = period === "1y" ? 12 : Number.parseInt(period, 10);
  const daily = Array.from({ length: bucketCount }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    if (period === "1y") {
      date.setDate(1);
      date.setMonth(date.getMonth() - (bucketCount - index - 1));
    } else {
      date.setDate(date.getDate() - (bucketCount - index - 1));
    }
    const matchesBucket = (value: string) => {
      const eventDate = new Date(value);
      return period === "1y"
        ? eventDate.getFullYear() === date.getFullYear() && eventDate.getMonth() === date.getMonth()
        : eventDate.toDateString() === date.toDateString();
    };
    const bucketTransactions = transactions.filter(
      (tx) =>
        tx.status === "paid" &&
        inRange(tx.paid_at ?? tx.created_at) &&
        matchesBucket(tx.paid_at ?? tx.created_at),
    );
    const bucketTransactionsBrl = bucketTransactions.filter(
      (tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""),
    );
    const bucketStarts = (data?.startEvents ?? []).filter(
      (event) =>
        matchesBucket(event.created_at) && isAfterActivityClear(event.bot_id, event.created_at),
    ).length;
    const bucketLeads = (data?.users ?? []).filter(
      (user) => matchesBucket(user.created_at) && inRange(user.created_at),
    ).length;
    const bucketSales = bucketTransactions.filter((tx) =>
      isAfterActivityClear(tx.bot_id, transactionActivityAt(tx)),
    ).length;
    return {
      day:
        period === "1y"
          ? date.toLocaleDateString("pt-BR", { month: "short" })
          : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      revenue:
        bucketTransactionsBrl.reduce((sum: number, tx) => sum + Number(tx.amount_cents || 0), 0) /
        100,
      starts: bucketStarts,
      sales: bucketSales,
      leads: bucketLeads,
      conversion: bucketStarts ? (bucketSales / bucketStarts) * 100 : 0,
    };
  });

  const planPerformance = (data?.plans ?? [])
    .map((plan) => {
      const planSales = paid.filter((tx) => tx.plan_id === plan.id);
      const planSalesBrl = planSales.filter(
        (tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""),
      );
      return {
        name: plan.name,
        sales: planSales.length,
        revenue: planSalesBrl.reduce((sum: number, tx) => sum + Number(tx.amount_cents || 0), 0),
      };
    })
    .filter((plan) => plan.sales > 0)
    .sort((a, b) => b.sales - a.sales || b.revenue - a.revenue)
    .slice(0, 5);

  const statusData = chargeStatusData;
  const hasStatusData = chargeCount > 0;
  const chartStatusData = hasStatusData
    ? statusData.filter((item) => item.value > 0)
    : [{ name: "Sem cobranças", value: 1 }];

  const transactionAmount = (tx: DashboardTransaction) =>
    tx.payment_currency === "USD" || tx.payment_currency === "EUR"
      ? formatInternational(tx.provider_amount_minor ?? 0, tx.payment_currency)
      : brl(tx.amount_cents);
  const buyerName = (
    botId: string | null,
    tgUserId: number | null,
    storeCustomerId: string | null,
  ) => {
    const buyer = (data?.users ?? []).find(
      (user) =>
        botId &&
        tgUserId != null &&
        user.bot_id === botId &&
        String(user.tg_user_id) === String(tgUserId),
    );
    return (
      buyer?.first_name ??
      (buyer?.username ? `@${buyer.username}` : undefined) ??
      (tgUserId != null ? `Telegram ${tgUserId}` : storeCustomerId ? "Cliente da loja" : "Cliente")
    );
  };
  const liveEvents = [
    ...startEvents.map((event) => {
      const startName =
        event.first_name?.trim() ||
        (event.username ? `@${event.username}` : buyerName(event.bot_id, event.tg_user_id, null));
      return {
        id: `start:${event.id}`,
        kind: "start" as const,
        label: startName ? `${startName} deu /start` : "Start recebido",
        buyer: event.username
          ? `@${event.username}`
          : event.tg_user_id != null
            ? `Telegram ${event.tg_user_id}`
            : startName,
        at: event.created_at,
        amount: null,
      };
    }),
    ...transactions
      .filter(
        (tx) =>
          tx.status === "paid" &&
          inRange(transactionActivityAt(tx)) &&
          isAfterActivityClear(tx.bot_id, transactionActivityAt(tx)),
      )
      .map((tx) => {
        return {
          id: `sale:${tx.id}`,
          kind: "sale" as const,
          label: "Venda aprovada",
          buyer: buyerName(tx.bot_id, tx.tg_user_id, tx.store_customer_id),
          at: transactionActivityAt(tx),
          amount: transactionAmount(tx),
        };
      }),
    ...transactions
      .filter(
        (tx) =>
          ["pending", "creating", "processing"].includes(tx.status) &&
          inRange(tx.created_at) &&
          isAfterActivityClear(tx.bot_id, tx.created_at),
      )
      .map((tx) => ({
        id: `payment:${tx.id}`,
        kind: "payment" as const,
        label:
          tx.payment_currency === "USD"
            ? "Checkout em Dólar"
            : tx.payment_currency === "EUR"
              ? "Checkout em Euro"
              : "Pix gerado",
        buyer: buyerName(tx.bot_id, tx.tg_user_id, tx.store_customer_id),
        at: tx.created_at,
        amount: transactionAmount(tx),
      })),
  ]
    .sort((left, right) => +new Date(right.at) - +new Date(left.at))
    .slice(0, 8);
  const greetingName =
    profile?.display_name?.trim().split(/\s+/)[0] || profile?.username || "empreendedor";
  const todayLabel = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
  const currencyData = [
    { name: "BRL", value: paidBrl.length, color: "var(--primary)" },
    { name: "USD", value: paidUsd.length, color: "var(--chart-2)" },
    { name: "EUR", value: paidEur.length, color: "var(--chart-3)" },
  ];
  const hasCurrencyData = currencyData.some((item) => item.value > 0);

  return (
    <div className="dashboard-page space-y-5 sm:space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
            <Crown className="size-3.5" /> Painel TigerBot
          </p>
          <h1 className="text-3xl font-bold tracking-[-0.04em] text-foreground sm:text-4xl">
            Olá, {greetingName}!
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Aqui está o resumo da sua operação hoje.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="relative size-10 rounded-xl border-border/80 bg-card/80"
                aria-label="Abrir notificações"
                title="Notificações"
              >
                <Bell className="size-4" />
                {announcements.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                    {Math.min(announcements.length, 9)}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              sideOffset={10}
              className="w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-pink-400/25 bg-[#170b15]/95 p-0 text-white shadow-2xl backdrop-blur-xl"
            >
              <div className="border-b border-white/10 px-4 py-3">
                <p className="text-sm font-semibold">Avisos e atualizações</p>
                <p className="mt-0.5 text-xs text-white/60">Publicados pela administração</p>
              </div>
              <div className="max-h-[min(55vh,22rem)] overflow-y-auto overscroll-contain">
                {announcementsQuery.isPending ? (
                  <p className="px-4 py-8 text-center text-xs text-white/60">
                    Carregando atualizações…
                  </p>
                ) : announcementsQuery.error ? (
                  <p className="px-4 py-6 text-center text-xs text-red-200" role="alert">
                    Não foi possível carregar os avisos: {announcementsQuery.error.message}
                  </p>
                ) : announcements.length ? (
                  announcements.map((announcement) => {
                    const publishedDate = new Date(
                      announcement.published_at ?? announcement.created_at,
                    );
                    return (
                      <div
                        key={announcement.id}
                        className="flex gap-3 border-b border-white/[0.07] px-4 py-3 last:border-0"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pink-400/10 text-pink-300">
                          <Megaphone className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold">{announcement.title}</p>
                          <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-white/70">
                            {announcement.body}
                          </p>
                          {announcement.link_url && (
                            <a
                              href={announcement.link_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex text-[11px] font-semibold text-pink-300 hover:underline"
                            >
                              Ver atualização
                            </a>
                          )}
                          <p className="mt-1 text-[10px] text-white/45">
                            {publishedDate.toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="px-4 py-8 text-center text-xs text-white/60">
                    Nenhum aviso global publicado no momento.
                  </p>
                )}
              </div>
            </PopoverContent>
          </Popover>
          <div className="flex h-10 items-center gap-2 rounded-xl border border-border/80 bg-card/80 px-3 text-xs font-medium text-foreground">
            <CalendarDays className="size-4 text-primary" />
            <span>Hoje, {todayLabel}</span>
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => refetch()}
            disabled={isFetching}
            className="size-10 rounded-xl border-border/80 bg-card/80"
            aria-label="Sincronizar agora"
          >
            <RefreshCw className={cn("size-4", isFetching && "animate-spin")} />
          </Button>
        </div>
      </header>

      {error ? (
        <div className="glass rounded-2xl p-8 text-center">
          <p className="font-semibold">Não foi possível carregar as análises.</p>
          <p className="mt-1 text-sm text-muted-foreground">{error.message}</p>
          <Button className="mt-4" variant="outline" onClick={() => refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl bg-muted/70" />
          ))}
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric
              icon={CircleDollarSign}
              label="Faturamento BRL"
              value={brl(revenue)}
              hint={`${paidBrl.length} venda(s) no período`}
              tone="primary"
              trend={daily.map((item) => item.revenue)}
            />
            <Metric
              icon={ShoppingCart}
              label="Vendas hoje"
              value={paidToday.length}
              hint="Pagamentos aprovados"
              tone="accent"
              trend={daily.map((item) => item.sales)}
            />
            <Metric
              icon={UsersRound}
              label="Clientes ativos"
              value={activeClients}
              hint="Ativos no período selecionado"
              tone="mint"
              trend={daily.map((item) => item.leads)}
            />
            <Metric
              icon={TrendingUp}
              label="Conversão"
              value={`${conversionRate}%`}
              hint={`${startEvents.length} início(s) do bot`}
              tone="amber"
              trend={daily.map((item) => item.conversion)}
            />
          </section>

          <section
            id="dashboard-chart"
            className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(19rem,0.9fr)]"
          >
            <Panel
              title="Seu faturamento"
              subtitle="Vendas pagas · valores em BRL"
              icon={TrendingUp}
              actions={
                <div className="flex items-center gap-1 rounded-full border border-border/70 bg-background/70 p-1">
                  {periods.map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => setPeriod(item.k)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors sm:px-3 sm:text-xs",
                        period === item.k
                          ? "bg-primary text-primary-foreground shadow-[0_0_16px_color-mix(in_oklab,var(--primary)_40%,transparent)]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item.l}
                    </button>
                  ))}
                </div>
              }
            >
              <div className="h-56 sm:h-64">
                <ResponsiveContainer>
                  <AreaChart data={daily} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="day"
                      stroke="var(--muted-foreground)"
                      fontSize={10}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      minTickGap={22}
                    />
                    <YAxis
                      stroke="var(--muted-foreground)"
                      fontSize={10}
                      width={54}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value: number) => formatCompactBrl(value)}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      cursor={false}
                      formatter={(value) => [brl(Math.round(Number(value) * 100)), "Faturamento"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="var(--primary)"
                      strokeWidth={3}
                      strokeLinecap="round"
                      fill="url(#revenue-fill)"
                      activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--card)" }}
                      animationDuration={900}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <section className="glass flex h-96 min-h-0 min-w-0 max-h-[60vh] flex-col overflow-hidden rounded-2xl p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-primary/15 text-primary">
                    <Zap className="size-4" />
                  </div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <span className="size-1.5 animate-pulse rounded-full bg-success" />
                    AO VIVO
                  </h2>
                </div>
              </div>
              {liveEvents.length ? (
                <div className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto overscroll-contain">
                  {liveEvents.map((event) => {
                    const EventIcon =
                      event.kind === "start"
                        ? Rocket
                        : event.kind === "sale"
                          ? CheckCircle2
                          : QrCode;
                    return (
                      <div key={event.id} className="flex items-center gap-3 py-3 first:pt-0">
                        <div
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-full",
                            event.kind === "sale"
                              ? "bg-success/15 text-success"
                              : event.kind === "payment"
                                ? "bg-primary/15 text-primary"
                                : "bg-chart-2/15 text-chart-2",
                          )}
                        >
                          <EventIcon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold">{event.label}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {event.buyer}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          {event.amount && <p className="num text-xs font-bold">{event.amount}</p>}
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            {timeAgo(event.at)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-dashed border-border/70 px-4 text-center text-xs text-muted-foreground">
                  Starts, vendas e pagamentos aparecerão aqui.
                </div>
              )}
            </section>
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            <Panel
              title="Produtos mais vendidos"
              subtitle="Planos com mais vendas no período"
              icon={Crown}
            >
              {planPerformance.length ? (
                <div className="space-y-4">
                  {planPerformance.map((plan, index) => {
                    const totalSales = planPerformance.reduce((sum, item) => sum + item.sales, 0);
                    const share = totalSales ? Math.round((plan.sales / totalSales) * 100) : 0;
                    return (
                      <div key={plan.name}>
                        <div className="mb-1.5 flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-bold text-primary">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold">{plan.name}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {plan.sales} vendas
                              </p>
                            </div>
                          </div>
                          <span className="num shrink-0 text-xs font-semibold text-primary">
                            {share}%
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-gradient-aurora transition-[width] duration-700"
                            style={{ width: `${share}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyChart text="Os produtos aparecem após a primeira venda aprovada." />
              )}
            </Panel>

            <Panel
              title="Vendas por moeda"
              subtitle="Distribuição das vendas aprovadas"
              icon={Globe2}
            >
              {hasCurrencyData ? (
                <div className="grid min-h-52 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <div className="h-48 min-w-0">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={currencyData.filter((item) => item.value > 0)}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={78}
                          paddingAngle={4}
                          stroke="var(--background)"
                          strokeWidth={3}
                        >
                          {currencyData
                            .filter((item) => item.value > 0)
                            .map((item) => (
                              <Cell key={item.name} fill={item.color} />
                            ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-3 pr-1">
                    {currencyData.map((item) => (
                      <div key={item.name} className="flex items-center gap-2 text-xs">
                        <span className="size-2 rounded-full" style={{ background: item.color }} />
                        <span className="text-muted-foreground">{item.name}</span>
                        <span className="num font-semibold">{item.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyChart text="A distribuição será exibida após a primeira venda." />
              )}
            </Panel>

            <a
              href="#dashboard-report"
              aria-label="Abrir relatórios detalhados"
              onClick={(event) => {
                event.preventDefault();
                const details = document.getElementById("dashboard-details");
                if (details instanceof HTMLDetailsElement) {
                  details.open = true;
                  document.getElementById("dashboard-report")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }
              }}
              className="group relative block min-h-[15rem] cursor-pointer overflow-hidden rounded-2xl border border-primary/25 shadow-[0_12px_42px_-20px_var(--primary)] transition-transform hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <img
                src="/tigerbot-evolution.jpg"
                alt="Continue evoluindo: sua operação está crescendo. Ver relatórios."
                className="block h-auto w-full object-contain transition-transform duration-500 sm:group-hover:scale-[1.03]"
              />
              <span className="absolute inset-0 bg-gradient-to-r from-black/10 via-transparent to-black/15" />
            </a>
          </section>

          <details
            id="dashboard-details"
            className="group rounded-2xl border border-primary/15 bg-card/60 p-4 backdrop-blur-md"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
              Relatórios detalhados
              <ArrowRight className="size-4 rotate-90 text-primary transition-transform group-open:-rotate-90" />
            </summary>
            <div className="mt-4 space-y-4">
              <section id="dashboard-report" className="scroll-mt-24 grid gap-3 sm:grid-cols-3">
                <Mini
                  icon={BotIcon}
                  label="Bots ativos"
                  value={`${activeBots}/${data?.bots.length ?? 0}`}
                />
                <Mini icon={TrendingUp} label="Ticket médio BRL" value={brl(ticket)} />
                <Mini icon={QrCode} label="Cobranças no período" value={chargeCount} />
              </section>
              <section className="grid gap-4 xl:grid-cols-2">
                <Panel title="Cobranças" subtitle="Situação no período" icon={Receipt}>
                  <div className="relative h-56">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={chartStatusData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={58}
                          outerRadius={88}
                          paddingAngle={5}
                          stroke="var(--background)"
                          strokeWidth={3}
                        >
                          {chartStatusData.map((item) => (
                            <Cell
                              key={item.name}
                              fill={hasStatusData ? chargeStatusColors[item.name] : "var(--muted)"}
                            />
                          ))}
                        </Pie>
                        {hasStatusData && <Tooltip contentStyle={tooltipStyle} />}
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="num text-2xl font-bold">{chargeCount}</span>
                      <span className="text-[11px] text-muted-foreground">no período</span>
                    </div>
                    <div className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-3 text-[10px]">
                      {statusData.map((item) => (
                        <span
                          key={item.name}
                          className="flex items-center gap-1.5 text-muted-foreground"
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: chargeStatusColors[item.name] }}
                          />
                          {item.name} ({item.value})
                        </span>
                      ))}
                    </div>
                  </div>
                </Panel>
                <Panel
                  title="Starts e vendas por dia"
                  subtitle={periods.find((item) => item.k === period)?.l ?? ""}
                  icon={UserPlus}
                >
                  <div className="h-56">
                    <ResponsiveContainer>
                      <BarChart data={daily} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                        <defs>
                          <linearGradient id="starts-fill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.95} />
                            <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.48} />
                          </linearGradient>
                          <linearGradient id="sales-fill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.98} />
                            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.52} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="day"
                          stroke="var(--muted-foreground)"
                          fontSize={10}
                          tickLine={false}
                          axisLine={false}
                          minTickGap={16}
                        />
                        <YAxis
                          stroke="var(--muted-foreground)"
                          fontSize={10}
                          allowDecimals={false}
                          width={30}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar
                          dataKey="starts"
                          name="Starts"
                          fill="url(#starts-fill)"
                          radius={[5, 5, 0, 0]}
                        />
                        <Bar
                          dataKey="sales"
                          name="Vendas pagas"
                          fill="url(#sales-fill)"
                          radius={[5, 5, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </section>
              {!Capacitor.isNativePlatform() && <AppDownloadCard />}
            </div>
          </details>
        </>
      )}
    </div>
  );
}

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--glass-border)",
  borderRadius: 14,
  boxShadow: "0 16px 40px -20px oklch(0.06 0.035 255 / 0.9)",
  color: "var(--foreground)",
  padding: "8px 12px",
};

function Metric({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  trend,
}: {
  icon: typeof CircleDollarSign;
  label: string;
  value: string | number;
  hint: string;
  tone: "primary" | "accent" | "mint" | "amber";
  trend: number[];
}) {
  const tones = {
    primary: "bg-primary/12 text-primary",
    accent: "bg-chart-2/15 text-chart-2",
    mint: "bg-chart-3/15 text-chart-3",
    amber: "bg-chart-4/20 text-chart-4",
  };
  return (
    <div className="glass group min-w-0 rounded-xl p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/20 sm:rounded-2xl sm:p-4">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="truncate text-[11px] font-medium text-muted-foreground sm:text-xs">{label}</p>
        <div
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-lg sm:size-8",
            tones[tone],
          )}
        >
          <Icon className="size-4" />
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p
            className="num break-words text-sm font-bold tracking-tight sm:truncate sm:text-xl 2xl:text-2xl"
            title={String(value)}
          >
            {value}
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground sm:truncate sm:text-xs">{hint}</p>
        </div>
        <div className="h-8 w-16 shrink-0 sm:w-20" aria-hidden="true">
          <ResponsiveContainer>
            <BarChart data={trend.map((item) => ({ value: item }))}>
              <Bar dataKey="value" fill="var(--primary)" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function Mini({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Receipt;
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-card/75 p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/20 sm:rounded-2xl sm:p-4">
      <div className="flex items-center gap-2">
        <div className="flex size-7 items-center justify-center rounded-lg bg-primary/12 text-primary">
          <Icon className="size-3.5" />
        </div>
        <p className="truncate text-[11px] text-muted-foreground sm:text-xs">{label}</p>
      </div>
      <p className="num mt-2 truncate text-lg font-semibold sm:text-xl">{value}</p>
    </div>
  );
}

function Panel({
  title,
  subtitle,
  icon: Icon,
  actions,
  children,
}: {
  title: string;
  subtitle: React.ReactNode;
  icon: typeof TrendingUp;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="glass min-w-0 rounded-2xl p-4 transition-colors duration-300 hover:border-primary/20 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{title}</h2>
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="flex h-64 items-center justify-center rounded-xl border border-dashed bg-background/30 px-6 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}
