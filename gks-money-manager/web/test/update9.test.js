// Version 8 and version 9 side by side on the same account, version 8 updated in place, then the online AI through the real server function.
// Needs "npm run build:test" and "npm run build:v8" (the version 8 page, taken from the git history).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { goTo } from './nav.js'; import { standin } from '../../functions/test/standin.js';
const A = await standin(8899); // stands in for the AI companies; its address is in functions/.env.demo-gks during this test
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
  const old = await device('v8 phone', 'v8/'); await old.expense(8500, 'before update'); await old.nav('Settings'); await old.click('[data-act=signIn]'); await old.waitForSelector('[data-act=link]'); await old.click('[data-act=link]'); await old.synced();
  await old.nav('Assistant'); await old.fill('#aiText', 'What is 15% of 240000?'); await old.click('[data-v=send]'); await old.until(() => /36,000/.test(document.querySelector('#aiChat').innerText)); await old.click('[data-v=theme]'); await old.waitForTimeout(400);
  const uid = (await list('app'))[0].fields.uid.stringValue, U = `users/${uid}/`, access = JSON.stringify((await list('app'))[0]), before = await old.db();
  const neu = await device('v9 web'); await neu.nav('Settings'); await neu.click('[data-act=signIn]'); await neu.has(d => d.tx.length === 1); await neu.synced(); await neu.expense(4321, 'written by v9'); await old.has(d => d.tx.length === 2); await old.expense(700, 'written by v8'); await neu.has(d => d.tx.some(t => t.note === 'written by v8')); await old.synced(); await neu.synced(); ok('version 8 and version 9 share one account');
  await old.goto(url); await old.synced(); eq(old.said.filter(x => /sign|replace/i.test(x)), []); const after = await old.db(); eq([after.tx.length, before.tx.every(t => after.tx.some(x => x.id === t.id && x.amount === t.amount))], [3, true]); ok('updating needs no new sign-in and keeps every record');
  await old.nav('Assistant'); await old.until(() => /36,000/.test((document.querySelector('#aiChat') || {}).innerText), null, 'the old conversation'); eq(await old.evaluate(() => [GKSAssistant.debug().set.ai, document.documentElement.classList.contains('dark')]), ['', true]); await old.fill('#aiText', 'How much did I spend in March 2027?'); await old.click('[data-v=send]'); await old.until(() => /13,521/.test(document.querySelector('#aiChat').innerText)); eq(A.seen.length, 0); ok('conversations and theme are kept; without a choice nothing goes to an AI company');
  // online, through the real function, the real token check and the real SDKs
  await old.click('[data-v=pick]'); await old.waitForSelector('.prov .st-ok >> nth=1', { timeout: 40000 }); await old.click('[data-v=choose][data-id=claude]'); A.state.plan = (q, r) => (r.length ? { text: 'You spent ₩13,521.' } : { call: { name: 'money_report', args: { report: 'spending', period: '2027-03' } } }); await old.click('[data-v=newChat] >> visible=true'); await old.fill('#aiText', 'What did March cost me?'); await old.click('[data-v=send]'); await old.until(() => !GKSAssistant.debug().busy && /You spent ₩13,521/.test(document.querySelector('#aiChat').innerText), null, 'online answer'); ok('an online answer from the records, through the real server function');
  const use = await list(U + 'aiUsage'), text = JSON.stringify(use); assert.ok(use.length >= 1); assert.ok(!/13,521|March cost/.test(text)); await old.nav('Settings/AI'); await old.waitForSelector('#usage table'); assert.match(await old.innerText('#usage'), /2 requests/); ok('usage is counted per account, without any text of the conversation');
  const F = 'http://127.0.0.1:5001/demo-gks/asia-northeast1/gks', post = t => fetch(F, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: '{"op":"status"}' }).then(r => r.status); const other = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'x@example.com', password: 'secret12', returnSecureToken: true }) })).json(); eq([await post('nonsense'), await post(other.idToken)], [401, 401]); ok('other accounts are refused');
  const cloud = JSON.stringify(await Promise.all(['income', 'transactions', 'settings', 'devices'].map(c => list(U + c)))); assert.ok(!/What did March|15% of/.test(cloud)); eq(JSON.stringify((await list('app'))[0]), access); ok('conversations never reach the cloud; the owner document is unchanged');
  eq(errors, []); console.log('UPDATE9 OK', n);
} catch (e) { console.log(errors); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await browser.close(); server.close(); A.close(); setTimeout(() => process.exit(), 300);
