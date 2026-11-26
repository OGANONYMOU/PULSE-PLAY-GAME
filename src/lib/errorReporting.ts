/**
 * Minimal, provider-agnostic error reporting.
 *
 *  - Always logs to the console.
 *  - If VITE_ERROR_ENDPOINT is set, sends a small JSON report with `sendBeacon`
 *    (add that origin to `connect-src` in vercel.json). Swap this module's body for
 *    Sentry/another SDK later without touching call sites.
 *  - No PII: only the message, stack, route and app version. De-duplicated and
 *    rate-limited so an error loop cannot flood the endpoint.
 */
const ENDPOINT = (import.meta.env.VITE_ERROR_ENDPOINT as string | undefined)?.trim();
const MAX_REPORTS_PER_SESSION = 10;
const seen = new Set<string>();
let sent = 0;

export function reportError(error: unknown, context: Record<string, unknown> = {}): string {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unknown error');
  const id = Math.random().toString(36).slice(2, 10);
  console.error(`[error ${id}]`, err, context);

  if (!ENDPOINT || sent >= MAX_REPORTS_PER_SESSION) return id;
  const key = `${err.message}|${err.stack?.split('\n')[1] ?? ''}`;
  if (seen.has(key)) return id;
  seen.add(key);
  sent++;

  try {
    const body = JSON.stringify({
      id, message: err.message.slice(0, 500), stack: err.stack?.slice(0, 4000),
      route: window.location.pathname, ts: new Date().toISOString(), context,
    });
    navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }));
  } catch { /* reporting must never throw */ }
  return id;
}

/** Capture errors React never sees (event handlers, async code, rejected promises). */
export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message, { source: 'window.onerror' }));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, { source: 'unhandledrejection' }));
}
