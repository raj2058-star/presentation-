// Financial statistics. No screen, storage or network code, so every rule can be tested directly.
// Only stored records are counted. Nothing is estimated, and a month without records stays empty.
(root => {
'use strict';
const TYPES = ['Income', 'Expense', 'Savings', 'Savings withdrawal', 'Remittance', 'Reimbursement', 'Own transfer'];
const SCHOLARSHIP = 'GKS scholarship', SALARY = 'Part-time salary', TRANSPORT = 'Transportation', NONE = 'Not recorded';
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const at = d => Date.parse(d + 'T00:00:00Z');
const add = (d, n) => new Date(at(d) + n * 864e5).toISOString().slice(0, 10);
const daysIn = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const nextMonth = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1)).toISOString().slice(0, 7);
const monday = d => add(d, -((new Date(at(d)).getUTCDay() + 6) % 7));
const person = s => String(s || '').trim().replace(/\s+/g, ' ');
const same = (a, b) => person(a).toLowerCase() === person(b).toLowerCase();

// One list with every record in the same shape. "won" is always the amount in KRW without the transfer fee.
function rows(data) {
  const goal = id => (data.goals.find(g => g.id === id) || { name: 'General savings' }).name, job = id => (data.jobs.find(j => j.id === id) || { name: 'Workplace' }).name, out = [];
  const put = (k, e, x) => out.push({ k, id: e.id, e, date: e.date, fee: 0, bank: '', to: '', method: '', sub: '', note: e.note || '', text: e.desc || '', cur: e.cur || 'KRW', orig: e.cur ? e.orig : x.won, ...x });
  data.inc.forEach(e => put('inc', e, { type: 'Income', cat: e.kind, won: e.amount, bank: e.bank || '' }));
  data.pay.forEach(e => put('pay', e, { type: 'Income', cat: SALARY, sub: job(e.job), won: e.amount, bank: e.bank || '' }));
  data.tx.forEach(e => put('tx', e, { type: 'Expense', cat: e.category, sub: e.item, won: e.amount, bank: e.bank || '', method: e.method || '' }));
  data.savings.forEach(e => put('savings', e, { type: e.type === 'out' ? 'Savings withdrawal' : 'Savings', cat: goal(e.goal), won: e.amount, bank: e.bank || '' }));
  data.remit.forEach(e => put('remit', e, { type: 'Remittance', cat: !e.rcur || e.rcur === 'NPR' ? 'Nepal' : 'Other people', won: e.krw, fee: e.fee || 0, bank: e.bank || '', method: e.service || '', to: person(e.person), rcur: e.rcur || 'NPR', got: e.rcur ? e.got || 0 : e.npr || 0, rate: e.rate || 0 }));
  data.kpass.forEach(e => put('kpass', e, { type: 'Reimbursement', cat: 'K-Pass', won: e.amount }));
  data.transfers.forEach(e => put('transfers', e, { type: 'Own transfer', cat: e.from + ' → ' + e.to, won: e.amount, bank: e.from, bank2: e.to }));
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
}
// An empty filter value means "everything".
function filter(list, f) {
  return list.filter(r => (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) && (!f.type || r.type === f.type) && (!f.types || f.types.includes(r.type)) && (!f.cat || r.cat === f.cat) && (!f.cats || f.cats.includes(r.cat)) &&
    (!f.sub || r.sub === f.sub) && (!f.bank || (f.bank === NONE ? !r.bank : r.bank === f.bank || r.bank2 === f.bank)) && (!f.person || same(r.to, f.person)) && (!f.cur || r.cur === f.cur || r.rcur === f.cur));
}
const cost = r => r.won + r.fee;
function totals(list) {
  const t = { n: list.length, income: 0, scholarship: 0, salary: 0, otherIncome: 0, expenses: 0, transport: 0, reimb: 0, saveIn: 0, saveOut: 0, sent: 0, fees: 0, transfers: 0 };
  for (const r of list) {
    if (r.type === 'Income') { t.income += r.won; t[r.cat === SCHOLARSHIP ? 'scholarship' : r.cat === SALARY ? 'salary' : 'otherIncome'] += r.won; }
    else if (r.type === 'Expense') { t.expenses += r.won; if (r.cat === TRANSPORT) t.transport += r.won; }
    else if (r.type === 'Savings') t.saveIn += r.won;
    else if (r.type === 'Savings withdrawal') t.saveOut += r.won;
    else if (r.type === 'Remittance') { t.sent += r.won; t.fees += r.fee; }
    else if (r.type === 'Reimbursement') t.reimb += r.won;
    else t.transfers += r.won;
  }
  t.saved = t.saveIn - t.saveOut; t.remit = t.sent + t.fees;
  // Savings and own transfers stay the user's money, so they are not part of the movement.
  t.net = t.income + t.reimb - t.expenses - t.remit;
  t.rate = t.income ? t.saved / t.income * 100 : null;
  return t;
}
function group(list, key) { const m = new Map(); for (const r of list) { const k = typeof key === 'function' ? key(r) : r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }
const ymOf = r => r.date.slice(0, 7), yearOf = r => r.date.slice(0, 4);
function monthsBetween(a, b) { const out = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7) && out.length < 1300; m = nextMonth(m)) out.push(m); return out; }
// Which months of the period have records, and which are empty. Months that have not begun are not "missing".
function coverage(list, from, to, today) {
  if (!list.length && (!from || !to)) return { all: [], have: [], missing: [] };
  const a = from || list[0].date, last = to || list[list.length - 1].date, b = last > today ? (list.length && list[list.length - 1].date > today ? list[list.length - 1].date : today) : last;
  const all = a <= b ? monthsBetween(a, b < last ? b : last) : [], has = new Set(list.map(ymOf)), now = today.slice(0, 7);
  return { all, have: all.filter(m => has.has(m)), missing: all.filter(m => !has.has(m) && m <= now) };
}
// Averages use only months that have expense records, so forgotten months do not make spending look lower.
function insights(list, from, to, today) {
  const ex = list.filter(r => r.type === 'Expense'), out = { months: 0, days: 0 };
  const act = new Set(list.map(ymOf)); out.savingMonths = act.size; out.avgSaved = act.size ? totals(list).saved / act.size : null;
  if (!ex.length) return out;
  const pick = (m, sign) => [...m].map(([k, l]) => ({ key: k, won: sum(l, r => r.won) })).sort((a, b) => sign * (b.won - a.won) || (a.key < b.key ? -1 : 1))[0];
  const byM = group(ex, ymOf), byD = group(ex, 'date'), total = sum(ex, r => r.won), lastUsed = ex[ex.length - 1].date;
  for (const ym of byM.keys()) {
    let a = ym + '-01', b = ym + '-' + String(daysIn(ym)).padStart(2, '0');
    if (from && from > a) a = from; if (to && to < b) b = to;
    if (ym === today.slice(0, 7) && today < b) b = today > lastUsed ? today : lastUsed;
    out.days += Math.max(1, Math.round((at(b) - at(a)) / 864e5) + 1);
  }
  out.months = byM.size;
  return Object.assign(out, { high: pick(byM, 1), low: byM.size > 1 ? pick(byM, -1) : null, day: pick(byD, 1), cat: pick(group(ex, 'cat'), 1), avgDay: total / out.days, avgMonth: total / byM.size });
}
// Every category or subcategory of the expenses in the list, largest first.
function breakdown(list, key = 'cat') {
  const ex = list.filter(r => r.type === 'Expense'), all = sum(ex, r => r.won);
  return [...group(ex, key)].map(([name, l]) => ({ name, won: sum(l, r => r.won), n: l.length, avg: sum(l, r => r.won) / l.length, max: Math.max(...l.map(r => r.won)), min: Math.min(...l.map(r => r.won)), share: all ? sum(l, r => r.won) / all * 100 : 0, list: l })).sort((a, b) => b.won - a.won || (a.name < b.name ? -1 : 1));
}
// Each recipient separately. The same name in other letter case or with extra spaces is the same person.
function recipients(list) {
  return [...group(list.filter(r => r.type === 'Remittance'), r => r.to.toLowerCase())].map(([, l]) => {
    const got = {}; l.forEach(r => { if (r.got) got[r.rcur] = (got[r.rcur] || 0) + r.got; });
    return { name: l[l.length - 1].to || NONE, n: l.length, sent: sum(l, r => r.won), fees: sum(l, r => r.fee), total: sum(l, cost), got, unknown: l.filter(r => !r.got).length, avg: sum(l, r => r.won) / l.length, first: l[0].date, last: l[l.length - 1].date, list: l };
  }).sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
}
// Money that came into and left each account. Transfers between own accounts are separate, and none of this is a balance.
function banks(list) {
  const m = new Map(), get = b => { const k = b || NONE; if (!m.has(k)) m.set(k, { name: k, in: 0, out: 0, moveIn: 0, moveOut: 0, saveIn: 0, saveOut: 0, n: 0, list: [] }); return m.get(k); };
  for (const r of list) {
    const b = get(r.bank); b.n++; b.list.push(r);
    if (r.type === 'Income' || r.type === 'Reimbursement') b.in += r.won;
    else if (r.type === 'Expense') b.out += r.won;
    else if (r.type === 'Remittance') b.out += cost(r);
    else if (r.type === 'Savings') b.saveIn += r.won;
    else if (r.type === 'Savings withdrawal') b.saveOut += r.won;
    else { b.moveOut += r.won; const t = get(r.bank2); t.moveIn += r.won; if (t !== b) { t.n++; t.list.push(r); } }
  }
  return [...m.values()].sort((a, b) => (a.name === NONE) - (b.name === NONE) || b.in + b.out - a.in - a.out);
}
// Every payment with the date it arrived and the month it was for. A payment without its own month counts for the month it arrived in.
function arrivals(data) {
  return [...data.inc.map(e => ({ k: 'inc', id: e.id, kind: e.kind, ym: e.forMonth || e.date.slice(0, 7), date: e.date, won: e.amount })), ...data.pay.map(e => ({ k: 'pay', id: e.id, job: e.job, kind: SALARY, ym: e.month, date: e.date, won: e.amount }))]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
}
// On which days of the month payments of one kind usually arrive.
function payPattern(list) {
  if (!list.length) return null;
  const d = list.map(x => +x.date.slice(8)).sort((a, b) => a - b), n = d.length, last = list[n - 1];
  return { n, first: d[0], latest: d[n - 1], middle: d[(n - 1) >> 1], last, gap: n > 1 ? Math.round((at(last.date) - at(list[n - 2].date)) / 864e5) : null };
}
root.GKSStats = { arrivals, payPattern, TYPES, SCHOLARSHIP, SALARY, NONE, rows, filter, totals, group, cost, coverage, insights, breakdown, recipients, banks, monthsBetween, monday, add, daysIn, sum, ymOf, yearOf };
})(typeof window === 'undefined' ? globalThis : window);
