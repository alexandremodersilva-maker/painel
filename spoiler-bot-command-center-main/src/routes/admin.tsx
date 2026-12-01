import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  LockKeyhole,
  LogOut,
  Plus,
  Save,
  Trash2,
  DollarSign,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { AdminAccount, DashboardSale, DailyMetrics } from "@/lib/marketing-dashboard.types";

export const Route = createFileRoute("/admin")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Admin | TigerBot" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: AdminPage,
});

type AdminSession = "checking" | "signedOut" | "signedIn" | "error";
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
    queryKey: ["admin-daily", day],
    queryFn: () => api<DailyMetrics>(`/api/admin/daily?day=${day}`),
    enabled: session === "signedIn",
  });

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
            <h1>Gerenciar resultados</h1>
            <p>Registre Pix gerados, confirme pagamentos e informe o investimento do período.</p>
          </div>
          <BadgeCheck />
        </div>

        <section className="admin-sales-panel account-requests-panel">
          <div className="admin-section-heading">
            <div>
              <h2>Solicitações de cadastro</h2>
              <p>A conta só acessa o dashboard depois de aprovada.</p>
            </div>
            <span>
              {accounts.data?.filter((account) => account.status === "pending").length ?? 0}{" "}
              pendentes
            </span>
          </div>
          {accounts.isError ? (
            <p className="admin-error" role="alert">
              {accounts.error.message}
            </p>
          ) : accounts.isLoading ? (
            <p className="admin-table-empty">Carregando solicitações…</p>
          ) : accounts.data?.length ? (
            <div className="approval-list">
              {accounts.data.map((account) => (
                <div className="approval-row" key={account.id}>
                  <div className="approval-identity">
                    <strong>{account.name}</strong>
                    <span>{account.email}</span>
                    <small>{new Date(account.created_at).toLocaleDateString("pt-BR")}</small>
                  </div>
                  <span className={`admin-status ${account.status}`}>
                    {account.status === "approved"
                      ? "Aprovada"
                      : account.status === "rejected"
                        ? "Recusada"
                        : "Aguardando"}
                  </span>
                  {account.status === "pending" && (
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        aria-label={`Aprovar ${account.name}`}
                        title="Aprovar acesso"
                        onClick={() =>
                          void reviewAccountRequest(
                            account.id,
                            "approved",
                            refreshDashboard,
                            onError,
                          )
                        }
                      >
                        <Check />
                      </button>
                      <button
                        type="button"
                        aria-label={`Recusar ${account.name}`}
                        title="Recusar cadastro"
                        onClick={() =>
                          void reviewAccountRequest(
                            account.id,
                            "rejected",
                            refreshDashboard,
                            onError,
                          )
                        }
                      >
                        <X />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-table-empty">Nenhuma solicitação de cadastro até agora.</p>
          )}
        </section>

        <section className="admin-grid">
          <DailyMetricsForm
            day={day}
            daily={daily.data}
            loading={daily.isLoading}
            dailyError={daily.error?.message}
            onDayChange={setDay}
            onSaved={refreshDashboard}
            onError={onError}
          />
          <SaleForm onSaved={refreshDashboard} onError={onError} />
        </section>

        {pageError && (
          <p className="admin-error admin-page-error" role="alert">
            {pageError}
          </p>
        )}
        <section className="admin-sales-panel">
          <div className="admin-section-heading">
            <div>
              <h2>Pix recentes</h2>
              <p>Os pagamentos confirmados entram na receita e na conversão.</p>
            </div>
            <span>{sales.data?.length ?? 0} registros</span>
          </div>
          {sales.isError ? (
            <p className="admin-error" role="alert">
              {sales.error.message}
            </p>
          ) : sales.isLoading ? (
            <p className="admin-table-empty">Carregando Pix…</p>
          ) : sales.data?.length ? (
            <div className="admin-table-wrap">
              <table className="admin-sales-table">
                <thead>
                  <tr>
                    <th>Pix</th>
                    <th>Região</th>
                    <th>Origem</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.data.map((sale) => (
                    <tr key={sale.id}>
                      <td>
                        <strong>{sale.customer_name || "Pix"}</strong>
                        <small>{new Date(sale.created_at).toLocaleDateString("pt-BR")}</small>
                      </td>
                      <td>{sale.region === "br" ? "Brasil" : "Gringa"}</td>
                      <td>{sale.source}</td>
                      <td>{money.format(sale.amount_cents / 100)}</td>
                      <td>
                        <span className={`admin-status ${sale.status}`}>
                          {sale.status === "approved" ? "Confirmado" : "Não pago"}
                        </span>
                      </td>
                      <td>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            aria-label={
                              sale.status === "approved"
                                ? "Marcar Pix como não pago"
                                : "Confirmar pagamento"
                            }
                            title={
                              sale.status === "approved"
                                ? "Marcar Pix como não pago"
                                : "Confirmar pagamento"
                            }
                            onClick={() => void changeSaleStatus(sale, refreshDashboard, onError)}
                          >
                            <BadgeCheck />
                          </button>
                          <button
                            type="button"
                            aria-label="Remover Pix"
                            title="Remover Pix"
                            onClick={() => void removeSale(sale.id, refreshDashboard, onError)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="admin-table-empty">Nenhum Pix registrado. Adicione o primeiro acima.</p>
          )}
        </section>
      </div>
    </main>
  );
}

function DailyMetricsForm({
  day,
  daily,
  loading,
  dailyError,
  onDayChange,
  onSaved,
  onError,
}: {
  day: string;
  daily: DailyMetrics | undefined;
  loading: boolean;
  dailyError: string | undefined;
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
          key={`${day}-${daily?.investment_cents}`}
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
        disabled={saving || loading || Boolean(dailyError)}
      >
        <Save /> {saving ? "Salvando…" : "Salvar dados do dia"}
      </button>
    </form>
  );
}

function SaleForm({
  onSaved,
  onError,
}: {
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    try {
      await api("/api/admin/sales", {
        method: "POST",
        body: JSON.stringify({
          customerName: String(values.get("customerName") ?? "").trim() || null,
          amount: Number(values.get("amount")),
          region: values.get("region"),
          source: values.get("source"),
          status: values.get("status"),
          day: values.get("day"),
        }),
      });
      form.reset();
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível registrar o Pix.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-form-card" onSubmit={(event) => void submit(event)}>
      <div className="admin-form-heading">
        <Plus />
        <div>
          <h2>Registrar Pix</h2>
          <p>Marque como confirmado depois que o pagamento cair.</p>
        </div>
      </div>
      <label>
        Nome ou identificação (opcional)
        <input name="customerName" type="text" maxLength={120} placeholder="Ex.: Cliente #1042" />
      </label>
      <div className="admin-form-row">
        <label>
          Valor (R$)
          <input
            name="amount"
            type="number"
            min="0.01"
            max="10000000"
            step="0.01"
            placeholder="49.90"
            required
          />
        </label>
        <label>
          Data
          <input name="day" type="date" defaultValue={today} required />
        </label>
      </div>
      <div className="admin-form-row">
        <label>
          Região
          <select name="region">
            <option value="br">Brasil</option>
            <option value="international">Gringa</option>
          </select>
        </label>
        <label>
          Status
          <select name="status">
            <option value="pending">Gerado · não pago</option>
            <option value="approved">Pagamento confirmado</option>
          </select>
        </label>
      </div>
      <label>
        Origem do Pix
        <input
          name="source"
          type="text"
          list="sale-sources"
          maxLength={40}
          placeholder="Instagram, Facebook..."
          required
        />
        <datalist id="sale-sources">
          <option value="Instagram" />
          <option value="Facebook" />
          <option value="TikTok" />
          <option value="Tráfego direto" />
          <option value="Outros" />
        </datalist>
      </label>
      <button className="admin-primary-button" type="submit" disabled={saving}>
        <Plus /> {saving ? "Registrando…" : "Registrar Pix"}
      </button>
    </form>
  );
}

async function changeSaleStatus(
  sale: DashboardSale,
  refresh: () => Promise<void>,
  onError: (message: string) => void,
) {
  try {
    await api("/api/admin/sales", {
      method: "PATCH",
      body: JSON.stringify({
        id: sale.id,
        status: sale.status === "approved" ? "pending" : "approved",
      }),
    });
    await refresh();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível atualizar o status.");
  }
}

async function removeSale(
  id: string,
  refresh: () => Promise<void>,
  onError: (message: string) => void,
) {
  if (!window.confirm("Remover este Pix do painel?")) return;
  try {
    await api("/api/admin/sales", { method: "DELETE", body: JSON.stringify({ id }) });
    await refresh();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível remover o Pix.");
  }
}

async function reviewAccountRequest(
  id: string,
  status: "approved" | "rejected",
  refresh: () => Promise<void>,
  onError: (message: string) => void,
) {
  try {
    await api("/api/admin/accounts", {
      method: "PATCH",
      body: JSON.stringify({ id, status }),
    });
    await refresh();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível revisar o cadastro.");
  }
}
