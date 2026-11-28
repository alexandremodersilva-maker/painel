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
  Line,
  LineChart,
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
  { k: "today", l: "Hoje" },
  { k: "yesterday", l: "Ontem" },
  { k: "7d", l: "7 dias" },
  { k: "month", l: "1 mês" },
  { k: "all", l: "Tudo" },
] as const;
type Period = (typeof periods)[number]["k"];
type ChartMetric = "revenue" | "fees" | "balance" | "starts";
type DashboardTransaction = Pick<
  Database["public"]["Tables"]["transactions"]["Row"],
  | "id"
  | "status"
  | "amount_cents"
  | "fee_cents"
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

function range(period: Period, transactions: DashboardTransaction[]): [number, number] {
  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  if (period === "yesterday") start.setDate(start.getDate() - 1);
  else if (period === "7d") start.setDate(start.getDate() - 6);
  else if (period === "month") start.setDate(1);
  else if (period === "all") {
    const earliest = transactions.reduce((minimum, tx) => {
      const timestamp = new Date(tx.created_at).getTime();
      return Number.isFinite(timestamp) ? Math.min(minimum, timestamp) : minimum;
    }, Number.POSITIVE_INFINITY);
    start.setTime(Number.isFinite(earliest) ? earliest : today.getTime());
    start.setHours(0, 0, 0, 0);
  }
  const end = period === "yesterday" ? today.getTime() - 1 : now.getTime();
  return [start.getTime(), end];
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

function periodDateRange(period: Exclude<Period, "all">): { start: Date; end: Date } {
  const now = new Date();
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);

  if (period === "yesterday") start.setDate(start.getDate() - 1);
  else if (period === "7d") start.setDate(start.getDate() - 6);
  else if (period === "month") start.setDate(1);

  return { start, end: period === "yesterday" ? end : now };
}

async function loadSales(period: Period): Promise<DashboardTransaction[]> {
  const pageSize = 1000;
  const sales: DashboardTransaction[] = [];
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase
      .from("transactions")
      .select(
        "id,status,amount_cents,fee_cents,provider_amount_minor,payment_currency,created_at,paid_at,bot_id,plan_id,tg_user_id,store_customer_id",
      )
      .eq("kind", "sale");
    if (period !== "all") {
      const { start, end } = periodDateRange(period);
      const startIso = start.toISOString();
      const endIso = end.toISOString();
      query = query.or(
        `and(created_at.gte.${startIso},created_at.lt.${endIso}),and(paid_at.gte.${startIso},paid_at.lt.${endIso})`,
      );
    }
    const { data, error } = await query
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    sales.push(...page);
    if (page.length < pageSize) break;
  }
  return sales.reverse();
}

async function loadStartEvents(ownerId: string, period: Period): Promise<DashboardStartEvent[]> {
  const pageSize = 1000;
  const events: DashboardStartEvent[] = [];
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase
      .from("bot_start_events")
      .select("id,bot_id,tg_user_id,first_name,username,created_at")
      .eq("owner_id", ownerId);
    if (period !== "all") {
      const { start, end } = periodDateRange(period);
      query = query.gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
    }
    const { data, error } = await query
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    events.push(...page);
    if (page.length < pageSize) break;
  }
  return events.reverse();
}

function Dashboard() {
  const { user } = Route.useRouteContext();
  const { data: profile } = useProfile(user.id);
  const queryClient = useQueryClient();
  const announcementsFn = useServerFn(publicGlobalAnnouncements);
  const [period, setPeriod] = useState<Period>("today");
  const [selectedBucketIndex, setSelectedBucketIndex] = useState<number | null>(null);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("revenue");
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
            () => {
              if (period !== "all")
                void queryClient.invalidateQueries({ queryKey: ["dashboard-v3", period] });
            },
          )
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "bot_start_events",
              filter: `owner_id=eq.${ownerId}`,
            },
            () => {
              if (period !== "all")
                void queryClient.invalidateQueries({ queryKey: ["dashboard-v3", period] });
            },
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
  }, [period, queryClient]);

  const { data, error, isPending, isFetching, isPlaceholderData, refetch } =
    useQuery<DashboardData>({
      queryKey: ["dashboard-v3", period],
      placeholderData: (previousData) => previousData,
      refetchInterval: period === "all" ? 5 * 60_000 : 30_000,
      queryFn: async () => {
        const [transactions, startEvents, users, bots, plans, gateways, activityClears] =
          await Promise.all([
            loadSales(period),
            loadStartEvents(user.id, period),
            supabase
              .from("telegram_users")
              .select("tg_user_id,first_name,username,created_at,last_seen_at,bot_id")
              .order("created_at", { ascending: false })
              .limit(5000),
            supabase.from("bots").select("id,name,username,active,webhook_url").order("created_at"),
            supabase.from("plans").select("id,name,price_cents,active").order("position"),
            supabase
              .from("gateways")
              .select("id,status,last_balance_cents")
              .neq("status", "removed"),
            supabase.from("admin_activity_clears").select("scope_key,bot_id,cleared_at"),
          ]);
        for (const result of [users, bots, plans, gateways, activityClears]) {
          if (result.error) throw result.error;
        }
        return {
          transactions,
          startEvents,
          users: users.data ?? [],
          bots: bots.data ?? [],
          plans: plans.data ?? [],
          gateways: gateways.data ?? [],
          activityClears: activityClears.data ?? [],
        };
      },
    });

  const transactions = data?.transactions ?? [];
  const [from, to] = range(period, transactions);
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
  const visibleSales = transactions.filter(
    (tx) =>
      inRange(tx.created_at) &&
      (tx.status === "paid" || isAfterActivityClear(tx.bot_id, transactionActivityAt(tx))),
  );
  const paid = transactions.filter(
    (tx) => tx.status === "paid" && inRange(tx.paid_at ?? tx.created_at),
  );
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
  const fees = paidBrl.reduce((sum: number, tx) => sum + Number(tx.fee_cents || 0), 0);
  const pendingBrl = pending.filter((tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""));
  const pendingAmount = pendingBrl.reduce(
    (sum: number, tx) => sum + Number(tx.amount_cents || 0),
    0,
  );
  const visiblePaid = paid.filter((tx) =>
    isAfterActivityClear(tx.bot_id, transactionActivityAt(tx)),
  );
  const startCount = startEvents.length;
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
  const ticket = paidBrl.length ? Math.round(revenue / paidBrl.length) : 0;
  const activeBots = (data?.bots ?? []).filter((bot) => bot.active && bot.webhook_url).length;
  const gatewayBalance = (data?.gateways ?? []).reduce(
    (sum: number, gateway) => sum + Number(gateway.last_balance_cents ?? 0),
    0,
  );

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const chartBuckets = (() => {
    if (period === "today" || period === "yesterday") {
      const day = new Date(today);
      if (period === "yesterday") day.setDate(day.getDate() - 1);
      const count = period === "today" ? Math.min(12, Math.floor(now.getHours() / 2) + 1) : 12;
      return Array.from({ length: count }, (_, index) => {
        const start = new Date(day);
        start.setHours(index * 2);
        const end = new Date(start);
        end.setHours(end.getHours() + 2);
        return {
          start,
          end: period === "today" && end > now ? new Date(now.getTime() + 1) : end,
          day: `${String(index * 2).padStart(2, "0")}:00`,
        };
      });
    }

    if (period === "7d" || period === "month") {
      const firstDay = new Date(today);
      if (period === "7d") firstDay.setDate(firstDay.getDate() - 6);
      else firstDay.setDate(1);
      const dayCount = period === "7d" ? 7 : today.getDate();
      return Array.from({ length: dayCount }, (_, index) => {
        const start = new Date(firstDay);
        start.setDate(start.getDate() + index);
        const end = new Date(start);
        end.setDate(end.getDate() + 1);
        return {
          start,
          end,
          day:
            period === "7d"
              ? start.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")
              : start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
        };
      });
    }

    const earliestTimestamp = transactions.reduce((minimum, tx) => {
      const timestamp = new Date(tx.created_at).getTime();
      return Number.isFinite(timestamp) ? Math.min(minimum, timestamp) : minimum;
    }, Number.POSITIVE_INFINITY);
    const earliest = Number.isFinite(earliestTimestamp) ? new Date(earliestTimestamp) : today;
    const firstMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
    const monthCount = Math.max(
      1,
      (today.getFullYear() - firstMonth.getFullYear()) * 12 +
        today.getMonth() -
        firstMonth.getMonth() +
        1,
    );
    const monthsPerBucket = Math.max(1, Math.ceil(monthCount / 24));
    return Array.from({ length: Math.ceil(monthCount / monthsPerBucket) }, (_, index) => {
      const offset = index * monthsPerBucket;
      const start = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + offset, 1);
      const end = new Date(
        firstMonth.getFullYear(),
        firstMonth.getMonth() + Math.min(offset + monthsPerBucket, monthCount),
        1,
      );
      const lastMonth = new Date(end.getFullYear(), end.getMonth() - 1, 1);
      const startLabel = start
        .toLocaleDateString("pt-BR", { month: "short", year: "2-digit" })
        .replace(".", "");
      const endLabel = lastMonth
        .toLocaleDateString("pt-BR", { month: "short", year: "2-digit" })
        .replace(".", "");
      return {
        start,
        end,
        day: start.getTime() === lastMonth.getTime() ? startLabel : `${startLabel}–${endLabel}`,
      };
    });
  })();
  const daily = chartBuckets.map(({ start, end, day }) => {
    const matchesBucket = (value: string | null) => {
      if (!value) return false;
      const time = new Date(value).getTime();
      return time >= start.getTime() && time < end.getTime();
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
    const bucketFees = bucketTransactionsBrl.reduce(
      (sum: number, tx) => sum + Number(tx.fee_cents || 0),
      0,
    );
    const bucketStarts = (data?.startEvents ?? []).filter(
      (event) =>
        matchesBucket(event.created_at) && isAfterActivityClear(event.bot_id, event.created_at),
    ).length;
    const bucketLeads = (data?.users ?? []).filter(
      (user) => matchesBucket(user.created_at) && inRange(user.created_at),
    ).length;
    const bucketPending = pending.filter((tx) => matchesBucket(tx.created_at)).length;
    const bucketSales = bucketTransactions.filter((tx) =>
      isAfterActivityClear(tx.bot_id, transactionActivityAt(tx)),
    ).length;
    return {
      day,
      start,
      end,
      revenue:
        bucketTransactionsBrl.reduce((sum: number, tx) => sum + Number(tx.amount_cents || 0), 0) /
        100,
      fees: bucketFees / 100,
      balance:
        bucketTransactionsBrl.reduce((sum: number, tx) => sum + Number(tx.amount_cents || 0), 0) /
          100 -
        bucketFees / 100,
      starts: bucketStarts,
      sales: bucketSales,
      pending: bucketPending,
      leads: bucketLeads,
      conversion: bucketStarts ? (bucketSales / bucketStarts) * 100 : 0,
    };
  });
  const selectedBucket = selectedBucketIndex === null ? null : (daily[selectedBucketIndex] ?? null);
  const salesDetailRange =
    period === "today" || period === "yesterday"
      ? (() => {
          const start = new Date();
          start.setHours(0, 0, 0, 0);
          if (period === "yesterday") start.setDate(start.getDate() - 1);
          const end = new Date(start);
          end.setDate(end.getDate() + 1);
          return { start, end };
        })()
      : selectedBucket
        ? { start: selectedBucket.start, end: selectedBucket.end }
        : null;
  const selectedDaySales = salesDetailRange
    ? transactions.filter((tx) => {
        if (tx.status !== "paid") return false;
        const timestamp = new Date(tx.paid_at ?? tx.created_at).getTime();
        return (
          timestamp >= salesDetailRange.start.getTime() &&
          timestamp < salesDetailRange.end.getTime()
        );
      })
    : [];
  const selectedDayBrl = selectedDaySales.filter(
    (tx) => !["USD", "EUR"].includes(tx.payment_currency ?? ""),
  );
  const selectedDayUsd = selectedDaySales.filter((tx) => tx.payment_currency === "USD");
  const selectedDayEur = selectedDaySales.filter((tx) => tx.payment_currency === "EUR");
  const selectedDayRevenueBrl = selectedDayBrl.reduce(
    (sum: number, tx) => sum + Number(tx.amount_cents || 0),
    0,
  );
  const selectedDayFeesBrl = selectedDayBrl.reduce(
    (sum: number, tx) => sum + Number(tx.fee_cents || 0),
    0,
  );
  const selectedDayPending = salesDetailRange
    ? transactions.filter((tx) => {
        if (!["pending", "creating", "processing"].includes(tx.status)) return false;
        const timestamp = new Date(tx.created_at).getTime();
        return (
          timestamp >= salesDetailRange.start.getTime() &&
          timestamp < salesDetailRange.end.getTime()
        );
      }).length
    : 0;
  const selectedDayLabel =
    period === "today"
      ? "hoje"
      : period === "yesterday"
        ? "ontem"
        : selectedBucket
          ? period === "all"
            ? selectedBucket.day
            : selectedBucket.start.toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "long",
                year: "numeric",
              })
          : "";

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
  const telegramName = (botId: string | null, tgUserId: number | null) => {
    const buyer = (data?.users ?? []).find(
      (user) =>
        botId &&
        tgUserId != null &&
        user.bot_id === botId &&
        String(user.tg_user_id) === String(tgUserId),
    );
    return buyer?.first_name?.trim() || (buyer?.username ? `@${buyer.username}` : undefined);
  };
  const buyerName = (
    botId: string | null,
    tgUserId: number | null,
    storeCustomerId: string | null,
  ) =>
    telegramName(botId, tgUserId) ??
    (tgUserId != null ? `Telegram ${tgUserId}` : storeCustomerId ? "Cliente da loja" : "Cliente");
  const liveEvents = [
    ...startEvents.map((event) => {
      const startName =
        event.first_name?.trim() ||
        (event.username ? `@${event.username}` : undefined) ||
        telegramName(event.bot_id, event.tg_user_id) ||
        "Usuário do Telegram";
      return {
        id: `start:${event.id}`,
        kind: "start" as const,
        label: `${startName} deu /start`,
        buyer: startName,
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
  const chartMetricConfig: Record<
    ChartMetric,
    { label: string; color: string; description: string }
  > = {
    revenue: {
      label: "Receita BRL",
      color: "#22d3ee",
      description: "Total das vendas aprovadas em reais no período.",
    },
    fees: {
      label: "Taxas",
      color: "#fb7185",
      description: "Taxas de gateway registradas nas vendas em reais.",
    },
    balance: {
      label: "Saldo estimado",
      color: "#facc15",
      description: "Receita em BRL menos as taxas registradas do gateway.",
    },
    starts: {
      label: "Starts",
      color: "#60a5fa",
      description: "Pessoas que iniciaram uma conversa com seus bots no período selecionado.",
    },
  };
  const periodLabel = periods.find((item) => item.k === period)?.l ?? "Hoje";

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

      {error && !data ? (
        <div className="glass rounded-2xl p-8 text-center">
          <p className="font-semibold">Não foi possível carregar as análises.</p>
          <p className="mt-1 text-sm text-muted-foreground">{error.message}</p>
          <Button className="mt-4" variant="outline" onClick={() => refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : !data && isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl bg-muted/70" />
          ))}
        </div>
      ) : (
        <>
          {error && data ? (
            <div
              className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-2 text-xs text-amber-100"
              role="status"
            >
              Não foi possível atualizar agora. Exibindo os últimos dados carregados.
            </div>
          ) : null}
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            <Metric
              icon={CircleDollarSign}
              label="Faturamento BRL"
              value={brl(revenue)}
              hint={`${paidBrl.length} venda(s) aprovada(s) · ${periodLabel.toLowerCase()}`}
              tone="cyan"
              trend={daily.map((item) => item.revenue)}
            />
            <Metric
              icon={ShoppingCart}
              label={period === "today" ? "Vendas hoje" : "Vendas aprovadas"}
              value={paid.length}
              hint={`${paidBrl.length} BRL · ${paidUsd.length + paidEur.length} internacionais`}
              tone="violet"
              trend={daily.map((item) => item.sales)}
            />
            <Metric
              icon={Receipt}
              label="Taxas do gateway"
              value={brl(fees)}
              hint={
                revenue > 0
                  ? `${((fees / revenue) * 100).toFixed(1)}% da receita BRL`
                  : "Sem vendas BRL no período"
              }
              tone="amber"
              trend={daily.map((item) => item.fees)}
            />
            <Metric
              icon={Activity}
              label="Pendentes"
              value={pending.length}
              hint={`${brl(pendingAmount)} em cobranças aguardando confirmação`}
              tone="rose"
              trend={daily.map((item) => item.pending)}
            />
            <Metric
              icon={UserPlus}
              label={period === "today" ? "Starts hoje" : "Starts no período"}
              value={startCount}
              hint={
                startCount
                  ? `${visiblePaid.length} venda(s) aprovada(s) no período`
                  : "Aguardando novos /start"
              }
              tone="sky"
              trend={daily.map((item) => item.starts)}
            />
          </section>

          <section
            id="dashboard-chart"
            className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(19rem,0.9fr)]"
          >
            <Panel
              title={`Visão da operação — ${period === "all" ? "histórico completo" : periodLabel}`}
              subtitle={
                isPlaceholderData
                  ? `Atualizando para ${periodLabel.toLowerCase()}…`
                  : chartMetricConfig[chartMetric].description
              }
              icon={TrendingUp}
              actions={
                <div className="flex items-center gap-1 rounded-full border border-border/70 bg-background/70 p-1">
                  {periods.map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => {
                        setPeriod(item.k);
                        setSelectedBucketIndex(null);
                      }}
                      aria-pressed={period === item.k}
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
              <div
                className="mb-3 flex flex-wrap gap-1.5"
                role="group"
                aria-label="Métrica do gráfico"
              >
                {(Object.keys(chartMetricConfig) as ChartMetric[]).map((metric) => (
                  <button
                    key={metric}
                    type="button"
                    onClick={() => setChartMetric(metric)}
                    aria-pressed={chartMetric === metric}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[10px] font-semibold transition-colors sm:text-xs",
                      chartMetric === metric
                        ? "border-current/35 bg-current/10 text-foreground"
                        : "border-border/70 text-muted-foreground hover:text-foreground",
                    )}
                    style={{
                      color: chartMetric === metric ? chartMetricConfig[metric].color : undefined,
                    }}
                    title={chartMetricConfig[metric].description}
                  >
                    {chartMetricConfig[metric].label}
                  </button>
                ))}
              </div>
              <div className="h-56 sm:h-64">
                <ResponsiveContainer>
                  <AreaChart data={daily} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="selected-chart-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor={chartMetricConfig[chartMetric].color}
                          stopOpacity={0.5}
                        />
                        <stop
                          offset="100%"
                          stopColor={chartMetricConfig[chartMetric].color}
                          stopOpacity={0.01}
                        />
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
                      tickFormatter={(value: number) =>
                        chartMetric === "starts"
                          ? new Intl.NumberFormat("pt-BR", { notation: "compact" }).format(value)
                          : formatCompactBrl(value)
                      }
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      cursor={false}
                      formatter={(value) => [
                        chartMetric === "starts"
                          ? Math.round(Number(value)).toLocaleString("pt-BR")
                          : brl(Math.round(Number(value) * 100)),
                        chartMetricConfig[chartMetric].label,
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      stroke={chartMetricConfig[chartMetric].color}
                      strokeWidth={3}
                      strokeLinecap="round"
                      fill="url(#selected-chart-fill)"
                      activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--card)" }}
                      animationDuration={500}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {period !== "today" && period !== "yesterday" ? (
                <div
                  className="mt-2 flex gap-1.5 overflow-x-auto pb-1"
                  aria-label="Selecionar data no gráfico"
                >
                  {daily.map((point, index) => (
                    <button
                      key={`${point.day}-${index}`}
                      type="button"
                      onClick={() => setSelectedBucketIndex(index)}
                      aria-pressed={selectedBucketIndex === index}
                      className={cn(
                        "min-w-10 shrink-0 rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold transition-colors",
                        selectedBucketIndex === index
                          ? "border-primary/50 bg-primary/15 text-primary"
                          : "border-border/70 bg-background/50 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {point.day}
                    </button>
                  ))}
                </div>
              ) : null}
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

          {salesDetailRange ? (
            <Panel
              title={`Vendas de ${selectedDayLabel}`}
              subtitle="Aprovadas por moeda · sem listar cada transação"
              icon={Receipt}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border/70 bg-background/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    BRL · {selectedDayBrl.length} venda(s)
                  </p>
                  <p className="num mt-1 text-lg font-bold text-primary">
                    {brl(selectedDayRevenueBrl)}
                  </p>
                </div>
                <div className="rounded-xl border border-border/70 bg-background/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    USD · {selectedDayUsd.length} venda(s)
                  </p>
                  <p className="num mt-1 text-lg font-bold">
                    {formatInternational(
                      selectedDayUsd.reduce(
                        (sum: number, tx) => sum + Number(tx.provider_amount_minor ?? 0),
                        0,
                      ),
                      "USD",
                    )}
                  </p>
                </div>
                <div className="rounded-xl border border-border/70 bg-background/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    EUR · {selectedDayEur.length} venda(s)
                  </p>
                  <p className="num mt-1 text-lg font-bold">
                    {formatInternational(
                      selectedDayEur.reduce(
                        (sum: number, tx) => sum + Number(tx.provider_amount_minor ?? 0),
                        0,
                      ),
                      "EUR",
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Lucro BRL após taxas:{" "}
                  <strong className="num text-foreground">
                    {brl(selectedDayRevenueBrl - selectedDayFeesBrl)}
                  </strong>
                </span>
                <span>{selectedDayPending} cobrança(s) aguardando pagamento</span>
              </div>
            </Panel>
          ) : null}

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
                  title="Starts e vendas no período"
                  subtitle={`Agrupamento: ${periodLabel}`}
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
  tone: "cyan" | "violet" | "amber" | "rose" | "sky";
  trend: number[];
}) {
  const tones = {
    cyan: { icon: "bg-cyan-400/15 text-cyan-300", line: "#22d3ee" },
    violet: { icon: "bg-violet-400/15 text-violet-300", line: "#a78bfa" },
    amber: { icon: "bg-amber-400/15 text-amber-300", line: "#fbbf24" },
    rose: { icon: "bg-rose-400/15 text-rose-300", line: "#fb7185" },
    sky: { icon: "bg-sky-400/15 text-sky-300", line: "#60a5fa" },
  };
  const sparkline = trend.map((item) => ({ value: item }));
  const toneStyle = tones[tone];
  return (
    <div className="glass group min-w-0 rounded-xl p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/20 sm:rounded-2xl sm:p-4">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="truncate text-[11px] font-medium text-muted-foreground sm:text-xs">{label}</p>
        <div
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-lg sm:size-8",
            toneStyle.icon,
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
        <div className="h-9 w-16 shrink-0 sm:w-20" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparkline} margin={{ top: 4, right: 2, left: 2, bottom: 3 }}>
              <Line
                type="monotone"
                dataKey="value"
                stroke={toneStyle.line}
                strokeWidth={2.5}
                strokeLinecap="round"
                dot={
                  sparkline.length === 1 ? { r: 2, fill: toneStyle.line, strokeWidth: 0 } : false
                }
                activeDot={false}
                isAnimationActive={false}
              />
            </LineChart>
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
