// Serves the web app with the same headers as Firebase Hosting, for tests.
import { createServer } from 'node:http'; import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
const root = new URL('../public/', import.meta.url).pathname, rules = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url))).hosting.headers;
const type = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', webmanifest: 'application/manifest+json', png: 'image/png' };
const hit = (s, u) => s === u || (s === '/ai/**' && u.startsWith('/ai/')) || (s === '/*.js' && /^\/[^/]+\.js$/.test(u));
export const serve = () => new Promise(ok => { const seen = [], s = createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname, f = root + (u === '/' ? 'index.html' : u.slice(1)); seen.push(u); if (f.includes('..') || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); return r.end(); }
  const h = { 'Content-Type': type[f.split('.').pop()] || 'application/octet-stream', 'Content-Length': statSync(f).size }; rules.filter(x => hit(x.source, u)).forEach(x => x.headers.forEach(y => { h[y.key] = y.value; })); r.writeHead(200, h); createReadStream(f).pipe(r); }); s.listen(0, '127.0.0.1', () => ok({ url: 'http://127.0.0.1:' + s.address().port + '/', seen, close: () => { s.closeAllConnections(); s.close(); } })); });
