import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, ExternalLink, ImagePlus, Link2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  LINK_BIO_ACCOUNT_LIMIT,
  LINK_BIO_BOT_LIMIT,
  LINK_BIO_BUTTON_STYLES,
  LINK_BIO_MAX_LINKS,
  LINK_BIO_PLATFORMS,
  LINK_BIO_THEMES,
  linkBioAccentColor,
  linkBioBackground,
  linkBioFormSchema,
  linkBioSocialLinksSchema,
  normalizeLinkBioSlug,
  slugifyLinkBio,
  type LinkBioForm,
  type LinkBioSocialLink,
} from "@/lib/link-bio";
import { deleteLinkBio, listLinkBiosForBot, saveLinkBio } from "@/lib/link-bio.functions";
import { LinkBioCard, type LinkBioPresentation } from "@/components/link-bio-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type LinkBioBot = {
  id: string;
  owner_id: string | null;
  username: string;
  name: string;
};

type LinkBioRow = {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  bio: string;
  photo_path: string | null;
  is_online: boolean;
  theme: LinkBioForm["theme"];
  accent_color: string;
  button_style: LinkBioForm["buttonStyle"];
  social_links: LinkBioSocialLink[];
};

const platformDefaults: Record<LinkBioSocialLink["platform"], string> = {
  instagram: "Instagram",
  telegram: "Telegram",
  tiktok: "TikTok",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  x: "X",
  website: "Meu site",
  custom: "Meu link",
};

function rowToForm(row: LinkBioRow, botId: string): LinkBioForm {
  return {
    id: row.id,
    botId,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    bio: row.bio,
    photoPath: row.photo_path,
    isOnline: row.is_online,
    theme: row.theme,
    accentColor: linkBioAccentColor(row.theme, row.accent_color),
    buttonStyle: row.button_style,
    socialLinks: linkBioSocialLinksSchema.parse(row.social_links),
  };
}

function createForm(bot: LinkBioBot, existing: LinkBioRow[]): LinkBioForm {
  const base = slugifyLinkBio(bot.username || bot.name || "linkbio");
  let slug = base;
  let suffix = 2;
  while (existing.some((item) => item.slug === slug)) {
    const ending = `-${suffix++}`;
    slug = `${base.slice(0, 32 - ending.length)}${ending}`;
  }
  return {
    botId: bot.id,
    slug,
    title: bot.name || "Meu Link Bio",
    subtitle: "",
    bio: "",
    photoPath: null,
    isOnline: true,
    theme: "rose",
    accentColor: "#ef4444",
    buttonStyle: "solid",
    socialLinks: [],
  };
}

function presentDraft(draft: LinkBioForm, photoUrl: string | null): LinkBioPresentation {
  return {
    title: draft.title || "Seu nome",
    slug: draft.slug || "seu-link",
    subtitle: draft.subtitle,
    bio: draft.bio,
    photoUrl,
    isOnline: draft.isOnline,
    theme: draft.theme,
    accentColor: draft.accentColor,
    buttonStyle: draft.buttonStyle,
    socialLinks: draft.socialLinks.filter((link) => /^https:\/\//i.test(link.url)),
  };
}

function fileExtension(file: File) {
  const extensions: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  return extensions[file.type] ?? null;
}

export function LinkBioManager({ bot }: { bot: LinkBioBot }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listLinkBiosForBot);
  const saveFn = useServerFn(saveLinkBio);
  const deleteFn = useServerFn(deleteLinkBio);
  const photoInput = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LinkBioForm | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const data = useQuery({
    queryKey: ["link-bios", bot.id],
    queryFn: () => listFn({ data: { botId: bot.id } }),
    retry: false,
  });
  const items = useMemo(() => data.data?.items ?? [], [data.data?.items]);
  const totalCount = data.data?.accountCount ?? 0;
  const botCount = data.data?.botCount ?? 0;
  const canCreate = totalCount < LINK_BIO_ACCOUNT_LIMIT && botCount < LINK_BIO_BOT_LIMIT;

  useEffect(() => {
    if (!pendingPhoto) {
      setPendingPhotoPreview(null);
      return;
    }
    const preview = URL.createObjectURL(pendingPhoto);
    setPendingPhotoPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [pendingPhoto]);

  useEffect(() => {
    const firstItem = items[0];
    if (selectedId === null && firstItem) {
      setSelectedId(firstItem.id);
      setDraft(rowToForm(firstItem, bot.id));
    } else if (
      selectedId &&
      selectedId !== "new" &&
      !items.some((item) => item.id === selectedId)
    ) {
      if (firstItem) {
        setSelectedId(firstItem.id);
        setDraft(rowToForm(firstItem, bot.id));
      } else {
        setSelectedId(null);
        setDraft(null);
      }
    }
  }, [bot.id, items, selectedId]);

  const savedPhotoUrl = draft?.photoPath
    ? supabase.storage.from("link-bio-media").getPublicUrl(draft.photoPath).data.publicUrl
    : null;
  const preview = draft ? presentDraft(draft, pendingPhotoPreview ?? savedPhotoUrl) : null;
  const publicUrl =
    draft?.slug && typeof window !== "undefined"
      ? `${window.location.origin}/linkbio/${draft.slug}`
      : "";

  function selectBio(row: LinkBioRow) {
    setSelectedId(row.id);
    setDraft(rowToForm(row, bot.id));
    setPendingPhoto(null);
  }

  function startNew() {
    setSelectedId("new");
    setPendingPhoto(null);
    setDraft(createForm(bot, items));
  }

  function changeField<K extends keyof LinkBioForm>(key: K, value: LinkBioForm[K]) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  function changeSocialLink(id: string, patch: Partial<LinkBioSocialLink>) {
    setDraft((current) =>
      current
        ? {
            ...current,
            socialLinks: current.socialLinks.map((link) =>
              link.id === id ? { ...link, ...patch } : link,
            ),
          }
        : current,
    );
  }

  function addSocialLink() {
    if (!draft || draft.socialLinks.length >= LINK_BIO_MAX_LINKS) return;
    const platform = "instagram";
    setDraft({
      ...draft,
      socialLinks: [
        ...draft.socialLinks,
        {
          id: crypto.randomUUID(),
          platform,
          label: platformDefaults[platform],
          url: "",
        },
      ],
    });
  }

  function removeSocialLink(id: string) {
    if (!draft) return;
    setDraft({
      ...draft,
      socialLinks: draft.socialLinks.filter((link) => link.id !== id),
    });
  }

  function choosePhoto(file?: File) {
    if (!file) return;
    if (!fileExtension(file)) {
      toast.error("Escolha uma imagem JPG, PNG ou WEBP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("A foto precisa ter no máximo 5 MB.");
      return;
    }
    setPendingPhoto(file);
  }

  async function save() {
    if (!draft) return;
    const parsed = linkBioFormSchema.safeParse(draft);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Revise os dados da Link Bio.");
      return;
    }
    if (!bot.owner_id) {
      toast.error("Não foi possível identificar a conta proprietária deste bot.");
      return;
    }

    setBusy(true);
    let uploadedPath: string | null = null;
    try {
      let photoPath = parsed.data.photoPath;
      if (pendingPhoto) {
        const extension = fileExtension(pendingPhoto);
        if (!extension) throw new Error("Escolha uma imagem JPG, PNG ou WEBP.");
        uploadedPath = `${bot.owner_id}/link-bio/${bot.id}/${crypto.randomUUID()}.${extension}`;
        const { error } = await supabase.storage
          .from("link-bio-media")
          .upload(uploadedPath, pendingPhoto, {
            contentType: pendingPhoto.type,
            upsert: false,
          });
        if (error) throw new Error(`Não foi possível enviar a foto: ${error.message}`);
        photoPath = uploadedPath;
      }

      const saved = await saveFn({ data: { ...parsed.data, photoPath } });
      const oldPhoto = draft.id
        ? (items.find((item) => item.id === draft.id)?.photo_path ?? null)
        : null;
      let cleanupWarning = false;
      if (oldPhoto && oldPhoto !== saved.photo_path) {
        const { error } = await supabase.storage.from("link-bio-media").remove([oldPhoto]);
        cleanupWarning = Boolean(error);
      }

      setSelectedId(saved.id);
      setDraft(rowToForm(saved, bot.id));
      setPendingPhoto(null);
      await qc.invalidateQueries({ queryKey: ["link-bios", bot.id] });
      toast.success("Link Bio salva!");
      if (cleanupWarning)
        toast.warning("A Link Bio foi salva, mas a foto anterior não foi removida.");
    } catch (error) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage
          .from("link-bio-media")
          .remove([uploadedPath]);
        if (cleanupError) {
          toast.error(
            `${error instanceof Error ? error.message : "Não foi possível salvar."} A foto enviada também não pôde ser removida.`,
          );
          setBusy(false);
          return;
        }
      }
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a Link Bio.");
    } finally {
      setBusy(false);
    }
  }

  async function removeBio() {
    if (!draft?.id) return;
    if (!window.confirm(`Excluir a Link Bio /${draft.slug}? Essa ação não pode ser desfeita.`))
      return;
    setBusy(true);
    try {
      const result = await deleteFn({ data: { id: draft.id, botId: bot.id } });
      toast.success("Link Bio excluída.");
      if (result.cleanupWarning)
        toast.warning(`A foto antiga não pôde ser removida: ${result.cleanupWarning}`);
      setDraft(null);
      setSelectedId(null);
      setPendingPhoto(null);
      await qc.invalidateQueries({ queryKey: ["link-bios", bot.id] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir a Link Bio.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success("Link copiado!");
    } catch {
      toast.error("Não foi possível copiar. Copie a URL exibida manualmente.");
    }
  }

  if (data.isLoading)
    return (
      <div className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
        Carregando Link Bios...
      </div>
    );
  if (data.error)
    return (
      <div className="rounded-2xl border border-destructive/30 bg-card p-6 text-sm text-destructive">
        Não foi possível carregar as Link Bios: {(data.error as Error).message}
      </div>
    );

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-[26px] border border-red-500/20 bg-[radial-gradient(ellipse_at_top_right,rgba(239,68,68,0.2),transparent_44%),linear-gradient(135deg,#100d17,#0b111b_65%,#171024)] p-5 sm:p-7">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-red-300">
              Página pessoal do bot
            </p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
              Link Bio com a sua cara
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              Monte uma página centralizada com sua foto, status, cores e ícones que levam direto às
              suas redes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-white/75">
              Conta: {totalCount}/{LINK_BIO_ACCOUNT_LIMIT}
            </span>
            <span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-white/75">
              @{bot.username}: {botCount}/{LINK_BIO_BOT_LIMIT}
            </span>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <div className="min-w-0 space-y-4">
          <section className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">Perfis deste bot</h3>
                <p className="text-xs text-muted-foreground">
                  Cada bot pode ter até 2 páginas; sua conta pode ter até 5.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={startNew}
                disabled={!canCreate || busy}
              >
                <Plus className="size-4" />
                Criar Link Bio
              </Button>
            </div>
            {items.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectBio(item)}
                    className={`max-w-full rounded-xl border px-3 py-2 text-left text-sm transition ${
                      selectedId === item.id
                        ? "border-red-500/50 bg-red-500/10 text-red-200"
                        : "border-border bg-background/50 hover:border-red-500/30"
                    }`}
                  >
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      /linkbio/{item.slug}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                Você ainda não criou uma Link Bio para este bot.
              </p>
            )}
            {!canCreate && (
              <p className="mt-3 text-xs text-amber-500">
                {botCount >= LINK_BIO_BOT_LIMIT
                  ? "Este bot já atingiu o limite de 2 Link Bios."
                  : "Sua conta já atingiu o limite total de 5 Link Bios."}
              </p>
            )}
          </section>

          {draft ? (
            <>
              <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
                <div>
                  <h3 className="font-semibold">Perfil e endereço</h3>
                  <p className="text-xs text-muted-foreground">
                    O link fica público para qualquer pessoa que o receber.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Label htmlFor="link-bio-title">Nome que aparece na página</Label>
                    <Input
                      id="link-bio-title"
                      maxLength={48}
                      value={draft.title}
                      onChange={(event) => changeField("title", event.target.value)}
                      placeholder="Seu nome ou marca"
                    />
                  </div>
                  <div>
                    <Label htmlFor="link-bio-slug">Seu endereço</Label>
                    <div className="mt-1 flex items-center rounded-md border bg-background px-3">
                      <span className="shrink-0 text-xs text-muted-foreground">/linkbio/</span>
                      <Input
                        id="link-bio-slug"
                        maxLength={32}
                        value={draft.slug}
                        onChange={(event) =>
                          changeField("slug", normalizeLinkBioSlug(event.target.value))
                        }
                        className="border-0 px-1 shadow-none focus-visible:ring-0"
                        placeholder="seu-nome"
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="link-bio-subtitle">Frase curta</Label>
                    <Input
                      id="link-bio-subtitle"
                      maxLength={80}
                      value={draft.subtitle}
                      onChange={(event) => changeField("subtitle", event.target.value)}
                      placeholder="Ex.: Criadora de conteúdo"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="link-bio-description">Texto da sua página</Label>
                    <Textarea
                      id="link-bio-description"
                      maxLength={300}
                      rows={4}
                      value={draft.bio}
                      onChange={(event) => changeField("bio", event.target.value)}
                      placeholder="Conte o que as pessoas encontram nos seus links."
                    />
                    <p className="mt-1 text-right text-xs text-muted-foreground">
                      {draft.bio.length}/300
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border bg-background/40 p-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex size-20 items-center justify-center overflow-hidden rounded-full border bg-muted">
                      {pendingPhotoPreview || savedPhotoUrl ? (
                        <img
                          src={pendingPhotoPreview ?? savedPhotoUrl ?? undefined}
                          alt="Prévia da foto da Link Bio"
                          className="size-full object-cover"
                        />
                      ) : (
                        <ImagePlus className="size-7 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">Foto própria da Link Bio</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Essa foto aparece na página e na prévia ao compartilhar — não a foto do bot.
                        JPG, PNG ou WEBP até 5 MB.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => photoInput.current?.click()}
                          disabled={busy}
                        >
                          <ImagePlus className="size-4" /> Escolher foto
                        </Button>
                        {(draft.photoPath || pendingPhoto) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setPendingPhoto(null);
                              changeField("photoPath", null);
                            }}
                            disabled={busy}
                          >
                            <X className="size-4" /> Remover
                          </Button>
                        )}
                      </div>
                      <input
                        ref={photoInput}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(event) => {
                          choosePhoto(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-xl border bg-background/40 p-4">
                  <div>
                    <Label htmlFor="link-bio-online">Status do perfil</Label>
                    <p className="text-xs text-muted-foreground">
                      Mostra um indicador online ou offline na página.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {draft.isOnline ? "Online" : "Offline"}
                    </span>
                    <Switch
                      id="link-bio-online"
                      checked={draft.isOnline}
                      onCheckedChange={(checked) => changeField("isOnline", checked)}
                      disabled={busy}
                    />
                  </div>
                </div>
              </section>

              <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">Redes e links</h3>
                    <p className="text-xs text-muted-foreground">
                      O ícone acompanha a plataforma escolhida e abre o link salvo.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addSocialLink}
                    disabled={draft.socialLinks.length >= LINK_BIO_MAX_LINKS || busy}
                  >
                    <Plus className="size-4" /> Adicionar link
                  </Button>
                </div>
                {draft.socialLinks.length === 0 && (
                  <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                    Adicione Instagram, Telegram, TikTok, WhatsApp, seu site e outros links.
                  </p>
                )}
                <div className="space-y-3">
                  {draft.socialLinks.map((link, index) => (
                    <div
                      key={link.id}
                      className="grid gap-3 rounded-xl border bg-background/40 p-3 sm:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)_auto]"
                    >
                      <div>
                        <Label htmlFor={`link-bio-platform-${link.id}`}>Plataforma</Label>
                        <select
                          id={`link-bio-platform-${link.id}`}
                          className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                          value={link.platform}
                          onChange={(event) => {
                            const platform = event.target.value as LinkBioSocialLink["platform"];
                            changeSocialLink(link.id, {
                              platform,
                              label: platformDefaults[platform],
                            });
                          }}
                        >
                          {LINK_BIO_PLATFORMS.map((platform) => (
                            <option key={platform.value} value={platform.value}>
                              {platform.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label htmlFor={`link-bio-label-${link.id}`}>Texto do botão</Label>
                        <Input
                          id={`link-bio-label-${link.id}`}
                          maxLength={32}
                          value={link.label}
                          onChange={(event) =>
                            changeSocialLink(link.id, { label: event.target.value })
                          }
                          placeholder="Instagram"
                        />
                      </div>
                      <div>
                        <Label htmlFor={`link-bio-url-${link.id}`}>URL HTTPS</Label>
                        <Input
                          id={`link-bio-url-${link.id}`}
                          type="url"
                          inputMode="url"
                          value={link.url}
                          onChange={(event) =>
                            changeSocialLink(link.id, { url: event.target.value })
                          }
                          placeholder={
                            link.platform === "telegram"
                              ? "https://t.me/seuusuario"
                              : "https://instagram.com/seuusuario"
                          }
                        />
                      </div>
                      <div className="flex items-end justify-between gap-2 sm:justify-end">
                        <span className="pb-2 text-xs text-muted-foreground">Link {index + 1}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remover link ${link.label}`}
                          onClick={() => removeSocialLink(link.id)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Até {LINK_BIO_MAX_LINKS} links. Use endereços HTTPS começando com https://.
                </p>
              </section>

              <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
                <div>
                  <h3 className="font-semibold">Visual e cores</h3>
                  <p className="text-xs text-muted-foreground">
                    Escolha uma atmosfera e ajuste a cor principal do seu jeito.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {LINK_BIO_THEMES.map((theme) => (
                    <button
                      key={theme.value}
                      type="button"
                      onClick={() => {
                        changeField("theme", theme.value);
                        changeField("accentColor", theme.color);
                      }}
                      className={`flex items-center gap-2 rounded-xl border p-3 text-left text-sm transition ${
                        draft.theme === theme.value
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <span
                        className="size-6 shrink-0 rounded-full border border-white/20"
                        style={{ backgroundColor: theme.color }}
                      />
                      {theme.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background/40 p-3">
                  <div>
                    <Label htmlFor="link-bio-accent">Cor personalizada</Label>
                    <p className="text-xs text-muted-foreground">
                      Use o seletor ou informe seu tom favorito.
                    </p>
                  </div>
                  <input
                    id="link-bio-accent"
                    type="color"
                    value={draft.accentColor}
                    onChange={(event) => changeField("accentColor", event.target.value)}
                    className="size-10 cursor-pointer rounded-lg border bg-transparent p-1"
                  />
                  <Input
                    aria-label="Código hexadecimal da cor"
                    value={draft.accentColor}
                    maxLength={7}
                    onChange={(event) => changeField("accentColor", event.target.value)}
                    className="w-28 font-mono uppercase"
                  />
                  <div className="ml-auto flex flex-wrap gap-1">
                    {LINK_BIO_BUTTON_STYLES.map((style) => (
                      <button
                        key={style.value}
                        type="button"
                        onClick={() => changeField("buttonStyle", style.value)}
                        className={`rounded-lg border px-2.5 py-2 text-xs ${
                          draft.buttonStyle === style.value
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground"
                        }`}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-muted-foreground">Seu link público</p>
                  <p className="truncate text-sm font-semibold">{publicUrl}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {draft.id && (
                    <Button type="button" variant="ghost" onClick={removeBio} disabled={busy}>
                      <Trash2 className="size-4" /> Excluir
                    </Button>
                  )}
                  {draft.id && (
                    <Button type="button" variant="outline" onClick={copyLink} disabled={busy}>
                      <Copy className="size-4" /> Copiar
                    </Button>
                  )}
                  <Button type="button" onClick={save} disabled={busy}>
                    <Check className="size-4" /> {busy ? "Salvando..." : "Salvar Link Bio"}
                  </Button>
                </div>
              </section>
            </>
          ) : (
            <section className="rounded-2xl border border-dashed bg-card/60 p-8 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
                <Link2 className="size-7" />
              </div>
              <h3 className="mt-4 font-semibold">
                {items.length ? "Selecione uma página para editar" : "Crie sua primeira Link Bio"}
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Escolha foto, texto, status, tema e links. A prévia ao lado acompanha sua
                personalização.
              </p>
              <Button className="mt-5" onClick={startNew} disabled={!canCreate}>
                <Plus className="size-4" /> Começar agora
              </Button>
            </section>
          )}
        </div>

        <aside className="min-w-0">
          <div className="sticky top-20 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold">Prévia ao vivo</h3>
                <p className="text-xs text-muted-foreground">Assim a página será compartilhada</p>
              </div>
              {draft?.id && (
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Abrir <ExternalLink className="size-3" />
                </a>
              )}
            </div>
            {preview ? (
              <div
                className="rounded-[30px] p-3 shadow-xl"
                style={{
                  background: `radial-gradient(ellipse at top, ${draft?.accentColor}55, transparent 58%), ${draft ? linkBioBackground(draft.theme) : "#101018"}`,
                }}
              >
                <LinkBioCard profile={preview} showEmpty />
              </div>
            ) : (
              <div className="rounded-[30px] border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
                Sua prévia aparecerá aqui quando começar a criar a página.
              </div>
            )}
            <div className="rounded-xl border bg-card p-3 text-xs leading-relaxed text-muted-foreground">
              Quando alguém compartilhar sua URL, os metadados apontam para a foto desta Link Bio. A
              imagem do bot não é usada como foto do perfil.
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
