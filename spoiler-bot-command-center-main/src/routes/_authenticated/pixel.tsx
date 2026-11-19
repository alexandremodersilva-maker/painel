import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Activity, CheckCircle2, ExternalLink, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  disconnectMetaPixel,
  getMetaPixelDashboard,
  saveMetaPixelSettings,
  testMetaPixelConnection,
} from "@/lib/meta-pixel.functions";

export const Route = createFileRoute("/_authenticated/pixel")({
  head: () => ({ meta: [{ title: "Pixel — TigerBot" }] }),
  component: PixelPage,
});

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "Ocorreu um erro ao configurar o Pixel.";
}

function PixelPage() {
  const queryClient = useQueryClient();
  const dashboardFn = useServerFn(getMetaPixelDashboard);
  const saveFn = useServerFn(saveMetaPixelSettings);
  const disconnectFn = useServerFn(disconnectMetaPixel);
  const testFn = useServerFn(testMetaPixelConnection);
  const [pixelId, setPixelId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [clearAccessToken, setClearAccessToken] = useState(false);
  const [testEventCode, setTestEventCode] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["meta-pixel-dashboard"],
    queryFn: () => dashboardFn(),
  });

  const savedPixelId = data?.pixelId;
  useEffect(() => {
    if (savedPixelId !== undefined) setPixelId(savedPixelId);
  }, [savedPixelId]);

  async function saveSettings() {
    setSaving(true);
    try {
      await saveFn({
        data: {
          pixelId,
          accessToken: accessToken.trim() || undefined,
          clearAccessToken,
        },
      });
      setAccessToken("");
      setClearAccessToken(false);
      toast.success("Configuração do Pixel salva.");
      await queryClient.invalidateQueries({ queryKey: ["meta-pixel-dashboard"] });
    } catch (saveError) {
      toast.error(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    try {
      const result = await testFn({ data: { testEventCode } });
      toast.success(
        result.alreadySent
          ? "O evento de teste já tinha sido enviado."
          : `Meta confirmou ${result.eventsReceived} evento(s) de teste.`,
      );
      setTestEventCode("");
      await queryClient.invalidateQueries({ queryKey: ["meta-pixel-dashboard"] });
    } catch (testError) {
      toast.error(messageFrom(testError));
      await queryClient.invalidateQueries({ queryKey: ["meta-pixel-dashboard"] });
    } finally {
      setTesting(false);
    }
  }

  async function removeConnection() {
    if (!window.confirm("Desconectar o Pixel desta conta?")) return;
    try {
      await disconnectFn();
      setPixelId("");
      setAccessToken("");
      setClearAccessToken(false);
      toast.success("Pixel desconectado.");
      await queryClient.invalidateQueries({ queryKey: ["meta-pixel-dashboard"] });
    } catch (disconnectError) {
      toast.error(messageFrom(disconnectError));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pixel"
        desc="Conecte o Meta Pixel da sua conta para acompanhar as conversões da sua loja."
        actions={
          <a
            href="https://business.facebook.com/events_manager2/list/pixel/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
          >
            Abrir Events Manager <ExternalLink className="size-4" />
          </a>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            {data?.pixelId ? (
              <CheckCircle2 className="size-5 text-emerald-600" />
            ) : (
              <Activity className="size-5 text-muted-foreground" />
            )}
            <div>
              <p className="font-semibold">Pixel do navegador</p>
              <p className="text-sm text-muted-foreground">
                {data?.pixelId
                  ? `Configurado nas lojas — ID ${data.pixelId}`
                  : "Configure um Pixel ID para ativar."}
              </p>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            {data?.hasAccessToken ? (
              <CheckCircle2 className="size-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="size-5 text-amber-600" />
            )}
            <div>
              <p className="font-semibold">Conversions API</p>
              <p className="text-sm text-muted-foreground">
                {data?.hasAccessToken
                  ? "Token guardado com segurança no servidor."
                  : "Adicione o token para enviar compras confirmadas pelo servidor."}
              </p>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <p className="text-sm text-destructive">
            Não foi possível carregar o Pixel: {error.message}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Credenciais da sua conta</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O Pixel ID é público. O token da Conversions API fica somente no servidor e nunca é
            exibido novamente. Informe os visitantes na política de privacidade e obtenha o
            consentimento de marketing exigido para sua região.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="meta-pixel-id">Pixel ID</Label>
            <Input
              id="meta-pixel-id"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ex.: 1703507668119238"
              value={pixelId}
              onChange={(event) => setPixelId(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meta-pixel-token">Token da Conversions API</Label>
            <Input
              id="meta-pixel-token"
              type="password"
              autoComplete="new-password"
              placeholder={data?.hasAccessToken ? "Token já configurado" : "Opcional"}
              value={accessToken}
              onChange={(event) => {
                setAccessToken(event.target.value);
                setClearAccessToken(false);
              }}
            />
            {data?.hasAccessToken && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={clearAccessToken}
                  onChange={(event) => {
                    setClearAccessToken(event.target.checked);
                    if (event.target.checked) setAccessToken("");
                  }}
                />
                Remover token salvo
              </label>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={saving || isPending} onClick={() => void saveSettings()}>
            {saving ? "Salvando…" : "Salvar configuração"}
          </Button>
          {data?.pixelId && (
            <Button variant="outline" disabled={saving} onClick={() => void removeConnection()}>
              <Trash2 className="size-4" /> Desconectar Pixel
            </Button>
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Testar a conexão</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Copie o código de teste em Events Manager → Testar eventos. O teste não entra nos
            relatórios de produção.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full space-y-2 sm:max-w-sm">
            <Label htmlFor="meta-pixel-test-code">Código de teste</Label>
            <Input
              id="meta-pixel-test-code"
              autoComplete="off"
              placeholder="Ex.: TEST12345"
              value={testEventCode}
              onChange={(event) => setTestEventCode(event.target.value)}
            />
          </div>
          <Button
            variant="outline"
            disabled={
              testing ||
              isPending ||
              !data?.pixelId ||
              !data.hasAccessToken ||
              !testEventCode.trim()
            }
            onClick={() => void testConnection()}
          >
            {testing ? "Enviando…" : "Enviar evento de teste"}
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Eventos do TigerBot</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O Pixel do navegador envia PageView, ViewContent e InitiateCheckout na loja. Compras
            confirmadas são enviadas também pela Conversions API quando há token configurado. O
            histórico abaixo mostra os envios feitos pelo servidor; métricas de anúncios ficam no
            Events Manager.
          </p>
        </div>
        {isPending ? (
          <p className="text-sm text-muted-foreground">Carregando eventos…</p>
        ) : data?.events.length ? (
          <div className="divide-y">
            {data.events.map((event) => (
              <div
                key={event.id}
                className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">
                    {event.event_name}{" "}
                    <span className="text-muted-foreground">· {event.pixel_id}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {event.message ?? "Envio registrado."}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span
                    className={
                      event.status === "sent"
                        ? "font-medium text-emerald-600"
                        : event.status === "failed"
                          ? "font-medium text-destructive"
                          : "font-medium text-amber-600"
                    }
                  >
                    {event.status === "sent"
                      ? "Enviado"
                      : event.status === "failed"
                        ? "Falhou"
                        : "Pendente"}
                  </span>
                  <time dateTime={event.created_at}>
                    {new Date(event.created_at).toLocaleString()}
                  </time>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">
            Ainda não há eventos enviados pelo servidor. Faça um teste de conexão ou aguarde uma
            compra confirmada na loja.
          </p>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        O Pixel só é carregado nas lojas públicas da conta. O painel administrativo não é rastreado.
      </p>
    </div>
  );
}
