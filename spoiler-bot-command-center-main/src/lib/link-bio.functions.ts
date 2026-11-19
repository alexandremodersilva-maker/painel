import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isOwnedLinkBioPhotoPath,
  linkBioButtonStyleSchema,
  linkBioFormSchema,
  linkBioSlugSchema,
  linkBioSocialLinksSchema,
  linkBioThemeSchema,
  LINK_BIO_ACCOUNT_LIMIT,
  LINK_BIO_BOT_LIMIT,
} from "./link-bio";

const botIdInput = z.object({ botId: z.string().uuid() });
const publicSlugInput = z.object({ slug: linkBioSlugSchema });
const deleteInput = z.object({ id: z.string().uuid(), botId: z.string().uuid() });

export const listLinkBiosForBot = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => botIdInput.parse(data))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bot, error: botError } = await supabaseAdmin
      .from("bots")
      .select("id")
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível verificar o bot: ${botError.message}`);
    if (!bot) throw new Error("Bot não encontrado na sua conta.");

    const [biosResult, accountCountResult] = await Promise.all([
      supabaseAdmin
        .from("link_bios")
        .select("*")
        .eq("owner_id", context.userId)
        .eq("bot_id", data.botId)
        .order("created_at"),
      supabaseAdmin
        .from("link_bios")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", context.userId),
    ]);
    if (biosResult.error)
      throw new Error(`Não foi possível carregar as Link Bios: ${biosResult.error.message}`);
    if (accountCountResult.error)
      throw new Error(`Não foi possível contar as Link Bios: ${accountCountResult.error.message}`);

    const items = (biosResult.data ?? []).map((item) => ({
      ...item,
      theme: linkBioThemeSchema.parse(item.theme),
      button_style: linkBioButtonStyleSchema.parse(item.button_style),
      social_links: linkBioSocialLinksSchema.parse(item.social_links),
    }));
    return {
      items,
      botCount: biosResult.data?.length ?? 0,
      accountCount: accountCountResult.count ?? 0,
      accountLimit: LINK_BIO_ACCOUNT_LIMIT,
      botLimit: LINK_BIO_BOT_LIMIT,
    };
  });

export const saveLinkBio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => linkBioFormSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bot, error: botError } = await supabaseAdmin
      .from("bots")
      .select("id")
      .eq("id", data.botId)
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (botError) throw new Error(`Não foi possível verificar o bot: ${botError.message}`);
    if (!bot) throw new Error("Bot não encontrado na sua conta.");
    if (data.photoPath && !isOwnedLinkBioPhotoPath(data.photoPath, context.userId, data.botId))
      throw new Error("A foto precisa pertencer a esta conta e a este bot.");

    const payload = {
      slug: data.slug,
      title: data.title,
      subtitle: data.subtitle,
      bio: data.bio,
      photo_path: data.photoPath,
      is_online: data.isOnline,
      theme: data.theme,
      accent_color: data.accentColor,
      button_style: data.buttonStyle,
      social_links: data.socialLinks,
      updated_at: new Date().toISOString(),
    };

    const result = data.id
      ? await supabaseAdmin
          .from("link_bios")
          .update(payload)
          .eq("id", data.id)
          .eq("bot_id", data.botId)
          .eq("owner_id", context.userId)
          .select("*")
          .maybeSingle()
      : await supabaseAdmin
          .from("link_bios")
          .insert({ ...payload, owner_id: context.userId, bot_id: data.botId })
          .select("*")
          .single();

    if (result.error) {
      if (result.error.code === "23505")
        throw new Error("Esse endereço já está sendo usado. Escolha outro.");
      throw new Error(`Não foi possível salvar a Link Bio: ${result.error.message}`);
    }
    if (!result.data) throw new Error("Link Bio não encontrada na sua conta.");
    return {
      ...result.data,
      theme: linkBioThemeSchema.parse(result.data.theme),
      button_style: linkBioButtonStyleSchema.parse(result.data.button_style),
      social_links: linkBioSocialLinksSchema.parse(result.data.social_links),
    };
  });

export const deleteLinkBio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => deleteInput.parse(data))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: removed, error } = await supabaseAdmin
      .from("link_bios")
      .delete()
      .eq("id", data.id)
      .eq("bot_id", data.botId)
      .eq("owner_id", context.userId)
      .select("id, photo_path")
      .maybeSingle();
    if (error) throw new Error(`Não foi possível excluir a Link Bio: ${error.message}`);
    if (!removed) throw new Error("Link Bio não encontrada na sua conta.");

    if (
      removed.photo_path &&
      isOwnedLinkBioPhotoPath(removed.photo_path, context.userId, data.botId)
    ) {
      const { error: photoError } = await supabaseAdmin.storage
        .from("link-bio-media")
        .remove([removed.photo_path]);
      return { id: removed.id, cleanupWarning: photoError?.message ?? null };
    }
    return { id: removed.id, cleanupWarning: null };
  });

export const getPublicLinkBio = createServerFn({ method: "GET" })
  .validator((data: unknown) => publicSlugInput.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bio, error } = await supabaseAdmin
      .from("link_bios")
      .select(
        "slug, title, subtitle, bio, photo_path, is_online, theme, accent_color, button_style, social_links",
      )
      .eq("slug", data.slug)
      .maybeSingle();
    if (error) throw new Error(`Não foi possível carregar esta Link Bio: ${error.message}`);
    if (!bio) return null;

    const socialLinks = linkBioSocialLinksSchema.parse(bio.social_links);
    const photoUrl = bio.photo_path
      ? supabaseAdmin.storage.from("link-bio-media").getPublicUrl(bio.photo_path).data.publicUrl
      : null;
    return {
      slug: bio.slug,
      title: bio.title,
      subtitle: bio.subtitle,
      bio: bio.bio,
      is_online: bio.is_online,
      theme: linkBioThemeSchema.parse(bio.theme),
      accent_color: bio.accent_color,
      button_style: linkBioButtonStyleSchema.parse(bio.button_style),
      social_links: socialLinks,
      photoUrl,
    };
  });
