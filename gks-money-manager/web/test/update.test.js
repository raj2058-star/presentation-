// Version 5 and version 6 side by side on the same account, then version 5 updated in place.
// Needs "npm run build:test" and "npm run build:v5" (the version 5 page, taken from the git history).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright'), eq = assert.deepEqual;
const root = new URL('../build/test/', import.meta.url);
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = new URL('.' + (u.endsWith('/') ? u + 'index.html' : u), root); if (!existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.pathname.endsWith('.js') ? 'text/javascript' : f.pathname.endsWith('.css') ? 'text/css' : 'text/html' }).end(readFileSync(f)); }).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-gks/databases/(default)/documents', { method: 'DELETE' });
const browser = await chromium.launch(), errors = []; let n = 0; const ok = t => { n++; console.log('ok', t); };
async function device(name, path = '') {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, timezoneId: 'Asia/Seoul' }), p = await c.newPage(); p.setDefaultTimeout(15000); p.said = [];
  p.on('pageerror', e => errors.push(name + ': ' + e.message)); p.on('dialog', d => { p.said.push(d.message()); d.accept(); }); await p.goto(url + path);
  p.nav = x => p.click(`#nav [data-page="${x}"]`); p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027']));
  p.until = async (f, a, what) => { try { await p.waitForFunction(f, a, { polling: 100 }); } catch { throw Error(`${name}: timed out waiting for ${what || f}; ${JSON.stringify(await p.evaluate(() => GKSCloud.status()))} ${p.said}`); } };
  p.synced = () => p.until(() => GKSCloud.status().key === 'synced', null, 'synced'); p.has = f => p.until(`(${f})(JSON.parse(localStorage['gks-money-2027']||'{"tx":[],"plans":[]}'))`, null, String(f));
  p.expense = async (won, note) => { await p.nav('Transactions'); await p.selectOption('#txType', 'Expense'); await p.selectOption('#txCat', 'Food & groceries'); await p.fill('#txDate', '2027-03-10'); await p.fill('#txAmount', String(won)); await p.fill('#txNote', note); await p.click('[data-act=addTx]'); };
  p.add = async o => { for (const [k, v] of Object.entries(o)) if (await p.evaluate(k => document.getElementById(k).tagName === 'SELECT', k)) await p.selectOption('#' + k, v); else await p.fill('#' + k, String(v)); await p.click('[data-act=addTx]'); };
  return p;
}
const list = async path => (await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-gks/databases/(default)/documents/${path}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json()).documents || [];
try {
  const old = await device('v5 phone', 'v5/'); assert.equal(await old.locator('#nav [data-page=Analytics]').count(), 0);
  await old.expense(8500, 'before update'); await old.nav('Settings'); await old.click('[data-act=signIn]'); await old.waitForSelector('[data-act=link]'); await old.click('[data-act=link]'); await old.synced();
  const uid = (await list('app'))[0].fields.uid.stringValue, U = `users/${uid}/`, access = JSON.stringify((await list('app'))[0]);
  const neu = await device('v6 web'); await neu.nav('Settings'); await neu.click('[data-act=signIn]'); await neu.has(d => d.tx.length === 1); await neu.synced();
  await neu.nav('History'); await neu.click('[data-act=histAdd]');
  await neu.add({ txType: 'Expense', txAmount: 30000, txDate: '2024-09-03', txCat: 'Food & groceries' }); await neu.add({ txAmount: 40000, txDate: '2025-05-05' });
  await neu.add({ txType: 'Income', txAmount: 1000000, txDate: '2024-09-25', iKind: 'GKS scholarship' }); await neu.add({ txAmount: 700000, txDate: '2025-04-10', iKind: 'Part-time salary' });
  await neu.add({ txType: 'Income', txAmount: 1250000, txDate: '2027-03-25', iKind: 'GKS scholarship' });
  await neu.add({ txType: 'Family remittance', txAmount: 90000, txDate: '2024-10-01', rRate: '0.098', rPerson: 'Mother', rService: 'GME' }); await neu.add({ txAmount: 70000, txDate: '2025-10-01', rCur: 'USD', rRate: '', rNpr: 50, rPerson: 'Friend' });
  await neu.add({ txType: 'Savings', txAmount: 200000, txDate: '2024-12-15' }); await neu.add({ txType: 'Own account transfer', txAmount: 5000, txDate: '2025-12-15' });
  await neu.nav('Job'); for (const [k, v] of Object.entries({ jName: 'Old cafe', jStart: '2024-03-04', tWage: '9860', tHours: '16', tDays: '2' })) await neu.fill('#' + k, v); await neu.click('[data-act=saveJob]');
  await neu.selectOption('#dashYear', '2024'); await neu.selectOption('#payMonth', '2024-03'); await neu.click('.tabs [data-v=Pay]'); await neu.fill('#payAmount', '600000'); await neu.fill('#payDate', '2024-04-10'); await neu.click('[data-act=confirmPay]');
  await neu.nav('Income'); await neu.selectOption('#dashYear', '2028'); await neu.selectOption('#dashMonth', '0'); await neu.click('[data-act=copyPlan]'); await neu.synced();
  const COLS = ['income', 'budgets', 'transactions', 'savingsContributions', 'remittances', 'ownTransfers', 'employment', 'wageHistory', 'salaryPayments'], snap = async () => Object.fromEntries((await Promise.all(COLS.map(c => list(U + c)))).flat().map(d => [d.name.split(uid + '/')[1], JSON.stringify(d.fields)]));
  const before = await snap(), history = Object.keys(before).filter(k => /^income\/r-|\/2028-/.test(k) || /"stringValue":"202[45]-/.test(before[k])); assert.ok(history.length >= 14, String(history)); ok(`version 6 stored ${history.length} records and plans from other years in the existing collections`);

  await old.evaluate(() => GKSCloud.syncNow()); await old.synced(); await old.expense(700, 'written by v5'); await neu.has(d => d.tx.some(t => t.note === 'written by v5'));
  await old.nav('Transactions'); await old.selectOption('#dashMonth', '2'); await old.fill('.smartWon[data-id=housing]', '512000'); await old.click('[data-act=saveSmart]'); await neu.has(d => d.plans[2].amt['Housing & utilities'] === 512000);
  await old.reload(); await old.synced(); await old.expense(900, 'v5 after reload'); await neu.has(d => d.tx.some(t => t.note === 'v5 after reload')); await old.synced();
  const mid = await snap(); for (const k of history) assert.equal(mid[k], before[k], k + ' was changed by the old version'); eq((await neu.db()).tx.filter(t => t.date < '2027').length, 2);
  await old.nav('Dashboard'); await old.selectOption('#dashMonth', '2'); eq(await old.innerText('#heroIncome'), '₩1,200,000'); ok('a device still on version 5 keeps working and changes none of them');

  const keys = await old.evaluate(() => Object.keys(localStorage).sort()); await old.context().setOffline(false); await old.goto(url); eq(await old.evaluate(() => typeof GKSStats), 'object');
  await old.has(d => d.inc && d.inc.length === 3 && d.tx.length === 5 && d.remit.length === 2 && d.pay.length === 1 && d.more['2028-01']); await old.synced(); assert.ok((await old.evaluate(() => Object.keys(localStorage).sort())).join().includes(keys.join().slice(0, 20)));
  const strip = d => ({ ...d, notice: '', opening: 0, ...Object.fromEntries(['tx', 'inc', 'remit', 'savings', 'transfers', 'pay', 'jobs', 'terms', 'goals'].map(k => [k, d[k].map(x => JSON.stringify(Object.entries(x).sort())).sort()])) }); eq(strip(await old.db()), strip(await neu.db())); eq(old.said.filter(x => /sign|replace/i.test(x)), []);
  ok('updating version 5 brings all the history in, without signing in or linking again');
  await old.nav('Analytics'); await old.selectOption('[data-f="F.period"]', 'year'); await old.selectOption('[data-f="F.year"]', '2024'); assert.match(await old.innerText('#view'), /₩1,600,000/);
  await old.context().setOffline(true); await old.nav('History'); await old.click('[data-act=histAdd]'); await old.add({ txType: 'Income', txAmount: 55000, txDate: '2025-08-08', iKind: 'Family support' }); await old.until(() => GKSCloud.status().waiting === 1, null, '1 waiting'); await old.context().setOffline(false); await neu.has(d => d.inc.some(x => x.amount === 55000)); await old.synced();
  await neu.nav('History'); await neu.fill('#histSearch', '55000'); await neu.click('#histList [data-act=edit]'); await neu.fill('#txDate', '2025-08-09'); await neu.click('[data-act=addTx]'); await old.has(d => d.inc.some(x => x.date === '2025-08-09' && x.firstDate === '2025-08-08'));
  await neu.fill('#histSearch', '55000'); await neu.click('#histList [data-act=delete]'); await old.has(d => !d.inc.some(x => x.amount === 55000)); eq((await list(U + 'income')).filter(d => d.fields.deleted.booleanValue).length, 1); ok('history written offline, edited and deleted (recoverable) reaches the other device');
  assert.equal(JSON.stringify((await list('app'))[0]), access); eq(await old.evaluate(() => GKSCloud.status().total), await neu.evaluate(() => GKSCloud.status().total)); eq(errors, []); console.log('UPDATE OK', n);
} catch (e) { console.log(errors); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await browser.close(); server.close(); setTimeout(() => process.exit(), 300);
