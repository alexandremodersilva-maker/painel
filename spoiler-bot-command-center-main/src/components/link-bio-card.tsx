import {
  AtSign,
  Globe,
  Instagram,
  Link2,
  MessageCircle,
  Music2,
  Send,
  UserRound,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import type {
  LinkBioButtonStyle,
  LinkBioPlatform,
  LinkBioSocialLink,
  LinkBioTheme,
} from "@/lib/link-bio";

export type LinkBioPresentation = {
  title: string;
  slug: string;
  subtitle: string;
  bio: string;
  photoUrl: string | null;
  isOnline: boolean;
  theme: LinkBioTheme;
  accentColor: string;
  buttonStyle: LinkBioButtonStyle;
  socialLinks: LinkBioSocialLink[];
};

const icons: Record<LinkBioPlatform, LucideIcon> = {
  instagram: Instagram,
  telegram: Send,
  tiktok: Music2,
  youtube: Youtube,
  whatsapp: MessageCircle,
  x: AtSign,
  website: Globe,
  custom: Link2,
};

const buttonClasses: Record<LinkBioButtonStyle, string> = {
  solid: "border-transparent text-white shadow-lg",
  soft: "border-transparent text-white",
  outline: "bg-transparent",
  glass: "border-white/10 bg-white/[0.07] text-white backdrop-blur-md",
};

export function LinkBioCard({
  profile,
  showEmpty = false,
}: {
  profile: LinkBioPresentation;
  showEmpty?: boolean;
}) {
  return (
    <article className="mx-auto w-full max-w-[420px] rounded-[30px] border border-white/10 bg-black/30 px-6 py-8 text-center text-white shadow-2xl shadow-black/30 backdrop-blur-xl sm:px-8">
      <div className="mx-auto flex size-28 items-center justify-center overflow-hidden rounded-full border-4 border-white/15 bg-white/10 shadow-xl">
        {profile.photoUrl ? (
          <img
            src={profile.photoUrl}
            alt={`Foto de ${profile.title}`}
            className="size-full object-cover"
            loading="eager"
          />
        ) : (
          <UserRound className="size-12 text-white/55" aria-hidden="true" />
        )}
      </div>

      <div className="mt-5 flex items-center justify-center gap-2">
        <h1 className="max-w-full break-words text-2xl font-bold tracking-tight">
          {profile.title}
        </h1>
      </div>
      <p className="mt-1 text-sm text-white/55">@{profile.slug}</p>
      <div
        className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs font-medium text-white/80"
        aria-label={profile.isOnline ? "Status online" : "Status offline"}
      >
        <span
          className={`size-2 rounded-full ${profile.isOnline ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]" : "bg-slate-400"}`}
        />
        {profile.isOnline ? "Online" : "Offline"}
      </div>

      {profile.subtitle && (
        <p className="mt-4 text-sm font-semibold text-white/90">{profile.subtitle}</p>
      )}
      {profile.bio && (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">
          {profile.bio}
        </p>
      )}

      <div className="mt-7 space-y-3">
        {profile.socialLinks.map((link) => {
          const Icon = icons[link.platform];
          const style =
            profile.buttonStyle === "solid"
              ? { backgroundColor: profile.accentColor }
              : profile.buttonStyle === "soft"
                ? {
                    backgroundColor: `${profile.accentColor}26`,
                    borderColor: `${profile.accentColor}66`,
                    color: "white",
                  }
                : profile.buttonStyle === "outline"
                  ? { borderColor: profile.accentColor, color: "white" }
                  : undefined;

          return (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex min-h-14 items-center justify-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold transition hover:-translate-y-0.5 hover:brightness-110 ${buttonClasses[profile.buttonStyle]}`}
              style={style}
            >
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="break-all">{link.label}</span>
            </a>
          );
        })}
        {showEmpty && profile.socialLinks.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/20 px-4 py-5 text-sm text-white/45">
            Seus links sociais aparecem aqui
          </div>
        )}
      </div>
      <p className="mt-7 text-[10px] font-medium uppercase tracking-[0.24em] text-white/30">
        Link Bio
      </p>
    </article>
  );
}
