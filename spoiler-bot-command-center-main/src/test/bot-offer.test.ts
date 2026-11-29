import { describe, expect, it } from "vitest";
import {
  groupSpoilers,
  localizedBotMessage,
  localizedSpoilerCaption,
  normalizeBotMessageText,
  planStyle,
} from "@/lib/bot-offer";

const m = (media_type: string, id: string) => ({ media_type, id });
const ids = (units: { id: string }[][]) => units.map((u) => u.map((x) => x.id));

describe("plan button colors", () => {
  it("cycles green, blue, red", () => {
    expect([0, 1, 2, 3].map(planStyle)).toEqual(["success", "primary", "danger", "success"]);
  });
});

describe("preview media grouping", () => {
  const items = [
    m("photo", "a"),
    m("photo", "b"),
    m("video", "c"),
    m("document", "d"),
    m("photo", "e"),
  ];

  it("groups consecutive photos and videos into one album when both are on", () => {
    expect(ids(groupSpoilers(items, { photos: true, videos: true }))).toEqual([
      ["a", "b", "c"],
      ["d"],
      ["e"],
    ]);
  });

  describe("localized preview captions", () => {
    it("uses the selected translation and falls back to the default caption", () => {
      const spoiler = { caption: "Prévia", caption_en: "Preview", caption_es: null };
      expect(localizedSpoilerCaption(spoiler, "en")).toBe("Preview");
      expect(localizedSpoilerCaption(spoiler, "es")).toBe("Prévia");
    });
  });

  describe("bot message formatting", () => {
    it("normalizes pasted line endings and excess whitespace without losing paragraphs", () => {
      expect(normalizeBotMessageText("  Título  \r\n\r\n\r\n  Texto\tcom espaços  ")).toBe(
        "Título\n\nTexto com espaços",
      );
    });
  });

  describe("localized bot messages", () => {
    it("uses a non-empty saved translation and trims whitespace", () => {
      expect(
        localizedBotMessage(
          { welcome_text: "Bem-vindo!", welcome_text_en: "  Welcome!  " },
          "welcome_text",
          "en",
        ),
      ).toBe("Welcome!");
    });

    it("uses the same localized default as the bot when a translation is missing", () => {
      expect(
        localizedBotMessage(
          { welcome_text: "Boas-vindas personalizadas", welcome_text_en: "" },
          "welcome_text",
          "en",
        ),
      ).toBe("Welcome to VIP!");
    });
  });

  it("groups only videos when photo grouping is off", () => {
    const vids = [m("video", "v1"), m("video", "v2"), m("photo", "p")];
    expect(ids(groupSpoilers(vids, { photos: false, videos: true }))).toEqual([
      ["v1", "v2"],
      ["p"],
    ]);
  });

  it("sends everything separately when grouping is off", () => {
    expect(groupSpoilers(items, { photos: false, videos: false })).toHaveLength(5);
  });

  it("splits albums at 10 items", () => {
    const many = Array.from({ length: 12 }, (_, i) => m("photo", String(i)));
    expect(groupSpoilers(many, { photos: true, videos: true }).map((u) => u.length)).toEqual([
      10, 2,
    ]);
  });
});
