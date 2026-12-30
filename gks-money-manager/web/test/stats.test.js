import { test } from 'node:test';
import assert from 'node:assert/strict';
await import('../public/stats.js');
const S = globalThis.GKSStats, eq = assert.deepEqual;
const base = { goals: [{ id: 'g1', name: 'Emergency fund' }], jobs: [{ id: 'j', name: 'Cafe' }], inc: [], pay: [], tx: [], savings: [], remit: [], kpass: [], transfers: [] };
const data = { ...base,
  inc: [{ id: 'r-1', date: '2024-09-25', kind: 'GKS scholarship', amount: 1000000, bank: 'iM Bank' }, { id: 'r-2', date: '2025-01-05', kind: 'Other income', amount: 50000, bank: '' }],
  pay: [{ id: 'j-2025-01', job: 'j', month: '2025-01', date: '2025-02-10', amount: 300000, bank: 'Shinhan Bank', calc: { net: 999999 } }],
  tx: [{ id: 'a', date: '2024-09-03', category: 'Food & groceries', item: 'Rice', amount: 30000, bank: 'KakaoPay' }, { id: 'b', date: '2024-09-03', category: 'Transportation', item: 'Subway', amount: 1500, bank: 'KakaoBank' },
    { id: 'c', date: '2024-11-10', category: 'Food & groceries', item: 'Eggs', amount: 10000, bank: 'KakaoPay' }, { id: 'd', date: '2025-02-28', category: 'Food & groceries', item: 'Rice', amount: 20000, bank: 'KakaoPay', cur: 'NPR', orig: 2000 }],
  savings: [{ id: 's', date: '2024-10-01', type: 'in', amount: 200000, goal: 'g1', bank: 'KakaoBank' }, { id: 't', date: '2024-12-01', type: 'out', amount: 50000, goal: 'g1', bank: 'KakaoBank' }],
  remit: [{ id: 'm1', date: '2024-10-02', krw: 100000, fee: 5000, npr: 9800, rate: 0.098, person: 'Mother', service: 'GME' }, { id: 'm2', date: '2025-01-02', krw: 200000, fee: 5000, npr: 0, rate: 0, person: ' mother ', service: 'GME' }, { id: 'm3', date: '2025-01-03', krw: 70000, fee: 0, npr: 0, rcur: 'USD', got: 50, person: 'Friend', service: 'X' }],
  kpass: [{ id: 'k', date: '2024-10-15', amount: 600 }], transfers: [{ id: 'o', date: '2024-09-26', from: 'iM Bank', to: 'KakaoPay', amount: 400000 }] };
const all = S.rows(data), y = n => S.filter(all, { from: n + '-01-01', to: n + '-12-31' });

test('a year adds up, and nothing is counted twice', () => {
  const t = S.totals(y(2024));
  eq([t.income, t.scholarship, t.salary, t.expenses, t.transport, t.saveIn, t.saveOut, t.saved, t.sent, t.fees, t.remit, t.reimb, t.transfers], [1000000, 1000000, 0, 41500, 1500, 200000, 50000, 150000, 100000, 5000, 105000, 600, 400000]);
  eq(t.net, 1000000 + 600 - 41500 - 105000); eq(t.rate, 15);
});
test('received salary counts, the expected salary never does; without income there is no savings rate', () => { eq(S.totals(y(2025)).salary, 300000); eq(S.totals(S.filter(all, { type: 'Expense' })).rate, null); });
test('years add up to all time', () => { const a = S.totals(all), b = S.totals(y(2024)), c = S.totals(y(2025)); for (const k of Object.keys(a)) if (k !== 'rate') eq(a[k], b[k] + c[k], k); });
test('filters combine', () => {
  eq(S.filter(all, { cat: 'Food & groceries', sub: 'Rice' }).map(r => r.id), ['a', 'd']); eq(S.filter(all, { cur: 'NPR' }).map(r => r.id), ['m1', 'm2', 'd']); eq(S.filter(all, { person: 'MOTHER' }).length, 2);
  eq(S.filter(all, { bank: 'KakaoPay' }).map(r => r.id), ['a', 'o', 'c', 'd']); eq(S.filter(all, { bank: S.NONE, type: 'Income' }).map(r => r.id), ['r-2']);
});
test('highs, lows and averages use only months with records', () => {
  const i = S.insights(all, '', '', '2026-12-30'); eq([i.high, i.low.key, i.day, i.cat.key], [{ key: '2024-09', won: 31500 }, '2024-11', { key: '2024-09-03', won: 31500 }, 'Food & groceries']);
  eq([i.months, i.days, i.avgMonth, i.avgDay], [3, 30 + 30 + 28, 61500 / 3, 61500 / 88]); eq(S.insights([], '', '', '2026-12-30').avgDay, undefined);
  eq(S.insights(S.filter(all, { from: '2024-09-01', to: '2024-09-10' }), '2024-09-01', '2024-09-10', '2026-12-30').days, 10); eq(S.insights(S.filter(all, { from: '2024-09-01', to: '2024-09-30' }), '', '', '2024-09-12').days, 12);
});
test('missing months are named, future months are not', () => {
  eq(S.coverage(y(2024), '2024-01-01', '2024-12-31', '2026-12-30').missing.length, 8); eq(S.coverage([], '2028-01-01', '2028-12-31', '2026-12-30').missing, []);
  eq(S.coverage(y(2025), '2025-01-01', '2025-12-31', '2025-03-05').missing, ['2025-03']); eq(S.coverage([], '', '', '2026-12-30').all, []);
});
test('recipients stay separate, with every currency on its own', () => {
  const r = S.recipients(all); eq(r.map(x => [x.name, x.n, x.sent, x.fees, x.got, x.unknown, x.avg, x.first, x.last]), [['mother', 2, 300000, 10000, { NPR: 9800 }, 1, 150000, '2024-10-02', '2025-01-02'], ['Friend', 1, 70000, 0, { USD: 50 }, 0, 70000, '2025-01-03', '2025-01-03']]);
});
test('categories: count, average, highest, lowest, share', () => { const c = S.breakdown(all)[0]; eq([c.name, c.won, c.n, c.avg, c.max, c.min, Math.round(c.share)], ['Food & groceries', 60000, 3, 20000, 30000, 10000, 98]); eq(S.breakdown(all, 'sub')[0].name, 'Rice'); });
test('own transfers and savings are never income or spending of an account', () => {
  const b = Object.fromEntries(S.banks(all).map(x => [x.name, x])); eq([b['iM Bank'].in, b['iM Bank'].out, b['iM Bank'].moveOut], [1000000, 0, 400000]); eq([b.KakaoPay.in, b.KakaoPay.out, b.KakaoPay.moveIn], [0, 60000, 400000]); eq([b.KakaoBank.out, b.KakaoBank.saveIn, b.KakaoBank.saveOut], [1500, 200000, 50000]);
  eq(S.sum(S.banks(all), x => x.in), S.totals(all).income + S.totals(all).reimb); eq(S.sum(S.banks(all), x => x.out), S.totals(all).expenses + S.totals(all).remit);
});
