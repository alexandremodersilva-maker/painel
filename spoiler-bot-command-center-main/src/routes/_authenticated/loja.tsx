import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Plus,
  Store,
  Trash2,
  Video,
} from "lucide-react";
import { PageHeader } from "@/components/admin/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { redeemStoreToken, saveStoreSettings } from "@/lib/storefront.functions";
import { storefrontOrigin } from "@/lib/storefront-url";

export const Route = createFileRoute("/_authenticated/loja")({
  head: () => ({ meta: [{ title: "Loja pública — TigerBot" }] }),
  component: StoreSettings,
});

const themes = [
  ["tiger", "Tiger (âmbar)"],
  ["rose", "Rosa claro"],
  ["ocean", "Oceano"],
  ["violet", "Violeta"],
  ["emerald", "Esmeralda"],
] as const;

function StoreSettings() {
  const { data: settings, refetch } = useQuery({
    queryKey: ["store-settings"],
    queryFn: async () => {
      const [stores, bots] = await Promise.all([
        supabase.from("owner_stores").select("*").order("created_at"),
        supabase.from("bots").select("id, username, name").order("created_at"),
      ]);
      if (stores.error) throw stores.error;
      if (bots.error) throw bots.error;
      return { stores: stores.data ?? [], bots: bots.data ?? [] };
    },
  });
  const stores = useMemo(() => settings?.stores ?? [], [settings?.stores]);
  const bots = useMemo(() => settings?.bots ?? [], [settings?.bots]);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const saved = stores.find((store) => store.id === selectedStoreId);
  const saveSettingsFn = useServerFn(saveStoreSettings);
  const redeemTokenFn = useServerFn(redeemStoreToken);
  const [slug, setSlug] = useState<string | null>(null);
  const [botId, setBotId] = useState<string | null>(null);
  const [contact, setContact] = useState<string | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [locale, setLocale] = useState<"pt-BR" | "en" | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [backgroundFile, setBackgroundFile] = useState<File | null>(null);
  const [backgroundPreview, setBackgroundPreview] = useState<string | null>(null);
  const [savedBackgroundPreview, setSavedBackgroundPreview] = useState<string | null>(null);
  const [previewVideoFile, setPreviewVideoFile] = useState<File | null>(null);
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [savedPreviewVideoUrl, setSavedPreviewVideoUrl] = useState<string | null>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const previewVideoInputRef = useRef<HTMLInputElement>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const currentSlug = slug ?? saved?.store_slug ?? "";
  const currentBotId = botId ?? saved?.bot_id ?? "";
  const currentContact = contact ?? saved?.store_telegram_contact ?? "";
  const currentTheme = theme ?? saved?.store_theme ?? "tiger";
  const currentLocale = locale ?? saved?.store_locale ?? "pt-BR";
  const currentEnabled = enabled ?? saved?.store_enabled ?? false;
  const storeUrl =
    currentSlug && typeof window !== "undefined"
      ? `${storefrontOrigin(window.location.origin)}/loja/${currentSlug}`
      : "";

  useEffect(() => {
    if (!settings) return;
    if (selectedStoreId === "new") return;
    if (stores.length === 0) setSelectedStoreId("");
    else if (!stores.some((store) => store.id === selectedStoreId)) {
      const firstStore = stores[0];
      if (firstStore) setSelectedStoreId(firstStore.id);
    }
  }, [selectedStoreId, settings, stores]);

  useEffect(() => {
    setSlug(saved?.store_slug ?? "");
    setBotId(saved?.bot_id ?? "");
    setContact(saved?.store_telegram_contact ?? "");
    setTheme(saved?.store_theme ?? "tiger");
    setLocale(saved?.store_locale ?? "pt-BR");
    setEnabled(saved?.store_enabled ?? false);
    setBackgroundFile(null);
    setPreviewVideoFile(null);
  }, [
    saved?.id,
    saved?.bot_id,
    saved?.store_enabled,
    saved?.store_locale,
    saved?.store_slug,
    saved?.store_telegram_contact,
    saved?.store_theme,
  ]);

  useEffect(() => {
    if (!backgroundFile) {
      setBackgroundPreview(null);
      return;
    }
    const preview = URL.createObjectURL(backgroundFile);
    setBackgroundPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [backgroundFile]);

  useEffect(() => {
    if (!previewVideoFile) {
      setPreviewVideoUrl(null);
      return;
    }
    const preview = URL.createObjectURL(previewVideoFile);
    setPreviewVideoUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [previewVideoFile]);

  useEffect(() => {
    const path = saved?.store_background_image;
    if (!path) {
      setSavedBackgroundPreview(null);
      return;
    }
    let active = true;
    void supabase.storage
      .from("bot-media")
      .createSignedUrl(path, 3600)
      .then(({ data, error }) => {
        if (error) {
          toast.error(`Não foi possível carregar a foto de fundo: ${error.message}`);
          return;
        }
        if (active) setSavedBackgroundPreview(data.signedUrl);
      });
    return () => {
      active = false;
    };
  }, [saved?.store_background_image]);

  useEffect(() => {
    const path = saved?.store_preview_video;
    if (!path) {
      setSavedPreviewVideoUrl(null);
      return;
    }
    let active = true;
    void supabase.storage
      .from("bot-media")
      .createSignedUrl(path, 3600)
      .then(({ data, error }) => {
        if (error) {
          toast.error(`Não foi possível carregar o vídeo de prévia: ${error.message}`);
          return;
        }
        if (active) setSavedPreviewVideoUrl(data.signedUrl);
      });
    return () => {
      active = false;
    };
  }, [saved?.store_preview_video]);

  async function save() {
    setBusy(true);
    const uploadedPaths: string[] = [];
    let settingsSaved = false;
    let ownerId: string | undefined;
    try {
      const files = [
        {
          file: backgroundFile,
          type: "image",
          allowed: ["image/jpeg", "image/png", "image/webp"],
          maxBytes: 8 * 1024 * 1024,
          message: "Escolha uma imagem JPG, PNG ou WebP de até 8 MB.",
        },
        {
          file: previewVideoFile,
          type: "preview",
          allowed: ["video/mp4", "video/webm"],
          maxBytes: 50 * 1024 * 1024,
          message: "Escolha um vídeo MP4 ou WebM de até 50 MB.",
        },
      ];
      const selectedFiles = files.filter((item): item is (typeof files)[number] & { file: File } =>
        Boolean(item.file),
      );
      if (selectedFiles.length) {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!userData.user) throw new Error("Entre na sua conta para enviar a imagem.");
        ownerId = userData.user.id;
        for (const item of selectedFiles) {
          if (!item.allowed.includes(item.file.type) || item.file.size > item.maxBytes)
            throw new Error(item.message);
          const path = `${userData.user.id}/storefront/${item.type}-${crypto.randomUUID()}-${item.file.name.replace(/[^\w.-]/g, "_")}`;
          const { error: uploadError } = await supabase.storage
            .from("bot-media")
            .upload(path, item.file, { contentType: item.file.type });
          if (uploadError) throw uploadError;
          uploadedPaths.push(path);
        }
      }
      const backgroundPath =
        uploadedPaths.find((path) => path.includes("/image-")) ??
        saved?.store_background_image ??
        null;
      const previewVideoPath =
        uploadedPaths.find((path) => path.includes("/preview-")) ??
        saved?.store_preview_video ??
        null;
      const storeId = saved?.id ?? crypto.randomUUID();
      await saveSettingsFn({
        data: {
          storeId,
          botId: currentBotId || null,
          slug: currentSlug.trim().toLowerCase(),
          enabled: currentEnabled,
          telegramContact: currentContact,
          locale: currentLocale as "pt-BR" | "en",
          theme: currentTheme as "tiger" | "rose" | "ocean" | "violet" | "emerald",
          backgroundImage: backgroundPath,
          previewVideo: previewVideoPath,
        },
      });
      setSelectedStoreId(storeId);
      settingsSaved = true;
      if (uploadedPaths.length && ownerId) {
        const oldPaths: string[] = [];
        if (
          saved?.store_background_image &&
          saved.store_background_image !== backgroundPath &&
          saved.store_background_image.startsWith(`${ownerId}/storefront/`)
        )
          oldPaths.push(saved.store_background_image);
        if (
          saved?.store_preview_video &&
          saved.store_preview_video !== previewVideoPath &&
          saved.store_preview_video.startsWith(`${ownerId}/storefront/`)
        )
          oldPaths.push(saved.store_preview_video);
        if (oldPaths.length) {
          const { error: removeError } = await supabase.storage.from("bot-media").remove(oldPaths);
          if (removeError) {
            console.error("Could not remove replaced storefront media", removeError);
            toast.error("Loja salva, mas não foi possível remover a mídia antiga.");
          }
        }
      }
      setBackgroundFile(null);
      setPreviewVideoFile(null);
      toast.success("Configurações da loja salvas");
      await refetch();
    } catch (error) {
      if (uploadedPaths.length && !settingsSaved) {
        const { error: cleanupError } = await supabase.storage
          .from("bot-media")
          .remove(uploadedPaths);
        if (cleanupError) console.error("Could not clean failed store image upload", cleanupError);
      }
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a loja.");
    } finally {
      setBusy(false);
    }
  }

  async function validateToken() {
    setBusy(true);
    try {
      const result = await redeemTokenFn({ data: { token } });
      toast.success(`Entrega confirmada: ${result.planName}`);
      setToken("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível validar o token.");
    } finally {
      setBusy(false);
    }
  }

  async function copyStoreUrl() {
    if (!currentSlug) return;
    await navigator.clipboard.writeText(storeUrl);
    toast.success("Link da loja copiado");
  }

  function createStore() {
    setSelectedStoreId("new");
    setSlug("");
    setBotId(bots[0]?.id ?? "");
    setContact("");
    setTheme("tiger");
    setLocale("pt-BR");
    setEnabled(false);
    setBackgroundFile(null);
    setPreviewVideoFile(null);
  }

  async function deleteStore() {
    if (!saved || !confirm(`Excluir a loja "${saved.store_slug}"?`)) return;
    const { error } = await supabase.from("owner_stores").delete().eq("id", saved.id);
    if (error) {
      toast.error(`Não foi possível excluir a loja: ${error.message}`);
      return;
    }
    toast.success("Loja excluída");
    setSelectedStoreId("");
    await refetch();
  }

  return (
    <div>
      <PageHeader
        title="Loja pública"
        desc="Configure o endereço, o tema e o atendimento da sua loja. Os planos são editados na aba Planos."
      />
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <Label htmlFor="store-selection" className="shrink-0">
          Minhas lojas
        </Label>
        <select
          id="store-selection"
          className="h-10 min-w-48 flex-1 rounded-md border bg-background px-3 text-sm"
          value={selectedStoreId}
          onChange={(event) => setSelectedStoreId(event.target.value)}
        >
          {!stores.length && <option value="">Nenhuma loja criada</option>}
          {stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.store_slug} · @
              {bots.find((bot) => bot.id === store.bot_id)?.username ?? "sem bot"}
            </option>
          ))}
          {selectedStoreId === "new" && <option value="new">Nova loja</option>}
        </select>
        <Button type="button" variant="outline" onClick={createStore}>
          <Plus className="size-4" /> Nova loja
        </Button>
        {saved && (
          <Button type="button" variant="ghost" onClick={deleteStore}>
            <Trash2 className="size-4" /> Excluir
          </Button>
        )}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            <Store className="size-5 text-primary" />
            <h2 className="font-semibold">Configuração da loja</h2>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-bot">Bot vinculado</Label>
            <select
              id="store-bot"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={currentBotId}
              onChange={(event) => setBotId(event.target.value)}
            >
              <option value="">Selecione o bot</option>
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name} · @{bot.username}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              A vitrine exibirá apenas os produtos e o bot selecionados.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-slug">Endereço</Label>
            <div className="flex">
              <span className="flex items-center rounded-l-md border border-r-0 bg-muted px-3 text-xs text-muted-foreground">
                /loja/
              </span>
              <Input
                id="store-slug"
                value={currentSlug}
                onChange={(event) =>
                  setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
                }
                placeholder="minha-loja"
                className="rounded-l-none"
                maxLength={40}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Use letras minúsculas, números e hífens.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-telegram">Telegram de atendimento</Label>
            <Input
              id="store-telegram"
              value={currentContact}
              onChange={(event) => setContact(event.target.value)}
              placeholder="@seu_usuario ou https://t.me/seu_usuario"
            />
          </div>
          <div className="space-y-2">
            <Label>Público da loja</Label>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Público da loja">
              {[
                { value: "pt-BR", flag: "🇧🇷", title: "Brasil", detail: "Abre em português" },
                { value: "en", flag: "🌎", title: "Internacional", detail: "Opens in English" },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={currentLocale === option.value}
                  onClick={() => setLocale(option.value as "pt-BR" | "en")}
                  className={`flex min-w-0 items-center gap-2 rounded-xl border p-3 text-left transition-colors ${
                    currentLocale === option.value
                      ? "border-primary/50 bg-primary/10 text-foreground"
                      : "border-border bg-background/50 text-muted-foreground hover:bg-accent"
                  }`}
                >
                  <span className="text-xl" aria-hidden="true">
                    {option.flag}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{option.title}</span>
                    <span className="block truncate text-xs">{option.detail}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="space-y-2">
              <Label>Vídeo de prévia da loja</Label>
              <input
                ref={previewVideoInputRef}
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(event) => setPreviewVideoFile(event.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => previewVideoInputRef.current?.click()}
              >
                <Video className="size-4" />
                {previewVideoFile ? previewVideoFile.name : "Escolher vídeo"}
              </Button>
              <p className="text-xs text-muted-foreground">
                MP4 ou WebM, até 50 MB. O vídeo aparece na vitrine antes dos planos.
              </p>
              {previewVideoUrl || savedPreviewVideoUrl ? (
                <video
                  src={previewVideoUrl ?? savedPreviewVideoUrl ?? undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full rounded-xl bg-black object-contain"
                />
              ) : saved?.store_preview_video ? (
                <p className="text-xs text-muted-foreground">Carregando vídeo salvo...</p>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              A loja abre nesse idioma. O visitante pode mudar para português, inglês ou espanhol.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-theme">Tema da loja</Label>
            <select
              id="store-theme"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={currentTheme}
              onChange={(event) => setTheme(event.target.value)}
            >
              {themes.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>Foto de fundo da loja</Label>
            <input
              ref={backgroundInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(event) => setBackgroundFile(event.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => backgroundInputRef.current?.click()}
            >
              <ImagePlus className="size-4" />
              Escolher foto
            </Button>
            {backgroundPreview ? (
              <img
                src={backgroundPreview}
                alt="Prévia do fundo da loja"
                className="h-36 w-full rounded-xl object-cover"
              />
            ) : savedBackgroundPreview ? (
              <img
                src={savedBackgroundPreview}
                alt="Foto de fundo atual"
                className="h-36 w-full rounded-xl object-cover"
              />
            ) : saved?.store_background_image ? (
              <p className="text-xs text-muted-foreground">Carregando foto salva...</p>
            ) : null}
          </div>
          <label className="flex items-center gap-3 rounded-xl border p-3 text-sm">
            <input
              type="checkbox"
              checked={currentEnabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="size-4 accent-primary"
            />
            Publicar loja e aceitar compras
          </label>
          <Button onClick={save} disabled={busy || !currentSlug || !currentBotId}>
            {busy ? "Salvando..." : "Salvar loja"}
          </Button>
          {currentSlug && (
            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button variant="outline" onClick={copyStoreUrl}>
                <Copy className="size-4" /> Copiar link
              </Button>
              {currentEnabled && (
                <Button variant="outline" asChild>
                  <a href={storeUrl}>
                    <ExternalLink className="size-4" /> Abrir loja
                  </a>
                </Button>
              )}
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            <KeyRound className="size-5 text-primary" />
            <h2 className="font-semibold">Confirmar entrega</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Após o pagamento, o cliente envia o token pelo Telegram. Validar o token registra a
            entrega e impede novo uso.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="access-token">Token do cliente</Label>
            <Input
              id="access-token"
              value={token}
              onChange={(event) => setToken(event.target.value.toUpperCase())}
              placeholder="TB-..."
              autoComplete="off"
            />
          </div>
          <Button onClick={validateToken} disabled={busy || !token.trim()}>
            <CheckCircle2 className="size-4" /> Validar e confirmar entrega
          </Button>
        </section>
      </div>
    </div>
  );
}
