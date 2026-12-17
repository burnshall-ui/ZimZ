/**
 * Resolve the post-login `next` target to a same-origin path, or "/" if it
 * points anywhere else.
 *
 * Resolving through `URL` rather than checking prefixes matters: browsers read
 * `/\evil.example` and `/<tab>/evil.example` as protocol-relative URLs, so a
 * "starts with one slash" test lets them through as an open redirect.
 */
export function safeNextPath(next: string | null, origin: string): string {
  if (!next) return "/";
  try {
    const url = new URL(next, origin);
    if (url.origin !== new URL(origin).origin) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
