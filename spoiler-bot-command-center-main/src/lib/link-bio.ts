import { z } from "zod";

export const LINK_BIO_ACCOUNT_LIMIT = 5;
export const LINK_BIO_BOT_LIMIT = 2;
export const LINK_BIO_MAX_LINKS = 12;
const DEFAULT_LINK_BIO_ACCENT = "#ef4444";
const LEGACY_LINK_BIO_ACCENT = "#ec4899";

export const LINK_BIO_THEME_VALUES = [
  "rose",
  "violet",
  "ocean",
  "emerald",
  "sunset",
  "midnight",
] as const;

export const LINK_BIO_THEMES = [
  { value: "rose", label: "Tiger", color: DEFAULT_LINK_BIO_ACCENT },
  { value: "violet", label: "Violeta", color: "#8b5cf6" },
  { value: "ocean", label: "Oceano", color: "#0ea5e9" },
  { value: "emerald", label: "Esmeralda", color: "#10b981" },
  { value: "sunset", label: "Pôr do sol", color: "#f97316" },
  { value: "midnight", label: "Meia-noite", color: "#6366f1" },
] as const;

export const LINK_BIO_PLATFORM_VALUES = [
  "instagram",
  "telegram",
  "tiktok",
  "youtube",
  "whatsapp",
  "x",
  "website",
  "custom",
] as const;

export const LINK_BIO_PLATFORMS = [
  { value: "instagram", label: "Instagram" },
  { value: "telegram", label: "Telegram" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "x", label: "X" },
  { value: "website", label: "Site" },
  { value: "custom", label: "Outro link" },
] as const;

export const LINK_BIO_BUTTON_STYLE_VALUES = ["solid", "soft", "outline", "glass"] as const;

export const LINK_BIO_BUTTON_STYLES = [
  { value: "solid", label: "Destaque" },
  { value: "soft", label: "Suave" },
  { value: "outline", label: "Contorno" },
  { value: "glass", label: "Vidro" },
] as const;

export const linkBioSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, "Use letras minúsculas, números e hífens.");
export const linkBioThemeSchema = z.enum(LINK_BIO_THEME_VALUES);
export const linkBioButtonStyleSchema = z.enum(LINK_BIO_BUTTON_STYLE_VALUES);

const secureUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "Use um link HTTPS seguro.");

export const linkBioSocialLinkSchema = z.object({
  id: z.string().min(1).max(64),
  platform: z.enum(LINK_BIO_PLATFORM_VALUES),
  label: z.string().trim().min(1).max(32),
  url: secureUrlSchema,
});

export const linkBioSocialLinksSchema = z.array(linkBioSocialLinkSchema).max(LINK_BIO_MAX_LINKS);

export const linkBioFormSchema = z.object({
  id: z.string().uuid().optional(),
  botId: z.string().uuid(),
  slug: linkBioSlugSchema,
  title: z.string().trim().min(1).max(48),
  subtitle: z.string().trim().max(80),
  bio: z.string().trim().max(300),
  photoPath: z.string().max(512).nullable(),
  isOnline: z.boolean(),
  theme: linkBioThemeSchema,
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  buttonStyle: linkBioButtonStyleSchema,
  socialLinks: linkBioSocialLinksSchema,
});

export type LinkBioForm = z.infer<typeof linkBioFormSchema>;
export type LinkBioSocialLink = z.infer<typeof linkBioSocialLinkSchema>;
export type LinkBioPlatform = LinkBioSocialLink["platform"];
export type LinkBioTheme = LinkBioForm["theme"];
export type LinkBioButtonStyle = LinkBioForm["buttonStyle"];

export function linkBioAccentColor(theme: LinkBioTheme, accentColor: string) {
  return theme === "rose" && accentColor.toLowerCase() === LEGACY_LINK_BIO_ACCENT
    ? DEFAULT_LINK_BIO_ACCENT
    : accentColor;
}

const themeBackgrounds: Record<LinkBioTheme, string> = {
  rose: "radial-gradient(ellipse at 18% 0%, #7f1d1d 0%, transparent 42%), linear-gradient(145deg, #160b0b, #080a14 58%, #251010)",
  violet:
    "radial-gradient(ellipse at 82% 0%, #512c9a 0%, transparent 44%), linear-gradient(145deg, #100c20, #090a16 58%, #211339)",
  ocean:
    "radial-gradient(ellipse at 18% 0%, #165e75 0%, transparent 42%), linear-gradient(145deg, #07151b, #080d17 58%, #0c2836)",
  emerald:
    "radial-gradient(ellipse at 82% 0%, #17664e 0%, transparent 44%), linear-gradient(145deg, #081812, #090e16 58%, #102b22)",
  sunset:
    "radial-gradient(ellipse at 18% 0%, #9a4c24 0%, transparent 42%), linear-gradient(145deg, #1d100d, #100c16 58%, #341626)",
  midnight:
    "radial-gradient(ellipse at 82% 0%, #35429a 0%, transparent 44%), linear-gradient(145deg, #090d1c, #080a14 58%, #171d3a)",
};

export function linkBioBackground(theme: LinkBioTheme) {
  return themeBackgrounds[theme];
}

export function slugifyLinkBio(value: string) {
  const slug = normalizeLinkBioSlug(value);
  return slug.length >= 3 ? slug : "meu-link-bio";
}

export function normalizeLinkBioSlug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
}

export function isOwnedLinkBioPhotoPath(path: string | null, ownerId: string, botId: string) {
  if (!path) return false;
  const [pathOwner, folder, pathBot, file, ...extra] = path.split("/");
  return (
    pathOwner === ownerId &&
    folder === "link-bio" &&
    pathBot === botId &&
    Boolean(file && file !== "." && file !== "..") &&
    extra.length === 0
  );
}
