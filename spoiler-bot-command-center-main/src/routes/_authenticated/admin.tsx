import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  Bot,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  GitFork,
  Globe2,
  KeyRound,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { AdminSiteSettings } from "@/components/admin/site-settings";
import { PageHeader, Stat, StatusBadge, fmtDate } from "@/components/admin/ui-bits";
import { brl } from "@/lib/providers-meta";
import { PLAN_BUTTON_STYLES } from "@/lib/bot-offer";
import { supabase } from "@/integrations/supabase/client";
import {
  adminAccess,
  adminOverview,
  adminListUsers,
  adminUserDetails,
  adminUpdateBot,
  adminRenameLead,
  adminResetBotStarts,
  adminClearAllActivity,
  adminClearGatewayLogs,
  adminResetOperationalMetrics,
  adminSetGatewayOverride,
  adminRestoreGatewayCredentials,
  adminMaintenanceSettings,
  adminSetMaintenance,
  adminSetFanvueAccess,
  adminGatewaySplitSettings,
  adminDeleteUser,
  adminSendNotification,
  adminGlobalAnnouncements,
  adminSaveGlobalAnnouncement,
  adminDeleteGlobalAnnouncement,
  adminSetGatewaySplit,
  type AdminBotEdit,
  type AdminLeadEdit,
  type GlobalAnnouncement,
  type GatewayOverrideInput,
  type GatewaySplitProvider,
} from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Administração — TigerBot" }] }),
  component: AdminPage,
  errorComponent: AdminRouteError,
});

function AdminRouteError({ error, reset }: ErrorComponentProps) {
  console.error("Não foi possível carregar o painel administrativo.", error);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <div>
        <h1 className="text-xl font-semibold">Falha ao carregar o painel administrativo</h1>
        <p className="mt-2 max-w-xl break-words text-sm text-muted-foreground" role="alert">
          {error instanceof Error ? error.message : "Ocorreu um erro inesperado."}
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="button" onClick={reset}>
          Tentar novamente
        </Button>
        <a
          href="/dashboard"
          className="inline-flex items-center rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-accent"
        >
          Início
        </a>
      </div>
    </div>
  );
}

type AdminUser = {
  id: string;
  email: string;
  confirmed: boolean;
  fanvueAllowed: boolean;
  created_at: string;
  profile: { display_name: string | null; username: string | null } | null;
};

function formatTransactionAmount(transaction: {
  amount_cents: number;
  payment_currency?: string | null;
  provider_amount_minor?: number | null;
}) {
  if (
    (transaction.payment_currency === "USD" || transaction.payment_currency === "EUR") &&
    transaction.provider_amount_minor != null
  )
    return (transaction.provider_amount_minor / 100).toLocaleString(
      transaction.payment_currency === "USD" ? "en-US" : "pt-BR",
      {
        style: "currency",
        currency: transaction.payment_currency,
      },
    );
  return brl(transaction.amount_cents);
}

function parseBrlAmountToCents(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  const [reaisValue, centsValue = ""] = normalized.split(".");
  return Number(reaisValue) * 100 + Number(centsValue.padEnd(2, "0"));
}

function formatCentsForBrlInput(amountCents: number) {
  return (amountCents / 100).toFixed(2).replace(".", ",");
}

type AdminBotDraft = Omit<AdminBotEdit, "botId"> & { botId: string; username: string };
const adminNotificationIcons = [
  { value: "🐯", label: "Tigre" },
  { value: "🔔", label: "Sino" },
  { value: "🎉", label: "Celebração" },
  { value: "💎", label: "Diamante" },
  { value: "⚡", label: "Energia" },
  { value: "📢", label: "Aviso" },
  { value: "✅", label: "Confirmação" },
  { value: "🔥", label: "Fogo" },
] as const;
type AdminNotificationIcon = (typeof adminNotificationIcons)[number]["value"];
type CommunityGroup = {
  id: string;
  platform: "whatsapp" | "telegram";
  name: string;
  description: string | null;
  logo_url: string | null;
  url: string;
  position: number;
  active: boolean;
};
type CommunityGroupDraft = Omit<CommunityGroup, "id"> & { id?: string };
const adminSections = [
  { id: "overview", label: "Visão geral", icon: Activity },
  { id: "site", label: "Acesso e app", icon: Smartphone },
  { id: "accounts", label: "Contas", icon: Users },
  { id: "community", label: "Comunidade", icon: MessageCircle },
  { id: "splits", label: "Split Pix", icon: GitFork },
  { id: "notifications", label: "Notificações", icon: Bell },
] as const;
type AdminSection = (typeof adminSections)[number]["id"];

function GlobalAnnouncementManager() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(adminGlobalAnnouncements);
  const saveFn = useServerFn(adminSaveGlobalAnnouncement);
  const deleteFn = useServerFn(adminDeleteGlobalAnnouncement);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [published, setPublished] = useState(true);
  const announcements = useQuery({
    queryKey: ["admin-site-announcements"],
    queryFn: () => listFn(),
  });
  const invalidateAnnouncements = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-site-announcements"] }),
      queryClient.invalidateQueries({ queryKey: ["global-announcements"] }),
    ]);
  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setBody("");
    setLinkUrl("");
    setPublished(true);
  };
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: editingId ?? undefined,
          title,
          body,
          linkUrl,
          published,
        },
      }),
    onSuccess: async () => {
      await invalidateAnnouncements();
      resetForm();
      toast.success(published ? "Atualização publicada." : "Rascunho salvo.");
    },
    onError: (error) => toast.error(error.message),
  });
  const changePublished = useMutation({
    mutationFn: (announcement: GlobalAnnouncement) =>
      saveFn({
        data: {
          id: announcement.id,
          title: announcement.title,
          body: announcement.body,
          linkUrl: announcement.link_url ?? "",
          published: !announcement.published,
        },
      }),
    onSuccess: async (_saved, announcement) => {
      await invalidateAnnouncements();
      toast.success(announcement.published ? "Atualização ocultada." : "Atualização publicada.");
    },
    onError: (error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: async () => {
      await invalidateAnnouncements();
      toast.success("Atualização excluída.");
    },
    onError: (error) => toast.error(error.message),
  });

  function edit(announcement: GlobalAnnouncement) {
    setEditingId(announcement.id);
    setTitle(announcement.title);
    setBody(announcement.body);
    setLinkUrl(announcement.link_url ?? "");
    setPublished(announcement.published);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-primary/20 bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Bell className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Atualizações globais do painel</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Publique avisos que aparecem na campainha dos usuários. Atividade e vendas ao vivo ficam
            somente no dashboard.
          </p>
        </div>
      </div>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div>
          <Label htmlFor="global-announcement-title">Título</Label>
          <Input
            id="global-announcement-title"
            required
            maxLength={100}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Ex.: Novidade no TigerBot"
          />
        </div>
        <div>
          <Label htmlFor="global-announcement-link">Link opcional</Label>
          <Input
            id="global-announcement-link"
            type="url"
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            placeholder="https://..."
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="global-announcement-body">Mensagem</Label>
          <Textarea
            id="global-announcement-body"
            required
            maxLength={1000}
            className="mt-1 min-h-24"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Escreva o aviso ou atualização para todos os usuários."
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={published} onCheckedChange={setPublished} />
            Publicar agora
          </label>
          <div className="flex gap-2">
            {editingId && (
              <Button type="button" variant="outline" onClick={resetForm}>
                Cancelar edição
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : editingId ? "Salvar atualização" : "Publicar aviso"}
            </Button>
          </div>
        </div>
      </form>

      <div className="space-y-2 border-t border-border/70 pt-4">
        <h3 className="text-sm font-semibold">Avisos cadastrados</h3>
        {announcements.isPending ? (
          <p className="text-sm text-muted-foreground">Carregando avisos…</p>
        ) : announcements.error ? (
          <p className="text-sm text-destructive" role="alert">
            Não foi possível carregar os avisos: {announcements.error.message}
          </p>
        ) : announcements.data.length ? (
          announcements.data.map((announcement) => (
            <article
              key={announcement.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-background/40 p-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{announcement.title}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      announcement.published
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {announcement.published ? "Publicada" : "Rascunho"}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                  {announcement.body}
                </p>
                {announcement.link_url && (
                  <a
                    href={announcement.link_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    Abrir link <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => edit(announcement)}
                >
                  <Pencil className="size-3.5" /> Editar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={changePublished.isPending}
                  onClick={() => changePublished.mutate(announcement)}
                >
                  {announcement.published ? "Ocultar" : "Publicar"}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Excluir ${announcement.title}`}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(`Excluir o aviso “${announcement.title}”?`))
                      remove.mutate(announcement.id);
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </article>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">Ainda não há avisos cadastrados.</p>
        )}
      </div>
    </section>
  );
}

function AdminPage() {
  const { user: adminUser } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const accessFn = useServerFn(adminAccess);
  const overviewFn = useServerFn(adminOverview);
  const listUsersFn = useServerFn(adminListUsers);
  const detailsFn = useServerFn(adminUserDetails);
  const updateBotFn = useServerFn(adminUpdateBot);
  const renameLeadFn = useServerFn(adminRenameLead);
  const resetStartsFn = useServerFn(adminResetBotStarts);
  const clearAllActivityFn = useServerFn(adminClearAllActivity);
  const clearGatewayLogsFn = useServerFn(adminClearGatewayLogs);
  const resetOperationalMetricsFn = useServerFn(adminResetOperationalMetrics);
  const overrideFn = useServerFn(adminSetGatewayOverride);
  const restoreFn = useServerFn(adminRestoreGatewayCredentials);
  const maintenanceSettingsFn = useServerFn(adminMaintenanceSettings);
  const setMaintenanceFn = useServerFn(adminSetMaintenance);
  const setFanvueAccessFn = useServerFn(adminSetFanvueAccess);
  const deleteUserFn = useServerFn(adminDeleteUser);
  const sendNotificationFn = useServerFn(adminSendNotification);
  const gatewaySplitSettingsFn = useServerFn(adminGatewaySplitSettings);
  const setGatewaySplitFn = useServerFn(adminSetGatewaySplit);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [editingBot, setEditingBot] = useState<AdminBotDraft | null>(null);
  const [communityDraft, setCommunityDraft] = useState<CommunityGroupDraft | null>(null);
  const [savingCommunity, setSavingCommunity] = useState(false);
  const [deletingCommunityId, setDeletingCommunityId] = useState<string | null>(null);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [notificationTarget, setNotificationTarget] = useState<"all" | "selected">("all");
  const [notificationTitle, setNotificationTitle] = useState("");
  const [notificationBody, setNotificationBody] = useState("");
  const [notificationIcon, setNotificationIcon] = useState<AdminNotificationIcon>("🐯");
  const [notificationLogoUrl, setNotificationLogoUrl] = useState(() =>
    typeof window !== "undefined"
      ? `${window.location.origin}/tigerbot-logo.png`
      : "/tigerbot-logo.png",
  );
  const [activeSection, setActiveSection] = useState<AdminSection>("overview");
  const [splitDraft, setSplitDraft] = useState<
    Record<
      GatewaySplitProvider,
      {
        enabled: boolean;
        amount: string;
        percent: string;
        recipient: string;
        payerEmail: string;
      }
    >
  >({
    nxgate: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    nexuspag: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    omegapay: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    onixpayments: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    smokepay: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    syncpay: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
    tichupay: { enabled: false, amount: "0,00", percent: "0", recipient: "", payerEmail: "" },
  });

  const access = useQuery({ queryKey: ["admin-access"], queryFn: () => accessFn() });
  const overview = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => overviewFn(),
    enabled: access.data === true,
  });
  const maintenance = useQuery({
    queryKey: ["admin-maintenance"],
    queryFn: () => maintenanceSettingsFn(),
    enabled: access.data === true,
  });
  const gatewaySplitSettings = useQuery({
    queryKey: ["admin-gateway-split-settings"],
    queryFn: () => gatewaySplitSettingsFn(),
    enabled: access.data === true,
  });
  const saveGatewaySplit = useMutation({
    mutationFn: (provider: GatewaySplitProvider) => {
      const setting = splitDraft[provider];
      const parsedAmountCents = parseBrlAmountToCents(setting.amount);
      return setGatewaySplitFn({
        data: {
          provider,
          enabled: setting.enabled,
          amountCents:
            Number.isSafeInteger(parsedAmountCents) || setting.enabled ? parsedAmountCents : 0,
          splitPercent: Number.isInteger(Number(setting.percent)) ? Number(setting.percent) : 0,
          recipient: setting.recipient.trim(),
          payerEmail: setting.payerEmail.trim() || null,
        },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin-gateway-split-settings"] });
      toast.success("Configuração de split salva.");
    },
    onError: (error) => toast.error(error.message),
  });
  useEffect(() => {
    if (maintenance.data) setMaintenanceMessage(maintenance.data.maintenance_message);
  }, [maintenance.data]);
  useEffect(() => {
    if (!gatewaySplitSettings.data) return;
    setSplitDraft({
      nxgate: {
        enabled: gatewaySplitSettings.data.nxgate.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.nxgate.amountCents),
        percent: String(gatewaySplitSettings.data.nxgate.splitPercent),
        recipient: gatewaySplitSettings.data.nxgate.recipient,
        payerEmail: gatewaySplitSettings.data.nxgate.payerEmail ?? "",
      },
      nexuspag: {
        enabled: gatewaySplitSettings.data.nexuspag.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.nexuspag.amountCents),
        percent: String(gatewaySplitSettings.data.nexuspag.splitPercent),
        recipient: gatewaySplitSettings.data.nexuspag.recipient,
        payerEmail: gatewaySplitSettings.data.nexuspag.payerEmail ?? "",
      },
      omegapay: {
        enabled: gatewaySplitSettings.data.omegapay.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.omegapay.amountCents),
        percent: String(gatewaySplitSettings.data.omegapay.splitPercent),
        recipient: gatewaySplitSettings.data.omegapay.recipient,
        payerEmail: gatewaySplitSettings.data.omegapay.payerEmail ?? "",
      },
      onixpayments: {
        enabled: gatewaySplitSettings.data.onixpayments.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.onixpayments.amountCents),
        percent: String(gatewaySplitSettings.data.onixpayments.splitPercent),
        recipient: gatewaySplitSettings.data.onixpayments.recipient,
        payerEmail: gatewaySplitSettings.data.onixpayments.payerEmail ?? "",
      },
      smokepay: {
        enabled: gatewaySplitSettings.data.smokepay.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.smokepay.amountCents),
        percent: String(gatewaySplitSettings.data.smokepay.splitPercent),
        recipient: gatewaySplitSettings.data.smokepay.recipient,
        payerEmail: gatewaySplitSettings.data.smokepay.payerEmail ?? "",
      },
      tichupay: {
        enabled: gatewaySplitSettings.data.tichupay.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.tichupay.amountCents),
        percent: String(gatewaySplitSettings.data.tichupay.splitPercent),
        recipient: gatewaySplitSettings.data.tichupay.recipient,
        payerEmail: gatewaySplitSettings.data.tichupay.payerEmail ?? "",
      },
      syncpay: {
        enabled: gatewaySplitSettings.data.syncpay.enabled,
        amount: formatCentsForBrlInput(gatewaySplitSettings.data.syncpay.amountCents),
        percent: String(gatewaySplitSettings.data.syncpay.splitPercent),
        recipient: gatewaySplitSettings.data.syncpay.recipient,
        payerEmail: gatewaySplitSettings.data.syncpay.payerEmail ?? "",
      },
    });
  }, [gatewaySplitSettings.data]);
  const userList = useQuery({
    queryKey: ["admin-users", userPage, submittedQuery],
    queryFn: () =>
      listUsersFn({
        data: { query: submittedQuery || undefined, page: userPage, pageSize: 25 },
      }),
    enabled: access.data === true,
  });
  const details = useQuery({
    queryKey: ["admin-user", selectedUser?.id],
    queryFn: () => detailsFn({ data: { userId: selectedUser!.id } }),
    enabled: access.data === true && Boolean(selectedUser),
  });
  const refreshDetails = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-user", selectedUser?.id] });
    void queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
  };
  const updateBot = useMutation({
    mutationFn: (data: AdminBotEdit) => updateBotFn({ data }),
    onSuccess: () => {
      toast.success("Bot atualizado.");
      setEditingBot(null);
      refreshDetails();
    },
    onError: (error) => toast.error(error.message),
  });
  const renameLead = useMutation({
    mutationFn: (data: AdminLeadEdit) => renameLeadFn({ data }),
    onSuccess: () => {
      toast.success("Nome atualizado.");
      refreshDetails();
    },
    onError: (error) => toast.error(error.message),
  });
  const resetStarts = useMutation({
    mutationFn: (botId: string) => resetStartsFn({ data: { botId } }),
    onSuccess: (result) => {
      toast.success(`${result.deleted} starts removidos.`);
      refreshDetails();
    },
    onError: (error) => toast.error(error.message),
  });
  const clearAllActivity = useMutation({
    mutationFn: () => clearAllActivityFn({ data: { confirmed: true } }),
    onSuccess: (result) => {
      toast.success(
        `${result.deletedStarts} starts removidos. Atividade e pendências antigas foram ocultadas sem cancelar pedidos.`,
      );
      refreshDetails();
      void queryClient.invalidateQueries({ queryKey: ["admin-user"] });
    },
    onError: (error) => toast.error(error.message),
  });
  const clearGatewayLogs = useMutation({
    mutationFn: (scope: "charge_generation" | "all") =>
      clearGatewayLogsFn({ data: { scope, confirmed: true } }),
    onSuccess: async (result, scope) => {
      await queryClient.invalidateQueries({ queryKey: ["logs"] });
      toast.success(
        scope === "all"
          ? `${result.deleted} logs operacionais apagados. Transações e auditoria foram preservadas.`
          : `${result.deleted} registros de geração de cobranças apagados. Transações financeiras foram preservadas.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const resetOperationalMetrics = useMutation({
    mutationFn: () => resetOperationalMetricsFn({ data: { confirmed: true } }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard-v3"] }),
        queryClient.invalidateQueries({ queryKey: ["logs"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
      toast.success(
        `Reset concluído. ${result.deleted} registros operacionais removidos; vendas aprovadas e valores recebidos foram preservados.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const setOverride = useMutation({
    mutationFn: (data: GatewayOverrideInput) => overrideFn({ data }),
    onSuccess: () => {
      toast.success("API substituta aplicada. A chave original foi preservada.");
      refreshDetails();
    },
    onError: (error) => toast.error(error.message),
  });
  const restore = useMutation({
    mutationFn: (gatewayId: string) => restoreFn({ data: { gatewayId } }),
    onSuccess: () => {
      toast.success("Credenciais originais do usuário restauradas.");
      refreshDetails();
    },
    onError: (error) => toast.error(error.message),
  });
  const updateMaintenance = useMutation({
    mutationFn: (enabled: boolean) =>
      setMaintenanceFn({
        data: {
          enabled,
          message:
            maintenanceMessage.trim() ||
            "Estamos realizando uma manutenção para melhorar o TigerBot. Voltaremos em breve.",
        },
      }),
    onSuccess: async (settings) => {
      setMaintenanceMessage(settings.maintenance_message);
      await queryClient.invalidateQueries({ queryKey: ["admin-maintenance"] });
      toast.success(
        settings.maintenance_enabled
          ? "Manutenção global ativada."
          : "Manutenção global desativada.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const setFanvueAccess = useMutation({
    mutationFn: (data: { userId: string; allowed: boolean }) => setFanvueAccessFn({ data }),
    onSuccess: async (_result, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(
        variables.allowed
          ? "Conta liberada para conectar a Fanvue."
          : "Acesso Fanvue removido para esta conta.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const deleteUser = useMutation({
    mutationFn: (userId: string) => deleteUserFn({ data: { userId } }),
    onSuccess: async (_result, userId) => {
      if (selectedUser?.id === userId) {
        setSelectedUser(null);
        setEditingBot(null);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
      toast.success("Conta excluída permanentemente.");
    },
    onError: async (error) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
      toast.error(error.message);
    },
  });
  const sendNotification = useMutation({
    mutationFn: () =>
      sendNotificationFn({
        data: {
          userId: notificationTarget === "selected" ? (selectedUser?.id ?? null) : null,
          title: notificationTitle,
          body: notificationBody,
          icon: notificationIcon,
          logoUrl: notificationLogoUrl.trim() || null,
        },
      }),
    onSuccess: (result) => {
      if (result.failed) {
        toast.error(
          `Enviadas para ${result.sent} dispositivo(s); ${result.failed} falharam ou estão inválidos.`,
        );
      } else {
        toast.success(
          result.targeted
            ? `Notificação enviada para ${result.sent} dispositivo(s).`
            : "Nenhum dispositivo registrado para este destinatário.",
        );
      }
    },
    onError: (error) => toast.error(error.message),
  });
  const communityGroups = useQuery({
    queryKey: ["admin-community-groups"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_groups")
        .select("id, platform, name, description, logo_url, url, position, active")
        .order("position")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
    enabled: access.data === true,
  });

  async function saveCommunityGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!communityDraft) return;
    const name = communityDraft.name.trim();
    const url = communityDraft.url.trim();
    try {
      const parsedUrl = new URL(url);
      if (!name || parsedUrl.protocol !== "https:") {
        toast.error("Informe o nome e um link HTTPS válido.");
        return;
      }
      const logoUrl = communityDraft.logo_url?.trim();
      if (logoUrl && new URL(logoUrl).protocol !== "https:") {
        toast.error("A logo deve usar um endereço HTTPS válido.");
        return;
      }
    } catch {
      toast.error("Informe um link HTTPS válido para o grupo e para a logo.");
      return;
    }

    setSavingCommunity(true);
    try {
      const payload = {
        platform: communityDraft.platform,
        name,
        description: (communityDraft.description ?? "").trim() || null,
        logo_url: communityDraft.logo_url?.trim() || null,
        url,
        position: Math.max(0, Math.trunc(Number(communityDraft.position) || 0)),
        active: communityDraft.active,
        updated_at: new Date().toISOString(),
      };
      const result = communityDraft.id
        ? await supabase.from("community_groups").update(payload).eq("id", communityDraft.id)
        : await supabase.from("community_groups").insert(payload);
      if (result.error) throw result.error;
      toast.success("Grupo da comunidade salvo.");
      setCommunityDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-community-groups"] });
      await queryClient.invalidateQueries({ queryKey: ["community-groups"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o grupo.");
    } finally {
      setSavingCommunity(false);
    }
  }

  async function deleteCommunityGroup(group: CommunityGroup) {
    if (!window.confirm(`Excluir o grupo "${group.name}"?`)) return;
    setDeletingCommunityId(group.id);
    try {
      const { error } = await supabase.from("community_groups").delete().eq("id", group.id);
      if (error) throw error;
      toast.success("Grupo removido.");
      await queryClient.invalidateQueries({ queryKey: ["admin-community-groups"] });
      await queryClient.invalidateQueries({ queryKey: ["community-groups"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir o grupo.");
    } finally {
      setDeletingCommunityId(null);
    }
  }

  if (access.isLoading)
    return <p className="text-sm text-muted-foreground">Verificando acesso administrativo…</p>;
  if (access.error || !access.data) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {access.error?.message ??
          `A conta ${adminUser.email || "atual"} não tem acesso administrativo. Confirme a role admin de tigerbot.info@gmail.com em user_roles.`}
      </p>
    );
  }

  const selectedDetails = details.data;

  return (
    <div className="flex min-h-full flex-col gap-3">
      <PageHeader
        compact
        title="Painel administrativo"
        desc="Operação global e suporte às contas."
        actions={
          <Button
            variant="destructive"
            size="sm"
            disabled={clearAllActivity.isPending}
            onClick={() => {
              if (
                window.confirm(
                  "Zerar os starts e a atividade recente de TODOS os usuários? Pedidos pendentes e vendas serão preservados no banco; apenas sairão da tela. Nenhum Pix será cancelado.",
                )
              )
                clearAllActivity.mutate();
            }}
          >
            <Trash2 className="size-4" />
            {clearAllActivity.isPending ? "Limpando…" : "Zerar atividade global"}
          </Button>
        }
      />

      <nav
        aria-label="Seções administrativas"
        className="grid shrink-0 grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/[0.025] p-1 sm:grid-cols-3 xl:grid-cols-6"
      >
        {adminSections.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeSection === id}
            onClick={() => setActiveSection(id)}
            className={`flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs font-medium transition-colors ${
              activeSection === id
                ? "bg-primary/15 text-primary ring-1 ring-primary/20"
                : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
            }`}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </nav>

      <div className="pr-1 pb-2">
        {activeSection === "overview" && (
          <div className="space-y-3 pb-2">
            <section className="space-y-4 rounded-2xl border border-primary/20 bg-card p-4">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ShieldAlert className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold">Manutenção global</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Bloqueia o acesso ao site para todos, exceto administradores. Checkout,
                    pagamentos e webhooks continuam ativos.
                  </p>
                </div>
              </div>
              {maintenance.error && (
                <p role="alert" className="text-sm text-destructive">
                  {maintenance.error.message}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <Label htmlFor="maintenance-message">Mensagem exibida durante a manutenção</Label>
                  <Textarea
                    id="maintenance-message"
                    className="mt-1 min-h-20"
                    maxLength={300}
                    value={maintenanceMessage}
                    onChange={(event) => setMaintenanceMessage(event.target.value)}
                    placeholder="Estamos realizando uma manutenção. Voltaremos em breve."
                  />
                </div>
                <Button
                  type="button"
                  variant={maintenance.data?.maintenance_enabled ? "destructive" : "default"}
                  disabled={!maintenance.data || updateMaintenance.isPending}
                  onClick={() => updateMaintenance.mutate(!maintenance.data?.maintenance_enabled)}
                >
                  <ShieldAlert className="size-4" />
                  {updateMaintenance.isPending
                    ? "Salvando…"
                    : maintenance.data?.maintenance_enabled
                      ? "Desativar manutenção"
                      : "Ativar manutenção"}
                </Button>
              </div>
              {maintenance.data?.maintenance_enabled && (
                <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                  O site está em manutenção. Você continua com acesso administrativo para
                  desativá-la.
                </p>
              )}
            </section>

            {overview.error && (
              <p role="alert" className="text-sm text-destructive">
                {overview.error.message}
              </p>
            )}
            {overview.data && (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                <Stat
                  label="Contas"
                  value={overview.data.userCount}
                  hint={<Users className="inline size-3" />}
                />
                <Stat
                  label="Bots"
                  value={overview.data.botCount}
                  hint={<Bot className="inline size-3" />}
                />
                <Stat
                  label="Vendas pagas"
                  value={overview.data.paidCount}
                  hint={
                    <>
                      {brl(overview.data.paidAmountCents)}
                      {overview.data.internationalPaidAmountMinor > 0 &&
                        ` · Internacional ${overview.data.internationalPaidAmountMinor.toLocaleString("en-US", { style: "currency", currency: "USD" })}`}
                    </>
                  }
                  accent
                />
                <Stat
                  label="Starts registrados"
                  value={overview.data.startCount}
                  hint={<Activity className="inline size-3" />}
                />
                <Stat
                  label="NXGate online"
                  value={overview.data.activeNxGateCount}
                  hint={<CreditCard className="inline size-3" />}
                />
              </div>
            )}
            <section className="space-y-3 rounded-2xl border border-destructive/20 bg-card p-4">
              <div>
                <h2 className="text-lg font-semibold">Limpeza de registros operacionais</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Apague logs de criação de cobranças ou todos os logs dos gateways. Vendas,
                  cobranças, transações e registros de auditoria não serão apagados.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={resetOperationalMetrics.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Fazer reset dos gráficos, logs operacionais, eventos e cobranças não aprovadas? Vendas aprovadas e valores recebidos serão preservados. Cobranças existentes não serão canceladas no provedor.",
                      )
                    )
                      resetOperationalMetrics.mutate();
                  }}
                >
                  <Trash2 className="size-4" />
                  {resetOperationalMetrics.isPending
                    ? "Resetando…"
                    : "Reset geral (logs e cobranças)"}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={clearGatewayLogs.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Apagar permanentemente os logs de geração de cobranças (Pix e checkouts internacionais)? Transações e vendas serão preservadas.",
                      )
                    )
                      clearGatewayLogs.mutate("charge_generation");
                  }}
                >
                  <Trash2 className="size-4" />
                  {clearGatewayLogs.isPending ? "Limpando…" : "Limpar logs de geração de cobranças"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={clearGatewayLogs.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Apagar permanentemente TODOS os logs operacionais dos gateways? Transações, vendas e registros de auditoria serão preservados.",
                      )
                    )
                      clearGatewayLogs.mutate("all");
                  }}
                >
                  <Trash2 className="size-4" /> Limpar todos os logs operacionais
                </Button>
              </div>
            </section>
          </div>
        )}

        {activeSection === "site" && <AdminSiteSettings />}
        {activeSection === "splits" && (
          <section className="animate-rise space-y-4 rounded-2xl border border-primary/20 bg-card p-5">
            <div>
              <h2 className="text-lg font-semibold">Split Pix por gateway</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Defina quanto cada gateway repassa por cobrança Pix. A SyncPay recebe uma
                porcentagem; os demais gateways usam valor fixo. Aplica-se a vendas, depósitos e
                Bot-Taxa; o repasse só é contabilizado após a confirmação.
              </p>
            </div>
            {gatewaySplitSettings.error && (
              <p role="alert" className="text-sm text-destructive">
                {gatewaySplitSettings.error.message}
              </p>
            )}
            {gatewaySplitSettings.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando configurações de split…</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {(
                  [
                    {
                      provider: "nxgate",
                      title: "NXGate",
                      accountLabel: "Usuário da conta de destino",
                      accountHelp: "Informe o username da conta NXGate que receberá o split.",
                      amountHelp:
                        "A NXGate recebe percentual pela API; o sistema calcula o equivalente a este valor em cada cobrança.",
                    },
                    {
                      provider: "nexuspag",
                      title: "NexusPag",
                      accountLabel: "UUID da conta de destino",
                      accountHelp:
                        "Informe o user_id (UUID) da conta NexusPag que receberá o split.",
                      amountHelp: "Valor fixo enviado à NexusPag para cada cobrança.",
                    },
                    {
                      provider: "omegapay",
                      title: "OmegaPay",
                      accountLabel: "ID do produtor de destino",
                      accountHelp: "Informe o ID da conta OmegaPay que receberá o split.",
                      amountHelp: "Valor fixo enviado à OmegaPay para cada cobrança.",
                      docs: "https://app.omegapayments.com.br/docs/v1",
                      payerEmailRequired: true,
                    },
                    {
                      provider: "onixpayments",
                      title: "OnixPayments",
                      accountLabel: "ID do produtor de destino",
                      accountHelp: "Informe o ID da conta OnixPayments que receberá o split.",
                      amountHelp: "Valor fixo enviado à OnixPayments para cada cobrança.",
                      docs: "https://app.onixpayments.com.br/docs/v1",
                      payerEmailRequired: true,
                    },
                    {
                      provider: "smokepay",
                      title: "SmokePay",
                      accountLabel: "UUID do usuário de destino",
                      accountHelp: "Informe o UUID do usuário SmokePay que receberá o split.",
                      amountHelp: "Valor fixo aplicado após as taxas da SmokePay.",
                      docs: "https://smokepay.com.br/docs",
                    },
                    {
                      provider: "syncpay",
                      title: "SyncPay",
                      accountLabel: "Client ID UUID da conta de destino",
                      accountHelp:
                        "Informe o Client ID UUID SyncPay que receberá a porcentagem configurada.",
                      amountHelp: "",
                      docs: "https://docs.syncpayments.com.br",
                      percentageHelp: "A SyncPay aceita split por porcentagem inteira (1% a 99%).",
                    },
                    {
                      provider: "tichupay",
                      title: "TichuPay",
                      accountLabel: "UUID do usuário de destino",
                      accountHelp: "Informe o UUID de usuário TichuPay que receberá o split.",
                      amountHelp: "Valor fixo em reais enviado à TichuPay para cada cobrança.",
                      docs: "https://tichupay.com/docs",
                    },
                  ] as const
                ).map((details) => {
                  const { provider, title, accountLabel, accountHelp, amountHelp } = details;
                  const docs = "docs" in details ? details.docs : undefined;
                  const payerEmailRequired =
                    "payerEmailRequired" in details ? details.payerEmailRequired : false;
                  const percentageHelp =
                    "percentageHelp" in details ? details.percentageHelp : undefined;
                  const percentageSplit = provider === "syncpay";
                  const setting = splitDraft[provider];
                  return (
                    <div
                      key={provider}
                      className="space-y-4 rounded-xl border bg-background/40 p-4"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{title}</h3>
                          <p className="text-xs text-muted-foreground">
                            {setting.enabled ? "Split ativado" : "Split desativado"}
                          </p>
                          {docs && (
                            <a
                              className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              href={docs}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Documentação <ExternalLink className="size-3" />
                            </a>
                          )}
                        </div>
                        <Switch
                          checked={setting.enabled}
                          onCheckedChange={(enabled) =>
                            setSplitDraft((current) => ({
                              ...current,
                              [provider]: { ...current[provider], enabled },
                            }))
                          }
                          aria-label={`Ativar split ${title}`}
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label htmlFor={`split-amount-${provider}`}>
                            {percentageSplit
                              ? "Porcentagem do split (%)"
                              : "Valor fixo do split (R$)"}
                          </Label>
                          <Input
                            id={`split-amount-${provider}`}
                            type={percentageSplit ? "number" : "text"}
                            inputMode={percentageSplit ? "numeric" : "decimal"}
                            min={percentageSplit ? 1 : undefined}
                            max={percentageSplit ? 99 : undefined}
                            step={percentageSplit ? 1 : undefined}
                            placeholder={percentageSplit ? "1 a 99" : "0,00"}
                            disabled={!setting.enabled}
                            value={percentageSplit ? setting.percent : setting.amount}
                            onChange={(event) =>
                              setSplitDraft((current) => ({
                                ...current,
                                [provider]: percentageSplit
                                  ? { ...current[provider], percent: event.target.value }
                                  : { ...current[provider], amount: event.target.value },
                              }))
                            }
                          />
                          <p className="mt-1 text-xs text-muted-foreground">
                            {percentageHelp ?? amountHelp}
                          </p>
                        </div>
                        <div>
                          <Label htmlFor={`split-recipient-${provider}`}>{accountLabel}</Label>
                          <Input
                            id={`split-recipient-${provider}`}
                            disabled={!setting.enabled}
                            value={setting.recipient}
                            onChange={(event) =>
                              setSplitDraft((current) => ({
                                ...current,
                                [provider]: {
                                  ...current[provider],
                                  recipient: event.target.value,
                                },
                              }))
                            }
                          />
                          <p className="mt-1 text-xs text-muted-foreground">{accountHelp}</p>
                        </div>
                        {payerEmailRequired && (
                          <div className="sm:col-span-2">
                            <Label htmlFor={`split-email-${provider}`}>
                              E-mail padrão de contato enviado pela API
                            </Label>
                            <Input
                              id={`split-email-${provider}`}
                              type="email"
                              value={setting.payerEmail}
                              onChange={(event) =>
                                setSplitDraft((current) => ({
                                  ...current,
                                  [provider]: {
                                    ...current[provider],
                                    payerEmail: event.target.value,
                                  },
                                }))
                              }
                              placeholder="contato@exemplo.com"
                            />
                            <p className="mt-1 text-xs text-muted-foreground">
                              Configure aqui o e-mail da conta. O comprador não precisa informar
                              e-mail para pagar.
                            </p>
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        disabled={saveGatewaySplit.isPending}
                        onClick={() => saveGatewaySplit.mutate(provider)}
                      >
                        {saveGatewaySplit.isPending ? "Salvando…" : `Salvar ${title}`}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Splits ativos exigem um valor ou porcentagem válidos e uma conta de destino correta;
              cobranças com configuração inválida serão bloqueadas.
            </p>
          </section>
        )}

        {activeSection === "community" && (
          <section className="animate-rise space-y-4 rounded-2xl border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Grupos da comunidade</h2>
                <p className="text-sm text-muted-foreground">
                  Cadastre links oficiais de WhatsApp e Telegram para exibir na aba Comunidade.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setCommunityDraft({
                    platform: "whatsapp",
                    name: "",
                    description: "",
                    logo_url: null,
                    url: "",
                    position: communityGroups.data?.length ?? 0,
                    active: true,
                  })
                }
              >
                <Plus className="size-4" /> Adicionar grupo
              </Button>
            </div>
            {communityGroups.error && (
              <p role="alert" className="text-sm text-destructive">
                {communityGroups.error.message}
              </p>
            )}
            {communityDraft && (
              <form
                onSubmit={saveCommunityGroup}
                className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2"
              >
                <div>
                  <Label htmlFor="community-platform">Plataforma</Label>
                  <select
                    id="community-platform"
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={communityDraft.platform}
                    onChange={(event) =>
                      setCommunityDraft({
                        ...communityDraft,
                        platform: event.target.value as CommunityGroup["platform"],
                      })
                    }
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="telegram">Telegram</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="community-name">Nome do grupo</Label>
                  <Input
                    id="community-name"
                    required
                    maxLength={100}
                    value={communityDraft.name}
                    onChange={(event) =>
                      setCommunityDraft({ ...communityDraft, name: event.target.value })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="community-url">Link HTTPS</Label>
                  <Input
                    id="community-url"
                    type="url"
                    required
                    placeholder="https://chat.whatsapp.com/... ou https://t.me/..."
                    value={communityDraft.url}
                    onChange={(event) =>
                      setCommunityDraft({ ...communityDraft, url: event.target.value })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="community-logo-url">Logo do grupo (URL HTTPS)</Label>
                  <Input
                    id="community-logo-url"
                    type="url"
                    placeholder="https://.../logo.png"
                    value={communityDraft.logo_url ?? ""}
                    onChange={(event) =>
                      setCommunityDraft({ ...communityDraft, logo_url: event.target.value })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="community-description">Descrição (opcional)</Label>
                  <Textarea
                    id="community-description"
                    maxLength={500}
                    value={communityDraft.description ?? ""}
                    onChange={(event) =>
                      setCommunityDraft({ ...communityDraft, description: event.target.value })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="community-position">Posição</Label>
                  <Input
                    id="community-position"
                    type="number"
                    min={0}
                    value={communityDraft.position}
                    onChange={(event) =>
                      setCommunityDraft({
                        ...communityDraft,
                        position: Number(event.target.value),
                      })
                    }
                  />
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input
                    type="checkbox"
                    checked={communityDraft.active}
                    onChange={(event) =>
                      setCommunityDraft({ ...communityDraft, active: event.target.checked })
                    }
                  />
                  Exibir na comunidade
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" disabled={savingCommunity}>
                    {savingCommunity ? "Salvando…" : "Salvar grupo"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingCommunity}
                    onClick={() => setCommunityDraft(null)}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
            {communityGroups.isLoading && (
              <p className="text-sm text-muted-foreground">Carregando grupos…</p>
            )}
            {communityGroups.data?.length === 0 && !communityDraft && (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                Nenhum grupo cadastrado ainda.
              </p>
            )}
            <div className="divide-y">
              {communityGroups.data?.map((group) => {
                const Icon = group.platform === "whatsapp" ? MessageCircle : Send;
                return (
                  <div
                    key={group.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {group.logo_url ? (
                        <img
                          src={group.logo_url}
                          alt={`Logo de ${group.name}`}
                          className="size-10 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <Icon className="size-4 shrink-0 text-primary" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {group.name}{" "}
                          {!group.active && <span className="text-muted-foreground">(oculto)</span>}
                        </p>
                        <a
                          href={group.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 truncate text-xs text-muted-foreground hover:text-primary"
                        >
                          {group.platform === "whatsapp" ? "WhatsApp" : "Telegram"} · {group.url}
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCommunityDraft({ ...group })}
                      >
                        <Pencil className="size-4" /> Editar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={deletingCommunityId === group.id}
                        onClick={() => void deleteCommunityGroup(group)}
                      >
                        <Trash2 className="size-4" /> Excluir
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activeSection === "accounts" && (
          <>
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                <Search className="size-4" /> Contas cadastradas
              </h2>
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSubmittedQuery(query.trim());
                  setUserPage(1);
                }}
              >
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filtrar por e-mail, nome, username ou UUID"
                />
                <Button type="submit" disabled={userList.isFetching}>
                  <Search className="size-4" /> Buscar
                </Button>
              </form>
              {userList.error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {userList.error.message}
                </p>
              )}
              {userList.isLoading && (
                <p className="mt-3 text-sm text-muted-foreground">Carregando contas…</p>
              )}
              {userList.data && (
                <>
                  <div className="mt-4 divide-y">
                    {userList.data.users.length === 0 && (
                      <p className="py-3 text-sm text-muted-foreground">
                        Nenhuma conta encontrada.
                      </p>
                    )}
                    {userList.data.users.map((user) => (
                      <div
                        key={user.id}
                        className={`flex flex-wrap items-center justify-between gap-3 py-3 ${selectedUser?.id === user.id ? "text-primary" : ""}`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{user.email || user.id}</p>
                          <p className="text-xs text-muted-foreground">
                            {user.profile?.display_name ?? "Sem nome"} ·{" "}
                            {user.profile?.username ? `@${user.profile.username}` : "sem username"}{" "}
                            · {user.id}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {user.confirmed ? "E-mail confirmado" : "E-mail pendente"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant={user.fanvueAllowed ? "secondary" : "outline"}
                            disabled={setFanvueAccess.isPending}
                            onClick={() =>
                              setFanvueAccess.mutate({
                                userId: user.id,
                                allowed: !user.fanvueAllowed,
                              })
                            }
                          >
                            <Globe2 className="size-4" />
                            {user.fanvueAllowed ? "Fanvue liberada" : "Liberar Fanvue"}
                          </Button>
                          <Button
                            size="sm"
                            variant={selectedUser?.id === user.id ? "default" : "outline"}
                            onClick={() => {
                              setSelectedUser(user);
                              setEditingBot(null);
                            }}
                          >
                            Gerenciar
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={user.id === adminUser.id || deleteUser.isPending}
                            title={
                              user.id === adminUser.id
                                ? "Não é possível excluir sua própria conta"
                                : "Excluir conta"
                            }
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Excluir permanentemente a conta ${user.email || user.id}? Todos os dados associados serão removidos. Esta ação não pode ser desfeita.`,
                                )
                              )
                                deleteUser.mutate(user.id);
                            }}
                          >
                            <Trash2 className="size-4" />
                            Excluir conta
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                    <p className="text-xs text-muted-foreground">
                      {userList.data.totalCount.toLocaleString("pt-BR")} contas · página {userPage}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={userPage <= 1 || userList.isFetching}
                        onClick={() => setUserPage((page) => page - 1)}
                      >
                        <ChevronLeft className="size-4" /> Anterior
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={userPage * 25 >= userList.data.totalCount || userList.isFetching}
                        onClick={() => setUserPage((page) => page + 1)}
                      >
                        Próxima <ChevronRight className="size-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </>
        )}

        {activeSection === "notifications" && (
          <div className="space-y-4">
            <GlobalAnnouncementManager />
            <section className="space-y-4 rounded-2xl border border-primary/20 bg-card p-5">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Bell className="size-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">Enviar notificação</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Envia uma notificação push para os dispositivos registrados, mesmo que a conta
                    do usuário esteja suspensa. O emoji escolhido aparece no título; o ícone nativo
                    do app continua sendo o TigerBot.
                  </p>
                </div>
              </div>
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (notificationTarget === "selected" && !selectedUser) {
                    toast.error("Selecione uma conta na lista acima.");
                    return;
                  }
                  if (
                    notificationTarget === "all" &&
                    !window.confirm(
                      "Enviar esta notificação para todos os dispositivos registrados?",
                    )
                  )
                    return;
                  sendNotification.mutate();
                }}
              >
                <div className="sm:col-span-2">
                  <Label htmlFor="notification-target">Destinatário</Label>
                  <select
                    id="notification-target"
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={notificationTarget}
                    onChange={(event) =>
                      setNotificationTarget(event.target.value === "selected" ? "selected" : "all")
                    }
                  >
                    <option value="all">Todos os usuários com dispositivo registrado</option>
                    <option value="selected" disabled={!selectedUser}>
                      {selectedUser
                        ? `Conta selecionada: ${selectedUser.email || selectedUser.id}`
                        : "Conta selecionada — escolha uma conta na lista acima"}
                    </option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="notification-icon">Ícone da notificação</Label>
                  <select
                    id="notification-icon"
                    className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={notificationIcon}
                    onChange={(event) => {
                      const icon = adminNotificationIcons.find(
                        (option) => option.value === event.target.value,
                      );
                      if (icon) setNotificationIcon(icon.value);
                    }}
                  >
                    {adminNotificationIcons.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {value} {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="notification-title">Título</Label>
                  <Input
                    id="notification-title"
                    required
                    maxLength={100}
                    value={notificationTitle}
                    onChange={(event) => setNotificationTitle(event.target.value)}
                    placeholder="Título da notificação"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="notification-logo">Logo da notificação</Label>
                  <Input
                    id="notification-logo"
                    type="url"
                    value={notificationLogoUrl}
                    onChange={(event) => setNotificationLogoUrl(event.target.value)}
                    placeholder="https://seusite.com/tigerbot-logo.png"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="notification-body">Mensagem</Label>
                  <Textarea
                    id="notification-body"
                    required
                    maxLength={500}
                    className="mt-1 min-h-24"
                    value={notificationBody}
                    onChange={(event) => setNotificationBody(event.target.value)}
                    placeholder="Escreva a mensagem que será exibida no aplicativo."
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                  {notificationTarget === "selected" && selectedUser && (
                    <p className="text-xs text-muted-foreground">
                      Destinatário: {selectedUser.email || selectedUser.id}
                    </p>
                  )}
                  <Button
                    type="submit"
                    disabled={
                      sendNotification.isPending ||
                      (notificationTarget === "selected" && !selectedUser)
                    }
                  >
                    <Bell className="size-4" />
                    {sendNotification.isPending ? "Enviando…" : "Enviar notificação"}
                  </Button>
                </div>
              </form>
            </section>
          </div>
        )}

        {activeSection === "accounts" && selectedUser && (
          <section className="space-y-5 rounded-2xl border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <ShieldCheck className="size-4" /> Conta selecionada
                </h2>
                <p className="text-sm text-muted-foreground">
                  {selectedUser.email} · criada em {fmtDate(selectedUser.created_at)}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedUser(null);
                  setEditingBot(null);
                }}
              >
                Fechar
              </Button>
            </div>
            {details.isLoading && (
              <p className="text-sm text-muted-foreground">Carregando dados da conta…</p>
            )}
            {details.error && (
              <p role="alert" className="text-sm text-destructive">
                {details.error.message}
              </p>
            )}

            {selectedDetails && (
              <>
                <div>
                  <h3 className="mb-2 font-semibold">Bots</h3>
                  <div className="space-y-2">
                    {selectedDetails.bots.map((bot) => (
                      <div
                        key={bot.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                      >
                        <div>
                          <p className="font-medium">
                            {bot.name} <StatusBadge status={bot.active ? "active" : "paused"} />
                          </p>
                          <p className="text-xs text-muted-foreground">
                            @{bot.username} · {bot.id}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setEditingBot({
                                botId: bot.id,
                                username: bot.username,
                                name: bot.name,
                                welcome_text: bot.welcome_text,
                                start_help_text: bot.start_help_text,
                                cta_text: bot.cta_text,
                                after_payment_text: bot.after_payment_text,
                                access_button_text: bot.access_button_text,
                                featured_button_text: bot.featured_button_text,
                                offer_button_style:
                                  bot.offer_button_style === "success" ||
                                  bot.offer_button_style === "danger"
                                    ? bot.offer_button_style
                                    : "primary",
                                featured_button_style:
                                  bot.featured_button_style === "success" ||
                                  bot.featured_button_style === "danger"
                                    ? bot.featured_button_style
                                    : "primary",
                                offer_template:
                                  bot.offer_template as AdminBotEdit["offer_template"],
                                group_photos: bot.group_photos,
                                group_videos: bot.group_videos,
                                notify_chat_id: bot.notify_chat_id,
                                media_chat_id: bot.media_chat_id,
                                telegramToken: "",
                              })
                            }
                          >
                            Editar bot
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Zerar os starts e a atividade recente do bot ${bot.name}? Leads e pedidos serão preservados; apenas os eventos de início serão apagados e a atividade antiga sairá da tela.`,
                                )
                              )
                                resetStarts.mutate(bot.id);
                            }}
                          >
                            Zerar starts e atividade
                          </Button>
                        </div>
                      </div>
                    ))}
                    {selectedDetails.bots.length === 0 && (
                      <p className="text-sm text-muted-foreground">Esta conta não tem bots.</p>
                    )}
                  </div>
                </div>

                {editingBot && (
                  <form
                    className="grid gap-3 rounded-xl border bg-muted/30 p-4 md:grid-cols-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const { username, telegramToken, ...botData } = editingBot;
                      updateBot.mutate({
                        ...botData,
                        ...(telegramToken?.trim() ? { telegramToken: telegramToken.trim() } : {}),
                      });
                    }}
                  >
                    <h3 className="font-semibold md:col-span-2">Editando {editingBot.username}</h3>
                    <div>
                      <Label>Nome do bot</Label>
                      <Input
                        maxLength={64}
                        value={editingBot.name}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, name: event.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label>Texto do botão Liberar acesso</Label>
                      <Input
                        value={editingBot.access_button_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, access_button_text: event.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label>Cor do botão Liberar acesso</Label>
                      <select
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={editingBot.offer_button_style}
                        onChange={(event) =>
                          setEditingBot({
                            ...editingBot,
                            offer_button_style: event.target
                              .value as AdminBotEdit["offer_button_style"],
                          })
                        }
                      >
                        {PLAN_BUTTON_STYLES.map((style) => (
                          <option key={style.value} value={style.value}>
                            {style.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label>Texto do botão em destaque</Label>
                      <Input
                        maxLength={64}
                        value={editingBot.featured_button_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, featured_button_text: event.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label>Cor do botão em destaque</Label>
                      <select
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={editingBot.featured_button_style}
                        onChange={(event) =>
                          setEditingBot({
                            ...editingBot,
                            featured_button_style: event.target
                              .value as AdminBotEdit["featured_button_style"],
                          })
                        }
                      >
                        {PLAN_BUTTON_STYLES.map((style) => (
                          <option key={style.value} value={style.value}>
                            {style.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label>Chamada</Label>
                      <Input
                        value={editingBot.cta_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, cta_text: event.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label>Modelo da oferta</Label>
                      <select
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={editingBot.offer_template}
                        onChange={(event) =>
                          setEditingBot({
                            ...editingBot,
                            offer_template: event.target.value as AdminBotEdit["offer_template"],
                          })
                        }
                      >
                        <option value="button_reveal">Botão de planos</option>
                        <option value="classic">Lista clássica</option>
                        <option value="catalog_grid">Catálogo em grade</option>
                        <option value="featured">Oferta em destaque</option>
                        <option value="compact">Resumo compacto</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <Label>Substituir token do Telegram</Label>
                      <Input
                        type="password"
                        autoComplete="new-password"
                        placeholder="Deixe vazio para manter o token atual"
                        value={editingBot.telegramToken ?? ""}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, telegramToken: event.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label>ID do chat de notificações</Label>
                      <Input
                        type="number"
                        value={editingBot.notify_chat_id ?? ""}
                        onChange={(event) =>
                          setEditingBot({
                            ...editingBot,
                            notify_chat_id: event.target.value ? Number(event.target.value) : null,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label>ID do chat de mídias</Label>
                      <Input
                        type="number"
                        value={editingBot.media_chat_id ?? ""}
                        onChange={(event) =>
                          setEditingBot({
                            ...editingBot,
                            media_chat_id: event.target.value ? Number(event.target.value) : null,
                          })
                        }
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Label>Mensagem de boas-vindas</Label>
                      <Textarea
                        rows={3}
                        value={editingBot.welcome_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, welcome_text: event.target.value })
                        }
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Label>Como começar (negrito no Telegram)</Label>
                      <Textarea
                        rows={3}
                        value={editingBot.start_help_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, start_help_text: event.target.value })
                        }
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Label>Mensagem após o pagamento</Label>
                      <Textarea
                        rows={3}
                        value={editingBot.after_payment_text}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, after_payment_text: event.target.value })
                        }
                      />
                    </div>
                    <p className="text-sm text-muted-foreground md:col-span-2">
                      As sequências de recuperação são configuradas na aba Lead Recovery da conta.
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        id="admin-group-photos"
                        type="checkbox"
                        checked={editingBot.group_photos}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, group_photos: event.target.checked })
                        }
                      />
                      <Label htmlFor="admin-group-photos">Agrupar fotos</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="admin-group-videos"
                        type="checkbox"
                        checked={editingBot.group_videos}
                        onChange={(event) =>
                          setEditingBot({ ...editingBot, group_videos: event.target.checked })
                        }
                      />
                      <Label htmlFor="admin-group-videos">Agrupar vídeos</Label>
                    </div>
                    <div className="flex gap-2 md:col-span-2">
                      <Button type="submit" disabled={updateBot.isPending}>
                        Salvar
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setEditingBot(null)}>
                        Cancelar
                      </Button>
                    </div>
                  </form>
                )}

                <div>
                  <h3 className="mb-2 font-semibold">APIs NXGate</h3>
                  <div className="space-y-3">
                    {selectedDetails.gateways.map((gateway) => (
                      <div key={gateway.id} className="rounded-xl border p-3">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-medium">
                              {gateway.name} · {gateway.environment}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Chave do usuário:{" "}
                              {gateway.hasUserCredentials ? "configurada" : "ausente"} ·
                              Substituição administrativa:{" "}
                              {gateway.hasAdminOverride ? "ativa" : "inativa"}
                            </p>
                          </div>
                          <StatusBadge status={gateway.status} />
                        </div>
                        <form
                          className="flex flex-col gap-2 sm:flex-row"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const key = String(
                              new FormData(event.currentTarget).get("api_key") ?? "",
                            ).trim();
                            if (!key) {
                              toast.error("Informe a nova chave NXGate.");
                              return;
                            }
                            setOverride.mutate({
                              gatewayId: gateway.id,
                              credentials: { api_key: key },
                            });
                            event.currentTarget.reset();
                          }}
                        >
                          <Input
                            name="api_key"
                            type="password"
                            autoComplete="new-password"
                            placeholder="Nova API key (não pode ser consultada depois)"
                          />
                          <Button type="submit" variant="outline" disabled={setOverride.isPending}>
                            <KeyRound className="size-4" /> Substituir
                          </Button>
                          {gateway.hasAdminOverride && (
                            <Button
                              type="button"
                              variant="destructive"
                              disabled={restore.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    "Restaurar a chave NXGate original definida pelo usuário?",
                                  )
                                )
                                  restore.mutate(gateway.id);
                              }}
                            >
                              Restaurar original
                            </Button>
                          )}
                        </form>
                      </div>
                    ))}
                    {selectedDetails.gateways.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        Esta conta não tem gateway NXGate.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 font-semibold">Usuários Telegram recentes</h3>
                  <div className="space-y-2">
                    {selectedDetails.leads.map((lead) => (
                      <form
                        key={lead.id}
                        className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_1fr_auto]"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!lead.bot_id) {
                            toast.error("Este usuário não está associado a um bot.");
                            return;
                          }
                          const form = new FormData(event.currentTarget);
                          renameLead.mutate({
                            leadId: lead.id,
                            botId: lead.bot_id,
                            first_name: String(form.get("first_name") ?? ""),
                            username: String(form.get("username") ?? "").trim() || null,
                          });
                        }}
                      >
                        <Input
                          name="first_name"
                          defaultValue={lead.first_name ?? ""}
                          aria-label="Nome do usuário Telegram"
                        />
                        <Input
                          name="username"
                          defaultValue={lead.username ?? ""}
                          aria-label="Username Telegram"
                          placeholder="username"
                        />
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          disabled={renameLead.isPending}
                        >
                          Salvar nome
                        </Button>
                        <p className="text-xs text-muted-foreground sm:col-span-3">
                          ID {lead.tg_user_id} · visto {fmtDate(lead.last_seen_at)}
                        </p>
                      </form>
                    ))}
                    {selectedDetails.leads.length === 0 && (
                      <p className="text-sm text-muted-foreground">Nenhum usuário registrado.</p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 font-semibold">Vendas recentes</h3>
                  <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b text-xs text-muted-foreground">
                          <th className="p-3">Data</th>
                          <th className="p-3">Telegram ID</th>
                          <th className="p-3">Valor</th>
                          <th className="p-3">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDetails.transactions.map((transaction) => (
                          <tr key={transaction.id} className="border-b last:border-0">
                            <td className="p-3">{fmtDate(transaction.created_at)}</td>
                            <td className="p-3">{transaction.tg_user_id ?? "—"}</td>
                            <td className="p-3">{formatTransactionAmount(transaction)}</td>
                            <td className="p-3">
                              <StatusBadge status={transaction.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {selectedDetails.transactions.length === 0 && (
                      <p className="p-3 text-sm text-muted-foreground">Nenhuma venda registrada.</p>
                    )}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Conta criada em {fmtDate(selectedDetails.profile?.created_at)} · Starts exibidos:{" "}
                  {selectedDetails.starts.length}
                </p>
              </>
            )}
          </section>
        )}

        {activeSection === "overview" && overview.data && (
          <section className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border bg-card p-5">
              <h2 className="mb-3 font-semibold">Bots ativos recentes</h2>
              <div className="space-y-2">
                {overview.data.latestBots.map((bot) => (
                  <div
                    key={bot.id}
                    className="flex items-center justify-between gap-2 border-b pb-2 text-sm last:border-0"
                  >
                    <span>
                      {bot.name} <span className="text-muted-foreground">@{bot.username}</span>
                    </span>
                    <StatusBadge status={bot.active ? "active" : "paused"} />
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border bg-card p-5">
              <h2 className="mb-3 font-semibold">Vendas recentes da plataforma</h2>
              <div className="space-y-2">
                {overview.data.latestTransactions.map((transaction) => (
                  <div
                    key={transaction.id}
                    className="flex items-center justify-between gap-2 border-b pb-2 text-sm last:border-0"
                  >
                    <span>
                      {fmtDate(transaction.created_at)} · {formatTransactionAmount(transaction)}
                    </span>
                    <StatusBadge status={transaction.status} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
