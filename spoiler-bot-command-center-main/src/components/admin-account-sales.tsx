import { useQuery } from "@tanstack/react-query";
import { Activity, BadgeCheck, Check, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";
import { Fragment, useMemo, useState, type FormEvent } from "react";
import type { AdminAccount, DashboardSale } from "@/lib/marketing-dashboard.types";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function localDateTimeValue(value: string) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function currentLocalDateTime() {
  return localDateTimeValue(new Date().toISOString());
}

export function AdminAccountsTab({
  accounts,
  loading,
  error,
  onSaved,
  onError,
}: {
  accounts: AdminAccount[] | undefined;
  loading: boolean;
  error: string | undefined;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [accountIdDraft, setAccountIdDraft] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const [lookupError, setLookupError] = useState("");
  const selectedAccount = useQuery({
    queryKey: ["admin-account", selectedAccountId],
    queryFn: () =>
      api<AdminAccount>(`/api/admin/accounts?id=${encodeURIComponent(selectedAccountId)}`),
    enabled: Boolean(selectedAccountId),
    retry: false,
  });
  const accountSales = useQuery({
    queryKey: ["admin-sales", selectedAccountId],
    queryFn: () =>
      api<DashboardSale[]>(`/api/admin/sales?accountId=${encodeURIComponent(selectedAccountId)}`),
    enabled: Boolean(selectedAccountId),
  });
  const filteredAccounts = (accounts ?? []).filter((account) => {
    const search = accountSearch.toLowerCase();
    return (
      account.name.toLowerCase().includes(search) ||
      account.email.toLowerCase().includes(search) ||
      account.id.toLowerCase().includes(search)
    );
  });
  const pendingCount = accounts?.filter((account) => account.status === "pending").length ?? 0;

  function selectAccount(id: string) {
    setAccountIdDraft(id);
    setLookupError("");
    setSelectedAccountId(id);
  }

  async function removeAccount(id: string, name: string) {
    if (
      !window.confirm(
        `Excluir a conta "${name}" e todos os dados vinculados? Esta ação não pode ser desfeita.`,
      )
    ) {
      return;
    }

    try {
      await api("/api/admin/accounts", {
        method: "DELETE",
        body: JSON.stringify({ id }),
      });
      if (selectedAccountId === id) selectAccount("");
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível excluir a conta.");
    }
  }

  function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = accountIdDraft.trim();
    if (!uuidPattern.test(id)) {
      setLookupError("Informe um ID de conta válido.");
      return;
    }
    setLookupError("");
    setSelectedAccountId(id);
  }

  return (
    <div className="admin-accounts-layout">
      <section className="admin-sales-panel">
        <div className="admin-section-heading">
          <div>
            <h2>Contas cadastradas</h2>
            <p>Selecione uma conta pelo ID ou pesquise na lista.</p>
          </div>
          <span>{pendingCount} pendentes</span>
        </div>

        <form className="account-id-lookup" onSubmit={submitLookup}>
          <label>
            ID da conta
            <input
              value={accountIdDraft}
              onChange={(event) => setAccountIdDraft(event.target.value)}
              placeholder="Cole o UUID da conta"
              spellCheck={false}
            />
          </label>
          <button className="admin-primary-button" type="submit">
            <Search /> Carregar conta
          </button>
        </form>
        {(lookupError || error) && (
          <p className="admin-error" role="alert">
            {lookupError || error}
          </p>
        )}

        <label className="account-search">
          <Search />
          <input
            value={accountSearch}
            onChange={(event) => setAccountSearch(event.target.value)}
            placeholder="Buscar por nome, e-mail ou ID"
          />
        </label>

        {loading ? (
          <p className="admin-table-empty">Carregando contas…</p>
        ) : filteredAccounts.length ? (
          <div className="account-directory">
            {filteredAccounts.map((account) => (
              <article
                className={`account-directory-card ${selectedAccountId === account.id ? "selected" : ""}`}
                key={account.id}
              >
                <div className="account-directory-heading">
                  <div className="approval-identity">
                    <strong>{account.name}</strong>
                    <span>{account.email}</span>
                  </div>
                  <span className={`admin-status ${account.status}`}>
                    {account.status === "approved"
                      ? "Aprovada"
                      : account.status === "rejected"
                        ? "Recusada"
                        : "Pendente"}
                  </span>
                </div>
                <button
                  type="button"
                  className="account-id-button"
                  onClick={() => selectAccount(account.id)}
                  title="Carregar os dados desta conta"
                >
                  {account.id}
                </button>
                <div className="account-directory-footer">
                  <small>
                    Criada em {new Date(account.created_at).toLocaleDateString("pt-BR")}
                  </small>
                  <div className="admin-row-actions">
                    <button
                      type="button"
                      aria-label={`Gerenciar ${account.name}`}
                      title="Gerenciar conta"
                      onClick={() => selectAccount(account.id)}
                    >
                      <Users />
                    </button>
                    {account.status === "pending" && (
                      <>
                        <button
                          type="button"
                          aria-label={`Aprovar ${account.name}`}
                          title="Aprovar acesso"
                          onClick={() =>
                            void reviewAccount(account.id, "approved", onSaved, onError)
                          }
                        >
                          <Check />
                        </button>
                        <button
                          type="button"
                          aria-label={`Recusar ${account.name}`}
                          title="Recusar cadastro"
                          onClick={() =>
                            void reviewAccount(account.id, "rejected", onSaved, onError)
                          }
                        >
                          <X />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={`Excluir conta ${account.name}`}
                      title="Excluir conta e dados vinculados"
                      onClick={() => void removeAccount(account.id, account.name)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="admin-table-empty">
            {accounts?.length
              ? "Nenhuma conta corresponde à busca."
              : "Nenhuma conta cadastrada até agora."}
          </p>
        )}
      </section>

      <section className="account-management-column">
        {!selectedAccountId ? (
          <div className="account-management-empty">
            <Users />
            <h2>Escolha uma conta</h2>
            <p>Ao carregar um ID, os dados e as vendas daquela pessoa aparecem aqui.</p>
          </div>
        ) : selectedAccount.isLoading ? (
          <div className="account-management-empty">Carregando conta…</div>
        ) : selectedAccount.isError ? (
          <div className="account-management-empty">
            <p className="admin-error" role="alert">
              {selectedAccount.error.message}
            </p>
          </div>
        ) : selectedAccount.data ? (
          <>
            <AccountEditor
              account={selectedAccount.data}
              onSaved={onSaved}
              onError={onError}
              onDelete={() =>
                void removeAccount(selectedAccount.data.id, selectedAccount.data.name)
              }
            />
            <AccountSaleForm
              accountId={selectedAccount.data.id}
              onSaved={onSaved}
              onError={onError}
            />
            <SalesTable
              sales={accountSales.data ?? []}
              accounts={accounts ?? []}
              loading={accountSales.isLoading}
              error={accountSales.error?.message}
              onSaved={onSaved}
              onError={onError}
            />
          </>
        ) : null}
      </section>
    </div>
  );
}

function AccountEditor({
  account,
  onSaved,
  onError,
  onDelete,
}: {
  account: AdminAccount;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    try {
      await api("/api/admin/accounts", {
        method: "PATCH",
        body: JSON.stringify({
          id: account.id,
          name: values.get("name"),
          email: values.get("email"),
          status: values.get("status"),
        }),
      });
      await onSaved();
      setEditing(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível editar a conta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="admin-sales-panel account-profile-card">
        <div>
          <p className="eyebrow">CONTA SELECIONADA</p>
          <h2>{account.name}</h2>
          <p>{account.email}</p>
        </div>
        <span className={`admin-status ${account.status}`}>
          {account.status === "approved"
            ? "Aprovada"
            : account.status === "rejected"
              ? "Recusada"
              : "Pendente"}
        </span>
        <code>{account.id}</code>
        <div className="account-profile-actions">
          <button
            type="button"
            className="admin-secondary-button"
            onClick={() => setEditing(!editing)}
          >
            <Pencil /> {editing ? "Cancelar edição" : "Editar conta"}
          </button>
          <button type="button" className="account-delete-button" onClick={onDelete}>
            <Trash2 /> Excluir conta
          </button>
        </div>
      </section>
      {editing && (
        <form
          className="admin-form-card account-edit-form"
          onSubmit={(event) => void submit(event)}
        >
          <div className="admin-form-heading">
            <Pencil />
            <div>
              <h2>Editar esta conta</h2>
              <p>As alterações são aplicadas somente à conta selecionada.</p>
            </div>
          </div>
          <label>
            Nome
            <input name="name" defaultValue={account.name} minLength={2} maxLength={100} required />
          </label>
          <label>
            E-mail
            <input
              name="email"
              type="email"
              defaultValue={account.email}
              maxLength={254}
              required
            />
          </label>
          <label>
            Status da conta
            <select name="status" defaultValue={account.status}>
              <option value="pending">Pendente</option>
              <option value="approved">Aprovada</option>
              <option value="rejected">Recusada</option>
            </select>
          </label>
          <button className="admin-primary-button" type="submit" disabled={saving}>
            <Check /> {saving ? "Salvando…" : "Salvar alterações"}
          </button>
        </form>
      )}
    </>
  );
}

export function AdminGatewaysTab({ sales }: { sales: DashboardSale[] }) {
  const gateways = useMemo(() => {
    const grouped = new Map<
      string,
      { generated: number; approved: number; pending: number; revenueCents: number }
    >();
    for (const sale of sales) {
      const current = grouped.get(sale.gateway) ?? {
        generated: 0,
        approved: 0,
        pending: 0,
        revenueCents: 0,
      };
      current.generated += 1;
      if (sale.status === "approved") {
        current.approved += 1;
        current.revenueCents += sale.amount_cents;
      } else {
        current.pending += 1;
      }
      grouped.set(sale.gateway, current);
    }
    return [...grouped.entries()]
      .map(([gateway, metrics]) => ({
        gateway,
        ...metrics,
        conversion: metrics.generated ? (metrics.approved / metrics.generated) * 100 : 0,
      }))
      .sort((left, right) => right.generated - left.generated);
  }, [sales]);
  const totals = gateways.reduce(
    (result, gateway) => ({
      generated: result.generated + gateway.generated,
      approved: result.approved + gateway.approved,
      pending: result.pending + gateway.pending,
      revenueCents: result.revenueCents + gateway.revenueCents,
    }),
    { generated: 0, approved: 0, pending: 0, revenueCents: 0 },
  );

  return (
    <section className="admin-sales-panel gateway-panel">
      <div className="admin-section-heading">
        <div>
          <h2>Desempenho por gateway</h2>
          <p>Conversão e receita calculadas pelas vendas registradas no painel.</p>
        </div>
        <Activity />
      </div>
      <div className="admin-metric-grid">
        <MetricTile label="Pix gerados" value={String(totals.generated)} />
        <MetricTile label="Confirmados" value={String(totals.approved)} />
        <MetricTile label="Pendentes" value={String(totals.pending)} />
        <MetricTile
          label="Conversão geral"
          value={`${totals.generated ? ((totals.approved / totals.generated) * 100).toFixed(1) : "0.0"}%`}
        />
      </div>
      {gateways.length ? (
        <div className="gateway-cards">
          {gateways.map((gateway, index) => (
            <article
              className="gateway-card"
              key={gateway.gateway}
              style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
            >
              <div className="gateway-card-heading">
                <span className="gateway-orb">
                  <BadgeCheck />
                </span>
                <div>
                  <small>GATEWAY</small>
                  <h3>{gateway.gateway}</h3>
                </div>
                <strong>{gateway.conversion.toFixed(1)}%</strong>
              </div>
              <div className="gateway-progress">
                <span style={{ width: `${Math.min(gateway.conversion, 100)}%` }} />
              </div>
              <div className="gateway-card-stats">
                <span>{gateway.generated} gerados</span>
                <span>{gateway.approved} confirmados</span>
                <span>{money.format(gateway.revenueCents / 100)}</span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="admin-table-empty">Registre vendas para ver o desempenho dos gateways.</p>
      )}
      <p className="gateway-footnote">
        Os números refletem os registros manuais; não representam uma conexão automática com os
        provedores de pagamento.
      </p>
    </section>
  );
}

export function AdminSalesLogTab({
  sales,
  accounts,
  loading,
  error,
  onSaved,
  onError,
}: {
  sales: DashboardSale[];
  accounts: AdminAccount[];
  loading: boolean;
  error: string | undefined;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <SalesTable
      title="Log de vendas"
      subtitle="Histórico completo com horário, conta, gateway e status."
      sales={sales}
      accounts={accounts}
      loading={loading}
      error={error}
      onSaved={onSaved}
      onError={onError}
      showAccount
    />
  );
}

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <article className="admin-metric-tile">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function AccountSaleForm({
  accountId,
  onSaved,
  onError,
}: {
  accountId: string;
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
      const createdAt = new Date(String(values.get("createdAt") ?? ""));
      if (Number.isNaN(createdAt.getTime())) throw new Error("Informe uma data e horário válidos.");
      await api("/api/admin/sales", {
        method: "POST",
        body: JSON.stringify({
          accountId,
          customerName: String(values.get("customerName") ?? "").trim() || null,
          amount: Number(values.get("amount")),
          region: values.get("region"),
          gateway: values.get("gateway"),
          source: values.get("source"),
          status: values.get("status"),
          createdAt: createdAt.toISOString(),
        }),
      });
      form.reset();
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível registrar a venda.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-form-card account-sale-form" onSubmit={(event) => void submit(event)}>
      <div className="admin-form-heading">
        <Plus />
        <div>
          <h2>Adicionar venda para esta conta</h2>
          <p>O registro fica vinculado ao ID selecionado e atualiza as métricas.</p>
        </div>
      </div>
      <label>
        Identificação do cliente (opcional)
        <input name="customerName" maxLength={120} placeholder="Ex.: Cliente #1042" />
      </label>
      <div className="admin-form-row">
        <label>
          Valor (R$)
          <input name="amount" type="number" min="0.01" max="10000000" step="0.01" required />
        </label>
        <label>
          Data e horário
          <input
            name="createdAt"
            type="datetime-local"
            defaultValue={currentLocalDateTime()}
            required
          />
        </label>
      </div>
      <div className="admin-form-row">
        <label>
          Região
          <select name="region" defaultValue="br">
            <option value="br">Brasil</option>
            <option value="international">Gringa</option>
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue="pending">
            <option value="pending">Gerado · não pago</option>
            <option value="approved">Pagamento confirmado</option>
          </select>
        </label>
      </div>
      <div className="admin-form-row">
        <label>
          Gateway
          <input
            name="gateway"
            list="payment-gateways"
            defaultValue="Pix"
            maxLength={80}
            required
          />
          <datalist id="payment-gateways">
            <option value="Pix" />
            <option value="Mercado Pago" />
            <option value="Stripe" />
            <option value="PayPal" />
            <option value="Outro" />
          </datalist>
        </label>
        <label>
          Origem
          <input name="source" maxLength={40} placeholder="Instagram, anúncio..." required />
        </label>
      </div>
      <button className="admin-primary-button" type="submit" disabled={saving}>
        <Plus /> {saving ? "Salvando…" : "Adicionar venda"}
      </button>
    </form>
  );
}

function SalesTable({
  title,
  subtitle,
  sales,
  accounts,
  loading,
  error,
  onSaved,
  onError,
  showAccount = false,
}: {
  title?: string;
  subtitle?: string;
  sales: DashboardSale[];
  accounts: AdminAccount[];
  loading: boolean;
  error: string | undefined;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
  showAccount?: boolean;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  return (
    <section className="admin-sales-panel">
      {(title || subtitle) && (
        <div className="admin-section-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <span>{sales.length} vendas</span>
        </div>
      )}
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="admin-table-empty">Carregando vendas…</p>
      ) : sales.length ? (
        <div className="admin-table-wrap">
          <table className="admin-sales-table admin-sales-table-wide">
            <thead>
              <tr>
                <th>Venda</th>
                {showAccount && <th>Conta</th>}
                <th>Gateway</th>
                <th>Região</th>
                <th>Origem</th>
                <th>Valor</th>
                <th>Status</th>
                <th>Data e hora</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((sale, index) => (
                <Fragment key={sale.id}>
                  <tr
                    className="sale-log-row"
                    style={{ animationDelay: `${Math.min(index, 12) * 25}ms` }}
                  >
                    <td>
                      <strong>{sale.customer_name || "Venda"}</strong>
                      <small>{sale.id}</small>
                    </td>
                    {showAccount && (
                      <td>
                        <strong>{accountNames.get(sale.account_id ?? "") ?? "Sem conta"}</strong>
                        <small>{sale.account_id ?? "—"}</small>
                      </td>
                    )}
                    <td>{sale.gateway}</td>
                    <td>{sale.region === "br" ? "Brasil" : "Gringa"}</td>
                    <td>{sale.source}</td>
                    <td>{money.format(sale.amount_cents / 100)}</td>
                    <td>
                      <span className={`admin-status ${sale.status}`}>
                        {sale.status === "approved" ? "Confirmada" : "Pendente"}
                      </span>
                    </td>
                    <td>{new Date(sale.created_at).toLocaleString("pt-BR")}</td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          aria-label={`Editar venda ${sale.id}`}
                          title="Editar todos os dados"
                          onClick={() => setEditingId(editingId === sale.id ? null : sale.id)}
                        >
                          <Pencil />
                        </button>
                        <button
                          type="button"
                          aria-label={
                            sale.status === "approved" ? "Marcar pendente" : "Confirmar venda"
                          }
                          title={sale.status === "approved" ? "Marcar pendente" : "Confirmar venda"}
                          onClick={() => void changeSaleStatus(sale, onSaved, onError)}
                        >
                          <BadgeCheck />
                        </button>
                        <button
                          type="button"
                          aria-label={`Excluir venda ${sale.id}`}
                          title="Excluir venda"
                          onClick={() => void removeSale(sale.id, onSaved, onError)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {editingId === sale.id && (
                    <tr className="sale-editor-row" key={`${sale.id}-editor`}>
                      <td colSpan={showAccount ? 9 : 8}>
                        <SaleEditor
                          sale={sale}
                          accounts={accounts}
                          onCancel={() => setEditingId(null)}
                          onSaved={async () => {
                            setEditingId(null);
                            await onSaved();
                          }}
                          onError={onError}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="admin-table-empty">Nenhuma venda registrada.</p>
      )}
    </section>
  );
}

function SaleEditor({
  sale,
  accounts,
  onCancel,
  onSaved,
  onError,
}: {
  sale: DashboardSale;
  accounts: AdminAccount[];
  onCancel: () => void;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const createdAt = new Date(String(values.get("createdAt") ?? ""));
    if (Number.isNaN(createdAt.getTime())) {
      onError("Informe uma data e horário válidos.");
      return;
    }
    setSaving(true);
    try {
      await api("/api/admin/sales", {
        method: "PATCH",
        body: JSON.stringify({
          id: sale.id,
          accountId: String(values.get("accountId") ?? "") || null,
          customerName: String(values.get("customerName") ?? "").trim() || null,
          amount: Number(values.get("amount")),
          region: values.get("region"),
          gateway: values.get("gateway"),
          source: values.get("source"),
          status: values.get("status"),
          createdAt: createdAt.toISOString(),
        }),
      });
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível editar a venda.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="sale-editor-form" onSubmit={(event) => void submit(event)}>
      <div className="admin-form-row">
        <label>
          Conta vinculada
          <select name="accountId" defaultValue={sale.account_id ?? ""}>
            <option value="">Sem conta vinculada</option>
            {sale.account_id && !accounts.some((account) => account.id === sale.account_id) && (
              <option value={sale.account_id}>{sale.account_id}</option>
            )}
            {accounts.map((account) => (
              <option value={account.id} key={account.id}>
                {account.name} · {account.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Cliente
          <input name="customerName" defaultValue={sale.customer_name ?? ""} maxLength={120} />
        </label>
        <label>
          Valor (R$)
          <input
            name="amount"
            type="number"
            defaultValue={(sale.amount_cents / 100).toFixed(2)}
            min="0.01"
            max="10000000"
            step="0.01"
            required
          />
        </label>
        <label>
          Data e horário
          <input
            name="createdAt"
            type="datetime-local"
            defaultValue={localDateTimeValue(sale.created_at)}
            required
          />
        </label>
      </div>
      <div className="admin-form-row">
        <label>
          Gateway
          <input name="gateway" list={`gateways-${sale.id}`} defaultValue={sale.gateway} required />
          <datalist id={`gateways-${sale.id}`}>
            <option value="Pix" />
            <option value="Mercado Pago" />
            <option value="Stripe" />
            <option value="PayPal" />
            <option value="Outro" />
          </datalist>
        </label>
        <label>
          Região
          <select name="region" defaultValue={sale.region}>
            <option value="br">Brasil</option>
            <option value="international">Gringa</option>
          </select>
        </label>
        <label>
          Origem
          <input name="source" defaultValue={sale.source} maxLength={40} required />
        </label>
        <label>
          Status
          <select name="status" defaultValue={sale.status}>
            <option value="pending">Pendente · não pago</option>
            <option value="approved">Aprovada · confirmada</option>
          </select>
        </label>
      </div>
      <div className="sale-editor-actions">
        <button className="admin-secondary-button" type="button" onClick={onCancel}>
          Cancelar
        </button>
        <button className="admin-primary-button" type="submit" disabled={saving}>
          <Check /> {saving ? "Salvando…" : "Salvar venda"}
        </button>
      </div>
    </form>
  );
}

async function reviewAccount(
  id: string,
  status: "approved" | "rejected",
  onSaved: () => Promise<void>,
  onError: (message: string) => void,
) {
  try {
    await api("/api/admin/accounts", {
      method: "PATCH",
      body: JSON.stringify({ id, status }),
    });
    await onSaved();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível revisar o cadastro.");
  }
}

async function changeSaleStatus(
  sale: DashboardSale,
  onSaved: () => Promise<void>,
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
    await onSaved();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível atualizar o status.");
  }
}

async function removeSale(
  id: string,
  onSaved: () => Promise<void>,
  onError: (message: string) => void,
) {
  if (!window.confirm("Remover esta venda? Esta ação não pode ser desfeita.")) return;
  try {
    await api("/api/admin/sales", { method: "DELETE", body: JSON.stringify({ id }) });
    await onSaved();
  } catch (error) {
    onError(error instanceof Error ? error.message : "Não foi possível remover a venda.");
  }
}
