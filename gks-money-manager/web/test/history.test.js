// Old records and the analytics pages, used the way a person would, in a real browser.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const eq = assert.deepEqual, shots = process.env.SHOTS, b = await chromium.launch(), errs = [];
let n = 0; const ok = t => { n++; console.log('ok', t); };
async function open(raw, now = '2027-03-20T03:00:00Z', size = { width: 360, height: 780 }) {
  const c = await b.newContext({ viewport: size, timezoneId: 'Asia/Seoul', deviceScaleFactor: shots ? 2 : 1 }), p = await c.newPage(); p.setDefaultTimeout(5000); p.said = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { p.said.push(d.message()); p.no ? d.dismiss() : d.accept(); });
  await p.clock.setFixedTime(new Date(now));
  await p.addInitScript(v => { window.saved = []; window.AndroidApp = { saveFile: (...a) => saved.push(a) }; if (v && !localStorage['gks-money-2027']) localStorage['gks-money-2027'] = v; }, raw);
  await p.goto(new URL('../public/index.html', import.meta.url).href);
  p.nav = x => p.click(`#nav [data-page="${x}"]`); p.tab = x => p.click(`.tabs [data-v="${x}"]`); p.act = (a, v) => p.click(`#view [data-act="${a}"]${v ? `[data-v="${v}"]` : ''}`);
  p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027'] || 'null')); p.last = () => p.said.pop() || ''; p.view = () => p.innerText('#view');
  p.set = (f, v) => p.selectOption(`[data-f="${f}"]`, v); p.tile = async t => (await p.locator('.tile,.panel', { has: p.locator('span,.muted', { hasText: new RegExp('^' + t + '$') }) }).first().locator('.stat').innerText()).trim();
  p.add = async o => { if (o.type) await p.selectOption('#txType', o.type); for (const [k, v] of Object.entries(o)) if (k !== 'type') { if (await p.evaluate(k => document.getElementById(k).tagName === 'SELECT', k)) await p.selectOption('#' + k, v); else await p.fill('#' + k, String(v)); } await p.act('addTx'); };
  p.shot = async x => { if (shots) await p.screenshot({ path: `${shots}/${x}.png`, fullPage: true }); };
  p.fits = async x => { const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${x} is ${o}px too wide`); };
  return p;
}
try {
  const p = await open(null); await p.nav('Savings'); const savedText = await p.locator('.big').first().innerText(); let start;
  await p.nav('History'); await p.act('histAdd'); eq(await p.inputValue('#txDate'), '');
  await p.fill('#txAmount', '5000'); await p.act('addTx'); assert.match(p.last(), /Choose the transaction date/); eq(await p.db(), null);
  await p.add({ type: 'Expense', txAmount: 30000, txDate: '2024-09-03', txCat: 'Food & groceries', txItem: 'Rice', txDesc: 'Old receipt', txMethod: 'KakaoPay' });
  eq([await p.inputValue('#txAmount'), await p.inputValue('#txDate'), await p.inputValue('#txCat'), await p.inputValue('#txItem')], ['', '2024-09-03', 'Food & groceries', 'Rice']);
  await p.add({ txAmount: 12000, txItem: 'Eggs' }); await p.add({ txAmount: 40000, txDate: '2024-11-05', txItem: 'Rice' }); await p.add({ txAmount: 50000, txDate: '2025-02-28', txCat: 'Transportation', txItem: 'Taxi' });
  let d = start = await p.db(); eq(d.tx.map(x => [x.date, x.amount, x.item]), [['2024-09-03', 30000, 'Rice'], ['2024-09-03', 12000, 'Eggs'], ['2024-11-05', 40000, 'Rice'], ['2025-02-28', 50000, 'Taxi']]); assert.ok(d.tx.every(x => x.created === Date.parse('2027-03-20T03:00:00Z') && !x.edited)); await p.shot('hist-form');
  ok('2024 and 2025 expenses, several in a row, with the date and category kept');
  await p.add({ type: 'Income', txAmount: 1000000, txDate: '2024-09-25', iKind: 'GKS scholarship', iBank: 'iM Bank' }); await p.add({ txAmount: 1000000, txDate: '2025-01-25' });
  await p.add({ txAmount: 420000, txDate: '2025-02-10', iKind: 'Part-time salary', iBank: 'Shinhan Bank' }); await p.add({ txAmount: 380000, txDate: '2024-12-10' });
  p.no = true; await p.add({ txAmount: 380000, txDate: '2024-12-10' }); assert.match(p.last(), /already recorded this income/); p.no = false; eq((await p.db()).inc.length, 4);
  ok('historical scholarship and salary; an accidental repeat is caught');
  await p.add({ type: 'Family remittance', txAmount: 100000, txDate: '2024-10-02', rFee: 5000, rRate: '0.098', rPerson: 'Mother', rService: 'GME' }); await p.add({ txAmount: 200000, txDate: '2025-01-28', rFee: 5000, rRate: '0.095' });
  await p.add({ txAmount: 70000, txDate: '2025-01-29', rFee: 0, rCur: 'USD', rRate: '', rNpr: '50', rPerson: 'Friend' }); await p.fill('#txNote', '');
  await p.add({ type: 'Savings', txAmount: 300000, txDate: '2024-12-15' }); await p.add({ type: 'Own account transfer', txAmount: 400000, txDate: '2024-09-26' });
  await p.add({ type: 'K-Pass reimbursement', txAmount: 600, txDate: '2025-03-15', kOk: 50000 });
  await p.locator('#curBox summary').click(); await p.selectOption('#txType', 'Expense'); await p.locator('#curBox summary').click().catch(() => { });
  await p.evaluate(() => { document.getElementById('curBox').open = true; }); await p.selectOption('#txCur', 'NPR'); await p.fill('#txOrig', '2000'); await p.fill('#txFx', '10'); eq(await p.inputValue('#txAmount'), '20000'); await p.fill('#txDate', '2025-07-01'); await p.selectOption('#txCat', 'Food & groceries'); await p.act('addTx');
  d = await p.db(); eq(d.remit.map(r => [r.date, r.krw, r.npr, r.person, r.rcur || 'NPR', r.got || 0]), [['2024-10-02', 100000, 9800, 'Mother', 'NPR', 0], ['2025-01-28', 200000, 19000, 'Mother', 'NPR', 0], ['2025-01-29', 70000, 0, 'Friend', 'USD', 50]]); eq([d.tx[4].cur, d.tx[4].orig, d.tx[4].amount], ['NPR', 2000, 20000]);
  ok('historical remittances, savings, transfers, K-Pass and another currency');
  await p.nav('Savings'); eq(await p.locator('.big').first().innerText(), savedText); assert.match(await p.view(), /₩300,000 of historical savings from before 2027 is not in this total/); d = await p.db(); eq([d.plans, d.goals, d.more], [start.plans, start.goals, {}]);
  await p.nav('Dashboard'); eq(await p.innerText('#heroIncome'), '₩2,200,000'); await p.selectOption('#dashYear', '2024'); await p.selectOption('#dashMonth', '8'); eq(await p.innerText('#heroIncome'), '₩1,000,000'); assert.match(await p.view(), /September 2024/i); assert.doesNotMatch(await p.view(), /over budget/i); await p.shot('hist-dash-2024');
  ok('history changes neither today’s savings nor the 2027 plan; 2024 opens without budget alarms');

  await p.nav('History'); eq(await p.locator('#histCount').innerText(), '15 records'); await p.set('H.year', '2024'); eq(await p.locator('#histCount').innerText(), '8 records'); await p.set('H.sort', 'old'); assert.match(await p.locator('#histList .row').first().innerText(), /2024-09-03/); await p.set('H.type', 'Expense'); await p.fill('#histSearch', 'receipt'); eq(await p.locator('#histCount').innerText(), '1 record');
  await p.clock.setFixedTime(new Date('2027-03-22T03:00:00Z')); await p.locator('#histList [data-act=edit]').first().click(); eq(await p.inputValue('#txDate'), '2024-09-03'); await p.fill('#txDate', '2024-09-04'); await p.fill('#txAmount', '31000'); await p.act('addTx');
  d = await p.db(); const e = d.tx.find(x => x.desc === 'Old receipt'); eq([d.tx.length, e.date, e.amount, e.firstDate, new Date(e.created).toISOString().slice(0, 10), new Date(e.edited).toISOString().slice(0, 10)], [5, '2024-09-04', 31000, '2024-09-03', '2027-03-20', '2027-03-22']); assert.match(await p.view(), /Entered 20 Mar 2027, changed 22 Mar 2027, first dated 2024-09-03/); await p.shot('hist-list');
  ok('editing keeps the first date, the day of entry and the day of change');

  await p.nav('Analytics'); eq([await p.tile('Confirmed income'), await p.tile('Expenses'), await p.tile('Savings'), await p.tile('Remittances'), await p.tile('Own transfers'), await p.tile('Net movement')], ['₩2,800,000', '₩153,000', '₩300,000', '₩380,000', '₩400,000', '₩2,267,600']); assert.match(await p.view(), /Incomplete period/); assert.match(await p.view(), /is not confirmed/); await p.shot('an-overview');
  await p.set('F.period', 'year'); await p.set('F.year', '2024'); eq([await p.tile('Confirmed income'), await p.tile('Scholarship'), await p.tile('Employment'), await p.tile('Expenses'), await p.tile('Remittances'), await p.tile('Savings rate')], ['₩1,380,000', '₩1,000,000', '₩380,000', '₩83,000', '₩105,000', '21.7%']);
  assert.match(await p.view(), /Highest month\s*September 2024 ₩43,000/); assert.match(await p.view(), /Lowest month\s*November 2024 ₩40,000/); assert.match(await p.view(), /Highest day\s*2024-11-05 ₩40,000/);
  await p.locator('.vb button', { hasText: 'Nov' }).click(); eq(await p.locator('#drill .row').count(), 1); assert.match(await p.innerText('#drill'), /Rice/); ok('yearly totals, highs and lows, and the records behind a bar');
  await p.set('F.period', 'custom'); await p.fill('[data-f="F.from"]', '2025-01-01'); await p.dispatchEvent('[data-f="F.from"]', 'change'); await p.fill('[data-f="F.to"]', '2025-01-31'); await p.dispatchEvent('[data-f="F.to"]', 'change'); eq(await p.tile('Remittances'), '₩275,000'); eq(await p.tile('Expenses'), '₩0');
  await p.set('F.period', 'all'); await p.locator('#moreFilters summary').click().catch(() => { }); await p.evaluate(() => { document.getElementById('moreFilters').open = true; }); await p.set('F.bank', 'iM Bank'); eq(await p.tile('Confirmed income'), '₩2,000,000'); await p.act('clearFilters'); await p.set('F.cur', 'NPR'); eq([await p.tile('Expenses'), await p.tile('Remittances')], ['₩20,000', '₩310,000']); await p.act('clearFilters');
  ok('custom dates, account and currency filters');
  await p.tab('Years'); let t = await p.view(); assert.match(t, /Months with records\s+4 of 12\s+4 of 12/); assert.match(t, /Income\s+₩1,380,000\s+₩1,420,000/); assert.match(t, /Savings rate\s+21\.7%\s+0\.0%/); await p.check('[data-f="Y.2026"]'); assert.match(await p.view(), /Income\s+₩1,380,000\s+₩1,420,000\s+–/); await p.uncheck('[data-f="Y.2024"]'); assert.match(await p.view(), /Income\s+₩1,420,000\s+–/); await p.check('[data-f="Y.2024"]'); await p.uncheck('[data-f="Y.2026"]'); await p.shot('an-years'); ok('any years side by side; a year without records shows –, not zero');
  await p.tab('Months'); await p.set('A.year', '2024'); await p.set('A.ym', '2024-09'); t = await p.view(); assert.match(t, /Highest ₩31,000/); await p.set('A.a', '2024-09'); await p.set('A.b', '2024-11'); assert.match(await p.view(), /Expenses\s+₩43,000\s+₩40,000\s+−₩3,000/); await p.shot('an-months'); ok('monthly, weekly and daily charts, and two months compared');
  await p.tab('Categories'); await p.act('pickCat', 'Food & groceries'); t = await p.innerText('#catDetail'); assert.match(t, /₩103,000/); assert.match(t, /67\.3% of spending/); await p.locator('#catDetail [data-act=drill]').click(); eq(await p.locator('#drill .row').count(), 4); await p.shot('an-categories'); ok('a category opens its transactions');
  await p.tab('Remittances'); t = await p.view(); assert.match(t, /Mother\s+₩300,000\s+₩10,000\s+NPR 28,800\s+2\s+₩150,000\s+2024-10-02\s+2025-01-28/); assert.match(t, /Friend\s+₩70,000\s+₩0\s+USD 50\s+1/); assert.match(await p.innerText('#personDetail'), /₩300,000/); await p.set('A.person', 'Friend'); assert.match(await p.innerText('#personDetail'), /₩70,000/); await p.set('A.person', '*'); assert.match(await p.innerText('#personDetail'), /₩370,000[\s\S]*NPR 28,800\s*USD 50/); await p.set('A.person', 'Mother'); await p.shot('an-remit'); ok('recipients apart, together only on request, currencies never added up');
  await p.tab('Savings'); await p.shot('an-savings'); await p.tab('Banks'); t = await p.view(); assert.match(t, /not bank balances/); assert.match(t, /iM Bank\s+₩2,000,000\s+₩0\s+₩0\s+₩400,000/); await p.shot('an-banks'); ok('bank totals with own transfers apart, never called a balance');

  // Work from 2024 with its own wage
  await p.nav('Job'); for (const [k, v] of Object.entries({ jName: 'Old cafe', jPos: 'Barista', jStart: '2024-03-04', tWage: 9860, tHours: 16, tDays: 2 })) await p.fill('#' + k, String(v)); if (await p.locator('#jEnd').count()) await p.fill('#jEnd', '2024-06-30'); p.said = []; await p.act('saveJob'); assert.ok(!p.said.some(x => /minimum wage/.test(x)), p.said.join()); d = await p.db(); eq([d.jobs[0].start, d.terms[0].from, d.terms[0].wage], ['2024-03-04', '2024-03-04', 9860]); eq(d.plans, start.plans);
  await p.selectOption('#dashYear', '2024'); await p.selectOption('#payMonth', '2024-03'); await p.tab('Schedule'); for (const k of [1, 2]) { await p.check('#sOn' + k); for (const [i, v] of [['A', '09:00'], ['B', '18:00'], ['C', '12:00'], ['D', '13:00']]) await p.fill('#s' + i + k, v); } await p.act('saveSchedule');
  await p.tab('Pay'); const exp = Number((await p.innerText('#expected')).replace(/\D/g, '')); assert.ok(exp > 0); await p.fill('#payAmount', '600000'); await p.fill('#payDate', '2024-04-10'); await p.act('confirmPay'); d = await p.db(); eq([d.pay[0].month, d.pay[0].date, d.pay[0].amount, d.pay[0].calc.net], ['2024-03', '2024-04-10', 600000, exp]);
  await p.nav('Analytics'); await p.set('F.period', 'all'); await p.tab('Job'); await p.set('A.year', '2024'); t = await p.view(); assert.match(t, /2024\s+0 h|2024\s+[\d.]+ h/); assert.match(t, /₩980,000/); assert.match(t, /2024-03-04\s+Old cafe\s+₩9,860/); await p.shot('an-job'); ok('a 2024 job with the 2024 wage, 주휴수당 and a received salary');
  await p.nav('Dashboard'); await p.selectOption('#dashYear', '2027'); await p.selectOption('#dashMonth', '2'); eq(await p.innerText('#heroIncome'), '₩2,200,000');

  // 2027 scholarship confirmed, and a plan for 2028
  await p.nav('Dashboard'); await p.act('gotGks'); eq(await p.inputValue('#txAmount'), '1200000'); await p.act('addTx'); eq(await p.innerText('#heroIncome'), '₩2,200,000'); d = await p.db(); eq([d.plans[2].gks, d.inc.length], [1200000, 5]);
  await p.nav('Income'); await p.selectOption('#dashYear', '2028'); await p.selectOption('#dashMonth', '0'); eq(await p.innerText('#heroIncome'), '₩0'); await p.act('copyPlan'); eq(await p.innerText('#heroIncome'), '₩2,200,000'); d = await p.db(); eq([Object.keys(d.more), d.plans], [['2028-01'], start.plans]); ok('confirming the scholarship does not double it; 2028 starts empty and can copy the plan');

  await p.nav('Analytics'); await p.tab('Overview'); await p.act('pdf'); await p.act('viewCsv'); await p.act('sumCsv'); await p.nav('Reports'); await p.click('[data-act=backup]'); const saved = await p.evaluate(() => saved);
  eq(saved[0][2], 'application/pdf'); assert.match(saved[0][1], /^%PDF-1\.4[\s\S]*%%EOF$/); if (process.env.PDF) writeFileSync(process.env.PDF, saved[0][1], 'latin1'); eq(saved[1][1].trim().split('\n').length, 1 + 17); assert.match(saved[1][1], /"2024-09-04","September","Expense"/); assert.match(saved[2][1], /"Confirmed income","4600000"/); ok('PDF and CSV reports');
  const q = await open(saved[3][1], undefined, { width: 1360, height: 850 }), strip = o => ({ ...o, notice: '' }); eq(strip(await q.db()), strip(await p.db())); await q.reload(); eq(strip(await q.db()), strip(await p.db())); eq(await q.evaluate(() => { const a = GKSApp.docs(), l = Object.keys(a).filter(k => /^income\//.test(k)); return [l.length, l.filter(k => k.startsWith('income/r-')).length]; }), [12 + 1 + 5, 5]); ok('backup and cloud records keep everything');
  await q.nav('Analytics'); for (const x of ['Overview', 'Years', 'Months', 'Categories', 'Remittances', 'Savings', 'Job', 'Banks']) { await q.tab(x); await q.shot('wide-' + x); }
  for (const w of [320, 360, 768, 1280]) { await q.setViewportSize({ width: w, height: 800 }); await q.nav('History'); await q.act('histAdd'); for (const x of ['Expense', 'Income', 'Family remittance', 'K-Pass reimbursement']) { await q.selectOption('#txType', x); await q.fits(x + ' form at ' + w); } await q.nav('Analytics'); for (const x of ['Overview', 'Years', 'Months', 'Categories', 'Remittances', 'Savings', 'Job', 'Banks']) { await q.tab(x); await q.fits(x + ' at ' + w); } for (const x of ['Dashboard', 'Income', 'Transactions', 'Transport', 'Nepal', 'Savings', 'Accounts', 'Reports']) { await q.nav(x); await q.fits(x + ' at ' + w); } } ok('fits 320 to 1280 pixels');
  const z = await open(null); await z.nav('Analytics'); assert.match(await z.view(), /No records yet/); ok('without records, nothing is invented');
  eq(errs, []); console.log('HISTORY OK', n);
} catch (e) { console.log(errs); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await b.close();
