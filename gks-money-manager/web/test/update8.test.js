// Version 7 and version 8 side by side on the same account, then version 7 updated in place.
// Needs "npm run build:test" and "npm run build:v7" (the version 7 page, taken from the git history).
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
  const old = await device('v7 phone', 'v7/'); await old.nav('Assistant'); eq(await old.locator('#aiSide').count(), 0);
  await old.expense(8500, 'before update'); await old.nav('Settings'); await old.click('[data-act=signIn]'); await old.waitForSelector('[data-act=link]'); await old.click('[data-act=link]'); await old.synced();
  await old.nav('Assistant'); await old.fill('#aiText', 'What is 15% of 240000?'); await old.click('[data-v=send]'); await old.until(() => /36,000/.test(document.querySelector('#aiChat').innerText)); await old.waitForTimeout(300);
  const uid = (await list('app'))[0].fields.uid.stringValue, U = `users/${uid}/`, access = JSON.stringify((await list('app'))[0]), before = await old.db();
  const neu = await device('v8 web'); await neu.nav('Settings'); await neu.click('[data-act=signIn]'); await neu.has(d => d.tx.length === 1); await neu.synced(); await neu.nav('Assistant'); await neu.fill('#aiText', 'Add expense 4321 rice on 2026-12-20'); await neu.click('[data-v=send]'); await neu.click('[data-v=doIt]'); await neu.synced(); await old.has(d => d.tx.length === 2); await old.expense(700, 'written by v7'); await neu.has(d => d.tx.some(t => t.note === 'written by v7')); await old.synced(); await neu.synced(); ok('version 7 and version 8 share one account');
  await old.goto(url); await old.synced(); eq(old.said.filter(x => /sign|replace/i.test(x)), []); const after = await old.db(); eq([after.tx.length, before.tx.every(t => after.tx.some(x => x.id === t.id && x.amount === t.amount))], [3, true]); ok('updating needs no new sign-in and keeps every record');
  await old.nav('Assistant'); await old.until(() => /36,000/.test((document.querySelector('#aiChat') || {}).innerText), null, 'the old conversation'); eq(await old.evaluate(() => GKSAssistant.debug().chats.map(c => c.title)), ['What is 15% of 240000?']); await old.reload(); await old.nav('Assistant'); await old.until(() => /36,000/.test((document.querySelector('#aiChat') || {}).innerText)); eq(await old.evaluate(() => GKSAssistant.debug().chats.length), 1); ok('the conversation of version 7 is the first one in the new history');
  await old.context().setOffline(true); await old.fill('#aiText', 'How much did I spend in March 2027?'); await old.click('[data-v=send]'); await old.until(() => /9,200/.test(document.querySelector('#aiChat').innerText), null, 'offline answer'); await old.context().setOffline(false); await old.synced(); ok('the assistant answers while the cloud is out of reach');
  const cloud = JSON.stringify(await Promise.all(['income', 'transactions', 'settings', 'devices'].map(c => list(U + c)))); assert.ok(!/How much did I spend|15% of|Add expense 4321/.test(cloud)); ok('conversations never reach the cloud');
  assert.equal(JSON.stringify((await list('app'))[0]), access); eq(errors, []); console.log('UPDATE8 OK', n);
} catch (e) { console.log(errors); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await browser.close(); server.close(); setTimeout(() => process.exit(), 300);
