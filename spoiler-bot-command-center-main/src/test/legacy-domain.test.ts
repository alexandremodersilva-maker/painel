import { describe, expect, it } from "vitest";
import { routeLegacyDomainRequest } from "@/lib/legacy-domain";

describe("legacy domain routing", () => {
  it("permanently redirects web pages and preserves the path and query", () => {
    const result = routeLegacyDomainRequest(
      new Request("https://www.tigerbot.info/loja/demo?ref=old"),
    );

    expect(result?.kind).toBe("redirect");
    if (result?.kind !== "redirect") throw new Error("Expected a web redirect.");
    expect(result.response.status).toBe(308);
    expect(result.response.headers.get("location")).toBe(
      "https://tigrebot.com.br/loja/demo?ref=old",
    );
  });

  it("routes legacy API requests to the new origin without losing webhook method or body", async () => {
    const result = routeLegacyDomainRequest(
      new Request("https://tigerbot.info/api/public/telegram/bot-id?source=old", {
        method: "POST",
        headers: { "content-type": "application/json", "x-webhook-secret": "test-secret" },
        body: JSON.stringify({ update_id: 123 }),
      }),
    );

    expect(result?.kind).toBe("rewrite");
    if (result?.kind !== "rewrite") throw new Error("Expected the API request to be routed.");
    expect(result.request.url).toBe(
      "https://tigrebot.com.br/api/public/telegram/bot-id?source=old",
    );
    expect(result.request.method).toBe("POST");
    expect(result.request.headers.get("x-webhook-secret")).toBe("test-secret");
    await expect(result.request.json()).resolves.toEqual({ update_id: 123 });
  });

  it("leaves other hosts unchanged", () => {
    expect(routeLegacyDomainRequest(new Request("https://tigrebot.com.br/"))).toBeNull();
  });
});
