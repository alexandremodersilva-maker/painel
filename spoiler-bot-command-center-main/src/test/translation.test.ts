import { afterEach, describe, expect, it, vi } from "vitest";
import { autoTranslateBotText, hasAutoTranslationProvider } from "@/lib/backend/translation.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("automatic bot translation", () => {
  it("uses the configured DeepL locale and caches successful translations", async () => {
    vi.stubEnv("DEEPL_AUTH_KEY", "test-key:fx");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ translations: [{ text: "Welcome!" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(await autoTranslateBotText("Olá!", "en")).toBe("Welcome!");
    expect(await autoTranslateBotText("Olá!", "en")).toBe("Welcome!");

    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0];
    if (!request) throw new Error("A solicitação de tradução não foi enviada.");
    expect(request[0]).toBe("https://api-free.deepl.com/v2/translate");
    expect(String(request[1]?.body)).toContain("target_lang=EN");
  });

  it("keeps the original text when the provider is not configured", async () => {
    vi.stubEnv("DEEPL_AUTH_KEY", "");
    const fetchMock = vi.fn();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchMock);

    expect(hasAutoTranslationProvider()).toBe(false);
    expect(await autoTranslateBotText("Texto original", "es")).toBe("Texto original");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(
      "Automatic bot translation is disabled: DEEPL_AUTH_KEY is not configured.",
    );
  });

  it("keeps original text and reports provider HTTP failures", async () => {
    vi.stubEnv("DEEPL_AUTH_KEY", "test-key:fx");
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 456 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchMock);

    expect(await autoTranslateBotText("Texto original HTTP", "en")).toBe("Texto original HTTP");
    expect(error).toHaveBeenCalledWith("Automatic bot translation failed with HTTP 456.");
  });
});
