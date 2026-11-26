// Local stand-in for Supabase's Kong gateway: /rest/v1 -> PostgREST, /auth/v1 -> GoTrue. No storage/realtime.
import http from 'node:http';
const routes = { '/rest/v1': 3000, '/auth/v1': 9999 };
http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': req.headers['access-control-request-headers'] || '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', 'access-control-allow-credentials': 'true' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const prefix = Object.keys(routes).find((p) => req.url.startsWith(p));
  if (!prefix) { res.writeHead(404, cors); return res.end('{"message":"not routed (storage/realtime not available locally)"}'); }
  const up = http.request({ host: '127.0.0.1', port: routes[prefix], path: req.url.slice(prefix.length) || '/', method: req.method, headers: { ...req.headers, host: '127.0.0.1' } }, (r) => { res.writeHead(r.statusCode, { ...r.headers, ...cors }); r.pipe(res); });
  up.on('error', (e) => { res.writeHead(502, cors); res.end(JSON.stringify({ message: String(e) })); });
  req.pipe(up);
}).listen(54321, () => console.log('proxy on 54321'));
