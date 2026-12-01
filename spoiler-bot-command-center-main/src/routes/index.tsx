import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  ChartNoAxesCombined,
  DollarSign,
  Globe2,
  LayoutDashboard,
  LogOut,
  LockKeyhole,
  Megaphone,
  MousePointer2,
  ShoppingCart,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardData } from "@/lib/marketing-dashboard.types";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Dashboard | TigerBot" },
      { name: "description", content: "Acompanhe seus resultados de marketing em tempo real." },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: DashboardPage,
});

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const number = new Intl.NumberFormat("pt-BR");
const sourceColors = ["#9333ea", "#06d6a0", "#168bff", "#9d63ff", "#22c55e"];

function DashboardPage() {
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: ["account-session"],
    queryFn: async () => {
      const response = await fetch("/api/account/session", { cache: "no-store" });
      if (response.status === 401) return { status: "signedOut" as const };
      if (!response.ok) throw new Error("Não foi possível verificar sua aprovação.");
      return (await response.json()) as {
        status: "approved";
        name: string;
        isAdmin: boolean;
      };
    },
    retry: false,
  });

  if (session.isPending) {
    return (
      <main className="account-access-page">
        <p>Verificando seu acesso…</p>
      </main>
    );
  }
  if (session.isError) {
    return (
      <main className="account-access-page">
        <div className="account-access-card">
          <LockKeyhole />
          <h1>Não foi possível abrir o painel</h1>
          <p role="alert">{session.error.message}</p>
          <button
            type="button"
            className="admin-primary-button"
            onClick={() => void session.refetch()}
          >
            Tentar novamente
          </button>
        </div>
      </main>
    );
  }
  if (session.data.status === "signedOut") {
    return (
      <AccountAccess
        onAuthenticated={() => queryClient.invalidateQueries({ queryKey: ["account-session"] })}
      />
    );
  }

  const approvedSession = session.data;
  return (
    <DashboardView
      accountName={approvedSession.name}
      isAdmin={approvedSession.isAdmin}
      onLogout={async () => {
        const path = approvedSession.isAdmin ? "/api/admin/session" : "/api/account/session";
        const response = await fetch(path, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
        });
        if (!response.ok) throw new Error("Não foi possível encerrar a sessão.");
        await queryClient.invalidateQueries({ queryKey: ["account-session"] });
      }}
    />
  );
}

function AccountAccess({ onAuthenticated }: { onAuthenticated: () => void | Promise<void> }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [notice, setNotice] = useState<"pending" | "rejected" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    if (mode === "register" && password !== formData.get("confirmPassword")) {
      setError("As senhas não conferem.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(
        mode === "register" ? "/api/account/register" : "/api/account/session",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formData.get("name"),
            email: formData.get("email"),
            password,
          }),
        },
      );
      const result = (await response.json()) as { status?: string; error?: string };
      if (response.status === 403 && result.status === "pending") {
        setNotice("pending");
        return;
      }
      if (response.status === 403 && result.status === "rejected") {
        setNotice("rejected");
        return;
      }
      if (!response.ok) throw new Error(result.error ?? "Não foi possível concluir o acesso.");
      if (mode === "register") {
        setNotice("pending");
        return;
      }
      await onAuthenticated();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Não foi possível concluir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="account-access-page">
      <section className="account-access-card">
        <img src="/tigerbot-logo.png" alt="TigerBot" />
        <p className="eyebrow">PAINEL DE RESULTADOS</p>
        <h1>
          {notice
            ? "Cadastro em análise"
            : mode === "register"
              ? "Criar conta"
              : "Entrar no painel"}
        </h1>
        {notice ? (
          <div className={`account-notice ${notice}`} role="status">
            <ShieldCheck />
            <p>
              {notice === "pending"
                ? "Recebemos seu cadastro. O acesso será liberado depois da aprovação do administrador."
                : "Esse cadastro não foi aprovado. Fale com o administrador para solicitar uma nova análise."}
            </p>
            <button type="button" onClick={() => setNotice(null)}>
              Voltar para entrada
            </button>
          </div>
        ) : (
          <>
            <p className="account-access-description">
              {mode === "register"
                ? "Crie seu acesso. A conta fica aguardando aprovação do administrador."
                : "Entre com a conta que já foi aprovada pelo administrador."}
            </p>
            <div className="account-access-tabs" role="tablist" aria-label="Acesso à conta">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={mode === "login" ? "active" : ""}
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                Entrar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                className={mode === "register" ? "active" : ""}
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
              >
                Criar conta
              </button>
            </div>
            <form className="account-access-form" onSubmit={(event) => void submit(event)}>
              {mode === "register" && (
                <label>
                  Nome
                  <input
                    name="name"
                    type="text"
                    autoComplete="name"
                    minLength={2}
                    maxLength={100}
                    required
                  />
                </label>
              )}
              <label>
                E-mail
                <input name="email" type="email" autoComplete="email" maxLength={254} required />
              </label>
              <label>
                Senha
                <input
                  name="password"
                  type="password"
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  minLength={mode === "register" ? 8 : 1}
                  maxLength={128}
                  required
                />
              </label>
              {mode === "register" && (
                <label>
                  Confirmar senha
                  <input
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </label>
              )}
              {error && (
                <p className="admin-error" role="alert">
                  {error}
                </p>
              )}
              <button className="admin-primary-button" type="submit" disabled={busy}>
                {mode === "register" ? <UserPlus /> : <LockKeyhole />}
                {busy ? "Aguarde…" : mode === "register" ? "Enviar cadastro" : "Entrar"}
              </button>
            </form>
          </>
        )}
        <Link to="/admin" className="account-admin-link">
          Acesso do administrador
        </Link>
      </section>
    </main>
  );
}

function DashboardView({
  accountName,
  isAdmin,
  onLogout,
}: {
  accountName: string;
  isAdmin: boolean;
  onLogout: () => Promise<void>;
}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [logoutError, setLogoutError] = useState("");
  const dashboard = useQuery({
    queryKey: ["marketing-dashboard", days],
    queryFn: async () => {
      const response = await fetch(`/api/dashboard?days=${days}`);
      if (!response.ok) throw new Error("Os dados do painel não puderam ser carregados.");
      return (await response.json()) as DashboardData;
    },
    refetchInterval: 30_000,
  });
  const data = dashboard.data;
  const metrics = data?.metrics;

  return (
    <main className="marketing-app">
      <aside className="marketing-sidebar">
        <Link to="/" className="marketing-brand" aria-label="TigerBot dashboard">
          <img src="/tigerbot-logo.png" alt="TigerBot" />
          <span>
            <strong>TIGERBOT</strong>
            <small>PAINEL DE RESULTADOS</small>
          </span>
        </Link>
        <nav className="marketing-nav" aria-label="Navegação do painel">
          <a className="active" href="#inicio">
            <LayoutDashboard /> Dashboard
          </a>
          <a href="#pix">
            <ShoppingCart /> Pix
          </a>
          <a href="#fontes">
            <Megaphone /> Fontes
          </a>
          <a href="#conversao">
            <ChartNoAxesCombined /> Conversão
          </a>
        </nav>
        <div className="marketing-sidebar-foot">
          <span className="status-dot" />
          <span>Dados atualizados automaticamente</span>
          <Link to="/admin" className="admin-entry">
            Acesso administrativo
          </Link>
        </div>
      </aside>

      <section className="marketing-main" id="inicio">
        <header className="marketing-header">
          <div className="marketing-welcome">
            <p className="eyebrow">VISÃO GERAL</p>
            <h1>
              Olá, {accountName}! <span aria-hidden="true">👋</span>
            </h1>
            <p>Acompanhe seus resultados em tempo real.</p>
          </div>
          <div className="marketing-header-actions">
            <label className="period-picker">
              <CalendarDays aria-hidden="true" />
              <span className="sr-only">Período</span>
              <select
                value={days}
                onChange={(event) => setDays(Number(event.target.value) as 7 | 30 | 90)}
              >
                <option value={7}>Últimos 7 dias</option>
                <option value={30}>Últimos 30 dias</option>
                <option value={90}>Últimos 90 dias</option>
              </select>
            </label>
            <Link to="/admin" className="admin-shortcut" aria-label="Abrir área administrativa">
              {isAdmin ? "A" : accountName.slice(0, 1).toUpperCase()}
            </Link>
            <button
              type="button"
              className="user-logout"
              aria-label="Sair da conta"
              title="Sair"
              onClick={() => {
                void onLogout().catch((error: unknown) =>
                  setLogoutError(error instanceof Error ? error.message : "Não foi possível sair."),
                );
              }}
            >
              <LogOut />
            </button>
          </div>
        </header>

        {dashboard.isError ? (
          <div className="dashboard-error" role="alert">
            <strong>Não foi possível carregar as métricas.</strong>
            <span>{dashboard.error.message}</span>
            <button type="button" onClick={() => void dashboard.refetch()}>
              Tentar novamente
            </button>
          </div>
        ) : (
          <>
            <section className="metric-grid" aria-label="Indicadores de pagamentos">
              <MetricCard
                icon={<ShoppingCart />}
                label="Pix gerados"
                value={metrics ? number.format(metrics.pixGenerated) : "—"}
                trend="No período"
                tone="purple"
                id="pix"
              />
              <MetricCard
                icon={<CalendarDays />}
                label="Pix não pagos"
                value={metrics ? number.format(metrics.pixUnpaid) : "—"}
                trend="Aguardando confirmação"
                tone="amber"
              />
              <MetricCard
                icon={<BadgeCheck />}
                label="Pagamentos confirmados"
                value={metrics ? number.format(metrics.confirmedPayments) : "—"}
                trend="No período"
                tone="green"
              />
              <MetricCard
                icon={<ChartNoAxesCombined />}
                label="Conversão Pix"
                value={
                  metrics
                    ? `${metrics.pixConversion.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`
                    : "—"
                }
                trend="Confirmados ÷ gerados"
                tone="blue"
              />
            </section>

            {dashboard.isPending ? (
              <div className="dashboard-loading" aria-live="polite">
                Carregando seus resultados…
              </div>
            ) : (
              <>
                <section className="dashboard-middle">
                  <article className="panel performance-panel">
                    <PanelHeading
                      icon={<ChartNoAxesCombined />}
                      title="Pix gerados x confirmados"
                      detail={`${days} dias`}
                    />
                    <div className="chart-legend">
                      <span>
                        <i className="legend-purple" /> Pix gerados
                      </span>
                      <span>
                        <i className="legend-green" /> Confirmados
                      </span>
                    </div>
                    <div className="performance-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={data?.chart ?? []}
                          margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="pix-fill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#9333ea" stopOpacity={0.28} />
                              <stop offset="100%" stopColor="#9333ea" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="sales-fill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#06d6a0" stopOpacity={0.2} />
                              <stop offset="100%" stopColor="#06d6a0" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="rgba(174, 170, 214, .12)" vertical />
                          <XAxis
                            dataKey="day"
                            tickFormatter={(value: string) => value.slice(8)}
                            tick={{ fill: "#9998ae", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={24}
                          />
                          <YAxis
                            tick={{ fill: "#9998ae", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            allowDecimals={false}
                          />
                          <Tooltip
                            contentStyle={{
                              background: "#171426",
                              border: "1px solid #302b45",
                              borderRadius: 12,
                              color: "#f8f7ff",
                            }}
                            labelFormatter={(value) =>
                              new Date(`${String(value)}T12:00:00`).toLocaleDateString("pt-BR")
                            }
                          />
                          <Area
                            type="monotone"
                            dataKey="pixGenerated"
                            name="Pix gerados"
                            stroke="#a855f7"
                            strokeWidth={2.5}
                            fill="url(#pix-fill)"
                          />
                          <Area
                            type="monotone"
                            dataKey="confirmedPayments"
                            name="Pagamentos confirmados"
                            stroke="#06d6a0"
                            strokeWidth={2.5}
                            fill="url(#sales-fill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </article>

                  <article className="panel conversion-panel" id="conversao">
                    <PanelHeading
                      icon={<ChartNoAxesCombined />}
                      title="Taxa de conversão"
                      detail="Confirmados ÷ gerados"
                    />
                    <ConversionRow
                      icon={<MousePointer2 />}
                      label="Brasil"
                      value={metrics?.brConversion ?? 0}
                      tone="purple"
                    />
                    <ConversionRow
                      icon={<Globe2 />}
                      label="Gringa"
                      value={metrics?.internationalConversion ?? 0}
                      tone="blue"
                    />
                    <p className="conversion-note">
                      Conversão calculada por região no período selecionado.
                    </p>
                  </article>
                </section>

                <section className="dashboard-bottom">
                  <article className="panel sources-panel" id="fontes">
                    <PanelHeading
                      icon={<Megaphone />}
                      title="Pagamentos por origem"
                      detail="Confirmados"
                    />
                    {data?.sources.length ? (
                      <div className="source-list">
                        {data.sources.slice(0, 5).map((source, index) => {
                          const share = metrics?.confirmedPayments
                            ? (source.payments / metrics.confirmedPayments) * 100
                            : 0;
                          return (
                            <div className="source-item" key={source.name}>
                              <span
                                className="source-marker"
                                style={{ background: sourceColors[index % sourceColors.length] }}
                              />
                              <span className="source-name">{source.name}</span>
                              <span className="source-bar">
                                <i
                                  style={{
                                    width: `${share}%`,
                                    background: sourceColors[index % sourceColors.length],
                                  }}
                                />
                              </span>
                              <strong>
                                {share.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <EmptyState>
                        As origens aparecem quando houver pagamentos confirmados.
                      </EmptyState>
                    )}
                    {logoutError && (
                      <p className="admin-error" role="alert">
                        {logoutError}
                      </p>
                    )}
                  </article>

                  <article className="panel recent-panel">
                    <PanelHeading
                      icon={<ShoppingCart />}
                      title="Pix recentes"
                      detail={`${number.format(metrics?.confirmedPayments ?? 0)} confirmados`}
                    />
                    {data?.recentSales.length ? (
                      <ul className="recent-sales">
                        {data.recentSales.slice(0, 5).map((sale) => (
                          <li key={sale.id}>
                            <span className={`sale-status ${sale.status}`}>
                              {sale.status === "approved" ? <BadgeCheck /> : <CalendarDays />}
                            </span>
                            <span className="sale-description">
                              <strong>
                                {sale.status === "approved"
                                  ? "Pagamento confirmado"
                                  : "Pix gerado · não pago"}
                              </strong>
                              <small>
                                {new Date(sale.created_at).toLocaleDateString("pt-BR")} ·{" "}
                                {sale.source}
                              </small>
                            </span>
                            <b>{money.format(sale.amount_cents / 100)}</b>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <EmptyState>Os Pix registrados aparecerão aqui.</EmptyState>
                    )}
                  </article>

                  <article className="panel finance-panel">
                    <PanelHeading
                      icon={<DollarSign />}
                      title="Resumo financeiro"
                      detail="Período"
                    />
                    <div className="finance-row">
                      <span>Pagamentos confirmados</span>
                      <strong>{money.format((metrics?.revenueCents ?? 0) / 100)}</strong>
                    </div>
                    <div className="finance-row">
                      <span>Investimento</span>
                      <strong>{money.format((metrics?.investmentCents ?? 0) / 100)}</strong>
                    </div>
                    <div className="profit-highlight">
                      <span>
                        <ChartNoAxesCombined />
                        <small>Lucro no período</small>
                      </span>
                      <strong>{money.format((metrics?.profitCents ?? 0) / 100)}</strong>
                    </div>
                  </article>
                </section>
              </>
            )}
          </>
        )}

        <footer className="marketing-footer">
          <span>
            <span className="status-dot" /> Atualização automática a cada 30 segundos
          </span>
          <Link to="/admin">
            Gerenciar painel <ArrowUpRight />
          </Link>
        </footer>
      </section>
    </main>
  );
}

function MetricCard({
  icon,
  label,
  value,
  trend,
  tone,
  id,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  trend: string;
  tone: string;
  id?: string;
}) {
  return (
    <article className={`metric-card ${tone}`} id={id}>
      <span className="metric-icon">{icon}</span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        <small>
          {trend.startsWith("+") ? <ArrowUpRight /> : null}
          {trend}
        </small>
      </div>
      <div className="metric-spark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
    </article>
  );
}

function PanelHeading({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="panel-heading">
      <span>{icon}</span>
      <h2>{title}</h2>
      <small>{detail}</small>
    </div>
  );
}

function ConversionRow({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="conversion-row">
      <span className={`conversion-icon ${tone}`}>{icon}</span>
      <span>{label}</span>
      <strong>{value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</strong>
      <div className="conversion-track">
        <i style={{ width: `${Math.min(value, 100)}%` }} />
      </div>
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return <p className="empty-state">{children}</p>;
}
