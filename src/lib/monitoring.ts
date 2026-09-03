/**
 * Error monitoring bootstrap. No-op unless VITE_SENTRY_DSN is set, so local
 * dev and preview builds stay quiet. Loaded once from main.tsx.
 *
 * Install the SDK before enabling:  npm i @sentry/react
 * (kept out of package.json until the team provisions a Sentry project so CI
 * doesn't pull an unused 300kB dependency.)
 */
import { setLogSink } from '@/lib/log';

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;
const ENV = (import.meta.env.VITE_APP_ENV as string | undefined) ?? (import.meta.env.PROD ? 'production' : 'development');
const RELEASE = import.meta.env.VITE_APP_RELEASE as string | undefined;

export async function initMonitoring(): Promise<void> {
  if (!DSN) return;
  try {
    // String-built specifier + @vite-ignore so neither tsc nor Vite tries to
    // resolve the SDK until the team has actually installed it.
    const mod = '@sentry' + '/react';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Sentry: any = await import(/* @vite-ignore */ mod);
    Sentry.init({
      dsn: DSN,
      environment: ENV,
      release: RELEASE,
      tracesSampleRate: ENV === 'production' ? 0.1 : 1.0,
      // Never send request bodies / headers; scrub common PII.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      beforeSend(event: any) {
        if (event?.request) { delete event.request.data; delete event.request.headers; delete event.request.cookies; }
        return event;
      },
    });
    setLogSink((level, message, meta) => {
      if (level === 'error') Sentry.captureException(new Error(message), { extra: meta });
      else if (level === 'warn') Sentry.captureMessage(message, 'warning');
    });
  } catch {
    // SDK not installed yet — logging still works, just without forwarding.
  }
}
