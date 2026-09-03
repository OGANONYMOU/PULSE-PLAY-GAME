/**
 * Structured logger. Replaces raw `console.*` in application code so that:
 *  - production builds don't leak debug noise,
 *  - errors/warnings are forwarded to the error monitor (Sentry) when configured,
 *  - every log line carries a correlation id for tracing a user action across
 *    the client and (via the `x-correlation-id` header) the backend.
 *
 * Usage:  import { log } from '@/lib/log';  log.error('join failed', { tournamentId, err });
 */

type Level = 'debug' | 'info' | 'warn' | 'error';

const isDev = import.meta.env.DEV;
const SENSITIVE = /(pass(word)?|token|secret|authorization|bearer|card|cvv|pin|account_number|bank)/i;

// One id per page load; attach to outbound Supabase/fetch calls where possible.
export const correlationId: string =
  (globalThis.crypto?.randomUUID?.() ?? `cid_${Date.now()}_${Math.random().toString(36).slice(2)}`);

function redact(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE.test(k)) { out[k] = '[redacted]'; continue; }
    if (v instanceof Error) { out[k] = { name: v.name, message: v.message }; continue; }
    out[k] = v;
  }
  return out;
}

// Optional Sentry hook — set by initMonitoring() if a DSN is present.
type Sink = (level: Level, message: string, meta?: Record<string, unknown>) => void;
let sink: Sink | null = null;
export function setLogSink(fn: Sink | null) { sink = fn; }

function emit(level: Level, message: string, meta?: Record<string, unknown>) {
  const safe = redact(meta);
  const line = { level, message, cid: correlationId, ...(safe ?? {}) };

  // Console: everything in dev; warn/error only in prod.
  if (isDev || level === 'warn' || level === 'error') {
    // eslint-disable-next-line no-console
    (console[level === 'debug' ? 'log' : level] as (...a: unknown[]) => void)(
      `[${level}] ${message}`, safe ?? '',
    );
  }
  try { sink?.(level, message, safe); } catch { /* never let logging throw */ }
  return line;
}

export const log = {
  debug: (m: string, meta?: Record<string, unknown>) => emit('debug', m, meta),
  info:  (m: string, meta?: Record<string, unknown>) => emit('info', m, meta),
  warn:  (m: string, meta?: Record<string, unknown>) => emit('warn', m, meta),
  error: (m: string, meta?: Record<string, unknown>) => emit('error', m, meta),
};
