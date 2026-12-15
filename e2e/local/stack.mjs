// Local stand-in for Supabase's gateway: PostgREST proxy, password login, storage, Edge Functions and a fake Paystack.
// No real money and no outside calls: the functions are sandboxed to localhost (plus esm.sh for imports).
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

export const SECRET = 'local-test-only-secret-at-least-32-characters';
export const PASSWORD = 'Local-test-pass-1';
const PS_KEY = 'sk_live_' + 'local_fake_never_sent_to_paystack'; // the functions insist on the prefix
const BASE = 'http://127.0.0.1:54321';
export const APP = 'http://localhost:4174';
const FUNCTIONS = { 'paystack-initialize': 54331, 'paystack-finance': 54332, 'paystack-webhook': 54333 };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const sign = (claims) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 36000, aud: 'authenticated', ...claims })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
export const ANON = sign({ role: 'anon' });
const SERVICE = sign({ role: 'service_role' });

export const sql = (query) => execFileSync('docker', ['exec', '-i', 'pp-test-db', 'psql', '-q', '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { input: query }).toString().trim();
const lit = (v) => `'${String(v).replaceAll("'", "''")}'`;
const userByEmail = (email) => { const id = sql(`select id from auth.users where email=${lit(email)}`); return id ? { id, email } : null; };
const session = (u) => {
  const exp = Math.floor(Date.now() / 1000) + 36000;
  const user = { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: sign({ sub: u.id, email: u.email, role: 'authenticated' }), token_type: 'bearer', expires_in: 36000, expires_at: exp, refresh_token: Buffer.from(u.email).toString('base64url'), user };
};

const orders = new Map(); // reference -> amount
async function webhook(event, data) {
  const raw = JSON.stringify({ event, data });
  await fetch(`http://127.0.0.1:${FUNCTIONS['paystack-webhook']}`, { method: 'POST', headers: { 'x-paystack-signature': crypto.createHmac('sha512', PS_KEY).update(raw).digest('hex') }, body: raw });
}
const later = (event, data) => setTimeout(() => webhook(event, data).catch((e) => console.error('webhook', e.message)), 700);

function paystack(method, path, body) {
  const ok = (data, status = 200) => [status, { status: true, message: 'ok', data }];
  if (path.startsWith('/bank/resolve')) return ok({ account_name: 'LOCAL TEST ACCOUNT' });
  if (path.startsWith('/bank')) return ok([{ name: 'GTBank', code: '058' }, { name: 'Access Bank', code: '044' }]);
  if (path === '/transferrecipient') return ok({ recipient_code: 'RCP_local_' + body.account_number });
  if (path === '/customer') return ok({ customer_code: 'CUS_' + crypto.createHash('md5').update(body.email).digest('hex').slice(0, 12) });
  const ident = path.match(/^\/customer\/([^/]+)\/identification$/);
  if (ident) { // a BVN ending in 0 stands for "details do not match"
    later(body.value.endsWith('0') ? 'customeridentification.failed' : 'customeridentification.success', { customer_code: ident[1], reason: 'local test' });
    return ok({}, 202);
  }
  if (path === '/transaction/initialize') {
    orders.set(body.reference, body.amount);
    return ok({ authorization_url: `${APP}/wallet?reference=${body.reference}`, access_code: 'x', reference: body.reference });
  }
  const verify = path.match(/^\/transaction\/verify\/(.+)$/);
  if (verify) {
    const reference = decodeURIComponent(verify[1]);
    if (!orders.has(reference)) return [404, { status: false, message: 'Transaction not found' }];
    return ok({ id: Date.now(), status: 'success', reference, amount: orders.get(reference), currency: 'NGN', channel: 'card', paid_at: new Date().toISOString() });
  }
  if (path === '/transfer') { later('transfer.success', { reference: body.reference }); return ok({ transfer_code: 'TRF_' + body.reference, status: 'pending' }); }
  if (path === '/dedicated_account') return ok({ id: 1, account_number: String(Date.now()).slice(-10), account_name: 'PULSEPLAY/LOCAL', bank: { name: 'Wema Bank' } });
  if (path === '/refund') return ok({});
  if (path === '/subaccount') return ok({ subaccount_code: 'ACCT_local' + Date.now() });
  return [404, { status: false, message: 'stub has no ' + method + ' ' + path }];
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { ...cors, 'content-type': type }); res.end(body === undefined ? '' : type === 'application/json' ? JSON.stringify(body) : body); };

async function proxy(req, res, url, body) {
  const headers = { ...req.headers };
  delete headers.host; delete headers.connection; delete headers['content-length'];
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const r = await fetch(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
  const out = Object.fromEntries(r.headers);
  delete out['content-encoding']; delete out['content-length']; delete out['transfer-encoding']; delete out.connection;
  res.writeHead(r.status, { ...out, ...cors });
  res.end(Buffer.from(await r.arrayBuffer()));
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204);
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, BASE);
    const json = () => { try { return JSON.parse(body.toString() || '{}'); } catch { return {}; } };
    const p = url.pathname;
    if (p.startsWith('/rest/v1')) return await proxy(req, res, `http://127.0.0.1:54322${p.slice(8) || '/'}${url.search}`, body);
    if (p.startsWith('/paystack-stub')) { const [s, b] = paystack(req.method, p.slice(14) + url.search, json()); return send(res, s, b); }
    if (p.startsWith('/functions/v1/')) return await proxy(req, res, `http://127.0.0.1:${FUNCTIONS[p.split('/')[3]] ?? 1}`, body);
    if (p.startsWith('/storage/v1/object')) {
      if (p.includes('/sign/') && req.method === 'POST') return send(res, 200, { signedURL: p.slice(11) + '?token=x' });
      if (req.method === 'GET') return send(res, 200, PNG, 'image/png');
      return send(res, 200, { Key: p.split('/object/')[1], Id: 'x' });
    }
    if (p === '/auth/v1/token') {
      const b = json();
      const email = url.searchParams.get('grant_type') === 'refresh_token' ? Buffer.from(b.refresh_token ?? '', 'base64url').toString() : b.email;
      const u = userByEmail(email);
      if (!u || (b.password !== undefined && b.password !== PASSWORD)) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
      return send(res, 200, session(u));
    }
    if (p === '/auth/v1/signup') {
      const b = json();
      if (userByEmail(b.email)) return send(res, 422, { msg: 'User already registered' });
      sql(`insert into auth.users(email, raw_user_meta_data) values (${lit(b.email)}, ${lit(JSON.stringify(b.data ?? {}))}::jsonb)`);
      return send(res, 200, session(userByEmail(b.email)));
    }
    if (p === '/auth/v1/user') {
      const [h, c, s] = (req.headers.authorization ?? '').replace('Bearer ', '').split('.');
      const good = s && crypto.createHmac('sha256', SECRET).update(`${h}.${c}`).digest('base64url') === s;
      const claims = good ? JSON.parse(Buffer.from(c, 'base64url')) : null;
      return claims?.sub ? send(res, 200, session({ id: claims.sub, email: claims.email }).user) : send(res, 401, { msg: 'no session' });
    }
    if (p === '/auth/v1/logout') return send(res, 204);
    if (p.startsWith('/auth/v1/')) return send(res, 200, {});
    return send(res, 404, { message: 'not found' });
  } catch (e) {
    console.error(req.method, req.url, e.message);
    send(res, 500, { message: 'local gateway error' });
  }
});

if (process.argv[1]?.endsWith('stack.mjs')) server.listen(54321, '127.0.0.1', () => {
  for (const [name, port] of Object.entries(FUNCTIONS)) {
    const child = spawn('deno', ['run', '--allow-env', '--allow-read', '--allow-net=127.0.0.1,localhost,esm.sh', 'e2e/local/run-function.ts', name], {
      env: { ...process.env, PORT: String(port), SUPABASE_URL: BASE, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, PAYSTACK_MODE: 'live', PAYSTACK_SECRET_KEY: PS_KEY, SITE_URL: 'https://local.test' },
      stdio: 'inherit',
    });
    process.on('exit', () => child.kill());
  }
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
  console.log('local stack on', BASE);
});
