// The job and salary screens, used the way a person would, in a real browser.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const eq = assert.deepEqual, shots = process.env.SHOTS, b = await chromium.launch(), errs = [];
let n = 0; const ok = t => { n++; console.log('ok', t); };
async function open(raw, now = '2027-03-20T03:00:00Z', size = { width: 360, height: 780 }) {
  const c = await b.newContext({ viewport: size, timezoneId: 'Asia/Seoul' }), p = await c.newPage(); p.setDefaultTimeout(5000); p.said = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { p.said.push(d.message()); p.no ? d.dismiss() : d.accept(); });
  await p.clock.setFixedTime(new Date(now));
  await p.addInitScript(v => { window.saved = []; window.AndroidApp = { saveFile: (...a) => saved.push(a) }; if (v && !localStorage['gks-money-2027']) localStorage['gks-money-2027'] = v; }, raw);
  await p.goto(new URL('../public/index.html', import.meta.url).href);
  p.nav = x => p.click(`#nav [data-page="${x}"]`); p.tab = x => p.click(`.tabs [data-v="${x}"]`); p.act = (a, v) => p.click(`#view [data-act="${a}"]${v ? `[data-v="${v}"]` : ''}`);
  p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027'])); p.last = () => p.said.pop() || '';
  p.row = async (t, i = 0) => (await p.locator('.row', { hasText: t }).nth(i).locator('b.right').innerText()).split('\n')[0];
  p.day = async (d, o = {}) => { await p.act('pickDay', d); if (o.status) await p.selectOption('#lStatus', o.status); for (const [k, v] of Object.entries(o)) if (k !== 'status') await p.fill('#' + k, String(v)); await p.act('saveLog'); };
  p.shot = async x => { if (shots) await p.screenshot({ path: `${shots}/${x}.png`, fullPage: true }); };
  return p;
}
try {
  const p = await open(null); await p.nav('Transactions'); await p.fill('.smartWon[data-id=housing]', '500000'); await p.click('[data-act=saveSmart]'); // a budget set before the upgrade
  const before = await p.db();
  await p.nav('Job'); await p.shot('job-start'); await p.act('saveJob'); assert.match(p.last(), /workplace name/);
  for (const [k, v] of Object.entries({ jName: 'Cafe Sejong', jPos: 'Barista', jStart: '2027-03-01', tWage: 10500, tHours: 24, tDays: 3 })) await p.fill('#' + k, String(v));
  await p.selectOption('#tSize', 'small'); await p.act('saveJob');
  assert.match(p.said[0], /under the 2027 minimum wage of ₩10,700/); assert.match(p.last(), /Count only confirmed salaries/); p.said = [];
  let d = await p.db(); eq(d.plans.map(x => x.job), [1e6, 1e6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); eq(d.plans[0], before.plans[0]); eq(d.plans[2].gks, 1200000);
  ok('workplace added; earlier months keep their typed income');

  for (const k of [1, 2, 3]) { await p.check('#sOn' + k); for (const [i, v] of [['A', '09:00'], ['B', '18:00'], ['C', '12:00'], ['D', '13:00']]) await p.fill('#s' + i + k, v); }
  eq(await p.row('Agreed hours a week'), '24 h'); await p.shot('job-schedule'); await p.fill('#sD3', '19:00'); await p.act('saveSchedule'); assert.match(p.last(), /Wed: The break must be inside/); await p.fill('#sD3', '13:00'); await p.act('saveSchedule');
  ok('weekly schedule');

  await p.tab('Calendar'); await p.day('2027-03-01'); eq((await p.db()).shifts, [{ id: `${(await p.db()).jobs[0].id}-2027-03-01`, job: (await p.db()).jobs[0].id, date: '2027-03-01', status: 'worked', start: '09:00', end: '18:00', rest: 60, wage: 0, over: '', note: '' }]);
  assert.match(await p.innerText('#lInfo'), /₩84,000\s*8 h × ₩10,500/); ok('TEST 1 and 4: working day added, 8 h × ₩10,500 = ₩84,000');
  await p.fill('#lRest', '90'); assert.match(await p.innerText('#lInfo'), /₩78,750\s*7 h 30 min/); await p.act('saveLog'); eq((await p.db()).shifts.length, 1); await p.fill('#lRest', '60'); await p.act('saveLog'); ok('TEST 3: unpaid break lowers pay; editing does not duplicate the day');
  await p.act('pickDay', '2027-03-02'); await p.act('asPlanned'); await p.act('pickDay', '2027-03-03'); await p.act('asPlanned'); assert.match(await p.innerText('#toast'), /₩84,000 for the day, 주휴수당: eligible/);
  await p.shot('job-calendar'); await p.tab('Weeks'); const wk = p.locator('[data-week="2027-03-01"]'); await wk.locator('summary').click();
  let t = await wk.innerText(); assert.match(t, /주휴수당 ✓ Eligible\s*24 h ÷ 5 = 4.8 h × ₩10,500\s*₩50,400/); assert.match(t, /Regular wages\s*₩252,000/); assert.match(t, /Expected gross wages\s*₩302,400/); await p.shot('job-week');
  ok('TEST 5 and 6: week is ₩252,000 + 주휴수당 ₩50,400 = ₩302,400');
  await p.fill('#wAllow2027-03-01', '10000'); await wk.locator('[data-act=saveWeekAdjust]').click(); assert.match(await wk.innerText(), /₩312,400/); await p.fill('#wAllow2027-03-01', '0'); await wk.locator('[data-act=saveWeekAdjust]').click();

  await p.tab('Calendar'); await p.day('2027-03-08'); await p.day('2027-03-09', { status: 'absent' }); await p.act('pickDay', '2027-03-10'); await p.act('asPlanned'); assert.match(await p.innerText('#toast'), /not eligible/); ok('absence removes that week’s 주휴수당');
  await p.tab('Pay');
  // March 2027: 15 agreed days (Mon-Wed: 1-3, 8-10, 15-17, 22-24, 29-31), one absence; Sundays 7, 14, 21, 28 fall in March, the 14th without the allowance
  eq(await p.row('Regular wages'), '₩1,176,000'); eq(await p.row('주휴수당'), '₩151,200'); eq(await p.innerText('#expected'), '₩1,327,200'); await p.shot('job-pay');
  assert.match(await p.innerText('#view'), /3 past shifts are not recorded/); ok('TEST 7: month uses real dates: 14 paid days, 3 allowances, not weeks × 4');

  eq(await p.innerText('#heroIncome'), '₩1,200,000'); await p.nav('Dashboard'); await p.selectOption('#dashMonth', '3'); assert.match(await p.innerText('#view'), /Expected salary for March not counted yet\s*₩1,327,200/); await p.selectOption('#dashMonth', '2'); ok('forecast is shown, but not counted as income');

  await p.nav('Job'); await p.tab('Contract'); await p.fill('#tWage', '11000'); eq(await p.inputValue('#tFrom'), '2027-03-20'); await p.fill('#tFrom', '2027-03-22'); await p.act('saveTerms');
  await p.tab('Weeks'); assert.match(await p.locator('[data-week="2027-03-01"]').innerText(), /₩302,400/); assert.match(await p.locator('[data-week="2027-03-22"]').innerText(), /₩316,800/); eq((await p.db()).terms.length, 2); ok('TEST 2: new wage from 22 March; earlier weeks unchanged');
  await p.tab('Schedule'); await p.fill('#planWeek', '2027-03-24'); await p.dispatchEvent('#planWeek', 'change'); eq(await p.inputValue('#planWeek'), '2027-03-22'); await p.uncheck('#sOn3'); await p.selectOption('#sScope', 'once'); await p.act('saveSchedule');
  await p.tab('Weeks'); t = await p.locator('[data-week="2027-03-22"]').innerText(); assert.match(t, /₩211,200/); assert.match(await p.locator('[data-week="2027-03-29"]').innerText(), /₩316,800/);
  await p.tab('Calendar'); await p.act('pickDay', '2027-03-25'); await p.click('.more:last-of-type summary >> nth=-1'); await p.fill('#oStart', '10:00'); await p.fill('#oEnd', '14:00'); await p.act('planDay'); eq(await p.row('Planned'), '10:00–14:00 · 4 h paid'); ok('TEST 8: one week or one day changes without the usual schedule');

  await p.nav('Income'); await p.nav('Job'); await p.tab('Pay'); const exp = Number((await p.innerText('#expected')).replace(/\D/g, ''));
  await p.fill('#payAmount', '900000'); await p.fill('#payDate', '2027-04-10'); p.no = true; await p.act('confirmPay'); eq((await p.db()).pay.length, 0); p.no = false; await p.act('confirmPay');
  assert.match(await p.innerText('#view'), new RegExp('Short by ₩' + (exp - 900000).toLocaleString('en-US'))); d = await p.db(); eq([d.pay.length, d.pay[0].amount, d.pay[0].bank, d.pay[0].calc.net], [1, 900000, 'Shinhan Bank', exp]); eq(d.plans[3].job, 0); await p.shot('job-paid'); ok('TEST 9 and 10: salary confirmed, difference shown');
  await p.act('confirmPay'); eq((await p.db()).pay.length, 1);
  await p.nav('Dashboard'); await p.selectOption('#dashMonth', '3'); eq([await p.innerText('#heroIncome'), await p.innerText('#heroJob')], ['₩2,100,000', '₩900,000']); t = await p.innerText('#view'); assert.match(t, /Save ₩420,000/); assert.match(t, /Send ₩294,000 to Nepal/); assert.match(t, /Confirmed income\s*₩2,100,000/); await p.shot('job-dashboard');
  await p.nav('Accounts'); assert.match(await p.innerText('#view'), /Salary received in April\s*₩900,000/); eq(await p.innerText('#heroIncome'), '₩2,100,000');
  await p.nav('Transactions'); eq(await p.inputValue('#job'), '900000'); eq(await p.getAttribute('#job', 'readonly'), ''); await p.fill('.smartWon[data-id=food]', '300000'); await p.click('[data-act=saveSmart]'); d = await p.db(); eq([d.plans[3].job, d.plans[3].amt['Food & groceries']], [0, 300000]); await p.nav('Income'); await p.fill('#gks', '1300000'); await p.selectOption('#applyTo', 'all'); await p.click('[data-act=saveIncome]'); d = await p.db(); eq(d.plans.slice(2, 6).map(x => [x.gks, x.job]), [[1200000, 0], [1300000, 0], [1300000, 0], [1300000, 0]]); eq(await p.innerText('#heroIncome'), '₩2,200,000');
  ok('TEST 11: dashboard, Shinhan, savings and Nepal follow the confirmed salary once');

  await p.nav('Job'); await p.selectOption('#payMonth', '2027-03'); await p.tab('Contract'); await p.fill('#tWage', '15000'); await p.fill('#tFrom', '2027-03-01'); await p.act('saveTerms'); await p.tab('Pay'); eq(Number((await p.innerText('#expected')).replace(/\D/g, '')), exp); assert.match(await p.innerText('#view'), /Your records now give/); ok('TEST 14: a confirmed month keeps its calculation, even if an old wage is corrected');
  await p.tab('Analytics'); t = await p.innerText('#view'); assert.match(t, /Mar\s+5\s/); assert.match(t, /₩900,000/); await p.shot('job-analytics'); await p.act('workCsv'); await p.nav('Reports'); await p.click('[data-act=csv]'); await p.click('[data-act=backup]');
  const saved = await p.evaluate(() => saved); assert.match(saved[0][1], /"2027-03-09","Cafe Sejong","Absent"/); assert.match(saved[1][1], /"2027-04-10","April","Salary received","","Salary for March","","900000"/);
  const q = await open(saved[2][1], undefined, { width: 1360, height: 850 }); eq(await q.db(), await p.db()); await q.nav('Job'); await q.shot('job-wide'); await q.tab('Calendar'); await q.shot('job-wide-calendar'); await q.tab('Analytics'); await q.shot('job-wide-analytics'); ok('reports, CSV and backup include the job');

  await p.nav('Job'); await p.tab('Pay'); await p.act('delete', 'pay'); eq((await p.db()).pay, []); await p.nav('Dashboard'); await p.selectOption('#dashMonth', '3'); eq(await p.innerText('#heroIncome'), '₩1,300,000');
  await p.nav('Job'); await p.tab('Contract'); await p.act('newJob'); await p.fill('#jName', 'Second'); await p.fill('#jStart', '2027-03-01'); await p.fill('#tWage', '11000'); await p.act('saveJob'); eq((await p.db()).jobs.length, 2); assert.ok(await p.isVisible('#jobPick')); await p.tab('Contract'); await p.act('deleteJob'); d = await p.db(); eq([d.jobs.length, d.terms.length], [1, 2]); ok('removing a payment or workplace');
  // Every page at every width without sideways scrolling, also in months without data
  for (const w of [320, 360, 768, 1280]) { await q.setViewportSize({ width: w, height: 800 }); await q.nav('Job'); for (const x of ['Pay', 'Calendar', 'Weeks', 'Schedule', 'Contract', 'Analytics']) { await q.tab(x); const o = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${x} at ${w} is ${o}px too wide`); } } ok('fits 320 to 1280 pixels');
  // December 2026, paid in January
  const r = await open(null, '2026-12-31T03:00:00Z'); await r.nav('Job'); p.no = false; await r.fill('#jName', 'X'); await r.fill('#jStart', '2026-10-01'); await r.fill('#tWage', '10700'); r.no = true; await r.act('saveJob'); eq((await r.db()).plans[0].job, 1e6); r.no = false; await r.selectOption('#payMonth', '2026-12'); await r.tab('Pay'); await r.fill('#payAmount', '700000'); await r.fill('#payDate', '2027-01-08'); await r.act('confirmPay'); eq(await r.innerText('#heroIncome'), '₩1,900,000'); eq((await r.db()).plans[0].job, 1e6); ok('December 2026 pay received in January; the typed amount is replaced, not added');
  eq(errs, []); console.log('JOB OK', n);
} catch (e) { console.log(errs); console.log(e.stack.slice(0, 1500)); process.exitCode = 1; }
await b.close();
