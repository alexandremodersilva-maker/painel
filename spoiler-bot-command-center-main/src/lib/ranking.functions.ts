import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function isDirectAvatar(value: string) {
  return /^(https?:|data:)/i.test(value);
}

export const getGlobalSellerRanking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: entries, error } = await context.supabase.rpc("get_global_seller_ranking", {
      _limit: 100,
    });
    if (error) throw new Error(`Não foi possível carregar o ranking: ${error.message}`);

    const usernames = [
      ...new Set((entries ?? []).flatMap((entry) => (entry.username ? [entry.username] : []))),
    ];
    if (usernames.length === 0)
      return (entries ?? []).map((entry) => ({ ...entry, avatar_url: null }));

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profiles, error: profilesError } = await supabaseAdmin
      .from("profiles")
      .select("username, avatar_url")
      .in("username", usernames);
    if (profilesError)
      throw new Error(`Não foi possível carregar as fotos do ranking: ${profilesError.message}`);

    const avatarByUsername = new Map<string, string | null>();
    for (const profile of profiles ?? []) {
      if (profile.username) avatarByUsername.set(profile.username, profile.avatar_url);
    }

    const privatePaths = [
      ...new Set(
        [...avatarByUsername.values()].filter(
          (path): path is string => path !== null && path !== "" && !isDirectAvatar(path),
        ),
      ),
    ];
    const signedUrlByPath = new Map<string, string>();
    if (privatePaths.length > 0) {
      const { data: signedUrls, error: signingError } = await supabaseAdmin.storage
        .from("avatars")
        .createSignedUrls(privatePaths, 60 * 60);
      if (signingError)
        throw new Error(`Não foi possível assinar as fotos do ranking: ${signingError.message}`);

      for (const result of signedUrls) {
        if (result.path && result.signedUrl) {
          signedUrlByPath.set(result.path, result.signedUrl);
        } else if (result.error) {
          console.error("Could not sign a public seller profile photo", result.error);
        }
      }
    }

    return (entries ?? []).map((entry) => {
      const avatar = entry.username ? avatarByUsername.get(entry.username) : null;
      return {
        ...entry,
        avatar_url: avatar
          ? isDirectAvatar(avatar)
            ? avatar
            : (signedUrlByPath.get(avatar) ?? null)
          : null,
      };
    });
  });
