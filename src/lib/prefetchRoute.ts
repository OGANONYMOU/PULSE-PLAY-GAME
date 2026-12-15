// Warm a route's chunk on hover/focus. Lives here (not App.tsx) so App.tsx only exports the component.
const PREFETCH_MAP: Record<string, () => Promise<unknown>> = {
  '/':            () => import('@/pages/Home'),
  '/games':       () => import('@/pages/Games'),
  '/tournaments': () => import('@/pages/Tournaments'),
  '/community':   () => import('@/pages/Community'),
  '/clips':       () => import('@/pages/Clips'),
  '/clubs':       () => import('@/pages/Clubs'),
  '/about':       () => import('@/pages/About'),
  '/signin':      () => import('@/pages/SignIn'),
  '/register':    () => import('@/pages/Register'),
  '/profile':     () => import('@/pages/Profile'),
  '/wallet':      () => import('@/pages/Wallet'),
};

export function prefetchRoute(path: string): void {
  const fn = PREFETCH_MAP[path];
  if (fn) fn();
}
