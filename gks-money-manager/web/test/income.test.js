// Exact arrival dates for the scholarship and the salary, used the way a person would, in a real browser.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { goTo, hero } from './nav.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const eq = assert.deepEqual, shots = process.env.SHOTS, b = await chromium.launch(), errs = []; let n = 0; const ok = t => { n++; console.log('ok', t); };
async function open(raw, now = '2027-04-20T03:00:00Z', size = { width: 360, height: 780 }) {
  const c = await b.newContext({ viewport: size, timezoneId: 'Asia/Seoul', deviceScaleFactor: shots ? 2 : 1 }), p = await c.newPage(); p.setDefaultTimeout(5000); p.said = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { p.said.push(d.message()); p.no ? d.dismiss() : d.accept(); }); await p.clock.setFixedTime(new Date(now));
  await p.addInitScript(v => { if (v && !localStorage['gks-money-2027']) localStorage['gks-money-2027'] = v; }, raw); await p.goto(new URL('../public/index.html', import.meta.url).href);
  p.nav = x => goTo(p, x); p.act = (a, v) => p.click(`#view [data-act="${a}"]${v ? `[data-v="${v}"]` : ''}`); p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027'] || 'null'));
  p.date = async (id, d) => { await p.fill('#' + id, d); await p.dispatchEvent('#' + id, 'change'); }; p.shot = async x => { if (shots) await p.screenshot({ path: `${shots}/${x}.png`, fullPage: true }); }; return p;
}
const quick = async (p, o) => { if (o.kind) await p.selectOption('#qKind', o.kind); await p.fill('#qAmount', String(o.amount)); await p.date('qDate', o.date); if (o.for) await p.selectOption('#qFor', o.for); await p.act('quickInc'); };
try {
  const p = await open(null); await p.nav('Income'); await p.selectOption('#dashMonth', '2');
  await quick(p, { kind: 'GKS scholarship', amount: 1200000, date: '2027-03-17' }); await p.selectOption('#dashMonth', '3'); await p.fill('#qAmount', '1200000'); await p.date('qDate', '2027-04-19'); assert.match(await p.innerText('#qDay'), /Mon, 19 April 2027/); eq(await p.inputValue('#qFor'), '2027-04'); await p.act('quickInc');
  let t = await p.innerText('#arrivals'); assert.match(t, /Mar[^\n]*\s+Wed, 17 March\s+₩1,200,000/); assert.match(t, /Apr[^\n]*\s+Mon, 19 April/); assert.match(t, /usually around day 1[789]/); assert.match(t, /earliest 17, latest 19/); assert.match(t, /33 days after/); await p.shot('income'); ok('each scholarship payment shows its weekday and date, and the usual pay day');
  await p.selectOption('#dashMonth', '3'); await quick(p, { amount: 1100000, date: '2027-04-02', for: '2027-02' }); let d = await p.db(); eq(d.inc.map(x => [x.date, x.forMonth || '']), [['2027-03-17', ''], ['2027-04-19', ''], ['2027-04-02', '2027-02']]);
  t = await p.innerText('#arrivals'); assert.match(t, /Feb[^\n]*\s+Fri, 2 April/); assert.match(await p.innerText('#view'), /for February 2027/); ok('a late payment counts for the month it was for, and in the month it arrived');
  p.no = true; await quick(p, { amount: 5000, date: '2027-05-02' }); assert.match(p.said.pop(), /Sun, 2 May 2027 has not come yet/); p.no = false; eq((await p.db()).inc.length, 3); ok('a future date is questioned');
  await p.locator('#view .row', { hasText: 'Fri, 2 April 2027' }).locator('.edit').click(); eq([await p.inputValue('#iFor'), await p.inputValue('#txDate')], ['2027-02', '2027-04-02']); await p.date('txDate', '2027-04-05'); eq(await p.inputValue('#iFor'), '2027-02'); await p.act('addTx'); d = await p.db(); eq(d.inc.map(x => [x.date, x.forMonth || '']).pop(), ['2027-04-05', '2027-02']); ok('changing the date keeps the chosen month');
  await p.nav('Transactions'); await p.selectOption('#txType', 'Income'); await p.date('txDate', '2027-02-10'); eq(await p.inputValue('#iFor'), '2027-02'); await p.date('txDate', '2027-01-20'); eq(await p.inputValue('#iFor'), '2027-01'); if (await p.locator('#txMonth').count()) { await p.selectOption('#txMonth', '2'); eq(await p.inputValue('#iFor'), '2027-03'); } ok('otherwise the month follows the date');
  // Salary with a workplace goes to the job record, and a salary from before that job stays ordinary income.
  await p.nav('Job'); for (const [k, v] of Object.entries({ jName: 'Cafe', jPos: 'Barista', jStart: '2027-02-01', tWage: 11000, tHours: 16, tDays: 2 })) await p.fill('#' + k, String(v)); await p.locator('#view .btn', { hasText: /Save|Add/ }).last().click(); eq((await p.db()).jobs.length, 1);
  await p.nav('Income'); await quick(p, { kind: 'Part-time salary', amount: 640000, date: '2027-04-09', for: '2027-03' }); d = await p.db(); eq(d.pay.map(x => [x.month, x.date, x.amount]), [['2027-03', '2027-04-09', 640000]]); t = await p.innerText('#arrivals'); assert.match(t, /Fri, 9 April\s+₩640,000/);
  await quick(p, { amount: 300000, date: '2027-02-05', for: '2027-01' }); d = await p.db(); eq([d.pay.length, d.inc.filter(x => x.kind === 'Part-time salary').map(x => x.forMonth)], [1, ['2027-01']]); ok('salary: which month it was for, and which day it came');
  await p.nav('Job'); await p.selectOption('#dashMonth', '2').catch(() => { }); await p.locator('.tabs [data-v=Pay]').click(); if (await p.locator('#payMonth').count()) await p.selectOption('#payMonth', '2027-03'); assert.match(await p.innerText('#view'), /Fri, 9 April 2027/); ok('the Job page shows the weekday too');
  const old = JSON.stringify({ ...(await p.db()), inc: [{ id: 'a', date: '2026-11-20', amount: 900000, kind: 'GKS scholarship', bank: '', note: '', desc: '' }] }), q = await open(old); eq((await q.db()).inc, JSON.parse(old).inc); await q.nav('Income'); await q.selectOption('#dashYear', '2026'); assert.match(await q.innerText('#arrivals'), /Fri, 20 November/); eq((await q.db()).inc, JSON.parse(old).inc); ok('older records load unchanged and show their date');
  for (const w of [320, 360, 800, 1280]) { await q.setViewportSize({ width: w, height: 800 }); await q.nav('Income'); eq(await q.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0); } ok('fits 320 to 1280 pixels');
  eq(errs, []); console.log('INCOME OK', n);
} catch (e) { console.log(errs); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await b.close();
