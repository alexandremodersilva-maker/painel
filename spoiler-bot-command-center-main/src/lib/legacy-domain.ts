import { CANONICAL_SITE_ORIGIN } from "@/lib/storefront-url";

const LEGACY_HOSTS = new Set(["tigerbot.info", "www.tigerbot.info"]);

export function routeLegacyDomainRequest(request: Request) {
  const url = new URL(request.url);
  if (!LEGACY_HOSTS.has(url.hostname.toLowerCase())) return null;

  const canonicalUrl = new URL(CANONICAL_SITE_ORIGIN);
  url.protocol = canonicalUrl.protocol;
  url.host = canonicalUrl.host;

  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    const bodyAllowed = request.method !== "GET" && request.method !== "HEAD";
    return {
      kind: "rewrite" as const,
      request: new Request(url, {
        method: request.method,
        headers: request.headers,
        redirect: request.redirect,
        signal: request.signal,
        ...(bodyAllowed && request.body ? { body: request.body, duplex: "half" as const } : {}),
      }),
    };
  }

  return { kind: "redirect" as const, response: Response.redirect(url, 308) };
}
