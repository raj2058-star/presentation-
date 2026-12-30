// The tools an online model may use: each returns the app's own exact figures, or says what is wrong. No model is involved.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
await import('../public/online.js').catch(() => {}); const src = readFileSync(new URL('brain.test.js', import.meta.url), 'utf8');
// The same example records as in brain.test.js.
const head = src.slice(src.indexOf("await import('../public/pay.js')"), src.indexOf('const ask =')); const { ctx, B, Lib, today, S, data } = await (0, eval)(`(async () => { const assert = null; ${head.replaceAll("'../public/", `'${new URL('../public/', import.meta.url)}`)}; return { ctx, B, Lib, today, S, data }; })()`);
await import('../public/online.js?2'); const O = globalThis.GKSOnline, cats = ['Food & groceries', 'Transportation', 'Housing & utilities', 'Personal & lifestyle', 'Miscellaneous'], ix = B.index(Lib.passages('en', today));
const c = { share: true, today, cats, rows: () => ctx.rows, ctx: () => ctx, library: q => B.search(ix, q, 3).map(h => h.p), balances: () => ({ list: [{ b: 'KB', set: true, now: 500000, start: 400000, on: '2027-03-01' }, { b: 'Cash', set: false }], known: [1], total: 500000, loose: 2 }) };
const run = (n, a, x) => O.run(n, a, { ...c, ...x }), report = (r, a, ...parts) => { const x = run('money_report', { report: r, ...a }); assert.ok(!x.error, x.text); parts.forEach(p => assert.ok(x.text.includes(p), r + ' → ' + p + '\n' + x.text)); return x; };
test('every report gives the figures of the app', () => {
  report('spending', {}, '₩485,000', 'March 2027'); report('compare', { period: '2024', period2: '2025' }, '₩200,000', '₩250,000', '₩50,000'); report('remit', {}, '₩550,000', '53,600'); report('remit', { period: '2027-02' }, '₩300,000'); report('salary', {}, 'Your expected salary', '₩1,148,796', '₩176,000'); report('holiday', {}, '₩44,000');
  report('cansave', {}, '₩592,000'); report('top', {}, 'Housing & utilities'); report('goals', {}, 'Laptop'); report('savings', {}, '₩330,000'); report('income', { period: '2027-03' }, '₩2,200,000'); report('paydates', { kind: 'gks' }, '17 March 2027'); report('safe', {}); report('kpass', {}); report('summary', { period: 'all' }); report('summary', {});
  assert.equal(report('budget', {}).action.type, 'budget'); for (const r of Object.keys(O.REPORTS)) if (r !== 'compare') for (const p of ['2024', '2027-02', '2027-03-02', 'week 2027-03-15', 'all', '2031-01']) assert.ok(run('money_report', { report: r, period: p }).text.length > 5, r + p);
});
test('expected and received salary are told apart', () => { const x = report('salary', { period: '2027-02' }).text; assert.match(x, /₩1,000,000/); assert.match(x, /[Rr]eceived/); });
test('wrong questions get an explanation, never a figure', () => {
  for (const [n, a] of [['money_report', { report: 'magic' }], ['money_report', { report: 'spending', period: 'last month' }], ['money_report', { report: 'spending', category: 'Yachts' }], ['money_report', { report: 'compare', period: '2027' }], ['nothing', {}], ['calculate', { expression: 'alert(1)' }], ['propose_record', { kind: 'tx', date: '2027-04-01', amount: 5 }], ['propose_record', { kind: 'tx', date: '2027-03-01', amount: -5 }], ['money_report', null]]) { const x = run(n, a); assert.ok(x.error, JSON.stringify([n, a, x.text])); assert.ok(!/₩/.test(x.text)); }
});
test('without permission no record can be read', () => { for (const n of ['money_report', 'list_records', 'account_balances', 'propose_record']) assert.ok(run(n, { report: 'spending' }, { share: false }).error); assert.deepEqual(O.tools(false, cats).map(t => t.name), ['calculate', 'library']); });
test('records, balances, sums and the library', () => {
  const l = run('list_records', { type: 'Expense', period: '2025' }).text; assert.match(l, /2 records in 2025. Totals by type: Expense ₩250,000/); assert.equal(l.split('\n').length, 3); assert.match(run('list_records', { period: 'all', limit: 1 }).text, /newest 1 are listed/);
  assert.match(run('account_balances', {}).text, /KB: ₩500,000[\s\S]*Cash: no balance entered[\s\S]*2 later records/); assert.match(run('calculate', { expression: '₩540,000 / 2,200,000 * 100' }).text, /= 24.545455$/); const b = run('library', { query: 'weekly holiday allowance' }); assert.match(b.text, /Source: /); assert.ok(b.src.length);
  const p = run('propose_record', { kind: 'remit', date: today, amount: 300000, person: 'Sita', npr: 29000 }); assert.equal(p.action.rec.krw, 300000); assert.match(p.text, /NOT saved/);
});
