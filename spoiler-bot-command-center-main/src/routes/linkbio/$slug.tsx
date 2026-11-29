import { createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight, Link2 } from "lucide-react";
import { LinkBioCard, type LinkBioPresentation } from "@/components/link-bio-card";
import { getPublicLinkBio } from "@/lib/link-bio.functions";
import { linkBioAccentColor, linkBioBackground } from "@/lib/link-bio";
import { CANONICAL_SITE_ORIGIN } from "@/lib/storefront-url";

const defaultImage = `${CANONICAL_SITE_ORIGIN}/linkbio-default.svg`;
const defaultDescription = "Conheça meu perfil e encontre todos os meus links em um só lugar.";

export const Route = createFileRoute("/linkbio/$slug")({
  ssr: true,
  loader: ({ params }) => getPublicLinkBio({ data: { slug: params.slug } }),
  head: ({ loaderData }) => {
    const profile = loaderData;
    const title = profile?.title ? `${profile.title} | Link Bio` : "Link Bio";
    const description = (profile?.subtitle || profile?.bio || defaultDescription).slice(0, 200);
    const image = profile?.photoUrl ?? defaultImage;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "profile" },
        { property: "og:image", content: image },
        {
          property: "og:image:alt",
          content: profile?.title ? `Foto de ${profile.title}` : "Link Bio",
        },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        { name: "robots", content: "index,follow" },
      ],
    };
  },
  component: PublicLinkBio,
});

function PublicLinkBio() {
  const profile = Route.useLoaderData();
  if (!profile) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080a14] px-4 text-center text-white">
        <div className="max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-8">
          <Link2 className="mx-auto size-10 text-red-400" />
          <h1 className="mt-4 text-xl font-bold">Link Bio não encontrada</h1>
          <p className="mt-2 text-sm text-white/55">
            Confira o endereço ou peça um link atualizado para a pessoa.
          </p>
        </div>
      </main>
    );
  }

  const accentColor = linkBioAccentColor(profile.theme, profile.accent_color);
  const presentation: LinkBioPresentation = {
    title: profile.title,
    slug: profile.slug,
    subtitle: profile.subtitle,
    bio: profile.bio,
    photoUrl: profile.photoUrl,
    isOnline: profile.is_online,
    theme: profile.theme,
    accentColor,
    buttonStyle: profile.button_style,
    socialLinks: profile.social_links,
  };

  return (
    <main
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 sm:px-6"
      style={{
        background: `radial-gradient(ellipse at 50% 0%, ${accentColor}55, transparent 48%), ${linkBioBackground(profile.theme)}`,
      }}
    >
      <div
        className="pointer-events-none absolute -left-24 top-1/4 size-72 rounded-full blur-3xl"
        style={{ backgroundColor: `${accentColor}18` }}
      />
      <div
        className="pointer-events-none absolute -right-24 bottom-0 size-80 rounded-full blur-3xl"
        style={{ backgroundColor: `${accentColor}18` }}
      />
      <div className="relative z-10 w-full">
        <LinkBioCard profile={presentation} />
        <a
          href={CANONICAL_SITE_ORIGIN}
          className="mx-auto mt-5 flex w-fit items-center gap-1.5 text-xs font-medium text-white/35 transition hover:text-white/65"
        >
          <span>Link Bio</span>
          <ArrowUpRight className="size-3" />
        </a>
      </div>
    </main>
  );
}
