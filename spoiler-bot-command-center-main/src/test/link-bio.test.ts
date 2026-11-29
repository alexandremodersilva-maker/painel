import { describe, expect, it } from "vitest";
import {
  isOwnedLinkBioPhotoPath,
  linkBioAccentColor,
  linkBioBackground,
  linkBioFormSchema,
  normalizeLinkBioSlug,
  slugifyLinkBio,
} from "@/lib/link-bio";

const validBio = {
  botId: "7b19d156-d40c-4c62-9a65-e932a4c73e6f",
  slug: "meu-perfil",
  title: "Meu Perfil",
  subtitle: "Criadora",
  bio: "Me encontre nas redes",
  photoPath: null,
  isOnline: true,
  theme: "rose",
  accentColor: "#ec4899",
  buttonStyle: "solid",
  socialLinks: [
    {
      id: "instagram-1",
      platform: "instagram",
      label: "Instagram",
      url: "https://instagram.com/perfil",
    },
  ],
};

describe("Link Bio validation", () => {
  it("uses the Tiger red for the old default rose theme without overriding custom colors", () => {
    expect(linkBioAccentColor("rose", "#ec4899")).toBe("#ef4444");
    expect(linkBioAccentColor("rose", "#a855f7")).toBe("#a855f7");
    expect(linkBioAccentColor("violet", "#ec4899")).toBe("#ec4899");
    expect(linkBioBackground("rose")).toContain("#7f1d1d");
  });

  it("normalizes names into safe public slugs", () => {
    expect(slugifyLinkBio("Minha Página É Linda")).toBe("minha-pagina-e-linda");
    expect(normalizeLinkBioSlug("Meu Perfil!!")).toBe("meu-perfil");
  });

  it("accepts HTTPS social links and rejects executable or insecure URLs", () => {
    expect(linkBioFormSchema.safeParse(validBio).success).toBe(true);
    expect(
      linkBioFormSchema.safeParse({
        ...validBio,
        socialLinks: [{ ...validBio.socialLinks[0], url: "javascript:alert(1)" }],
      }).success,
    ).toBe(false);
    expect(
      linkBioFormSchema.safeParse({
        ...validBio,
        socialLinks: [{ ...validBio.socialLinks[0], url: "http://instagram.com/perfil" }],
      }).success,
    ).toBe(false);
  });

  it("limits the number of social links", () => {
    const socialLinks = Array.from({ length: 13 }, (_, index) => ({
      id: `link-${index}`,
      platform: "custom" as const,
      label: `Link ${index}`,
      url: `https://example.com/${index}`,
    }));
    expect(linkBioFormSchema.safeParse({ ...validBio, socialLinks }).success).toBe(false);
  });

  it("accepts only photo paths scoped to the current account and bot", () => {
    const path = "owner-1/link-bio/bot-1/photo.webp";
    expect(isOwnedLinkBioPhotoPath(path, "owner-1", "bot-1")).toBe(true);
    expect(isOwnedLinkBioPhotoPath(path, "owner-2", "bot-1")).toBe(false);
    expect(
      isOwnedLinkBioPhotoPath("owner-1/link-bio/bot-1/../photo.webp", "owner-1", "bot-1"),
    ).toBe(false);
  });
});
