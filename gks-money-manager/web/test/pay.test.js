import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/pay.js';
const P = globalThis.GKSPay, eq = assert.deepEqual;
const S = (a, b, c = '', d = '') => [a, b, c, d];
const days = o => ({ 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, ...o });
const shift8 = S('09:00', '18:00', '12:00', '13:00'), long = S('10:00', '22:00', '14:00', '15:00');
const base = (over = {}) => ({ jobs: [{ id: 'j', name: 'Cafe', start: '2026-12-01', end: '', payDay: 10, payNext: true, periodStart: 1 }],
  terms: [{ job: 'j', from: '2026-12-01', wage: 10500, hours: 0, days: 0, size: 'small', ded: 0, ot: '' }],
  schedules: [{ job: 'j', from: '2026-11-30', once: false, days: days({ 1: shift8, 2: shift8, 3: shift8 }) }], shifts: [], adjust: [], pay: [], ...over });
const log = (date, o = {}) => ({ job: 'j', date, status: 'worked', start: '09:00', end: '18:00', rest: 60, wage: 0, over: '', ...o });
const D = d => P.index(d, 'j'), T = '2027-03-31';
const term = (o, from = '2026-12-01') => ({ ...base().terms[0], from, ...o });

test('paid time is the shift without its break, also past midnight', () => {
  eq(P.planned(long), { total: 720, rest: 60, paid: 660, night: 0 });
  eq(P.planned(S('18:00', '02:00', '23:00', '23:30')), { total: 480, rest: 30, paid: 450, night: 210 });
  eq(P.planned(S('22:00', '07:00', '01:00', '02:00')), { total: 540, rest: 60, paid: 480, night: 420 });
  eq(P.worked('10:00', '22:30', 90).paid, 660);
  eq(P.problem(S('10:00', '22:00', '21:30', '22:30')), 'The break must be inside the shift.');
  eq(P.problem(S('18:00', '02:00', '00:30', '01:00')), '');
  assert.ok(P.problem(S('10:00', '')) && P.problem(S('10:00', '10:00')) && P.problem(S('10:00', '12:00', '11:00', '')));
});
test('the example: 24 agreed hours at 10,500 gives 50,400', () => {
  const d = base({ shifts: ['01', '02', '03'].map(x => log('2027-03-' + x)) }), w = P.week(D(d), '2027-03-01', T);
  eq([w.scheduled, w.holiday.basis, w.holiday.minutes / 60, w.holiday.amount, w.holiday.status], [1440, 1440, 4.8, 50400, 'yes']);
  eq([w.regular, w.gross, w.rest], [252000, 302400, 180]);
});
test('weekend shifts of 11 paid hours', () => {
  const sched = [{ job: 'j', from: '2026-11-30', once: false, days: days({ 6: long, 0: long }) }], shifts = ['06', '07'].map(x => log('2027-03-' + x, { start: '10:00', end: '22:00' }));
  const run = size => P.week(D(base({ schedules: sched, shifts, terms: [term({ size })] })), '2027-03-01', T);
  const small = run('small'), five = run('five'), unknown = run('');
  eq([small.paid, small.regular, small.overtime, small.holiday.amount, small.holiday.status], [1320, 231000, 0, 46200, 'yes']); // 22 h / 5 x wage
  eq([five.regular, five.over, five.overtime, five.holiday.amount, five.holiday.status], [231000, 360, 31500, 33600, 'yes']); // agreed hours stop at 8 a day; 6 h get +50%
  eq([unknown.overtime, unknown.holiday.amount, unknown.holiday.status], [0, 33600, 'check']);
});
test('eligibility: absent, late, under 15 hours, leave, closed, unrecorded', () => {
  const run = (shifts, more = {}) => P.week(D(base({ shifts, ...more })), '2027-03-01', T).holiday;
  const two = [log('2027-03-01'), log('2027-03-02')];
  eq(run([...two, log('2027-03-03', { status: 'absent' })]).status, 'no'); eq(run([...two, log('2027-03-03', { status: 'absent' })]).amount, 0);
  eq(run([...two, log('2027-03-03', { start: '11:00' })]).amount, 50400); // late still counts as attended, and agreed hours decide
  eq(run([...two, log('2027-03-03', { status: 'leave' })]).status, 'yes'); eq(run([...two, log('2027-03-03', { status: 'closed' })]).status, 'yes');
  eq(run([...two, log('2027-03-03', { status: 'unpaid' })]).status, 'check'); eq(run(two).status, 'check');
  eq(run(['1', '2', '3'].map(x => log('2027-03-0' + x, { status: 'leave' }))).status, 'no');
  const small = { schedules: [{ job: 'j', from: '2026-11-30', once: false, days: days({ 1: S('09:00', '16:29') , 2: S('09:00', '16:30') }) }] };
  eq(run(two, small).status, 'no'); // 14 h 59 min
  small.schedules[0].days[1] = S('09:00', '16:30'); eq(run(two, small).status, 'yes'); // exactly 15 h
  eq(run([...two, log('2027-03-03')], { terms: [term({ hours: 20 })] }).amount, 42000); eq(run([...two, log('2027-03-03')], { terms: [term({ hours: 20 })] }).status, 'check');
  eq(run([...two, log('2027-03-03')], { terms: [term({ hours: 24, days: 3 })] }).status, 'yes');
  eq(run(two, { adjust: [{ job: 'j', key: '2027-03-01', confirm: 'yes' }] }).status, 'yes'); eq(run([...two, log('2027-03-03')], { adjust: [{ job: 'j', key: '2027-03-01', confirm: 'no' }] }).amount, 0);
});
test('extra hours never raise the weekly holiday pay, and full time stops at 8 hours', () => {
  const extra = base({ terms: [term({ size: 'five' })], shifts: [log('2027-03-01', { end: '21:00' }), log('2027-03-02'), log('2027-03-03'), log('2027-03-05')] }), w = P.week(D(extra), '2027-03-01', T);
  eq([w.holiday.amount, w.over, w.regular, w.overtime], [50400, 660, 367500, 57750]); // 3 h + an unplanned 8 h day
  const full = base({ terms: [term({ size: 'five' })], schedules: [{ job: 'j', from: '2026-11-30', once: false, days: days({ 1: shift8, 2: shift8, 3: shift8, 4: shift8, 5: shift8, 6: shift8 }) }] }), f = P.week(D(full), '2027-03-01', '2027-01-01');
  eq([f.holiday.minutes, f.holiday.amount, f.over], [480, 84000, 480]); // the sixth day is beyond 40 hours, once
});
test('overtime can be corrected by hand, and night work adds 50% only from five employees', () => {
  const s = size => P.week(D(base({ terms: [term({ size, wage: 12000 })], schedules: [], shifts: [log('2027-03-01', { start: '18:00', end: '02:00', rest: 0, over: 1.5 })] })), '2027-03-01', T);
  eq([s('five').over, s('five').overtime, s('five').night, s('five').regular], [90, 9000, 24000, 96000]); eq([s('small').overtime, s('small').night], [0, 0]);
  eq(P.week(D(base({ terms: [term({ size: 'small', ot: 50 })], shifts: [log('2027-03-01', { end: '20:00' })] })), '2027-03-01', T).days[0].overtime, 10500);
});
test('a new wage never changes earlier days, weeks or months', () => {
  const d = base(), before = P.month(D(d), '2027-03', T), raised = { ...d, terms: [...d.terms, term({ wage: 12000 }, '2027-04-01')] };
  const after = P.month(D(raised), '2027-03', T); after.weeks.pop(); before.weeks.pop();
  eq(after, before); // the shared last week is compared below
  const w = P.week(D(raised), '2027-03-29', T); eq(w.days.map(x => x.wage).slice(1, 5), [10500, 10500, 12000, 12000]);
  eq(P.month(D(raised), '2027-05', T).regular > P.month(D(d), '2027-05', T).regular, true);
});
test('one changed day or week leaves the standing schedule alone', () => {
  const d = base(); d.schedules.push({ job: 'j', from: '2027-03-08', once: true, days: { 2: null, 4: long } });
  eq(['2027-03-08', '2027-03-15'].map(m => P.week(D(d), m, T).scheduled), [480 * 2 + 660, 1440]);
  d.schedules.push({ job: 'j', from: '2027-03-22', once: false, days: days({ 5: long, 6: long }) });
  eq(['2027-03-15', '2027-03-22', '2027-04-05'].map(m => P.week(D(d), m, T).scheduled), [1440, 1320, 1320]);
});
test('months use real dates and count every shared week once', () => {
  for (const start of [1, 16]) {
    const d = base({ adjust: [{ job: 'j', key: '2027-03-29', allowance: 7000 }] }); d.jobs[0].periodStart = start; const I = D(d);
    const months = Array.from({ length: 12 }, (_, i) => P.month(I, '2027-' + String(i + 1).padStart(2, '0'), T)), sum = f => months.reduce((n, m) => n + f(m), 0);
    let day = 0, hol = 0, n = 0; const from = months[0].from, to = months[11].to;
    for (let m = P.monday(from); m <= to; m = P.add(m, 7)) { const w = P.week(I, m, T); w.days.forEach(x => { if (x.date >= from && x.date <= to) day += x.pay; }); if (w.to >= from && w.to <= to) { hol += w.holiday.amount; n++; } }
    eq(sum(m => m.regular), day); eq(sum(m => m.holiday), hol); eq(sum(m => m.owedWeeks.length), n); eq(sum(m => m.allowance), 7000);
    months.forEach((m, i) => { if (i) eq(P.add(months[i - 1].to, 1), m.from); });
    if (start === 1) { eq([months[2].from, months[2].to, months[1].to], ['2027-03-01', '2027-03-31', '2027-02-28']); eq(months[3].weekAllowance, 7000); assert.notEqual(months[2].gross, 4 * 302400); }
  }
});
test('deductions, due dates, start and end of the job', () => {
  const d = base({ terms: [term({ ded: 3.3 })], adjust: [{ job: 'j', key: '2027-03', allowance: 10000, deduction: 5000 }] }), m = P.month(D(d), '2027-03', T);
  eq(m.net, m.gross - Math.floor(m.gross * 0.033) - 5000); eq(m.due, '2027-04-10'); eq(P.dueOn({ payDay: 31, payNext: false }, '2027-02'), '2027-02-28'); eq(P.dueOn({ payDay: 10, payNext: true }, '2027-12'), '2028-01-10');
  d.jobs[0].end = '2027-03-30'; const I = D(d); eq(P.month(I, '2027-04', T).gross, 0); // the last week belongs to the last period
  const last = P.week(I, '2027-03-29', T); eq([last.owed, last.holiday.status, last.scheduled], ['2027-03-30', 'check', 960]);
  eq(P.minimumOn('2027-03-01'), 10700); eq(P.month(P.index(base({ terms: [], schedules: [] }), 'j'), '2027-03', T).gross, 0);
});
