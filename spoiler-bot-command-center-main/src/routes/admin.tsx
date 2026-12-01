import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BadgeCheck,
  ChartNoAxesCombined,
  Clock3,
  CircleDollarSign,
  LockKeyhole,
  LogOut,
  Save,
  DollarSign,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AdminAccount, DashboardSale, DailyMetrics } from "@/lib/marketing-dashboard.types";
import {
  AdminAccountsTab,
  AdminGatewaysTab,
  AdminSalesLogTab,
} from "@/components/admin-account-sales";

export const Route = createFileRoute("/admin")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Admin | TigerBot" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: AdminPage,
});

type AdminSession = "checking" | "signedOut" | "signedIn" | "error";
type AdminTab = "overview" | "accounts" | "gateways" | "activity";
const today = new Date().toISOString().slice(0, 10);
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Não foi possível concluir a solicitação.");
  return result;
}

function AdminPage() {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<AdminSession>("checking");
  const [loginError, setLoginError] = useState("");
  const [pageError, setPageError] = useState("");
  const [day, setDay] = useState(today);
  const [dailyAccountId, setDailyAccountId] = useState("");
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const sales = useQuery({
    queryKey: ["admin-sales"],
    queryFn: () => api<DashboardSale[]>("/api/admin/sales"),
    enabled: session === "signedIn",
  });
  const accounts = useQuery({
    queryKey: ["admin-accounts"],
    queryFn: () => api<AdminAccount[]>("/api/admin/accounts"),
    enabled: session === "signedIn",
  });
  const daily = useQuery({
    queryKey: ["admin-daily", dailyAccountId, day],
    queryFn: () =>
      api<DailyMetrics>(
        `/api/admin/daily?day=${day}&accountId=${encodeURIComponent(dailyAccountId)}`,
      ),
    enabled: session === "signedIn" && Boolean(dailyAccountId),
  });

  useEffect(() => {
    if (!accounts.data) return;
    if (!accounts.data.some((account) => account.id === dailyAccountId)) {
      setDailyAccountId(accounts.data[0]?.id ?? "");
    }
  }, [accounts.data, dailyAccountId]);

  useEffect(() => {
    void fetch("/api/admin/sales")
      .then(async (response) => {
        if (response.status === 401) {
          setSession("signedOut");
          return;
        }
        if (!response.ok) throw new Error("O painel administrativo está indisponível.");
        await response.json();
        setSession("signedIn");
      })
      .catch((error: unknown) => {
        setPageError(error instanceof Error ? error.message : "Erro ao verificar o acesso.");
        setSession("error");
      });
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    const formData = new FormData(event.currentTarget);
    try {
      await api("/api/admin/session", {
        method: "POST",
        body: JSON.stringify({
          username: formData.get("username"),
          password: formData.get("password"),
        }),
      });
      setSession("signedIn");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Não foi possível entrar.");
    }
  }

  async function logout() {
    try {
      await api("/api/admin/session", { method: "DELETE" });
      setSession("signedOut");
      queryClient.clear();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Não foi possível encerrar a sessão.");
    }
  }

  async function refreshDashboard() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-sales"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-account"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-daily"] }),
      queryClient.invalidateQueries({ queryKey: ["marketing-dashboard"] }),
    ]);
  }

  function onError(message: string) {
    setPageError(message);
  }

  if (session === "checking") {
    return (
      <main className="admin-page admin-login-page">
        <div className="admin-loading">Verificando acesso…</div>
      </main>
    );
  }

  if (session === "error") {
    return (
      <main className="admin-page admin-login-page">
        <div className="admin-login-card">
          <LockKeyhole />
          <h1>Admin indisponível</h1>
          <p role="alert">{pageError}</p>
          <Link to="/" className="admin-back-link">
            <ArrowLeft /> Voltar ao painel
          </Link>
        </div>
      </main>
    );
  }

  if (session === "signedOut") {
    return (
      <main className="admin-page admin-login-page">
        <form className="admin-login-card" onSubmit={(event) => void login(event)}>
          <Link to="/" className="admin-back-link">
            <ArrowLeft /> Voltar ao dashboard
          </Link>
          <div className="admin-login-icon">
            <LockKeyhole />
          </div>
          <p className="eyebrow">ÁREA RESTRITA</p>
          <h1>Acesso administrativo</h1>
          <p>Entre para gerenciar os Pix e os dados do painel.</p>
          <label>
            Usuário
            <input name="username" type="text" autoComplete="username" required />
          </label>
          <label>
            Senha
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {loginError && (
            <p className="admin-error" role="alert">
              {loginError}
            </p>
          )}
          <button className="admin-primary-button" type="submit">
            Entrar
          </button>
        </form>
      </main>
    );
  }

  const salesRows = sales.data ?? [];
  const confirmedCount = salesRows.filter((sale) => sale.status === "approved").length;
  const pendingCount = salesRows.filter((sale) => sale.status === "pending").length;
  const revenueCents = salesRows.reduce(
    (total, sale) => total + (sale.status === "approved" ? sale.amount_cents : 0),
    0,
  );
  const conversionRate = salesRows.length ? (confirmedCount / salesRows.length) * 100 : 0;

  return (
    <main className="admin-page">
      <header className="admin-topbar">
        <Link to="/" className="admin-back-link">
          <ArrowLeft /> Dashboard público
        </Link>
        <button type="button" className="admin-logout" onClick={() => void logout()}>
          <LogOut /> Sair
        </button>
      </header>
      <div className="admin-content">
        <div className="admin-title">
          <div>
            <p className="eyebrow">TIGERBOT · GESTÃO</p>
            <h1>Central de gestão</h1>
            <p>Contas, vendas e conversões em um só lugar.</p>
          </div>
          <BadgeCheck />
        </div>

        <nav className="admin-tabs" aria-label="Seções administrativas" role="tablist">
          {(
            [
              ["overview", "Visão geral"],
              ["accounts", "Contas & vendas"],
              ["gateways", "Gateways"],
              ["activity", "Log de vendas"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={activeTab === tab ? "active" : ""}
              onClick={() => setActiveTab(tab)}
            >
              {label}
            </button>
          ))}
        </nav>

        {pageError && (
          <p className="admin-error admin-page-error" role="alert">
            {pageError}
          </p>
        )}
        {activeTab === "overview" && (
          <>
            <section className="admin-metric-grid">
              <MetricCard
                icon={<ChartNoAxesCombined />}
                label="Vendas geradas"
                value={sales.isLoading ? "…" : String(salesRows.length)}
              />
              <MetricCard
                icon={<CircleDollarSign />}
                label="Pagamentos confirmados"
                value={sales.isLoading ? "…" : String(confirmedCount)}
              />
              <MetricCard
                icon={<Clock3 />}
                label="Pendentes"
                value={sales.isLoading ? "…" : String(pendingCount)}
              />
              <MetricCard
                icon={<BadgeCheck />}
                label="Conversão"
                value={sales.isLoading ? "…" : `${conversionRate.toFixed(1)}%`}
              />
              <MetricCard
                icon={<DollarSign />}
                label="Receita confirmada"
                value={sales.isLoading ? "…" : money.format(revenueCents / 100)}
              />
            </section>
            {sales.error && (
              <p className="admin-error admin-page-error" role="alert">
                {sales.error.message}
              </p>
            )}
            <section className="admin-grid admin-overview-grid">
              <DailyMetricsForm
                accounts={accounts.data ?? []}
                accountId={dailyAccountId}
                day={day}
                daily={daily.data}
                loading={daily.isLoading}
                dailyError={daily.error?.message}
                onAccountChange={setDailyAccountId}
                onDayChange={setDay}
                onSaved={refreshDashboard}
                onError={onError}
              />
              <div className="admin-sales-panel admin-overview-note">
                <div className="admin-form-heading">
                  <BadgeCheck />
                  <div>
                    <h2>Gestão por conta</h2>
                    <p>
                      Abra “Contas & vendas”, carregue uma conta pelo ID e registre vendas ligadas
                      àquela pessoa.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-primary-button"
                  onClick={() => setActiveTab("accounts")}
                >
                  Abrir contas
                </button>
              </div>
            </section>
          </>
        )}
        {activeTab === "accounts" && (
          <AdminAccountsTab
            accounts={accounts.data}
            loading={accounts.isLoading}
            error={accounts.error?.message}
            onSaved={refreshDashboard}
            onError={onError}
          />
        )}
        {activeTab === "gateways" && <AdminGatewaysTab sales={salesRows} />}
        {activeTab === "activity" && (
          <AdminSalesLogTab
            sales={salesRows}
            accounts={accounts.data ?? []}
            loading={sales.isLoading}
            error={sales.error?.message}
            onSaved={refreshDashboard}
            onError={onError}
          />
        )}
      </div>
    </main>
  );
}

function MetricCard({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <article className="admin-metric-tile">
      <span>{icon}</span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function DailyMetricsForm({
  accounts,
  accountId,
  day,
  daily,
  loading,
  dailyError,
  onAccountChange,
  onDayChange,
  onSaved,
  onError,
}: {
  accounts: AdminAccount[];
  accountId: string;
  day: string;
  daily: DailyMetrics | undefined;
  loading: boolean;
  dailyError: string | undefined;
  onAccountChange: (accountId: string) => void;
  onDayChange: (day: string) => void;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    try {
      await api("/api/admin/daily", {
        method: "POST",
        body: JSON.stringify({
          accountId,
          day,
          investment: Number(values.get("investment")),
        }),
      });
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível salvar as métricas.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-form-card" onSubmit={(event) => void submit(event)}>
      <div className="admin-form-heading">
        <DollarSign />
        <div>
          <h2>Investimento do dia</h2>
          <p>O lucro considera pagamentos confirmados menos investimento.</p>
        </div>
      </div>
      <label>
        Conta
        <select
          value={accountId}
          onChange={(event) => onAccountChange(event.target.value)}
          required
        >
          <option value="" disabled>
            {accounts.length ? "Selecione uma conta" : "Cadastre uma conta primeiro"}
          </option>
          {accounts.map((account) => (
            <option value={account.id} key={account.id}>
              {account.name} · {account.email}
            </option>
          ))}
        </select>
      </label>
      <label>
        Data
        <input
          type="date"
          value={day}
          onChange={(event) => onDayChange(event.target.value)}
          required
        />
      </label>
      <label>
        Investimento do dia (R$)
        <input
          name="investment"
          type="number"
          min="0"
          step="0.01"
          defaultValue={((daily?.investment_cents ?? 0) / 100).toFixed(2)}
          key={`${accountId}-${day}-${daily?.investment_cents}`}
          required
        />
      </label>
      {dailyError && (
        <p className="admin-error" role="alert">
          {dailyError}
        </p>
      )}
      <button
        className="admin-primary-button"
        type="submit"
        disabled={saving || loading || Boolean(dailyError) || !accountId}
      >
        <Save /> {saving ? "Salvando…" : "Salvar dados do dia"}
      </button>
    </form>
  );
}
