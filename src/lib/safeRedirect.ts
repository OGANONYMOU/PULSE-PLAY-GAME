/**
 * Returns `raw` only if it is a same-origin relative path; otherwise `fallback`.
 * Blocks open redirects such as `//evil.com`, `/\\evil.com` and `https://evil.com`.
 */
export function safeRedirect(raw: string | null | undefined, fallback = '/'): string {
  if (!raw) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
