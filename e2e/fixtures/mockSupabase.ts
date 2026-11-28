import type { Page, Route } from '@playwright/test';

/**
 * In-browser fake of the Supabase REST/Auth surface so authenticated journeys can be
 * exercised end-to-end with no backend. Every request is recorded so tests can assert
 * what the UI sent (e.g. that joining calls the join_tournament RPC and never writes
 * balances directly).
 */
export type Row = Record<string, unknown>;
export interface Call { method: string; table: string; kind: 'rest' | 'rpc' | 'auth'; url: string; body: unknown }

export interface MockOptions {
  user?: { id: string; email: string } | null;
  tables?: Record<string, Row[]>;
  rpc?: Record<string, (args: Record<string, unknown>) => unknown | { __status: number; body: unknown }>;
}

export const ORIGIN = 'e2e-placeholder.supabase.co';
const STORAGE_KEYS = ['pulseplay-auth'];

function b64(o: object) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }

export function fakeSession(user: { id: string; email: string }) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', exp, aud: 'authenticated' })}.sig`;
  return {
    access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
}

export async function mockSupabase(page: Page, opts: MockOptions = {}) {
  const calls: Call[] = [];
  const tables: Record<string, Row[]> = JSON.parse(JSON.stringify(opts.tables ?? {}));

  if (opts.user) {
    const s = fakeSession(opts.user);
    await page.addInitScript(([ks, v]) => { for (const k of ks as string[]) { try { localStorage.setItem(k, v as string); } catch { /* ignore */ } } }, [STORAGE_KEYS, JSON.stringify(s)] as const);
  }

  const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

  // Vercel analytics scripts only exist on Vercel; stub them so a plain `vite preview` doesn't log 404s.
  await page.route('**/_vercel/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  // Realtime is a websocket the REST mock can't see; accept and stay silent so tests never touch a real backend.
  // Only Chromium: websocket interception in Firefox/WebKit left browsers closing mid-test or hanging at shutdown; there the socket just fails to the placeholder host (routes.spec ignores that line).
  if (page.context().browser()?.browserType().name() === 'chromium') await page.routeWebSocket(/\.supabase\.co\/realtime\//, () => {});
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    let body: unknown = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }

    if (url.pathname.startsWith('/auth/v1/')) {
      calls.push({ method, table: url.pathname, kind: 'auth', url: req.url(), body });
      if (url.pathname.endsWith('/user')) return opts.user ? json(route, { id: opts.user.id, email: opts.user.email, aud: 'authenticated' }) : json(route, { msg: 'no session' }, 401);
      if (url.pathname.endsWith('/token')) return json(route, opts.user ? fakeSession(opts.user) : { error: 'invalid_grant', error_description: 'Invalid login credentials' }, opts.user ? 200 : 400);
      if (url.pathname.endsWith('/recover')) return json(route, {});
      if (url.pathname.endsWith('/signup')) return json(route, { id: 'new-user', email: (body as { email?: string } | null)?.email, identities: [{}] });
      return json(route, {});
    }

    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.split('/').pop()!;
      calls.push({ method, table: name, kind: 'rpc', url: req.url(), body });
      const h = opts.rpc?.[name];
      if (!h) return json(route, null);
      const out = h(body as Record<string, unknown>) as { __status?: number; body?: unknown } | null;
      if (out && typeof out === 'object' && '__status' in out) return json(route, out.body, out.__status);
      return json(route, out);
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.replace('/rest/v1/', '');
      calls.push({ method, table, kind: 'rest', url: req.url(), body });
      const rows = tables[table] ?? [];
      if (method === 'GET' || method === 'HEAD') {
        const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
        const range = `0-${Math.max(rows.length - 1, 0)}/${rows.length}`;
        if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': range, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' } });
        if (single) return rows[0] ? json(route, rows[0]) : json(route, { code: 'PGRST116', message: 'no rows', details: '', hint: '' }, 406);
        return json(route, rows, 200, { 'content-range': range, 'access-control-expose-headers': 'content-range' });
      }
      if (method === 'POST') { const arr = Array.isArray(body) ? body : [body]; (tables[table] ??= []).push(...(arr as Row[])); return json(route, body, 201); }
      return json(route, [], 200);
    }

    // storage / realtime / functions
    calls.push({ method, table: url.pathname, kind: 'rest', url: req.url(), body });
    return json(route, {});
  });

  return { calls, tables, rpcCalls: (n: string) => calls.filter((c) => c.kind === 'rpc' && c.table === n) };
}

export const MEMBER = { id: '11111111-1111-4111-8111-111111111111', email: 'member@example.com' };
export const ADMIN = { id: '22222222-2222-4222-8222-222222222222', email: 'admin@example.com' };

export const profileRow = (u: { id: string; email: string }, role = 'USER', extra: Row = {}): Row => ({
  id: u.id, email: u.email, username: u.email.split('@')[0], role, avatar_url: null, banner_url: null, bio: null,
  is_banned: false, is_muted: false, is_suspended: false, verified: false, xp: 250, level: 2, region: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
});
