export const CANONICAL_SITE_ORIGIN = "https://tigrebot.com.br";

export function storefrontOrigin(origin: string): string {
  const url = new URL(origin);
  if (["localhost", "127.0.0.1", "::1"].includes(url.hostname)) return url.origin;
  return CANONICAL_SITE_ORIGIN;
}
