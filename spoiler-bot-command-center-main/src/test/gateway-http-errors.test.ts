import { afterEach, describe, expect, it, vi } from "vitest";
import { http, ProviderError } from "@/lib/backend/gateways/types";

afterEach(() => vi.unstubAllGlobals());

describe("gateway HTTP errors", () => {
  it("includes provider validation details without logging email addresses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            message: "Dados da requisição inválidos",
            details: [
              { field: "client.phone", message: "phone is required" },
              { field: "client.email", message: "invalid email customer@example.com" },
            ],
          }),
          { status: 400 },
        ),
      ),
    );

    let thrown: unknown;
    try {
      await http("https://gateway.example.test/api/pix");
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ProviderError);
    if (!(thrown instanceof ProviderError)) throw new Error("Expected a provider error.");
    expect(thrown.safeToRetry).toBe(true);
    expect(thrown.message).toContain("client.phone");
    expect(thrown.message).toContain("phone is required");
    expect(thrown.message).toContain("[email ocultado]");
    expect(thrown.message).not.toContain("customer@example.com");
  });
});
