// Version 6 and version 7 side by side on the same account, then version 6 updated in place.
// Needs "npm run build:test" and "npm run build:v6" (the version 6 page, taken from the git history).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { goTo, hero } from './nav.js';
const { chromium } = createRequire(import.meta.url)('playwright'), eq = assert.deepEqual;
const root = new URL('../build/test/', import.meta.url);
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = new URL('.' + (u.endsWith('/') ? u + 'index.html' : u), root); if (!existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.pathname.endsWith('.js') ? 'text/javascript' : f.pathname.endsWith('.css') ? 'text/css' : 'text/html' }).end(readFileSync(f)); }).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-gks/databases/(default)/documents', { method: 'DELETE' });
const browser = await chromium.launch(), errors = []; let n = 0; const ok = t => { n++; console.log('ok', t); };
async function device(name, path = '') {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, timezoneId: 'Asia/Seoul' }), p = await c.newPage(); p.setDefaultTimeout(15000); p.said = [];
  p.on('pageerror', e => errors.push(name + ': ' + e.message)); p.on('dialog', d => { p.said.push(d.message()); d.accept(); }); await p.goto(url + path);
  p.nav = x => goTo(p, x); p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027']));
  p.until = async (f, a, what) => { try { await p.waitForFunction(f, a, { polling: 100 }); } catch { throw Error(`${name}: timed out waiting for ${what || f}; ${JSON.stringify(await p.evaluate(() => GKSCloud.status()))} ${p.said}`); } };
  p.synced = () => p.until(() => GKSCloud.status().key === 'synced', null, 'synced'); p.has = f => p.until(`(${f})(JSON.parse(localStorage['gks-money-2027']||'{"tx":[],"plans":[]}'))`, null, String(f));
  p.expense = async (won, note) => { await p.nav('Transactions'); await p.selectOption('#txType', 'Expense'); await p.selectOption('#txCat', 'Food & groceries'); await p.fill('#txDate', '2027-03-10'); await p.fill('#txAmount', String(won)); await p.fill('#txNote', note); await p.click('[data-act=addTx]'); };
  p.add = async o => { for (const [k, v] of Object.entries(o)) if (await p.evaluate(k => document.getElementById(k).tagName === 'SELECT', k)) await p.selectOption('#' + k, v); else await p.fill('#' + k, String(v)); await p.click('[data-act=addTx]'); };
  return p;
}
const list = async path => (await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-gks/databases/(default)/documents/${path}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json()).documents || [];
try {
  const old = await device('v6 phone', 'v6/'); assert.equal(await old.locator('#nav [data-page=Assistant]').count(), 0);
  await old.expense(8500, 'before update'); await old.nav('Settings'); await old.click('[data-act=signIn]'); await old.waitForSelector('[data-act=link]'); await old.click('[data-act=link]'); await old.synced();
  await old.nav('History'); await old.click('[data-act=histAdd]'); await old.add({ txType: 'Income', txAmount: 1000000, txDate: '2025-09-18', iKind: 'GKS scholarship' }); await old.synced();
  const uid = (await list('app'))[0].fields.uid.stringValue, U = `users/${uid}/`, access = JSON.stringify((await list('app'))[0]);
  const neu = await device('v7 web'); await neu.nav('Settings'); await neu.click('[data-act=signIn]'); await neu.has(d => d.tx.length === 1 && d.inc.length === 1); await neu.synced();
  await neu.nav('Income'); await neu.selectOption('#dashYear', '2027'); await neu.selectOption('#dashMonth', '2'); await neu.fill('#qAmount', '1100000'); await neu.fill('#qDate', '2027-03-02'); await neu.dispatchEvent('#qDate', 'change'); await neu.selectOption('#qFor', '2027-02'); await neu.click('[data-act=quickInc]'); await neu.synced();
  await neu.nav('Assistant'); await neu.fill('#aiText', 'Add expense 4321 rice on 2026-12-20'); await neu.click('[data-v=send]'); await neu.click('[data-v=doIt]'); await neu.synced();
  const late = async () => (await list(U + 'income')).filter(d => JSON.stringify(d.fields).includes('2027-03-02')).map(d => JSON.stringify(d.fields)), first = await late(); eq(first.length, 1); assert.match(first[0], /forMonth/);
  await old.evaluate(() => GKSCloud.syncNow()); await old.has(d => d.inc.length === 2 && d.tx.length === 2); await old.synced(); await old.expense(700, 'written by v6'); await neu.has(d => d.tx.some(t => t.note === 'written by v6')); await old.reload(); await old.synced(); await old.expense(900, 'v6 after reload'); await neu.has(d => d.tx.some(t => t.note === 'v6 after reload')); await old.synced(); await neu.synced();
  eq(await late(), first); eq((await neu.db()).inc.find(x => x.date === '2027-03-02').forMonth, '2027-02'); ok('a device still on version 6 keeps syncing and does not lose the month a payment was for');
  await old.context().setOffline(false); await old.goto(url); eq(await old.evaluate(() => typeof GKSAssistant), 'object'); await old.has(d => d.inc.some(x => x.forMonth === '2027-02')); await old.synced(); eq(old.said.filter(x => /sign|replace/i.test(x)), []); eq((await old.db()).inc.length, 2);
  await old.nav('Income'); await old.selectOption('#dashYear', '2027'); assert.match(await old.innerText('#arrivals'), /Feb[^\n]*\s+Tue, 2 March/); ok('updating version 6 needs no new sign-in and shows the dates');
  await old.context().setOffline(true); await old.nav('Assistant'); await old.fill('#aiText', 'How much did I spend in March 2027?'); await old.click('[data-v=send]'); await old.until(() => /10,100/.test(document.querySelector('#aiChat').innerText), null, 'offline answer'); await old.context().setOffline(false); ok('the assistant answers while the cloud is out of reach');
  const cloud = JSON.stringify(await Promise.all(['income', 'transactions', 'settings', 'devices'].map(c => list(U + c)))); assert.ok(!/How much did I spend|Add expense 4321/.test(cloud)); ok('questions never reach the cloud');
  assert.equal(JSON.stringify((await list('app'))[0]), access); eq(errors, []); console.log('UPDATE7 OK', n);
} catch (e) { console.log(errors); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await browser.close(); server.close(); setTimeout(() => process.exit(), 300);
