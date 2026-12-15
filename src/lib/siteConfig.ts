/**
 * Deployment-specific identity, driven by environment variables so no domain or
 * mailbox is hard-coded. Set these in Vercel → Settings → Environment Variables.
 *
 *   VITE_SITE_URL       canonical origin, e.g. https://example.com (no trailing slash)
 *   VITE_SUPPORT_EMAIL  shown in Terms/Privacy when set
 *   VITE_PRIVACY_EMAIL  shown in Privacy when set (falls back to support email)
 */
const clean = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/\/+$/, '') : '');

export const SITE_URL: string =
  clean(import.meta.env.VITE_SITE_URL) ||
  (typeof window !== 'undefined' ? window.location.origin : '');

export const SUPPORT_EMAIL: string = clean(import.meta.env.VITE_SUPPORT_EMAIL);
export const PRIVACY_EMAIL: string = clean(import.meta.env.VITE_PRIVACY_EMAIL) || SUPPORT_EMAIL;
