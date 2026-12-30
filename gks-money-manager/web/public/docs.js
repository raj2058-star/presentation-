// Finds records in the text of a file: receipts, salary slips, bank statements, remittance receipts and spreadsheets.
// Rules only, no AI, so nothing is invented: a value that is not written in the file stays empty. Nothing here saves anything;
// the user checks every draft first.
(root => {
'use strict';
const S = root.GKSStats, pad = n => String(n).padStart(2, '0');
const half = t => String(t || '').replace(/[０-９]/g, c => c.charCodeAt(0) - 0xFF10).replace(/[०-९]/g, c => c.charCodeAt(0) - 0x966).replace(/，/g, ',').replace(/：/g, ':').replace(/\u00a0/g, ' ');
const real = (y, m, d) => { const s = y + '-' + pad(+m) + '-' + pad(+d), t = Date.parse(s + 'T00:00:00Z'); return +y >= 1990 && +y < 2100 && !isNaN(t) && new Date(t).toISOString().slice(0, 10) === s ? s : ''; };
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
// The first date in a text. A date without a year takes the latest year that is not in the future.
function dateIn(t, today, loose) {
  t = half(t); let m = /(?<!\d)(20\d\d|19\d\d)\s*(?:[-./]|년)\s*(\d{1,2})\s*(?:[-./]|월)\s*(\d{1,2})(?!\d)/.exec(t); if (m) { const d = real(m[1], m[2], m[3]); if (d) return d; }
  m = /(?<!\d)(20\d\d)(0[1-9]|1[0-2])([0-3]\d)(?!\d)/.exec(t); if (m) { const d = real(m[1], m[2], m[3]); if (d) return d; }
  m = /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})\.?,?[ -](20\d\d)/i.exec(t); if (m && MON.includes(m[2].slice(0, 3).toLowerCase())) { const d = real(m[3], MON.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, m[1]); if (d) return d; }
  m = /([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)/i.exec(t); if (m && MON.includes(m[1].slice(0, 3).toLowerCase())) { const d = real(m[3], MON.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, m[2]); if (d) return d; }
  m = /(?<![\d.])(\d\d)[-./](\d\d)[-./](\d\d)(?!\d)/.exec(t); if (m) { const d = real('20' + m[1], m[2], m[3]); if (d && d <= S.add(today, 366)) return d; }
  if (loose) { m = /(?<![\d.,])(\d{1,2})\s*(?:[-./]|월)\s*(\d{1,2})(?![\d.,])/.exec(t); if (m) { const y = +today.slice(0, 4); return [y, y - 1].map(x => real(x, m[1], m[2])).find(x => x && x <= today) || ''; } }
  return '';
}
const NUM = /(?<![\d.])[-−+]?\(?\d{1,3}(?:[ ]?,[ ]?\d{3})+(?:\.\d+)?\)?|(?<![\d.])[-−+]?\d+(?:\.\d+)?/g;
const value = s => { const t = half(s).replace(/\s|,/g, ''), n = Number(t.replace(/[^\d.]/g, '')); return Number.isFinite(n) && /\d/.test(t) ? (/^[-−(]/.test(t.replace(/[₩\\]/g, '')) ? -n : n) : null; };
// The amount written on the same line as a label, or on the next one.
function amountBy(lines, re, min = 100) {
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]); if (!m) continue;
    for (const part of [lines[i].slice(m.index + m[0].length), lines[i + 1] || '']) { const l = (part.replace(/\d+(?:\.\d+)?\s*%/g, ' ').match(NUM) || []).map(value).filter(n => n !== null && Math.abs(n) >= min); if (l.length) return Math.abs(l[l.length - 1]); if (/[가-힣a-z]{2}/i.test(part.replace(/원|krw|won/gi, ''))) break; }
  } return 0;
}
const KINDS = [
  ['Housing & utilities', 'Monthly rent', /월세|임대료|관리비|\brent\b|dormitory|기숙사/i], ['Housing & utilities', 'Electricity', /한국전력|전기요금|electric/i], ['Housing & utilities', 'Gas', /도시가스|가스요금|\bgas\b/i],
  ['Transportation', 'Taxi', /택시|taxi|카카오\s?T|uber/i], ['Transportation', 'KTX', /코레일|KTX|korail|SRT/i], ['Transportation', 'Bus and subway transfers', /티머니|교통|버스|지하철|t-?money|subway|metro|\bbus\b/i],
  ['Food & groceries', 'Convenience store', /CU\b|GS\s?25|세븐일레븐|7-?eleven|이마트24|편의점|미니스톱/i], ['Food & groceries', 'Food delivery', /배달의민족|배민|요기요|쿠팡이츠/i], ['Food & groceries', 'Cafe', /카페|커피|coffee|cafe|스타벅스|starbucks|이디야|메가엠지씨|투썸/i], ['Food & groceries', 'Bakery', /베이커리|제과|파리바게|뚜레쥬르|bakery/i], ['Food & groceries', 'Vegetables', /마트|슈퍼|홈플러스|롯데마트|이마트|농협하나로|mart|grocery|supermarket/i], ['Food & groceries', 'Restaurant', /식당|치킨|피자|김밥|버거|맥도날드|롯데리아|분식|restaurant|pizza|burger|kitchen|국밥/i],
  ['Health & fitness', 'Hospital', /병원|의원|치과|한의원|hospital|clinic|dental/i], ['Health & fitness', 'OTC medicine', /약국|pharmacy/i], ['Health & fitness', 'National health insurance', /건강보험|국민건강/i], ['Health & fitness', 'Gym membership', /헬스|휘트니스|피트니스|gym/i],
  ['Communication & digital', 'Mobile phone bill', /SKT|SK텔레콤|KT\b|LG\s?U|알뜰폰|통신|mobile|telecom/i], ['Communication & digital', 'Other subscriptions', /넷플릭스|netflix|유튜브|youtube|spotify|google|apple\.com|adobe/i],
  ['Personal care & household', 'Personal grooming', /다이소|올리브영|daiso|olive ?young/i], ['Personal care & household', 'Haircut', /미용실|헤어|hair|이발/i], ['Architecture & education', 'Books', /교보|서점|알라딘|yes24|book/i], ['Architecture & education', 'A1 printing', /복사|출력|프린트|인쇄|print|plot/i],
  ['Personal & lifestyle', 'Clothing', /무신사|유니클로|uniqlo|zara|h&m|의류|clothing/i], ['Personal & lifestyle', 'Movies', /CGV|메가박스|롯데시네마|cinema/i], ['Personal & lifestyle', 'Personal shopping', /쿠팡|coupang|11번가|지마켓|네이버페이|shopping/i], ['Foreign student & administration', 'Visa extension', /출입국|하이코리아|hikorea|immigration/i]];
const kindOf = t => { const k = KINDS.find(x => x[2].test(t)); return k ? { category: k[0], item: k[1] } : { category: 'Miscellaneous', item: 'Other expenses' }; };
const REMIT = /송금|remit|hanpass|한패스|sentbe|센트비|e9pay|\bgme\b|지엠이|western union|moneygram|와이어바알리|wirebarley/i, WAGE = /급여|월급|주급|알바비|salary|payroll|wages?\b/i, GRANT = /장학|국립국제교육원|niied|\bgks\b|scholarship|stipend/i;
// One line of a statement: money in or out with its description.
function move(date, amount, out, text, bank) {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80); const base = { date, bank: bank || '', note: '' };
  if (!out) return { kind: 'inc', rec: { ...base, amount, kind: GRANT.test(text) ? 'GKS scholarship' : WAGE.test(text) ? 'Part-time salary' : 'Other income', desc: text }, sure: GRANT.test(text) || WAGE.test(text) };
  if (REMIT.test(text)) return { kind: 'remit', rec: { ...base, krw: amount, fee: 0, person: '', service: (/(hanpass|한패스|sentbe|센트비|e9pay|gme|western union|moneygram|wirebarley)/i.exec(text) || [])[0] || '', desc: text }, sure: false };
  const k = kindOf(text); return { kind: 'tx', rec: { ...base, amount, ...k, desc: text }, sure: k.category !== 'Miscellaneous' };
}
const bankOf = t => /카카오뱅크|kakaobank/i.test(t) ? 'KakaoBank' : /카카오페이|kakaopay/i.test(t) ? 'KakaoPay' : /신한|shinhan/i.test(t) ? 'Shinhan Bank' : /아이엠뱅크|iM ?Bank|대구은행|dgb/i.test(t) ? 'iM Bank' : '';
const typeOf = t => { const has = re => re.test(t);
  if (has(/근로\s*계약서|employment contract|labou?r contract/i)) return 'contract';
  if (has(/급여\s*명세|임금\s*명세|급\s*여\s*내\s*역|pay\s?slip|pay\s?stub|salary (?:slip|statement)|실\s*수령|실\s*지급액|차인\s*지급/i)) return 'salary';
  if (has(REMIT) && has(/NPR|USD|nepal|네팔|환율|exchange rate|수취|receiver|recipient|받는/i)) return 'remit';
  return ''; };
function fromText(text, today) {
  text = half(text); const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean), all = lines.join('\n'), type = typeOf(all), bank = bankOf(all), found = [], notes = [];
  const date = dateIn(all, today) || dateIn(all, today, true), labelled = re => { const i = lines.findIndex(l => re.test(l)); return i < 0 ? '' : dateIn(lines[i].slice(lines[i].search(re)), today, true) || dateIn(lines[i + 1] || '', today, true); };
  if (type === 'contract') {
    const wage = amountBy(lines, /시\s*급|시간급|hourly (?:wage|rate)|통상\s*시급/i, 5000), h = /(?:주|1주|week)[^\n\d]{0,14}(\d{1,2}(?:\.\d)?)\s*(?:시간|hours?)/i.exec(all) || /(\d{1,2}(?:\.\d)?)\s*(?:hours?)\s*(?:per|a|\/)\s*week/i.exec(all), pay = /(?:매월|임금\s*지급일|pay ?day)[^\n\d]{0,14}(\d{1,2})/i.exec(all);
    return { type, drafts: [], facts: [wage && ['Hourly wage', '₩' + wage.toLocaleString('en-US')], h && ['Hours a week', h[1]], pay && ['Pay day', pay[1]], date && ['Date in the contract', date]].filter(Boolean), notes: ['Check these against the contract, then enter them on the Job page. They are not saved from here.'] };
  }
  if (type === 'salary') {
    const net = amountBy(lines, /실\s*수\s*령\s*액?|실\s*지\s*급\s*액?|차인\s*지급\s*액?|net (?:pay|salary|amount)|take[- ]home/i), gross = amountBy(lines, /지급\s*(?:액|총액|계|합계)|총\s*지급\s*액?|gross (?:pay|salary|wages)|total earnings/i), ded = amountBy(lines, /공제\s*(?:액|총액|계|합계)|총\s*공제\s*액?|total deductions?/i), hol = amountBy(lines, /주휴\s*수당|weekly holiday/i);
    const m = /(20\d\d)\s*(?:년|[-./])\s*(\d{1,2})\s*(?:월)?\s*(?:분|급여|임금|귀속)/.exec(all) || /(?:귀속|pay period|salary for)[^\n\d]{0,10}(20\d\d)\s*(?:년|[-./])\s*(\d{1,2})/i.exec(all), word = new RegExp('(?:for|period|month)[^\\n]{0,12}?(' + MON.join('|') + ')[a-z]*\\.? (20\\d\\d)', 'i').exec(all);
    const month = m && +m[2] > 0 && +m[2] < 13 ? m[1] + '-' + pad(m[2]) : word ? word[2] + '-' + pad(MON.indexOf(word[1].toLowerCase()) + 1) : '', paid = labelled(/지급\s*일|pay(?:ment)? date|paid on/i) || (month ? '' : date), amount = net || (gross ? gross - ded : 0);
    if (amount) found.push({ kind: 'pay', rec: { month: month || (paid ? paid.slice(0, 7) : ''), date: paid, amount, bank, note: 'From a salary slip' }, sure: !!(net && paid) });
    if (net && gross && ded && Math.abs(gross - ded - net) > 1) notes.push('Gross minus deductions is not the same as the net amount in this file. Please check it.');
    return { type, drafts: found, facts: [gross && ['Gross pay', '₩' + gross.toLocaleString('en-US')], hol && ['주휴수당', '₩' + hol.toLocaleString('en-US')], ded && ['Deductions', '₩' + ded.toLocaleString('en-US')], net && ['Net pay', '₩' + net.toLocaleString('en-US')]].filter(Boolean), notes };
  }
  if (type === 'remit') {
    const cur = (/\b(NPR|USD|INR|EUR|PHP|VND)\b/.exec(all) || [])[1] || 'NPR', fee = amountBy(lines, /수수료|(?:service |transfer )?fee|charge/i, 0), sentBy = amountBy(lines, /송금\s*(?:금액|액)|보내는?\s*(?:금액|돈)|send(?:ing)? amount|amount sent|sent amount|transfer amount/i, 1000), total = amountBy(lines, /총\s*(?:결제|입금|납부)?\s*(?:금액|액)|합계|total (?:amount|paid|payment)|^total/i, 1000);
    const got = amountBy(lines, /받는\s*금액|수취\s*금액|수령\s*(?:금액|액)|receiv(?:e|ed|ing) amount|amount received|payout amount|recipient gets/i, 1) || value((new RegExp(cur + '\\s*([\\d,]+(?:\\.\\d+)?)').exec(all) || [])[1] || '') || value((new RegExp('([\\d,]+(?:\\.\\d+)?)\\s*' + cur).exec(all) || [])[1] || '') || 0;
    const who = (/(?:받는\s*(?:분|사람)|수취인|receiver(?:'s)? name|receiver|recipient|beneficiary)(?: name)?\s*[::]?\s*([A-Za-z가-힣][A-Za-z가-힣 .]{1,40})/i.exec(all) || [])[1] || '', krw = sentBy || (total ? total - (fee < total ? fee : 0) : 0), service = (/(Hanpass|SentBe|E9pay|GME(?: Remittance)?|Western Union|MoneyGram|WireBarley|한패스|센트비)/i.exec(all) || [])[0] || '';
    if (krw) found.push({ kind: 'remit', rec: { date, krw, fee: fee < krw ? fee : 0, npr: cur === 'NPR' ? got : 0, rcur: cur === 'NPR' ? '' : cur, got: cur === 'NPR' ? 0 : got, person: who.replace(/\s+/g, ' ').trim(), service, bank, note: 'From a remittance receipt' }, sure: !!(date && got && who) });
    if (sentBy && total && fee && sentBy + fee !== total && sentBy !== total) notes.push('Amount, fee and total do not add up in this file. Please check them.');
    return { type, drafts: found, facts: [], notes };
  }
  // A statement has many lines that begin with a date and end with amounts.
  const rows = lines.map(l => { const d = dateIn(l, today, true), body = l.replace(/(?:20\d\d|\d\d)\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}\s*일?|\d{1,2}:\d\d(?::\d\d)?|20\d{6}/g, ' '), n = (body.match(NUM) || []).filter(x => /,/.test(x) || Math.abs(value(x)) >= 100); return d && n.length ? { d, n, l: body } : null; }).filter(Boolean);
  if (rows.length >= 3) {
    let balance = null;
    rows.forEach(r => { const n = r.n.map(value), text = r.l.replace(NUM, ' ').replace(/[₩|+*()−-]|원\b/g, ' ').replace(/\s+/g, ' ').trim(); let a = n.find(x => x) || 0, out = a < 0 || /출금|결제|체크|이체출|withdraw|debit|payment/i.test(r.l), sure = a < 0 || out || /입금|deposit|credit/i.test(r.l);
      const b = n.length > 1 ? n[n.length - 1] : null; if (b !== null && balance !== null && Math.abs(Math.abs(b - balance) - Math.abs(a)) < 1) { out = b < balance; sure = true; } if (b !== null) balance = b;
      if (a) { const x = move(r.d, Math.abs(a), out, text, bank); found.push({ ...x, sure: x.sure && sure }); } });
    return { type: 'statement', drafts: found, facts: [], notes: ['Own transfers can appear in a statement. Leave those out.'] };
  }
  const total = amountBy(lines, /결제\s*금액|받을\s*금액|합\s*계\s*금?액?|총\s*(?:결제\s*)?(?:금\s*)?액|승인\s*금액|판매\s*합계|grand total|amount (?:due|paid)|(?<!sub)(?<!sub )total/i);
  if (total) {
    const shop = (/(?:상\s*호|가맹점\s*명?|매장\s*명?|store|merchant)\s*[::]?\s*([^\n\d]{2,40})/i.exec(all) || [])[1] || lines.find(l => /[가-힣a-z]{2}/i.test(l) && !/영수증|receipt|전화|tel|주소/i.test(l)) || '', x = move(date, total, true, shop, bankOf(all));
    if (x.kind === 'tx') { if (x.rec.category === 'Miscellaneous') Object.assign(x.rec, kindOf(all)); x.sure = !!date && x.rec.category !== 'Miscellaneous'; }
    if (x.kind === 'tx') found.push(x);
  }
  return { type: total ? 'receipt' : 'text', drafts: found, facts: [], notes: [] };
}
const HEAD = { date: /거래\s*일|일자|날짜|이용\s*일|^date|transaction date/i, out: /출금|찾으신|지급\s*금?액|이용\s*금액|결제\s*금액|withdraw|debit|money out|expense/i, in: /입금|맡기신|deposit|credit|money in|income/i, bal: /잔액|잔고|balance/i, amount: /^(?:거래\s*)?금액|amount|krw/i, text: /적요|내용|기재|거래처|가맹점|이용처|메모|description|merchant|details?|subcategory|note/i, type: /^(?:거래\s*)?구분|유형|^type/i };
const OWN = { Expense: 'tx', 'Income received': 'inc', 'Family remittance': 'remit', Savings: 'savings', 'Savings withdrawal': 'savings' };
// Rows of a spreadsheet or CSV file. The heading row may come after a few lines of bank text.
function fromRows(rows, today) {
  const text = v => half(v).trim(); let at = -1, col = {};
  rows.slice(0, 40).some((r, i) => { const c = {}; r.forEach((v, j) => { const k = ['date', 'out', 'in', 'bal', 'amount', 'text', 'type'].find(k => !(k in c) && HEAD[k].test(text(v)) && text(v).length < 30); if (k) c[k] = j; }); if ('date' in c && ('out' in c || 'in' in c || 'amount' in c)) { at = i; col = c; return true; } return false; });
  if (at < 0) return fromText(rows.map(r => r.join(' ')).join('\n'), today);
  const head = rows[at].map(text), bank = bankOf(rows.slice(0, at + 1).flat().join(' ')), own = head.includes('Amount KRW') && head.includes('Payment method or service'), get = (r, n) => text(r[head.indexOf(n)]), found = []; let skipped = 0;
  for (const r of rows.slice(at + 1)) {
    const serial = Number(r[col.date]), date = /^\d{5}(?:\.\d+)?$/.test(text(r[col.date])) && serial > 32000 && serial < 73000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 864e5).toISOString().slice(0, 10) : dateIn(text(r[col.date]), today, true); if (!date) { if (r.some(v => text(v))) skipped++; continue; }
    if (own) {
      const kind = OWN[get(r, 'Type')], amount = Math.round(value(get(r, 'Amount KRW')) || 0), note = get(r, 'Notes'), desc = get(r, 'Description'), b = get(r, 'Account'); if (!kind || !amount) { skipped++; continue; }
      found.push({ kind, sure: true, rec: kind === 'tx' ? { date, amount, category: get(r, 'Category'), item: get(r, 'Subcategory or goal'), method: get(r, 'Payment method or service'), bank: b, desc, note } : kind === 'inc' ? { date, amount, kind: get(r, 'Category'), bank: b, desc, note } : kind === 'remit' ? { date, krw: amount, fee: value(get(r, 'Fee KRW')) || 0, rate: value(get(r, 'NPR for 1 KRW')) || 0, npr: value(get(r, 'Received NPR')) || 0, person: get(r, 'Receiving person'), service: get(r, 'Payment method or service'), bank: b, desc, note } : { date, amount, type: get(r, 'Type') === 'Savings' ? 'in' : 'out', goal: '', bank: b, desc, note } }); continue;
    }
    const n = k => (k in col ? value(text(r[col[k]])) || 0 : 0), kindText = 'type' in col ? text(r[col.type]) : '', o = n('out'), i = n('in'), a = n('amount'), amount = Math.round(Math.abs(o || i || a)); if (!amount) { skipped++; continue; }
    const known = !!(o || i || a < 0 || /출금|입금|결제|withdraw|deposit|debit|credit|expense|income/i.test(kindText)), out = o ? true : i ? false : a < 0 || !/입금|deposit|credit|income/i.test(kindText), t = ('text' in col ? text(r[col.text]) : '') || kindText, x = move(date, amount, out, t, bank); found.push({ ...x, sure: x.sure && known });
  }
  return { type: own ? 'own' : 'statement', drafts: found, facts: [], notes: [...(skipped ? [skipped + ' line' + (skipped > 1 ? 's' : '') + ' without a date or amount left out.'] : []), ...(own ? [] : ['Own transfers can appear in a statement. Leave those out.'])] };
}
// The same amount on the same day in the same place is probably already recorded.
function already(d, data) {
  const r = d.rec, day = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 864e5;
  if (d.kind === 'pay' || (d.kind === 'inc' && r.kind === 'Part-time salary')) return data.pay.some(p => (d.kind === 'pay' && p.month === r.month) || (p.amount === r.amount && r.date && day(p.date, r.date))) || data.inc.some(e => e.kind === 'Part-time salary' && e.amount === r.amount && r.date && day(e.date, r.date));
  return data[d.kind].some(e => r.date && e.date === r.date && (d.kind === 'remit' ? e.krw === r.krw || e.krw + e.fee === r.krw : e.amount === r.amount));
}
function csv(t) {
  t = String(t).replace(/^\ufeff/, ''); const first = t.split(/\r?\n/, 1)[0], sep = [',', '\t', ';'].sort((a, b) => first.split(b).length - first.split(a).length)[0], rows = []; let r = [], v = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; } else if (c === '"' && !v) q = true; else if (c === sep) { r.push(v); v = ''; } else if (c === '\n') { r.push(v.replace(/\r$/, '')); rows.push(r); r = []; v = ''; } else v += c; }
  if (v || r.length) { r.push(v.replace(/\r$/, '')); rows.push(r); } return rows.filter(x => x.some(y => y.trim()));
}
root.GKSDocs = { kindOf, fromText, fromRows, already, csv, dateIn, typeOf };
})(typeof window === 'undefined' ? globalThis : window);
