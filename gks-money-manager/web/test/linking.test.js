// Something is entered while a newly signed-in device is still downloading. It must not be lost.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../build/test/', import.meta.url);
const server = http.createServer((q, r) => { const f = new URL('.' + (q.url === '/' ? '/index.html' : q.url), root); if (!existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.pathname.endsWith('.js') ? 'text/javascript' : f.pathname.endsWith('.css') ? 'text/css' : 'text/html' }).end(readFileSync(f)); }).listen(0);
await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-gks/databases/(default)/documents', { method: 'DELETE' });
const b = await chromium.launch(), url = `http://127.0.0.1:${server.address().port}/`;
const open = async () => { const p = await (await b.newContext()).newPage(); p.setDefaultTimeout(20000); p.on('dialog', d => d.accept()); await p.goto(url); await p.click('#nav [data-page=Settings]'); return p; };
const add = `(note => { const c = s => document.querySelector(s); c('#nav [data-page=Transactions]').click(); c('#txDate').value = '2027-03-05'; c('#txAmount').value = 500; c('#txNote').value = note; c('[data-act=addTx]').click(); })`;
const db = p => p.evaluate(() => (JSON.parse(localStorage['gks-money-2027'] || '{"tx":[]}')).tx.map(t => t.note).sort());
const synced = p => p.waitForFunction(() => GKSCloud.status().key === 'synced', null, { polling: 50 });
try {
  const a = await open(); await a.evaluate(`${add}('first')`); await a.click('#nav [data-page=Settings]'); await a.click('[data-act=signIn]'); await a.click('[data-act=link]'); await synced(a);
  const all = ['first'];
  for (const [i, ready] of ['true', ...[0, 10, 20, 30, 45, 60, 80, 100, 130].map(ms => `(window.seen = window.seen || (Object.keys(GKSApp.docs()).some(k => k.startsWith('transactions/')) && performance.now())) && performance.now() - seen >= ${ms}`)].entries()) {
    const p = await open(), note = 'during ' + i; all.push(note);
    await p.evaluate(`(() => { let wrote = 0, done = 0; const t = setInterval(() => { const ph = GKSCloud.status().phase; if (ph !== 'connecting' && !(window.seen && ph === 'ready')) return; wrote++; if (!done && (${ready})) { done = 1; clearInterval(t); (${add})('${note}'); window.phaseThen = GKSCloud.status().phase; } }, 1); })()`);
    await p.click('[data-act=signIn]');
    await p.waitForFunction(() => window.phaseThen, null, { polling: 20 }); await p.waitForFunction(() => ['ready', 'link'].includes(GKSCloud.status().phase), null, { polling: 20 });
    if (await p.evaluate(() => GKSCloud.status().phase === 'link')) { console.log('  asked first', await p.evaluate(() => GKSCloud.status().error)); await p.click('#nav [data-page=Settings]'); await p.click('[data-act=link]'); }
    await synced(p); await a.waitForFunction(n => (JSON.parse(localStorage['gks-money-2027'])).tx.some(t => t.note === n), note, { polling: 100, timeout: 6000 }).catch(() => {});
    assert.deepEqual(await db(p), all.slice().sort(), note + ' on the new device'); assert.deepEqual(await db(a), all.slice().sort(), note + ' on the other device'); console.log('ok', note, await p.evaluate(() => phaseThen)); await p.context().close();
  }
  console.log('LINKING OK');
} catch (e) { console.error(String(e.message).slice(0, 700)); process.exitCode = 1; }
await b.close(); server.close(); process.exit();
