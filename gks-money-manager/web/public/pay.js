// Part-time pay calculator. No screen, storage or network code, so every rule can be tested directly.
// Times are whole minutes, money is whole won, dates are 'YYYY-MM-DD', weeks run Monday to Sunday.
(root => {
'use strict';
const DAY = 864e5, WEEK40 = 2400, FULL = 480;
// Legal hourly minimum by year (Ministry of Employment and Labor notices).
const MINIMUM = { 2024: 9860, 2025: 10030, 2026: 10320, 2027: 10700 };
const at = d => Date.parse(d + 'T00:00:00Z');
const add = (d, n) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);
const dow = d => new Date(at(d)).getUTCDay();
const monday = d => add(d, -((dow(d) + 6) % 7));
const lastOf = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const on = (ym, day) => ym + '-' + String(Math.min(day, lastOf(ym))).padStart(2, '0');
const shiftMonth = (ym, n) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const mins = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : null;
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
// 22:00 to 06:00, for shifts that may pass midnight
const nightIn = (a, b) => overlap(a, b, 0, 360) + overlap(a, b, 1320, 1800) + overlap(a, b, 2760, 3240);

// A shift is [start, end, breakStart, breakEnd]. An end before the start means the next day.
function planned(s) {
  if (!s) return null;
  const a = mins(s[0]); let b = mins(s[1]), c = mins(s[2]), d = mins(s[3]);
  if (a === null || b === null || a === b) return null;
  if (b < a) b += 1440;
  let rest = 0, night = nightIn(a, b);
  if (c !== null && d !== null && c !== d) {
    if (c < a) { c += 1440; d += 1440; }
    if (d < c) d += 1440;
    rest = overlap(a, b, c, d); night -= nightIn(Math.max(a, c), Math.max(Math.max(a, c), Math.min(b, d)));
  }
  return { total: b - a, rest, paid: b - a - rest, night };
}
function worked(start, end, rest) {
  const s = planned([start, end]); if (!s) return null;
  const r = Math.min(s.total, Math.max(0, Math.round(rest) || 0));
  return { total: s.total, rest: r, paid: s.total - r, night: Math.min(s.night, s.total - r) };
}
// What is wrong with a shift, in words, or ''.
function problem([a, b, c, d]) {
  const A = mins(a), B = mins(b), C = mins(c), D = mins(d);
  if (A === null || B === null) return 'Enter a start and an end time.';
  if (A === B) return 'The start and end times are the same.';
  if ((C === null) !== (D === null)) return 'Enter both break times, or leave both empty.';
  if (C === null || C === D) return '';
  const end = B < A ? B + 1440 : B, from = C < A ? C + 1440 : C, to = from + ((D - C + 1440) % 1440);
  return to > end ? 'The break must be inside the shift.' : to - from >= end - A ? 'The break is as long as the shift.' : '';
}

// Everything about one workplace, ready for looking up by date.
function index(data, id) {
  const mine = k => (data[k] || []).filter(x => x.job === id), by = (k, f) => new Map(mine(k).map(x => [x[f], x])), up = (a, b) => (a.from < b.from ? -1 : 1);
  const s = mine('schedules');
  return { job: data.jobs.find(j => j.id === id), terms: mine('terms').sort(up), standing: s.filter(x => !x.once).sort(up), once: new Map(s.filter(x => x.once).map(x => [x.from, x])),
    shifts: by('shifts', 'date'), adjust: by('adjust', 'key'), pay: by('pay', 'month'), weeks: new Map() };
}
const EMPTY = { wage: 0, hours: 0, days: 0, size: '', ded: 0, ot: '' };
// The terms in force on a date. A new wage starts on its own date, so earlier days keep the earlier wage.
const termOn = (D, date) => D.terms.filter(t => t.from <= date).pop() || D.terms[0] || EMPTY;
const employed = (D, date) => date >= D.job.start && (!D.job.end || date <= D.job.end);
function planOn(D, date) {
  if (!employed(D, date)) return null;
  const once = D.once.get(monday(date)), k = String(dow(date));
  if (once && k in once.days) return once.days[k];
  const s = D.standing.filter(x => x.from <= date).pop();
  return (s && s.days[k]) || null;
}
const datesOf = mon => [0, 1, 2, 3, 4, 5, 6].map(n => add(mon, n));
// Agreed hours that count for the weekly holiday. Under the Labor Standards Act agreed hours stay within 8 a day;
// workplaces with fewer than five employees are outside that daily limit.
function agreed(D, mon) {
  let all = 0, count = 0, capped = 0, long = false;
  datesOf(mon).forEach(d => {
    const p = planned(planOn(D, d)); if (!p) return;
    all += p.paid; count++; long = long || p.paid > FULL;
    capped += termOn(D, d).size === 'small' ? p.paid : Math.min(FULL, p.paid);
  });
  return { all, count, capped, long };
}

function week(D, mon, today) {
  if (D.weeks.has(mon)) return D.weeks.get(mon);
  const sun = add(mon, 6), A = agreed(D, mon), partTime = A.all > 0 && A.all < WEEK40, end = D.job.end;
  let normal = 0;
  const days = datesOf(mon).map(date => {
    const t = termOn(D, date), shift = planOn(D, date), plan = planned(shift), log = D.shifts.get(date) || null;
    const status = log ? log.status : plan ? 'planned' : 'off';
    let x = { total: 0, rest: 0, paid: 0, night: 0 };
    if (status === 'worked') x = worked(log.start, log.end, log.rest) || x;
    if (status === 'planned') x = plan;
    if (status === 'leave' && plan) x = { total: 0, rest: 0, paid: plan.paid, night: 0 };
    const wage = (log && log.wage) || t.wage, works = status === 'worked' || status === 'planned';
    // Beyond 8 hours a day, beyond 40 a week, or (part-time) beyond the hours agreed for that day.
    let over = 0;
    if (works) {
      const limit = partTime ? Math.min(FULL, plan ? plan.paid : 0) : FULL;
      over = Math.max(0, x.paid - limit);
      const room = Math.max(0, WEEK40 - normal); if (x.paid - over > room) over = x.paid - room;
      if (log && log.over !== '' && log.over !== undefined && log.over !== null) over = Math.min(x.paid, Math.round(log.over * 60));
      normal += x.paid - over;
    }
    const pct = t.ot !== '' ? t.ot : t.size === 'five' ? 50 : 0;
    const regular = Math.round(x.paid * wage / 60), overtime = Math.round(over * wage * pct / 6000), nightPay = t.size === 'five' && works ? Math.round(x.night * wage / 120) : 0;
    return { date, shift, plan, log, status, total: x.total, rest: x.rest, paid: x.paid, night: x.night, over, pct, wage, regular, overtime, nightPay, pay: regular + overtime + nightPay, late: status === 'planned' && date < today };
  });
  const s = f => days.reduce((n, d) => n + f(d), 0), logged = d => d.log, adj = D.adjust.get(mon) || {};
  const holiday = weeklyHoliday(D, mon, sun, days, A, adj);
  const w = { from: mon, to: sun, days, scheduledDays: A.count, scheduled: A.all, workDays: s(d => (d.status === 'worked' ? 1 : 0)), actual: s(d => (logged(d) ? d.total : 0)), actualPaid: s(d => (d.status === 'worked' ? d.paid : 0)),
    rest: s(d => d.rest), paid: s(d => d.paid), over: s(d => d.over), regular: s(d => d.regular), overtime: s(d => d.overtime), night: s(d => d.nightPay), holiday, allowance: adj.allowance || 0, note: adj.note || '',
    // The weekly items count once, in the pay period that holds the end of the week (or the last day of the job).
    owed: end && end < sun && end >= mon ? end : sun };
  w.gross = w.regular + w.overtime + w.night + holiday.amount + w.allowance;
  D.weeks.set(mon, w);
  return w;
}

const hours = m => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h + ' h' + (r ? ' ' + r + ' min' : ''); };
// 주휴수당: agreed weekly hours / 40 x 8 x wage, never for more than 8 hours.
function weeklyHoliday(D, mon, sun, days, A, adj) {
  const t = termOn(D, sun), own = days.filter(d => d.plan), is = k => own.filter(d => d.status === k), no = [], check = [];
  const contract = t.hours ? Math.round(t.hours * 60) : 0;
  let basis = A.capped;
  if (contract && contract < basis) basis = contract;
  // The 15-hour test uses the average of up to four weeks of agreed hours.
  const past = [mon]; for (let k = 1; k < 4; k++) { const m = add(mon, -7 * k); if (m >= D.job.start) past.push(m); else break; }
  const planFrom = D.standing.length ? D.standing[0].from : mon, spans = past.filter(m => m === mon || m >= planFrom);
  const average = spans.reduce((n, m) => n + agreed(D, m).capped, 0) / spans.length;
  if (!own.length) no.push('No agreed shifts this week.');
  else {
    if (average < 900 && basis < 900) no.push('Agreed hours are ' + hours(average) + ' a week, under the 15-hour minimum.');
    else if (average < 900 || basis < 900) check.push('Agreed hours are ' + hours(basis) + ' this week and ' + hours(average) + ' on average. The 15-hour rule uses the 4-week average.');
    if (is('absent').length) no.push('Absent on an agreed working day (' + is('absent').map(d => d.date.slice(5)).join(', ') + ').');
    if (!is('absent').length && own.every(d => ['leave', 'closed', 'unpaid'].includes(d.status))) no.push('No agreed day was worked this week.');
  }
  if (is('unpaid').length) check.push('Unpaid leave was taken. Ask your employer whether that day counts as attendance.');
  if (mon < D.job.start && sun >= D.job.start) check.push('The job started during this week.');
  if (D.job.end && D.job.end >= mon && D.job.end < sun) check.push('The job ends during this week.');
  if (contract && contract !== A.all) check.push('Your schedule has ' + hours(A.all) + ' but your contract says ' + hours(contract) + '. The lower one is used.');
  if (t.days && t.days !== own.length) check.push('Your schedule has ' + own.length + ' working day' + (own.length === 1 ? '' : 's') + ' but your contract says ' + t.days + '.');
  if (A.long && !t.size) check.push('Some days are longer than 8 hours. They count as 8 here until you set the workplace size.');
  const open = is('planned').length;
  if (open) check.push(open + ' shift' + (open > 1 ? 's are' : ' is') + ' not recorded yet. Attendance on every agreed day is needed.');
  let status = no.length ? 'no' : check.length ? 'check' : 'yes', reasons = no.length ? no : check;
  if (status === 'yes') reasons = ['At least 15 agreed hours, and every agreed day was attended.'];
  if (adj.confirm === 'yes') { status = 'yes'; reasons = ['You marked this as confirmed by your employer.']; }
  if (adj.confirm === 'no') { status = 'no'; reasons = ['You marked this as not paid by your employer.']; }
  basis = Math.min(WEEK40, basis);
  return { status, reasons, basis, minutes: basis / 5, wage: t.wage, amount: status === 'no' ? 0 : Math.round(basis * t.wage / 300), capped: A.long && t.size !== 'small', confirm: adj.confirm || '' };
}

// "March" is 1 to 31 March, or for a period that starts on another day, the period that ends in March.
function period(job, ym) {
  const n = job.periodStart || 1;
  return n === 1 ? { from: ym + '-01', to: on(ym, 31) } : { from: on(shiftMonth(ym, -1), n), to: on(ym, n - 1) };
}
const dueOn = (job, ym) => on(job.payNext ? shiftMonth(ym, 1) : ym, job.payDay || 10);

function month(D, ym, today) {
  const p = period(D.job, ym), inside = d => d >= p.from && d <= p.to, weeks = [], days = [];
  for (let m = monday(p.from); m <= p.to; m = add(m, 7)) { const w = week(D, m, today); weeks.push(w); days.push(...w.days.filter(d => inside(d.date))); }
  const mine = weeks.filter(w => inside(w.owed)), s = (a, f) => a.reduce((n, x) => n + f(x), 0), adj = D.adjust.get(ym) || {}, t = termOn(D, p.to);
  const r = { ym, from: p.from, to: p.to, due: dueOn(D.job, ym), weeks, days, owedWeeks: mine, workDays: days.filter(d => d.status === 'worked').length, plannedDays: days.filter(d => d.plan).length, unrecorded: days.filter(d => d.late).length,
    scheduled: s(days, d => (d.plan ? d.plan.paid : 0)), actual: s(days, d => (d.log ? d.total : 0)), actualPaid: s(days, d => (d.status === 'worked' ? d.paid : 0)), rest: s(days, d => d.rest), paid: s(days, d => d.paid), over: s(days, d => d.over),
    regular: s(days, d => d.regular), overtime: s(days, d => d.overtime), night: s(days, d => d.nightPay), holiday: s(mine, w => w.holiday.amount), holidayOpen: s(mine, w => (w.holiday.status === 'check' ? w.holiday.amount : 0)),
    weekAllowance: s(mine, w => w.allowance), monthAllowance: adj.allowance || 0, note: adj.note || '', rate: t.ded || 0, otherDeduction: adj.deduction || 0 };
  r.allowance = r.weekAllowance + r.monthAllowance;
  r.gross = r.regular + r.overtime + r.night + r.holiday + r.allowance;
  r.deduction = Math.min(r.gross, Math.floor(r.gross * r.rate / 100 + 1e-6) + r.otherDeduction);
  r.net = r.gross - r.deduction;
  // Only what is written in the work log, without any planned shifts.
  r.recorded = s(days.filter(d => d.log), d => d.pay) + r.holiday - r.holidayOpen + r.allowance;
  return r;
}
// The calculation kept with a confirmed salary, so later changes can never alter it.
const snapshot = r => ({ from: r.from, to: r.to, regular: r.regular, overtime: r.overtime, night: r.night, holiday: r.holiday, allowance: r.allowance, gross: r.gross, deduction: r.deduction, net: r.net, paid: r.paid, over: r.over, workDays: r.workDays,
  weeks: r.owedWeeks.map(w => ({ from: w.from, paid: w.paid, holiday: w.holiday.amount, wage: w.holiday.wage })) });
const minimumOn = date => MINIMUM[date.slice(0, 4)] || 0;
root.GKSPay = { add, dow, monday, mins, planned, worked, problem, index, termOn, planOn, datesOf, week, month, period, dueOn, snapshot, minimumOn, hours, shiftMonth, lastOf };
})(typeof window === 'undefined' ? globalThis : window);
