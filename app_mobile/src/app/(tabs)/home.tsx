import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Link, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  QrCode,
  Receipt,
  RefreshCw,
  Rocket,
  TrendingUp,
  Wallet,
} from "lucide-react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import {
  formatBRL,
  PageHeader,
  Panel,
  theme,
} from "../../components/mobile-ui";
import { useMobile } from "../../context/mobile-context";

const periods = [
  { value: "today", label: "Hoje" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "1y", label: "1 ano" },
  { value: "all", label: "Tudo" },
] as const;
type Period = (typeof periods)[number]["value"];

type ChartPoint = {
  label: string;
  amount: number;
  international: number;
};

type Transaction = NonNullable<
  ReturnType<typeof useMobile>["dashboard"]
>["transactions"][number];

function formatForeign(minor: number, currency: "USD" | "EUR") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

function getRange(period: Period): [number, number] {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const now = Date.now();
  if (period === "today") return [today, now];
  if (period === "all") return [0, now];
  if (period === "1y") {
    start.setFullYear(start.getFullYear() - 1);
    return [start.getTime(), now];
  }
  const days = period === "7d" ? 7 : period === "30d" ? 30 : 90;
  start.setDate(start.getDate() - (days - 1));
  return [start.getTime(), now];
}

function getChartBuckets(
  period: Period,
  transactions: Transaction[],
): { start: Date; end: Date; label: string }[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const makeDayBuckets = (days: number) => {
    const firstDay = new Date(today);
    firstDay.setDate(firstDay.getDate() - (days - 1));
    return Array.from({ length: days }, (_, index) => {
      const start = new Date(firstDay);
      start.setDate(firstDay.getDate() + index);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      return {
        start,
        end,
        label: start.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""),
      };
    });
  };

  if (period === "today") {
    return Array.from({ length: 12 }, (_, index) => {
      const start = new Date(today);
      start.setHours(index * 2);
      const end = new Date(start);
      end.setHours(end.getHours() + 2);
      return {
        start,
        end,
        label: `${String(index * 2).padStart(2, "0")}h`,
      };
    });
  }
  if (period === "7d" || period === "30d") {
    return makeDayBuckets(period === "7d" ? 7 : 30);
  }

  const makeMonthBucket = (year: number, month: number, monthsPerBucket: number) => {
    const start = new Date(year, month, 1);
    const end = new Date(year, month + monthsPerBucket, 1);
    return {
      start,
      end,
      label: start.toLocaleDateString("pt-BR", {
        month: "short",
        ...(period === "all" ? { year: "2-digit" as const } : {}),
      }).replace(".", ""),
    };
  };
  if (period === "1y") {
    const firstMonth = new Date(today.getFullYear(), today.getMonth() - 11, 1);
    return Array.from({ length: 12 }, (_, index) =>
      makeMonthBucket(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1),
    );
  }
  if (period === "90d") {
    const firstDay = new Date(today);
    firstDay.setDate(firstDay.getDate() - 89);
    return Array.from({ length: 13 }, (_, index) => {
      const start = new Date(firstDay);
      start.setDate(firstDay.getDate() + index * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return {
        start,
        end,
        label: start.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", ""),
      };
    });
  }

  const paidDates = transactions
    .filter((transaction) => transaction.status === "paid")
    .map((transaction) => new Date(transaction.paid_at ?? transaction.created_at).getTime());
  const earliest = paidDates.length ? new Date(Math.min(...paidDates)) : today;
  const firstMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
  const monthCount =
    (today.getFullYear() - firstMonth.getFullYear()) * 12 +
    today.getMonth() -
    firstMonth.getMonth() +
    1;
  const monthsPerBucket = Math.max(1, Math.ceil(monthCount / 12));
  return Array.from(
    { length: Math.ceil(monthCount / monthsPerBucket) },
    (_, index) =>
      makeMonthBucket(
        firstMonth.getFullYear(),
        firstMonth.getMonth() + index * monthsPerBucket,
        monthsPerBucket,
      ),
  );
}

function getChartData(
  period: Period,
  transactions: Transaction[],
): ChartPoint[] {
  const paid = transactions.filter((transaction) => transaction.status === "paid");
  const [rangeStart, rangeEnd] = getRange(period);
  return getChartBuckets(period, transactions).map((bucket) => {
    const inBucket = paid.filter((transaction) => {
      const timestamp = new Date(transaction.paid_at ?? transaction.created_at).getTime();
      return (
        timestamp >= Math.max(bucket.start.getTime(), rangeStart) &&
        timestamp < Math.min(bucket.end.getTime(), rangeEnd + 1)
      );
    });
    return {
      label: bucket.label,
      amount: inBucket
        .filter((transaction) => !["USD", "EUR"].includes(transaction.payment_currency ?? "BRL"))
        .reduce((sum, transaction) => sum + transaction.amount_cents, 0),
      international: inBucket.filter((transaction) =>
        ["USD", "EUR"].includes(transaction.payment_currency ?? ""),
      ).length,
    };
  });
}

function makeLinePath(values: number[]) {
  const width = 344;
  const left = 8;
  const top = 14;
  const bottom = 132;
  const maximum = Math.max(...values, 1);
  const points = values.map((value, index) => ({
    x: left + (values.length > 1 ? (index / (values.length - 1)) * width : width / 2),
    y: bottom - (value / maximum) * (bottom - top),
  }));
  const line = points.map((point, index) =>
    `${index === 0 ? "M" : "L"}${point.x},${point.y}`,
  ).join(" ");
  const area = `${line} L${points[points.length - 1]?.x ?? left},${bottom} L${points[0]?.x ?? left},${bottom} Z`;
  return { line, area, last: points[points.length - 1] };
}

function ChartPanel({
  title,
  total,
  detail,
  points,
  valueKey,
  color,
  emptyText,
}: {
  title: string;
  total: string;
  detail: string;
  points: ChartPoint[];
  valueKey: "amount" | "international";
  color: string;
  emptyText: string;
}) {
  const values = points.map((point) => point[valueKey]);
  const path = makeLinePath(values);
  const labelIndexes = new Set(
    Array.from({ length: Math.min(5, points.length) }, (_, index) =>
      Math.round((index * (points.length - 1)) / Math.max(1, Math.min(5, points.length) - 1)),
    ),
  );
  const hasValues = values.some((value) => value > 0);

  return (
    <Panel style={styles.chartPanel}>
      <View style={styles.chartHeading}>
        <View style={styles.chartTitleWrap}>
          <View style={[styles.chartDot, { backgroundColor: color }]} />
          <Text style={styles.chartTitle}>{title}</Text>
        </View>
        <Text style={styles.chartTotal}>{total}</Text>
      </View>
      <Text style={styles.chartDetail}>{detail}</Text>
      <View style={styles.chart}>
        <Svg width="100%" height="100%" viewBox="0 0 360 150" preserveAspectRatio="none">
          {[26, 62, 98, 132].map((y) => (
            <Line
              key={y}
              x1="8"
              y1={y}
              x2="352"
              y2={y}
              stroke="#29434B"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
          ))}
          <Path d={path.area} fill={color} fillOpacity={0.13} />
          <Path
            d={path.line}
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {path.last ? (
            <Circle cx={path.last.x} cy={path.last.y} r="5" fill={color} />
          ) : null}
        </Svg>
        {!hasValues ? <Text style={styles.chartEmpty}>{emptyText}</Text> : null}
      </View>
      <View style={styles.chartLabels}>
        {points.map((point, index) => (
          <Text key={`${point.label}-${index}`} style={styles.chartLabel}>
            {labelIndexes.has(index) ? point.label : ""}
          </Text>
        ))}
      </View>
    </Panel>
  );
}

export default function HomeTabScreen() {
  const {
    session,
    dashboard,
    dashboardLoading,
    dashboardError,
    refreshDashboard,
  } = useMobile();
  const [period, setPeriod] = useState<Period>("today");

  useFocusEffect(
    useCallback(() => {
      void refreshDashboard();
    }, [refreshDashboard]),
  );

  const stats = useMemo(() => {
    const [rangeStart, rangeEnd] = getRange(period);
    const [todayStart, todayEnd] = getRange("today");
    const inRange = (value: string) => {
      const timestamp = new Date(value).getTime();
      return timestamp >= rangeStart && timestamp <= rangeEnd;
    };
    const inToday = (value: string) => {
      const timestamp = new Date(value).getTime();
      return timestamp >= todayStart && timestamp <= todayEnd;
    };
    const transactions = dashboard?.transactions ?? [];
    const sales = transactions.filter((transaction) =>
      inRange(transaction.created_at),
    );
    const paid = transactions.filter(
      (transaction) =>
        transaction.status === "paid" &&
        inRange(transaction.paid_at ?? transaction.created_at),
    );
    const paidToday = transactions.filter(
      (transaction) =>
        transaction.status === "paid" &&
        inToday(transaction.paid_at ?? transaction.created_at),
    );
    const paidBrl = paid.filter(
      (transaction) => !["USD", "EUR"].includes(transaction.payment_currency ?? "BRL"),
    );
    const paidBrlToday = paidToday.filter(
      (transaction) => !["USD", "EUR"].includes(transaction.payment_currency ?? "BRL"),
    );
    const revenue = paidBrl.reduce(
      (sum, transaction) => sum + transaction.amount_cents,
      0,
    );
    const todayRevenue = paidBrlToday.reduce(
      (sum, transaction) => sum + transaction.amount_cents,
      0,
    );
    const revenueUsd = paid
      .filter((transaction) => transaction.payment_currency === "USD")
      .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0);
    const revenueEur = paid
      .filter((transaction) => transaction.payment_currency === "EUR")
      .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0);
    const todayUsd = paidToday
      .filter((transaction) => transaction.payment_currency === "USD")
      .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0);
    const todayEur = paidToday
      .filter((transaction) => transaction.payment_currency === "EUR")
      .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0);
    const starts = (dashboard?.users ?? []).filter((user) =>
      inRange(user.created_at),
    ).length;
    const balance =
      dashboard?.balances.reduce(
        (sum, gateway) => sum + (gateway.last_balance_cents ?? 0),
        0,
      ) ?? 0;
    const chart = getChartData(period, transactions);
    const feed = [
      ...(dashboard?.users ?? []).slice(0, 15).map((user) => ({
          key: `lead:${user.bot_id}:${user.tg_user_id}:${user.created_at}`,
        at: user.created_at,
        kind: "lead" as const,
        label: `Novo lead · ${user.first_name ?? (user.username ? `@${user.username}` : user.tg_user_id)}`,
      })),
      ...transactions.slice(0, 15).map((transaction) => ({
        key: `transaction:${transaction.id}`,
        at:
          transaction.status === "paid"
            ? transaction.paid_at ?? transaction.created_at
            : transaction.created_at,
        kind: transaction.status === "paid" ? ("paid" as const) : ("pix" as const),
        label: `${transaction.status === "paid" ? "Venda aprovada" : "PIX gerado"} · ${transaction.payment_currency === "USD" ? formatForeign(transaction.provider_amount_minor ?? 0, "USD") : transaction.payment_currency === "EUR" ? formatForeign(transaction.provider_amount_minor ?? 0, "EUR") : formatBRL(transaction.amount_cents)}`,
      })),
    ]
      .sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime())
      .slice(0, 12);

    return {
      sales,
      paid,
      revenue,
      todayRevenue,
      todayPaidCount: paidToday.length,
      revenueUsd,
      revenueEur,
      todayUsd,
      todayEur,
      internationalPaidCount: paid.filter((transaction) =>
        ["USD", "EUR"].includes(transaction.payment_currency ?? ""),
      ).length,
      starts,
      balance,
      approval: sales.length ? Math.round((paid.length / sales.length) * 100) : 0,
      conversion: starts
        ? Math.min(100, Math.round((paid.length / starts) * 1000) / 10)
        : 0,
      ticket: paidBrl.length ? Math.round(revenue / paidBrl.length) : 0,
      chart,
      feed,
    };
  }, [dashboard, period]);

  const firstName = session?.user.email?.split("@")[0] || "você";
  const revenueLabel = periods.find((item) => item.value === period)?.label ?? "Hoje";

  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          eyebrow="FLUXOBOT · COMMAND CENTER"
          title={`Olá, ${firstName} 👋`}
          action={
            <Pressable
              style={styles.refresh}
              onPress={() => void refreshDashboard()}
              accessibilityLabel="Atualizar dados"
            >
              {dashboardLoading ? (
                <ActivityIndicator color={theme.primary} size="small" />
              ) : (
                <RefreshCw size={19} color={theme.primary} />
              )}
            </Pressable>
          }
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.periods}
        >
          {periods.map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setPeriod(item.value)}
              style={[
                styles.period,
                period === item.value && styles.periodSelected,
              ]}
            >
              <Text
                style={[
                  styles.periodText,
                  period === item.value && styles.periodTextSelected,
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <LinearGradient
          colors={["#16483F", "#17343A", "#15262E"]}
          style={styles.revenueCard}
        >
          <View style={styles.cardIcon}>
            <CheckCircle2 size={18} color={theme.cyan} />
          </View>
          <Text style={styles.cardLabel}>FATURAMENTO HOJE</Text>
          <Text style={styles.revenueValue}>{formatBRL(stats.todayRevenue)}</Text>
          <View style={styles.revenueMeta}>
            <Text style={styles.metaPill}>{stats.todayPaidCount} vendas aprovadas</Text>
            <Text style={styles.metaPill}>
              {formatForeign(stats.todayUsd, "USD")} · {formatForeign(stats.todayEur, "EUR")}
            </Text>
          </View>
          <View style={styles.glow} />
        </LinearGradient>

        <Panel style={styles.currencyStrip}>
          <CurrencyMetric label={`Faturamento · ${revenueLabel}`} value={formatBRL(stats.revenue)} />
          <CurrencyMetric label="Internacional · USD" value={formatForeign(stats.revenueUsd, "USD")} />
          <CurrencyMetric label="Internacional · EUR" value={formatForeign(stats.revenueEur, "EUR")} />
          <CurrencyMetric label="Saldo BRL" value={formatBRL(stats.balance)} />
        </Panel>

        <Panel style={styles.conversionCard}>
          <View style={styles.conversionTop}>
            <View>
              <Text style={styles.statLabel}>Conversão de leads</Text>
              <Text style={styles.conversionValue}>{stats.conversion}%</Text>
            </View>
            <View style={styles.conversionIcon}>
              <TrendingUp size={19} color={theme.cyan} />
            </View>
          </View>
          <View style={styles.conversionTrack}>
            <View
              style={[
                styles.conversionFill,
                { width: `${stats.conversion}%` },
              ]}
            />
          </View>
          <Text style={styles.helper}>
            {stats.starts} leads · {stats.paid.length} compras aprovadas no período
          </Text>
        </Panel>

        <View style={styles.statsRow}>
          <Metric icon={Rocket} label="Total de starts" value={String(stats.starts)} />
          <Metric icon={Receipt} label="Ticket médio" value={formatBRL(stats.ticket)} />
        </View>
        <View style={styles.statsRow}>
          <Metric icon={QrCode} label="PIX gerados" value={String(stats.sales.length)} />
          <Metric icon={Wallet} label="PIX pagos" value={String(stats.paid.length)} />
        </View>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Desempenho · {revenueLabel}</Text>
          <TrendingUp size={17} color={theme.primary} />
        </View>
        <ChartPanel
          title="Faturamento em BRL"
          total={formatBRL(stats.revenue)}
          detail={`${stats.paid.length} vendas aprovadas · ${stats.approval}% aprovação`}
          points={stats.chart}
          valueKey="amount"
          color={theme.primary}
          emptyText="Sem faturamento nesse período."
        />
        <ChartPanel
          title="Vendas internacionais"
          total={`${stats.internationalPaidCount} vendas`}
          detail={`${formatForeign(stats.revenueUsd, "USD")} · ${formatForeign(stats.revenueEur, "EUR")}`}
          points={stats.chart}
          valueKey="international"
          color="#F6C453"
          emptyText="Sem vendas internacionais nesse período."
        />

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Acesso rápido</Text>
        </View>
        <View style={styles.shortcuts}>
          <Shortcut href="/gateways" label="Gateways" />
          <Shortcut href="/finance" label="Saldo & saques" />
          <Shortcut href="/receipts" label="Comprovantes" />
          <Shortcut href="/ranking" label="Ranking" />
        </View>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Atividade recente</Text>
          <View style={styles.liveWrap}>
            <View style={styles.liveDot} />
            <Text style={styles.liveLabel}>AO VIVO</Text>
          </View>
        </View>
        <Panel style={styles.feed}>
          {stats.feed.length ? (
            stats.feed.map((item, index) => (
              <View
                key={item.key}
                style={[
                  styles.feedItem,
                  index < stats.feed.length - 1 && styles.feedItemBorder,
                ]}
              >
                <View
                  style={[
                    styles.feedIcon,
                    item.kind === "paid"
                      ? styles.feedPaid
                      : item.kind === "pix"
                        ? styles.feedPix
                        : styles.feedLead,
                  ]}
                >
                  {item.kind === "paid" ? (
                    <CheckCircle2 size={15} color={theme.success} />
                  ) : item.kind === "pix" ? (
                    <QrCode size={15} color={theme.primary} />
                  ) : (
                    <Activity size={15} color={theme.cyan} />
                  )}
                </View>
                <Text style={styles.feedText} numberOfLines={2}>{item.label}</Text>
                <Text style={styles.feedDate}>
                  {new Date(item.at).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.helper}>Nenhuma atividade ainda.</Text>
          )}
        </Panel>
        {dashboardError ? <Text style={styles.error}>{dashboardError}</Text> : null}
        <Text style={styles.syncHint}>
          {dashboardLoading
            ? "Atualizando…"
            : "Dados atualizados automaticamente a cada 30 segundos"}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Rocket;
  label: string;
  value: string;
}) {
  return (
    <Panel style={styles.metric}>
      <Icon size={17} color={theme.primary} />
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.metricValue} numberOfLines={1}>{value}</Text>
    </Panel>
  );
}

function CurrencyMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.currencyMetric}>
      <Text style={styles.currencyLabel} numberOfLines={1}>{label}</Text>
      <Text style={styles.currencyValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

function Shortcut({
  href,
  label,
}: {
  href: "/gateways" | "/finance" | "/receipts" | "/ranking";
  label: string;
}) {
  return (
    <Link href={href} asChild>
      <Pressable style={styles.shortcut}>
        <Text style={styles.shortcutText}>{label}</Text>
        <ArrowUpRight size={14} color={theme.primary} />
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.background },
  content: {
    flexGrow: 1,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 10,
  },
  refresh: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surface,
  },
  periods: { gap: 7, paddingRight: 2 },
  period: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 99,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: theme.surface,
  },
  periodSelected: { backgroundColor: theme.primary, borderColor: theme.primary },
  periodText: { color: theme.muted, fontSize: 11, fontWeight: "600" },
  periodTextSelected: { color: theme.background },
  revenueCard: {
    borderRadius: 20,
    padding: 16,
    minHeight: 150,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#28695E",
  },
  cardIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1A493F",
    marginBottom: 12,
  },
  cardLabel: {
    color: "#C5E7DB",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  revenueValue: {
    color: theme.text,
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.6,
    marginTop: 6,
  },
  revenueMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 12,
    zIndex: 1,
  },
  metaPill: {
    color: "#D7EEE7",
    backgroundColor: "#FFFFFF17",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 30,
    fontSize: 10,
    fontWeight: "600",
    overflow: "hidden",
  },
  glow: {
    position: "absolute",
    right: -65,
    top: -88,
    width: 170,
    height: 170,
    borderRadius: 110,
    backgroundColor: "#68D5B322",
  },
  currencyStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  currencyMetric: { width: "46%", minWidth: 0, gap: 4 },
  currencyLabel: { color: theme.muted, fontSize: 8.5, fontWeight: "600" },
  currencyValue: { color: theme.text, fontSize: 12, fontWeight: "800" },
  conversionCard: { gap: 8, padding: 12 },
  conversionTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  conversionValue: { color: theme.text, fontSize: 22, fontWeight: "800", marginTop: 3 },
  conversionIcon: { width: 33, height: 33, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#153B3A" },
  conversionTrack: { height: 6, borderRadius: 8, backgroundColor: theme.surfaceRaised, overflow: "hidden" },
  conversionFill: { height: "100%", borderRadius: 8, backgroundColor: theme.cyan },
  helper: { color: theme.muted, fontSize: 10.5, lineHeight: 15 },
  statsRow: { flexDirection: "row", gap: 8 },
  metric: { flex: 1, minHeight: 88, justifyContent: "center", padding: 11, gap: 5 },
  statLabel: { color: theme.muted, fontSize: 9, fontWeight: "600" },
  metricValue: { color: theme.text, fontSize: 15, fontWeight: "800" },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  sectionTitle: { color: theme.text, fontSize: 14.5, fontWeight: "700" },
  chartPanel: { paddingHorizontal: 11, paddingTop: 12, paddingBottom: 9 },
  chartHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  chartTitleWrap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7 },
  chartDot: { width: 7, height: 7, borderRadius: 4 },
  chartTitle: { color: theme.text, fontSize: 11.5, fontWeight: "700" },
  chartTotal: { color: theme.text, fontSize: 11, fontWeight: "800" },
  chartDetail: { color: theme.muted, fontSize: 9.5, marginTop: 4 },
  chart: { height: 142, marginTop: 8, position: "relative" },
  chartEmpty: { position: "absolute", top: "44%", alignSelf: "center", color: theme.muted, fontSize: 9 },
  chartLabels: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  chartLabel: { flex: 1, color: theme.muted, fontSize: 8, textAlign: "center" },
  shortcuts: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  shortcut: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: theme.border, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: theme.surface },
  shortcutText: { color: theme.text, fontSize: 10.5, fontWeight: "600" },
  liveWrap: { flexDirection: "row", alignItems: "center" },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.success, marginRight: 4 },
  liveLabel: { color: theme.success, fontSize: 9, fontWeight: "800", letterSpacing: 0.5 },
  feed: { paddingVertical: 2, paddingHorizontal: 10 },
  feedItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9 },
  feedItemBorder: { borderBottomWidth: 1, borderBottomColor: theme.border },
  feedIcon: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  feedPaid: { backgroundColor: "#17382D" },
  feedPix: { backgroundColor: "#473823" },
  feedLead: { backgroundColor: "#153B3A" },
  feedText: { flex: 1, color: theme.text, fontSize: 10.5, lineHeight: 14 },
  feedDate: { color: theme.muted, fontSize: 8.5 },
  error: {
    color: theme.danger,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginVertical: 6,
  },
  syncHint: { color: theme.muted, fontSize: 9.5, textAlign: "center", marginTop: 1 },
});
