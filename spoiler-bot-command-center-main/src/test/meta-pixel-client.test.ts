import { describe, expect, it } from "vitest";
import { initializeMetaPixel, trackMetaPixelEvent } from "@/lib/meta-pixel-client";

describe("Meta Pixel browser integration", () => {
  it("initializes a pixel once and passes event IDs for server-side deduplication", () => {
    const pixelId = "123456789012345";
    const otherPixelId = "987654321098765";
    window.fbq = undefined;
    window._fbq = undefined;
    document.head.innerHTML = "";

    initializeMetaPixel(pixelId);
    initializeMetaPixel(pixelId);
    initializeMetaPixel(otherPixelId);
    trackMetaPixelEvent(otherPixelId, "Purchase", { value: 15, currency: "BRL" }, "transaction-1");

    expect(window.fbq?.queue).toEqual([
      ["init", pixelId],
      ["trackSingle", pixelId, "PageView"],
      ["trackSingle", pixelId, "PageView"],
      ["init", otherPixelId],
      ["trackSingle", otherPixelId, "PageView"],
      [
        "trackSingle",
        otherPixelId,
        "Purchase",
        { value: 15, currency: "BRL" },
        { eventID: "transaction-1" },
      ],
    ]);
    expect(
      document.querySelectorAll('script[src="https://connect.facebook.net/en_US/fbevents.js"]'),
    ).toHaveLength(1);
  });
});
