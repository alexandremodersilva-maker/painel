type MetaPixelFunction = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  loaded: boolean;
  push?: (...args: unknown[]) => void;
  version: string;
};

declare global {
  interface Window {
    fbq?: MetaPixelFunction;
    _fbq?: MetaPixelFunction;
  }
}

const initializedPixels = new Set<string>();

function getMetaPixelFunction() {
  if (window.fbq) return window.fbq;

  const fbq: MetaPixelFunction = (...args) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  };
  fbq.queue = [];
  fbq.loaded = true;
  fbq.push = fbq;
  fbq.version = "2.0";
  window.fbq = fbq;
  window._fbq = fbq;

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  const firstScript = document.getElementsByTagName("script")[0];
  if (firstScript?.parentNode) firstScript.parentNode.insertBefore(script, firstScript);
  else document.head.appendChild(script);

  return fbq;
}

export function initializeMetaPixel(pixelId: string) {
  if (typeof window === "undefined") return;
  const fbq = getMetaPixelFunction();
  if (!initializedPixels.has(pixelId)) {
    fbq("init", pixelId);
    initializedPixels.add(pixelId);
  }
  fbq("trackSingle", pixelId, "PageView");
}

export function trackMetaPixelEvent(
  pixelId: string,
  eventName: string,
  data: Record<string, string | number | string[]>,
  eventId?: string,
) {
  if (typeof window === "undefined" || !window.fbq) return;
  if (eventId) window.fbq("trackSingle", pixelId, eventName, data, { eventID: eventId });
  else window.fbq("trackSingle", pixelId, eventName, data);
}
