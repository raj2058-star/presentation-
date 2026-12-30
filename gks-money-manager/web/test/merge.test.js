import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, findCopies, mergeFields } from '../src/merge.js';
const cloud = (content, rev, t, deleted = false) => ({ ...content, rev, updatedAt: t, deleted });
const mine = (content, t, deleted = false) => ({ content, t, deleted });

test('new record is written', () => assert.equal(resolve('transactions', null, mine({ amount: 1 }, 5), null).write, true));
test('sending the same record again writes nothing', () =>
  assert.equal(resolve('transactions', null, mine({ amount: 1 }, 5), cloud({ amount: 1 }, 1, 5)).write, false));
test('edit on top of the latest version is written', () => {
  const base = cloud({ amount: 1 }, 1, 5), r = resolve('transactions', base, mine({ amount: 2 }, 6), base);
  assert.deepEqual([r.content.amount, r.write, r.lost], [2, true, null]);
});
test('older offline edit never overwrites a newer cloud edit, and is logged', () => {
  const r = resolve('transactions', cloud({ amount: 1 }, 1, 5), mine({ amount: 2 }, 6), cloud({ amount: 3 }, 2, 7));
  assert.deepEqual([r.content.amount, r.write, r.lost], [3, false, { amount: 2 }]);
});
test('newer edit wins and the replaced version is logged', () => {
  const r = resolve('transactions', cloud({ amount: 1 }, 1, 5), mine({ amount: 2 }, 9), cloud({ amount: 3 }, 2, 7));
  assert.deepEqual([r.content.amount, r.write, r.lost], [2, true, { amount: 3 }]);
});
test('two devices editing different budgets keep both edits', () => {
  const r = resolve('budgets', cloud({ amt: { rent: 1, food: 1 }, custom: {} }, 1, 5), mine({ amt: { rent: 2, food: 1 }, custom: { rent: true } }, 6), cloud({ amt: { rent: 1, food: 3 }, custom: { food: true } }, 2, 7));
  assert.deepEqual([r.content, r.write, r.lost], [{ amt: { rent: 2, food: 3 }, custom: { rent: true, food: true } }, true, null]);
});
test('a budget the user set beats a later automatic amount', () => {
  const base = cloud({ amt: { rent: 5, food: 5 }, custom: {} }, 1, 5);
  const r = resolve('budgets', base, mine({ amt: { rent: 9, food: 1 }, custom: { rent: true } }, 6), cloud({ amt: { rent: 2, food: 8 }, custom: { food: true } }, 2, 7));
  assert.deepEqual([r.content.amt, r.lost], [{ rent: 9, food: 8 }, null]);
});
test('removing a field on one side is respected', () =>
  assert.deepEqual(mergeFields({ a: true, b: true }, { a: true }, { a: true, b: true, c: true }, false).value, { a: true, c: true }));
test('old delete does not remove a record edited later', () => {
  const r = resolve('transactions', cloud({ amount: 1 }, 1, 5), mine({ amount: 1 }, 6, true), cloud({ amount: 3 }, 2, 7));
  assert.deepEqual([r.deleted, r.write, r.content.amount], [false, false, 3]);
});
test('later delete wins and keeps the latest content for recovery', () => {
  const r = resolve('transactions', cloud({ amount: 1 }, 1, 5), mine({ amount: 1 }, 9, true), cloud({ amount: 3 }, 2, 7));
  assert.deepEqual([r.deleted, r.write, r.content.amount], [true, true, 3]);
});
test('edit that loses to a later delete is logged', () =>
  assert.deepEqual(resolve('transactions', cloud({ amount: 1 }, 1, 5), mine({ amount: 2 }, 6), cloud({ amount: 1 }, 2, 7, true)).lost, { amount: 2 }));
test('first link: untouched defaults never replace cloud values', () => {
  const r = resolve('income', null, mine({ gks: 1200000 }, 0), cloud({ gks: 900000 }, 1, 1));
  assert.deepEqual([r.content.gks, r.write], [900000, false]);
});
test('copies are matched one to one', () => {
  const tx = id => ({ id, date: '2027-03-01', amount: 1550 });
  const c = findCopies({ 'transactions/a': tx('a'), 'transactions/b': tx('b') }, { 'transactions/x': cloud(tx('x'), 1, 1) });
  assert.deepEqual(c, { 'transactions/a': 'transactions/x' });
});
