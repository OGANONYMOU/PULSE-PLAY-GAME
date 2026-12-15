// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Central SEO Route Indexability Policy
// Mirrors Total Showdown's separation of private match rooms / token links /
// OBS machine surfaces from public indexable entity pages (/match/:id, /space/:slug).
// ═══════════════════════════════════════════════════════════════════════════════

export const PRIVATE_PATH_PREFIXES = [
  '/admin',
  '/wallet',
  '/match-room/',
  '/team-invite/',
  '/signin',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/auth/',
] as const;

export const MACHINE_SURFACE_PREFIXES = [
  '/cast/',
  '/embed/',
] as const;

export type RobotsDirective = 'index, follow' | 'noindex, follow' | 'noindex, nofollow';

export function getRobotsDirective(pathname: string): RobotsDirective {
  const path = pathname.toLowerCase();
  if (path === '/profile') return 'noindex, nofollow';
  if (PRIVATE_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix))) {
    return 'noindex, nofollow';
  }
  if (MACHINE_SURFACE_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return 'noindex, follow';
  }
  return 'index, follow';
}

export function isIndexablePath(pathname: string): boolean {
  return getRobotsDirective(pathname) === 'index, follow';
}
