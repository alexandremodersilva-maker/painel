import { describe, expect, it } from "vitest";
import { initializeMetaPixel, trackMetaPixelEvent } from "@/lib/meta-pixel-client";

function getPixelQueue() {
  const fbq: unknown = Reflect.get(window, "fbq");
  if (typeof fbq !== "function") return undefined;
  const queue: unknown = Reflect.get(fbq, "queue");
  return Array.isArray(queue) ? queue : undefined;
}

describe("Meta Pixel browser integration", () => {
  it("initializes a pixel once and passes event IDs for server-side deduplication", () => {
    const pixelId = "123456789012345";
    const otherPixelId = "987654321098765";
    delete window.fbq;
    delete window._fbq;
    document.head.innerHTML = "";

    initializeMetaPixel(pixelId);
    initializeMetaPixel(pixelId);
    initializeMetaPixel(otherPixelId);
    trackMetaPixelEvent(otherPixelId, "Purchase", { value: 15, currency: "BRL" }, "transaction-1");

    expect(getPixelQueue()).toEqual([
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
