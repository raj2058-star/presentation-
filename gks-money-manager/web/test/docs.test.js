// Reading records from files. Drafts only; nothing is ever saved here.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/pay.js'); await import('../public/stats.js'); await import('../public/docs.js');
const D = globalThis.GKSDocs, today = '2027-03-18', t = s => D.fromText(s, today);
test('Korean receipt', () => {
  const r = t('영수증\nGS25 성북점\n사업자번호 123-45-67890\n2027-03-14 13:22\n김밥 1 3,500\n우유 1 2,300\n합 계 5,800\n부가세 527\n카카오페이 5,800');
  assert.equal(r.type, 'receipt'); assert.deepEqual(r.drafts[0], { kind: 'tx', sure: true, rec: { date: '2027-03-14', bank: 'KakaoPay', note: '', amount: 5800, category: 'Food & groceries', item: 'Convenience store', desc: 'GS25 성북점' } });
});
test('English receipt: total, not subtotal', () => { const r = t('Blue Cafe\nDate: 5 March 2027\nLatte 4,500\nSubtotal 9,000\nVAT 900\nTotal 9,900 KRW'); assert.equal(r.drafts[0].rec.amount, 9900); assert.equal(r.drafts[0].rec.date, '2027-03-05'); assert.equal(r.drafts[0].rec.item, 'Cafe'); });
test('Korean salary slip', () => {
  const r = t('2027년 2월분 급여명세서\n성명 홍길동\n지급일 2027.03.10\n기본급 880,000\n주휴수당 176,000\n지급총액 1,056,000\n소득세(3.3%) 34,848\n공제총액 34,848\n실수령액 1,021,152원');
  assert.equal(r.type, 'salary'); assert.deepEqual([r.drafts[0].kind, r.drafts[0].rec.month, r.drafts[0].rec.date, r.drafts[0].rec.amount], ['pay', '2027-02', '2027-03-10', 1021152]); assert.deepEqual(r.facts.map(f => f[1]), ['₩1,056,000', '₩176,000', '₩34,848', '₩1,021,152']); assert.equal(r.notes.length, 0);
});
test('English salary slip without a pay date leaves the date empty', () => { const r = t('PAYSLIP\nPay period: February 2027\nGross pay 1,000,000\nTotal deductions 33,000\nNet pay 967,000'); assert.deepEqual([r.drafts[0].rec.month, r.drafts[0].rec.date, r.drafts[0].rec.amount, r.drafts[0].sure], ['2027-02', '', 967000, false]); });
test('remittance receipt', () => {
  const r = t('GME Remittance\nTransaction date 2027-03-17\nReceiver name: Sita Sharma\nSending amount 300,000 KRW\nService fee 5,000 KRW\nTotal amount 305,000 KRW\nExchange rate 1 KRW = 0.098 NPR\nReceived amount 29,400 NPR');
  assert.equal(r.type, 'remit'); const x = r.drafts[0].rec; assert.deepEqual([x.date, x.krw, x.fee, x.npr, x.person, x.service], ['2027-03-17', 300000, 5000, 29400, 'Sita Sharma', 'GME Remittance']);
});
test('contract shows facts and never makes a record', () => { const r = t('표준근로계약서\n시급 11,000원\n1주 20시간\n임금 지급일: 매월 10일\n2027년 1월 4일'); assert.equal(r.type, 'contract'); assert.equal(r.drafts.length, 0); assert.deepEqual(r.facts.map(f => f[1]), ['₩11,000', '20', '10', '2027-01-04']); });
test('bank statement text uses the balance to tell money in from money out', () => {
  const r = t('신한은행 거래내역\n2027-03-01 급여 카페하루 1,000,000 1,500,000\n2027-03-02 GS25 5,800 1,494,200\n2027-03-03 국립국제교육원 1,200,000 2,694,200\n2027-03-04 GME송금 300,000 2,394,200');
  assert.equal(r.type, 'statement'); assert.deepEqual(r.drafts.map(d => [d.kind, d.rec.amount || d.rec.krw]), [['inc', 1000000], ['tx', 5800], ['inc', 1200000], ['remit', 300000]]); assert.equal(r.drafts[2].rec.kind, 'GKS scholarship'); assert.equal(r.drafts[1].rec.bank, 'Shinhan Bank');
});
test('bank CSV with separate columns', () => {
  const r = D.fromRows(D.csv('계좌번호,110-***\n거래일시,적요,출금액,입금액,잔액\n2027.03.02 12:01,스타벅스,"5,600",0,"100,000"\n2027.03.03 09:00,장학금,0,"1,200,000","1,300,000"\n합계,,,,\n'), today);
  assert.deepEqual(r.drafts.map(d => [d.kind, d.rec.date, d.rec.amount]), [['tx', '2027-03-02', 5600], ['inc', '2027-03-03', 1200000]]); assert.match(r.notes[0], /1 line without/);
});
test('Excel dates and signed amounts', () => { const r = D.fromRows([['Date', 'Description', 'Amount'], ['46460', 'Uniqlo', '-29900']], today); assert.deepEqual([r.drafts[0].kind, r.drafts[0].rec.date, r.drafts[0].rec.amount, r.drafts[0].rec.item], ['tx', '2027-03-14', 29900, 'Clothing']); });
test('the app’s own CSV comes back as the same records', () => { const r = D.fromRows([['Date', 'Type', 'Category', 'Subcategory or goal', 'Description', 'Amount KRW', 'Payment method or service', 'Account', 'Notes', 'Fee KRW', 'NPR for 1 KRW', 'Received NPR', 'Receiving person'], ['2024-05-01', 'Family remittance', '', '', '', '200000', 'GME', 'iM Bank', 'x', '5000', '0.09', '18000', 'Sita']], today); assert.deepEqual([r.type, r.drafts[0].kind, r.drafts[0].rec.krw, r.drafts[0].rec.npr], ['own', 'remit', 200000, 18000]); });
test('already recorded', () => { const data = { tx: [{ date: '2027-03-14', amount: 5800 }], inc: [], pay: [{ month: '2027-02', amount: 1, date: '2027-03-10' }], remit: [], savings: [] }; assert.ok(D.already({ kind: 'tx', rec: { date: '2027-03-14', amount: 5800 } }, data)); assert.ok(!D.already({ kind: 'tx', rec: { date: '2027-03-13', amount: 5800 } }, data)); assert.ok(D.already({ kind: 'pay', rec: { month: '2027-02', amount: 9 } }, data)); });
test('nothing found means no draft', () => { assert.deepEqual(t('Dear student, welcome to the university.').drafts, []); assert.equal(D.dateIn('2027-13-40', today), ''); });
