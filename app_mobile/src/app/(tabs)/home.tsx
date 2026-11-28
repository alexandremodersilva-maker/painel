import { Fragment, useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  QrCode,
  RefreshCw,
  TrendingUp,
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
  { value: "yesterday", label: "Ontem" },
  { value: "7d", label: "7 dias" },
  { value: "month", label: "1 mês" },
  { value: "all", label: "Tudo" },
] as const;
type Period = (typeof periods)[number]["value"];

type ChartPoint = {
  label: string;
  start: Date;
  end: Date;
  amount: number;
  fees: number;
  paidCount: number;
  pendingCount: number;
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

function isDomestic(transaction: Transaction) {
  return !["USD", "EUR"].includes(transaction.payment_currency ?? "BRL");
}

function getChartPoint(
  transactions: Transaction[],
  start: Date,
  end: Date,
  label: string,
): ChartPoint {
  const paid = transactions.filter((transaction) => {
    if (transaction.status !== "paid") return false;
    const timestamp = new Date(transaction.paid_at ?? transaction.created_at).getTime();
    return timestamp >= start.getTime() && timestamp < end.getTime();
  });
  const domestic = paid.filter(isDomestic);
  const pendingCount = transactions.filter((transaction) => {
    if (transaction.status !== "pending") return false;
    const timestamp = new Date(transaction.created_at).getTime();
    return timestamp >= start.getTime() && timestamp < end.getTime();
  }).length;
  return {
    label,
    start,
    end,
    amount: domestic.reduce((sum, transaction) => sum + transaction.amount_cents, 0),
    fees: domestic.reduce((sum, transaction) => sum + transaction.fee_cents, 0),
    paidCount: paid.length,
    pendingCount,
  };
}

function getChartData(
  period: Period,
  transactions: Transaction[],
  now: Date,
): ChartPoint[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (period === "today" || period === "yesterday") {
    const day = new Date(today);
    if (period === "yesterday") day.setDate(day.getDate() - 1);
    const count = period === "today" ? Math.min(12, Math.floor(now.getHours() / 2) + 1) : 12;
    return Array.from({ length: count }, (_, index) => {
      const start = new Date(day);
      start.setHours(index * 2);
      const end = new Date(start);
      end.setHours(end.getHours() + 2);
      return getChartPoint(
        transactions,
        start,
        period === "today" && end > now ? new Date(now.getTime() + 1) : end,
        `${String(index * 2).padStart(2, "0")}h`,
      );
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
      return getChartPoint(
        transactions,
        start,
        end,
        period === "7d"
          ? start.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")
          : String(start.getDate()).padStart(2, "0"),
      );
    });
  }

  const timestamps = transactions.map((transaction) =>
    new Date(transaction.created_at).getTime(),
  ).filter(Number.isFinite);
  const earliest = timestamps.length ? new Date(Math.min(...timestamps)) : today;
  const firstMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
  const monthCount = Math.max(1,
    (today.getFullYear() - firstMonth.getFullYear()) * 12 +
    today.getMonth() - firstMonth.getMonth() + 1,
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
    return getChartPoint(
      transactions,
      start,
      end,
      start.getTime() === lastMonth.getTime()
        ? startLabel
        : `${startLabel}–${endLabel}`,
    );
  });
}

function getPeriodRange(period: Period, transactions: Transaction[], now: Date) {
  const end = new Date(now.getTime() + 1);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (period === "today") return { start: today, end };
  if (period === "yesterday") {
    const start = new Date(today);
    start.setDate(start.getDate() - 1);
    return { start, end: today };
  }
  if (period === "7d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { start, end };
  }
  if (period === "month") return { start: new Date(today.getFullYear(), today.getMonth(), 1), end };
  const timestamps = transactions.map((transaction) =>
    new Date(transaction.created_at).getTime(),
  ).filter(Number.isFinite);
  const start = timestamps.length ? new Date(Math.min(...timestamps)) : new Date(today);
  start.setHours(0, 0, 0, 0);
  return { start, end };
}

function makeLinePath(values: number[], maximum = Math.max(...values, 1)) {
  const width = 344;
  const left = 8;
  const top = 14;
  const bottom = 132;
  const points = values.map((value, index) => ({
    x: left + (values.length > 1 ? (index / (values.length - 1)) * width : width / 2),
    y: bottom - (value / maximum) * (bottom - top),
  }));
  const line = points.map((point, index) =>
    `${index === 0 ? "M" : "L"}${point.x},${point.y}`,
  ).join(" ");
  const area = `${line} L${points[points.length - 1]?.x ?? left},${bottom} L${points[0]?.x ?? left},${bottom} Z`;
  return { line, area, last: points[points.length - 1], points };
}

function TrendChart({
  series,
  height = 88,
  showGrid = false,
  pointLabels,
  selectedIndex,
  onPointPress,
}: {
  series: { values: number[]; color: string }[];
  height?: number;
  showGrid?: boolean;
  pointLabels?: string[];
  selectedIndex?: number;
  onPointPress?: (index: number) => void;
}) {
  const maximum = Math.max(...series.flatMap((item) => item.values), 1);
  const selectedSeriesPath =
    selectedIndex === undefined || !series[0]
      ? null
      : makeLinePath(series[0].values, maximum);
  return (
    <View style={[styles.trendChart, { height }]}>
      <Svg width="100%" height="100%" viewBox="0 0 360 150" preserveAspectRatio="none">
        {showGrid
          ? [26, 62, 98, 132].map((y) => (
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
            ))
          : null}
        {series.map((item) => {
          const path = makeLinePath(item.values, maximum);
          return (
            <Fragment key={item.color}>
              {showGrid ? <Path d={path.area} fill={item.color} fillOpacity={0.08} /> : null}
              <Path
                d={path.line}
                fill="none"
                stroke={item.color}
                strokeWidth={showGrid ? "3" : "4"}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {path.last ? <Circle cx={path.last.x} cy={path.last.y} r="5" fill={item.color} /> : null}
            </Fragment>
          );
        })}
        {selectedIndex !== undefined && selectedSeriesPath?.points[selectedIndex] ? (
          <Line
            x1={selectedSeriesPath.points[selectedIndex].x}
            y1="12"
            x2={selectedSeriesPath.points[selectedIndex].x}
            y2="136"
            stroke={theme.cyan}
            strokeWidth="1.5"
            strokeDasharray="3 4"
          />
        ) : null}
        {selectedIndex !== undefined && selectedSeriesPath?.points[selectedIndex] ? (
          <Circle
            cx={selectedSeriesPath.points[selectedIndex].x}
            cy={selectedSeriesPath.points[selectedIndex].y}
            r="6"
            fill={theme.cyan}
          />
        ) : null}
      </Svg>
      {pointLabels && onPointPress ? (
        <View style={styles.chartTouchTargets}>
          {pointLabels.map((label, index) => (
            <Pressable
              key={`${label}-${index}`}
              style={styles.chartTouchTarget}
              onPress={() => onPointPress(index)}
              accessibilityRole="button"
              accessibilityLabel={label}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function SummaryCard({
  label,
  value,
  detail,
  points,
  color,
  hidden,
  onToggle,
}: {
  label: string;
  value: string;
  detail: string;
  points: number[];
  color: string;
  hidden: boolean;
  onToggle: () => void;
}) {
  return (
    <Panel style={styles.summaryCard}>
      <View style={styles.summaryHeading}>
        <View style={[styles.chartDot, { backgroundColor: color }]} />
        <Text style={styles.summaryLabel} numberOfLines={1}>{label}</Text>
        <Pressable onPress={onToggle} accessibilityLabel={hidden ? "Mostrar valor" : "Ocultar valor"}>
          {hidden ? <EyeOff size={16} color={theme.cyan} /> : <Eye size={16} color={theme.cyan} />}
        </Pressable>
      </View>
      <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit>
        {hidden ? "••••••" : value}
      </Text>
      <Text style={styles.summaryDetail} numberOfLines={1}>{detail}</Text>
      <TrendChart series={[{ values: points, color }]} height={42} />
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
  const [valuesHidden, setValuesHidden] = useState(false);
  const [chartMetric, setChartMetric] = useState<"amount" | "fees" | "net">("amount");
  const [period, setPeriod] = useState<Period>("today");
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshDashboard();
    }, [refreshDashboard]),
  );

  const stats = useMemo(() => {
    const now = new Date();
    const transactions = dashboard?.transactions ?? [];
    const range = getPeriodRange(period, transactions, now);
    const paid = transactions.filter((transaction) => {
      if (transaction.status !== "paid") return false;
      const timestamp = new Date(transaction.paid_at ?? transaction.created_at).getTime();
      return timestamp >= range.start.getTime() && timestamp < range.end.getTime();
    });
    const domesticPaid = paid.filter(isDomestic);
    const pending = transactions.filter((transaction) => {
      if (transaction.status !== "pending") return false;
      const timestamp = new Date(transaction.created_at).getTime();
      return timestamp >= range.start.getTime() && timestamp < range.end.getTime();
    });
    const revenue = domesticPaid.reduce((sum, transaction) => sum + transaction.amount_cents, 0);
    const fees = domesticPaid.reduce((sum, transaction) => sum + transaction.fee_cents, 0);
    const chart = getChartData(period, transactions, now);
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
      chart,
      periodRevenue: revenue,
      periodFees: fees,
      periodProfit: revenue - fees,
      paidCount: paid.length,
      pendingCount: pending.length,
      periodLabel: periods.find((item) => item.value === period)?.label ?? "Hoje",
      feed,
    };
  }, [dashboard, period]);

  const firstName = session?.user.email?.split("@")[0] || "você";
  const selectedChartPoint =
    selectedPointIndex === null ? null : stats.chart[selectedPointIndex] ?? null;
  const detailRange = useMemo(() => {
    if (period === "today" || period === "yesterday") {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      if (period === "yesterday") start.setDate(start.getDate() - 1);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      return { start, end };
    }
    if (selectedChartPoint) {
      return { start: selectedChartPoint.start, end: selectedChartPoint.end };
    }
    return null;
  }, [period, selectedChartPoint]);
  const salesDetail = useMemo(() => {
    if (!detailRange) return null;
    const transactions = dashboard?.transactions ?? [];
    const paid = transactions.filter((transaction) => {
      if (transaction.status !== "paid") return false;
      const timestamp = new Date(transaction.paid_at ?? transaction.created_at).getTime();
      return timestamp >= detailRange.start.getTime() && timestamp < detailRange.end.getTime();
    });
    const brl = paid.filter(isDomestic);
    const pendingCount = transactions.filter((transaction) => {
      if (transaction.status !== "pending") return false;
      const timestamp = new Date(transaction.created_at).getTime();
      return timestamp >= detailRange.start.getTime() && timestamp < detailRange.end.getTime();
    }).length;
    return {
      brlAmount: brl.reduce((sum, transaction) => sum + transaction.amount_cents, 0),
      brlCount: brl.length,
      usdAmount: paid
        .filter((transaction) => transaction.payment_currency === "USD")
        .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0),
      usdCount: paid.filter((transaction) => transaction.payment_currency === "USD").length,
      eurAmount: paid
        .filter((transaction) => transaction.payment_currency === "EUR")
        .reduce((sum, transaction) => sum + (transaction.provider_amount_minor ?? 0), 0),
      eurCount: paid.filter((transaction) => transaction.payment_currency === "EUR").length,
      pendingCount,
    };
  }, [dashboard, detailRange]);
  const selectedDateLabel =
    period === "today"
      ? "hoje"
      : period === "yesterday"
        ? "ontem"
        : selectedChartPoint
          ? period === "all"
            ? selectedChartPoint.label
            : selectedChartPoint.start.toLocaleDateString("pt-BR", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })
          : "";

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
              onPress={() => {
                setPeriod(item.value);
                setSelectedPointIndex(null);
              }}
              style={[styles.period, period === item.value && styles.periodSelected]}
              accessibilityRole="button"
              accessibilityState={{ selected: period === item.value }}
            >
              <Text style={[styles.periodText, period === item.value && styles.periodTextSelected]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Panel style={styles.todayCard}>
          <View style={styles.todayHeading}>
            <View style={styles.todayTitleWrap}>
              <Text style={styles.todayTitle}>
                {period === "today"
                  ? "Faturamento hoje"
                  : period === "yesterday"
                    ? "Faturamento ontem"
                    : `Faturamento · ${stats.periodLabel}`}
              </Text>
              <View style={styles.todayBadge}>
                <TrendingUp size={12} color={theme.success} />
                <Text style={styles.todayBadgeText}>ao vivo</Text>
              </View>
            </View>
            <Pressable
              onPress={() => setValuesHidden((hidden) => !hidden)}
              accessibilityLabel={valuesHidden ? "Mostrar valores" : "Ocultar valores"}
            >
              {valuesHidden ? <EyeOff size={17} color={theme.cyan} /> : <Eye size={17} color={theme.cyan} />}
            </Pressable>
          </View>
          <Text style={styles.todayValue}>
            {valuesHidden ? "••••••" : formatBRL(stats.periodRevenue)}
          </Text>
          <Text style={styles.todayDetail}>
            {stats.paidCount} vendas aprovadas · {stats.pendingCount} pendentes no período
          </Text>
          <TrendChart
            series={[
              { values: stats.chart.map((point) => point.amount), color: theme.primary },
              { values: stats.chart.map((point) => point.fees), color: "#F6C453" },
            ]}
            height={90}
          />
          <View style={styles.todayTotals}>
            <View style={styles.todayTotal}>
              <Text style={styles.todayTotalLabel}>Lucro no período</Text>
              <Text style={[styles.todayTotalValue, { color: theme.cyan }]}>
                {valuesHidden ? "••••••" : formatBRL(stats.periodProfit)}
              </Text>
              <Text style={styles.todayTotalDetail}>receita menos taxas</Text>
            </View>
            <View style={styles.todayTotal}>
              <Text style={styles.todayTotalLabel}>Despesas no período</Text>
              <Text style={styles.todayTotalValue}>
                {valuesHidden ? "••••••" : formatBRL(stats.periodFees)}
              </Text>
              <Text style={styles.todayTotalDetail}>taxas de gateway</Text>
            </View>
          </View>
        </Panel>

        <View style={styles.summaryGrid}>
          <SummaryCard
            label={`Faturamento · ${stats.periodLabel}`}
            value={formatBRL(stats.periodRevenue)}
            detail={`${stats.paidCount} vendas aprovadas`}
            points={stats.chart.map((point) => point.amount)}
            color="#19D7C2"
            hidden={valuesHidden}
            onToggle={() => setValuesHidden((hidden) => !hidden)}
          />
          <SummaryCard
            label="Lucro líquido"
            value={formatBRL(stats.periodProfit)}
            detail="receita menos taxas"
            points={stats.chart.map((point) => point.amount - point.fees)}
            color="#FFB51B"
            hidden={valuesHidden}
            onToggle={() => setValuesHidden((hidden) => !hidden)}
          />
          <SummaryCard
            label="Vendas pagas"
            value={String(stats.paidCount)}
            detail="no período selecionado"
            points={stats.chart.map((point) => point.paidCount)}
            color="#8BC6E8"
            hidden={valuesHidden}
            onToggle={() => setValuesHidden((hidden) => !hidden)}
          />
          <SummaryCard
            label="Pendentes"
            value={String(stats.pendingCount)}
            detail="no período selecionado"
            points={stats.chart.map((point) => point.pendingCount)}
            color="#E4D923"
            hidden={valuesHidden}
            onToggle={() => setValuesHidden((hidden) => !hidden)}
          />
        </View>

        <Panel style={styles.monthChartPanel}>
          <Text style={styles.monthChartTitle}>
            Receita × despesas — {period === "all" ? "histórico completo" : stats.periodLabel}
          </Text>
          <View style={styles.monthTotals}>
            <Text style={styles.monthTotalText}>
              Receita {valuesHidden ? "••••••" : formatBRL(stats.periodRevenue)}
            </Text>
            <Text style={styles.monthTotalText}>
              Taxas {valuesHidden ? "••••••" : formatBRL(stats.periodFees)}
            </Text>
          </View>
          <Text style={styles.monthBalance}>
            Saldo {valuesHidden ? "••••••" : formatBRL(stats.periodProfit)} · despesas incluem taxas de gateway registradas
          </Text>
          <View style={styles.chartOptions}>
            {([
              ["amount", "Receita", theme.primary],
              ["fees", "Despesas", "#F18473"],
              ["net", "Saldo", "#F6C453"],
            ] as const).map(([key, label, color]) => (
              <Pressable
                key={key}
                onPress={() => setChartMetric(key)}
                style={[styles.chartOption, chartMetric === key && styles.chartOptionSelected]}
              >
                <View style={[styles.chartDot, { backgroundColor: color }]} />
                <Text style={[styles.chartOptionText, chartMetric === key && styles.chartOptionTextSelected]}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <TrendChart
            series={[
              {
                values: stats.chart.map((point) =>
                  chartMetric === "amount"
                    ? point.amount
                    : chartMetric === "fees"
                      ? point.fees
                      : point.amount - point.fees,
                ),
                color: chartMetric === "amount" ? theme.primary : chartMetric === "fees" ? "#F18473" : "#F6C453",
              },
            ]}
            height={142}
            showGrid
            pointLabels={stats.chart.map((point) => `Selecionar ${point.label}`)}
            selectedIndex={selectedPointIndex ?? undefined}
            onPointPress={setSelectedPointIndex}
          />
          <View style={styles.monthAxis}>
            {stats.chart.map((point, index) => (
              <Text key={point.label} style={styles.monthAxisLabel}>
                {stats.chart.length <= 8 ||
                index === 0 ||
                (index + 1) % Math.ceil(stats.chart.length / 5) === 0 ||
                index === stats.chart.length - 1
                  ? point.label
                  : ""}
              </Text>
            ))}
          </View>
          {period !== "today" && period !== "yesterday" ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chartPointList}
            >
              {stats.chart.map((point, index) => (
                <Pressable
                  key={`${point.label}-${index}`}
                  onPress={() => setSelectedPointIndex(index)}
                  style={[
                    styles.chartPointButton,
                    selectedPointIndex === index && styles.chartPointButtonSelected,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Ver vendas de ${point.label}`}
                  accessibilityState={{ selected: selectedPointIndex === index }}
                >
                  <Text
                    style={[
                      styles.chartPointButtonText,
                      selectedPointIndex === index && styles.chartPointButtonTextSelected,
                    ]}
                  >
                    {point.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </Panel>
        {salesDetail ? (
          <Panel style={styles.salesDetailPanel}>
            <Text style={styles.monthChartTitle}>Vendas de {selectedDateLabel}</Text>
            <Text style={styles.salesDetailIntro}>
              Resumo de vendas aprovadas por moeda; sem exibir a lista de transações.
            </Text>
            <View style={styles.salesCurrencyRow}>
              <View style={[styles.chartDot, { backgroundColor: theme.primary }]} />
              <Text style={styles.salesCurrencyName}>BRL</Text>
              <Text style={styles.salesCurrencyCount}>{salesDetail.brlCount} vendas</Text>
              <Text style={styles.salesCurrencyAmount}>
                {valuesHidden ? "••••••" : formatBRL(salesDetail.brlAmount)}
              </Text>
            </View>
            <View style={styles.salesCurrencyRow}>
              <View style={[styles.chartDot, { backgroundColor: "#8BC6E8" }]} />
              <Text style={styles.salesCurrencyName}>USD</Text>
              <Text style={styles.salesCurrencyCount}>{salesDetail.usdCount} vendas</Text>
              <Text style={styles.salesCurrencyAmount}>
                {valuesHidden ? "••••••" : formatForeign(salesDetail.usdAmount, "USD")}
              </Text>
            </View>
            <View style={styles.salesCurrencyRow}>
              <View style={[styles.chartDot, { backgroundColor: "#FFB51B" }]} />
              <Text style={styles.salesCurrencyName}>EUR</Text>
              <Text style={styles.salesCurrencyCount}>{salesDetail.eurCount} vendas</Text>
              <Text style={styles.salesCurrencyAmount}>
                {valuesHidden ? "••••••" : formatForeign(salesDetail.eurAmount, "EUR")}
              </Text>
            </View>
            <Text style={styles.salesPending}>
              {salesDetail.pendingCount} vendas pendentes nesse período
            </Text>
          </Panel>
        ) : null}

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
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.surface,
  },
  periodSelected: { backgroundColor: theme.primary, borderColor: theme.primary },
  periodText: { color: theme.muted, fontSize: 11, fontWeight: "600" },
  periodTextSelected: { color: theme.background },
  helper: { color: theme.muted, fontSize: 10.5, lineHeight: 15 },
  todayCard: { borderRadius: 20, paddingHorizontal: 15, paddingTop: 14, paddingBottom: 12 },
  todayHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  todayTitleWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  todayTitle: { color: theme.text, fontSize: 13, fontWeight: "700" },
  todayBadge: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: 20, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: "#17382D" },
  todayBadgeText: { color: theme.success, fontSize: 9, fontWeight: "700" },
  todayValue: { color: theme.text, fontSize: 30, fontWeight: "800", letterSpacing: -0.6, marginTop: 8 },
  todayDetail: { color: theme.muted, fontSize: 10.5, marginTop: 3 },
  trendChart: { width: "100%", marginTop: 5, position: "relative" },
  chartTouchTargets: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" },
  chartTouchTarget: { flex: 1 },
  todayTotals: { flexDirection: "row", gap: 14, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10, marginTop: 3 },
  todayTotal: { flex: 1, gap: 3 },
  todayTotalLabel: { color: theme.muted, fontSize: 10.5, fontWeight: "600" },
  todayTotalValue: { color: theme.text, fontSize: 16, fontWeight: "800" },
  todayTotalDetail: { color: theme.muted, fontSize: 9.5 },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  summaryCard: { width: "48.5%", minHeight: 148, padding: 10, overflow: "hidden" },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 6 },
  chartDot: { width: 7, height: 7, borderRadius: 4 },
  summaryLabel: { flex: 1, color: theme.text, fontSize: 10.5, fontWeight: "700" },
  summaryValue: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 10 },
  summaryDetail: { color: theme.muted, fontSize: 9, marginTop: 3 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  sectionTitle: { color: theme.text, fontSize: 14.5, fontWeight: "700" },
  monthChartPanel: { paddingHorizontal: 12, paddingTop: 13, paddingBottom: 10, gap: 5 },
  monthChartTitle: { color: theme.text, fontSize: 13, fontWeight: "800" },
  monthTotals: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 3 },
  monthTotalText: { color: theme.text, fontSize: 10, fontWeight: "700" },
  monthBalance: { color: theme.muted, fontSize: 9, lineHeight: 13 },
  chartOptions: { flexDirection: "row", justifyContent: "space-between", gap: 5, marginTop: 5 },
  chartOption: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: "transparent", borderRadius: 10, paddingVertical: 7, backgroundColor: theme.surfaceRaised },
  chartOptionSelected: { borderColor: theme.border, backgroundColor: "#1B343A" },
  chartOptionText: { color: theme.muted, fontSize: 9, fontWeight: "600" },
  chartOptionTextSelected: { color: theme.text },
  monthAxis: { flexDirection: "row", justifyContent: "space-between" },
  monthAxisLabel: { flex: 1, color: theme.muted, fontSize: 8, textAlign: "center" },
  chartPointList: { gap: 6, paddingTop: 6, paddingBottom: 2 },
  chartPointButton: { minWidth: 42, alignItems: "center", borderWidth: 1, borderColor: theme.border, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 7, backgroundColor: theme.surfaceRaised },
  chartPointButtonSelected: { borderColor: theme.primary, backgroundColor: "#17382D" },
  chartPointButtonText: { color: theme.muted, fontSize: 9.5, fontWeight: "700" },
  chartPointButtonTextSelected: { color: theme.primary },
  salesDetailPanel: { paddingHorizontal: 12, paddingVertical: 13, gap: 8 },
  salesDetailIntro: { color: theme.muted, fontSize: 9.5, lineHeight: 14 },
  salesCurrencyRow: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 9 },
  salesCurrencyName: { width: 35, color: theme.text, fontSize: 11, fontWeight: "800" },
  salesCurrencyCount: { flex: 1, color: theme.muted, fontSize: 10 },
  salesCurrencyAmount: { color: theme.text, fontSize: 11, fontWeight: "800" },
  salesPending: { color: theme.muted, fontSize: 9.5, marginTop: 2 },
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
