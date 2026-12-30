// The assistant's rules: what a question means, exact answers from the user's own records, and the check on every number an
// AI model writes. No screen, storage or network code, so every rule can be tested directly.
(root => {
'use strict';
const S = root.GKSStats, P = root.GKSPay;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NE_MONTHS = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'];
const DAYS = { en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], ko: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'], ne: ['आइतबार', 'सोमबार', 'मङ्गलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'] };
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0), pad = n => String(n).padStart(2, '0');
const won = n => { n = Math.round(n || 0); return (n < 0 ? '−' : '') + '₩' + Math.abs(n).toLocaleString('en-US'); };
const plain = n => Number(Number(n).toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = n => (Math.round(n * 10) / 10) + '%';
const hrs = m => plain(m / 60) + ' h';

/* ---------- language, dates and amounts in a sentence ---------- */
const ROMAN_NE = /\b(kati|kharcha?|mahina|yo|mero|maile|pathae|bachat|paisa|talab|kamae|kasari|kun|garna|sakchhu|sakchu)\b/i;
const langOf = t => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(t) ? 'ko' : /[ऀ-ॿ]/.test(t) ? 'ne' : (t.match(new RegExp(ROMAN_NE, 'gi')) || []).length > 1 ? 'ne' : 'en';
const digits = t => t.replace(/[०-९]/g, c => c.charCodeAt(0) - 0x966).replace(/[０-９]/g, c => c.charCodeAt(0) - 0xFF10);
const clean = t => digits(String(t || '')).toLowerCase().replace(/[“”‘’]/g, "'").replace(/\s+/g, ' ').trim();
const lastDay = ym => ym + '-' + pad(S.daysIn(ym));
const shift = (ym, n) => P.shiftMonth(ym, n);

function monthP(ym) { const y = ym.slice(0, 4), m = +ym.slice(5) - 1; return { kind: 'month', ym, from: ym + '-01', to: lastDay(ym), en: MONTHS[m] + ' ' + y, ko: y + '년 ' + (m + 1) + '월', ne: NE_MONTHS[m] + ' ' + y }; }
function yearP(y) { y = String(y); return { kind: 'year', year: y, from: y + '-01-01', to: y + '-12-31', en: y, ko: y + '년', ne: 'सन् ' + y }; }
function dayP(d) { const w = P.dow(d); return { kind: 'day', from: d, to: d, en: dateText(d, 'en'), ko: dateText(d, 'ko'), ne: dateText(d, 'ne'), w }; }
function weekP(d) { const a = S.monday(d), b = S.add(a, 6); return { kind: 'week', from: a, to: b, en: 'the week of ' + a, ko: a + '부터 1주', ne: a + ' को हप्ता' }; }
const allP = () => ({ kind: 'all', from: '', to: '', en: 'all time', ko: '전체 기간', ne: 'सुरुदेखि अहिलेसम्म' });
function dateText(d, lang = 'en') {
  const w = DAYS[lang][P.dow(d)], y = d.slice(0, 4), m = +d.slice(5, 7), n = +d.slice(8);
  return lang === 'ko' ? `${y}년 ${m}월 ${n}일 ${w}` : lang === 'ne' ? `${n} ${NE_MONTHS[m - 1]} ${y}, ${w}` : `${w}, ${n} ${MONTHS[m - 1]} ${y}`;
}
const realDate = (y, m, d) => { const s = y + '-' + pad(m) + '-' + pad(d), t = new Date(s + 'T00:00:00Z'); return !isNaN(t) && t.toISOString().slice(0, 10) === s ? s : ''; };

const MN = MONTHS.map(m => m.toLowerCase()), MRE = MN.map((m, i) => i === 4 ? 'may' : m + '|' + m.slice(0, 3) + (i === 8 ? '|sept' : '')).join('|');
const monthNo = w => { const i = MN.findIndex(m => m.startsWith(w.slice(0, 3))); return i + 1; };
// Finds every date or period in a sentence, in reading order, and returns the sentence without them.
function periods(text, today) {
  const now = today.slice(0, 7), y = +today.slice(0, 4), found = []; let rest = text;
  const take = (re, f) => { rest = rest.replace(re, (...a) => { const p = f(...a); if (!p) return a[0]; const at = a[a.length - 2]; found.push({ at, p }); return ' '.repeat(a[0].length); }); };
  const recent = m => monthP((m > +now.slice(5) ? y - 1 : y) + '-' + pad(m));
  take(/\b(20\d\d|19\d\d)[-./](\d{1,2})[-./](\d{1,2})\b/g, (_, a, b, c) => { const d = realDate(a, b, c); return d && dayP(d); });
  take(/(20\d\d)\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, (_, a, b, c) => { const d = realDate(a, b, c); return d && dayP(d); });
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MRE})\\.?,? ?(20\\d\\d)?\\b`, 'g'), (_, d, m, yy) => { const mm = monthNo(m), x = realDate(yy || recent(mm).ym.slice(0, 4), mm, d); return x && dayP(x); });
  take(new RegExp(`\\b(${MRE})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (20\\d\\d))?\\b(?!\\d)`, 'g'), (_, m, d, yy) => { const mm = monthNo(m), x = realDate(yy || recent(mm).ym.slice(0, 4), mm, d); return x && dayP(x); });
  take(/(?:(20\d\d)\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, (_, a, b, c) => { const x = +b <= 12 && realDate(a || recent(+b).ym.slice(0, 4), b, c); return x && dayP(x); });
  take(/(20\d\d)\s*년\s*(\d{1,2})\s*월/g, (_, a, b) => +b > 0 && +b < 13 && monthP(a + '-' + pad(b)));
  take(/\b(20\d\d)-(0[1-9]|1[0-2])\b/g, (_, a, b) => monthP(a + '-' + b));
  take(new RegExp(`\\b(${MRE})\\.?,? (20\\d\\d)\\b`, 'g'), (_, m, a) => monthP(a + '-' + pad(monthNo(m))));
  take(new RegExp(`\\b(20\\d\\d) (${MRE})\\b`, 'g'), (_, a, m) => monthP(a + '-' + pad(monthNo(m))));
  NE_MONTHS.forEach((n, i) => take(new RegExp(`(?:(20\\d\\d)\\s*(?:को\\s*)?)?(?<![ऀ-ॿ])${n}(?![ऀ-ॿ])(?:\\s*(20\\d\\d))?`, 'g'), (_, a, b) => a || b ? monthP((a || b) + '-' + pad(i + 1)) : recent(i + 1)));
  take(/(?<!\d)(\d{1,2})\s*월(?!급)/g, (_, b) => +b > 0 && +b < 13 && recent(+b));
  take(/(?:last|past|recent|최근|지난|पछिल्लो|पछिल्ला)\s*(\d{1,2})\s*(?:months?|개월|महिना)/g, (_, n) => ({ kind: 'range', from: shift(now, 1 - n) + '-01', to: today, en: 'the last ' + n + ' months', ko: '최근 ' + n + '개월', ne: 'पछिल्लो ' + n + ' महिना' }));
  take(/\b(?:this|current) month\b|이번\s?달|이달|यो महिना|यस महिना|\byo mahina\b/g, () => monthP(now));
  take(/\b(?:last|previous) month\b|지난\s?달|저번\s?달|गत महिना|अघिल्लो महिना|\bgata mahina\b/g, () => monthP(shift(now, -1)));
  take(/\bnext month\b|다음\s?달|अर्को महिना/g, () => monthP(shift(now, 1)));
  take(/\b(?:this|current) week\b|이번\s?주(?!휴)|यो हप्ता|यस हप्ता|\byo hapta\b/g, () => weekP(today));
  take(/\b(?:last|previous) week\b|지난\s?주(?!휴)|저번\s?주(?!휴)|गत हप्ता|अघिल्लो हप्ता/g, () => weekP(S.add(today, -7)));
  take(/\b(?:this|current) year\b|올해|금년|यो वर्ष|यस वर्ष|यो साल/g, () => yearP(y));
  take(/\b(?:last|previous) year\b|작년|지난해|गत वर्ष|अघिल्लो वर्ष|पोहोर/g, () => yearP(y - 1));
  take(/\btoday\b|오늘|आज/g, () => dayP(today));
  take(/\byesterday\b|어제|हिजो/g, () => dayP(S.add(today, -1)));
  take(new RegExp(`(?:\\b(?:in|for|during|of|and|vs|versus|with|than|to|compare|from|since)\\s+)(${MRE})\\b(?! i\\b)`, 'g'), (_, m) => recent(monthNo(m)));
  take(new RegExp(`\\b(${MN.filter(m => m !== 'may' && m !== 'march').join('|')})\\b`, 'g'), (_, m) => recent(monthNo(m)));
  take(/(?<![\d,.])(20[0-4]\d)(?:\s*년|\s*(?:को|मा))?(?![\d,./-]*\d)(?!\s*(?:won|원|krw|npr))/g, (_, a) => yearP(a));
  take(/\ball[- ]?time\b|\bso far\b|\bin total since\b|\bever\b|\boverall\b|지금까지|전체 기간|여태|अहिलेसम्म|हालसम्म|\bahile samma\b/g, () => allP());
  return { list: found.sort((a, b) => a.at - b.at).map(f => f.p), rest: rest.replace(/\s+/g, ' ').trim() };
}
// Amounts such as 12,000, ₩12,000, 12k, 1.5 million, 3만 5천, 41만 2,300원
function amounts(text) {
  const out = [], t = digits(text);
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(억|만|천|k\b|thousand\b|million\b|lakh\b|लाख|हजार)?(?:\s*(\d[\d,]*)\s*(천)?)?/gi; let m;
  while ((m = re.exec(t))) {
    const base = Number(m[1].replace(/,/g, '')), u = (m[2] || '').toLowerCase(); if (!Number.isFinite(base)) continue;
    const by = { '억': 1e8, '만': 1e4, '천': 1e3, k: 1e3, thousand: 1e3, million: 1e6, lakh: 1e5, 'लाख': 1e5, 'हजार': 1e3 }[u] || 1; let v = base * by, end = m[0].length;
    if (m[3]) { const more = Number(m[3].replace(/,/g, '')) * (m[4] ? 1e3 : 1); if (by >= 1e4 && u !== 'million' && u !== 'lakh' && more < by) v += more; else { end = m[0].length - m[0].replace(/^\d[\d,]*(?:\.\d+)?\s*(?:억|만|천|k|thousand|million|lakh|लाख|हजार)?/i, '').length; re.lastIndex = m.index + end; } }
    out.push({ v: Math.round(v * 1e6) / 1e6, at: m.index, text: t.substr(m.index, end).trim(), unit: u });
  }
  return out;
}

/* ---------- what is being asked ---------- */
const CATWORDS = [
  ['Housing & utilities', /\brent\b|housing|utilit|electric|gas bill|water bill|월세|주거|전기|가스비|공과금|भाडा|घरभाडा|बिजुली/],
  ['Food & groceries', /\bfood|grocer|\beat|meal|lunch|dinner|breakfast|restaurant|coffee|cafe|snack|식비|음식|밥|점심|저녁|식료품|카페|커피|खाना|खाजा|किराना|khana/],
  ['Transportation', /transport|\bbus\b|subway|metro|taxi|train|ktx|교통|버스|지하철|택시|기차|यातायात|बस भाडा|ट्याक्सी/],
  ['Communication & digital', /phone bill|\bphone\b|internet|subscription|mobile plan|통신|휴대폰|핸드폰|인터넷|구독|फोन|इन्टरनेट/],
  ['Architecture & education', /architect|education|tuition|\bbooks?\b|study|\bmodel(l)?ing materials|school|교육|학비|등록금|교재|건축|책|शिक्षा|किताब|पढाइ/],
  ['Personal care & household', /household|toiletr|haircut|cosmetic|laundry|생활용품|미용|세탁|कपाल|घरायसी/],
  ['Health & fitness', /health|medic|hospital|pharmac|\bgym\b|dentist|건강|병원|약국|약값|헬스|स्वास्थ्य|औषधि|अस्पताल/],
  ['Personal & lifestyle', /cloth|shopping|movie|entertain|gift|hobby|옷|쇼핑|영화|선물|취미|लुगा|किनमेल|उपहार/],
  ['Foreign student & administration', /\bvisa\b|immigration|passport|document fee|비자|외국인등록|여권|भिसा|राहदानी/],
  ['Financial obligations', /\bloan\b|\bdebt\b|insurance|\btax\b|대출|보험|세금|ऋण|बीमा|कर तिर्/]];
const RE = {
  compare: /compar|versus|\bvs\b|differen|(more|less|higher|lower)\b.* than|비교|차이|보다|तुलना|फरक|(?<!सबै)भन्दा/,
  holiday: /주휴|weekly (?:paid )?holiday|holiday (?:allowance|pay)|साप्ताहिक (?:बिदा|भत्ता|छुट्टी)|juhyu/,
  overtime: /overtime|연장\s?(?:근로|수당|근무)|야근|ओभरटाइम/,
  minimum: /minimum wage|최저\s?(?:임금|시급)|न्यूनतम (?:तलब|ज्याला|पारिश्रमिक)/,
  salary: /salary|\bwages?\b|payroll|pay ?check|\bmy pay\b|part[- ]?time|\bjob\b|\bhours\b.*\bwork|\bwork(ed)?\b.*\bhours\b|급여|월급|주급|시급|알바|근무|तलब|ज्याला|काम|talab/,
  when: /\bwhen\b|which (?:day|date|month)|what (?:day|date)|\bdates?\b|arriv|언제|며칠|무슨 요일|날짜|입금일|कहिले|कुन (?:दिन|मिति|महिना)|मिति|kahile/,
  remit: /remit|\bsen[dt]\b.*\b(?:nepal|home|family|mom|mum|mother|father|dad|parents|brother|sister|wife|husband|abroad)|\bsent (?:to|home)|\bnepal\b|송금|보낸|보냈|부친|네팔|रेमिट|पठाए|पठाउ|पठाको|नेपाल|pathae/,
  top: /highest|biggest|\bmost\b|\btop\b|largest|main expense|where .*(?:money|cash).*(?:go|goes|going|went|disappear)|가장 (?:많이|큰)|제일 (?:많이|큰)|어디에.*(?:썼|쓰)|सबैभन्दा|sabai ?bhanda/,
  cansave: /how much (?:more )?(?:can|could|should|will) i (?:still )?(?:save|put (?:aside|away))|(?:can|able to) (?:save|put (?:anything|something|money) (?:aside|away))|얼마(?:나|를)?.*(?:저축|모을|아낄).*(?:수|있)|(?:कति )?बचत (?:गर्न )?सक|bachat garna sak/,
  budget: /budget|allocat|예산|배분|बजेट|बाँडफाँट/,
  safe: /safe to spend|left to spend|(?:money|much).*\bleft\b|remaining|can i (?:still )?(?:spend|afford)|남은|남았|더 쓸 수|써도 돼|써도 되|बाँकी|baki/,
  savings: /\bsav(?:e|ed|ing|ings)\b|put (?:aside|away)|저축|모은|모았|बचत|bachat/,
  rate: /rate|percent|%|비율|률|दर|प्रतिशत/,
  goals: /\bgoals?\b|target|how close am i|목표|लक्ष्य/,
  spending: /\bspen[dt]|spending|expens|\bcosts?\b|지출|썼|쓴|사용|खर्च|\bkharcha?\b/,
  income: /income|scholarship|stipend|\bgks\b|\bgrant\b|\bearn|receiv|수입|장학금|벌었|들어온|받은 돈|आम्दानी|छात्रवृत्ति|कमाइ|कमाए|kamae/,
  gks: /scholarship|stipend|\bgks\b|\bgrant\b|장학금|छात्रवृत्ति/,
  kpass: /k-?pass|케이패스|k패스/,
  help: /^(?:help(?: me)?[.!?]*$|(?:hi|hello|hey|namaste)\b)|^(?:안녕|नमस्ते|नमस्कार)|what can you (?:do|help)|뭐\s?할 수|무엇을 할 수|도와|के गर्न सक/,
  summary: /\bsummar(?:y|ise|ize)\b|\boverview\b|how am i doing|financial (?:health|status|situation|report)|요약|재정 상태|현황|सारांश|आर्थिक अवस्था/,
  explain: /what (?:is|are|does)|what's|explain|understand|meaning|\bmean\b|how (?:does|do|to|can)|\bwhy\b|teach|learn|tell me about|difference between|뭐야|뭐예요|무엇|설명|이란|알려|어떻게|왜|के हो|भनेको|बुझ|सिक|कसरी|किन|kasari/,
  mine: /\bmy\b|\bi\b|\bme\b|\bmine\b|내|제\b|나의|मेरो|मैले|\bmero\b|\bmaile\b/,
  ask: /\?|how much|how many|what|which|when|where|show|calculate|find|compare|tell|얼마|몇|언제|어디|보여|계산|알려|कति|कहिले|कहाँ|कुन|देखाउ|kati/,
  del: /\bdelete\b|\bremove\b|\berase\b|삭제|지워|मेटाउ|हटाउ/,
  edit: /\bedit\b|\bchange\b|\bcorrect\b|\bfix\b|수정|고쳐|바꿔|सच्याउ|परिवर्तन/,
  convert: /convert|exchange|환전|환율|바꾸면|in (?:krw|won|npr|rupees?|usd|dollars?|euros?)|to (?:krw|won|npr|rupees?|usd|dollars?)|साट|कति रुपैयाँ|कति वोन/,
  compound: /compound|복리|चक्रवृद्धि/,
  add: /^(?:please )?(?:add|record|log|note|enter|save|put)\b|\bi (?:just )?(?:spent|paid|bought|sent|received|got|saved)\b|기록|추가해|입력해|थप|राख्नुहोस्|लेख/,
  open: /^(?:open|go to|take me to|show me the page|show the)\b|열어|화면|खोल/
};
const PAGES = [['Income', /income|수입|आम्दानी/], ['Job', /\bjob\b|salary|알바|급여|काम/], ['Transactions', /transaction|거래|कारोबार/], ['History', /histor|기록|इतिहास/], ['Analytics', /analytic|statistic|분석|통계|विश्लेषण/], ['Nepal', /nepal|remit|네팔|송금|नेपाल/], ['Savings', /saving|저축|बचत/], ['Accounts', /account|bank|계좌|खाता|बैंक/], ['Reports', /report|backup|보고서|रिपोर्ट/], ['Transport', /transport|k-?pass|교통/], ['Settings', /setting|설정|सेटिङ/]];
const CUR = [['KRW', /krw|won\b|원|₩|वोन/], ['NPR', /npr|rupee|루피|रुपैयाँ|rs\.?\b|rupaiya/], ['USD', /usd|dollar|\$|달러|डलर/], ['EUR', /eur|€|유로/], ['JPY', /jpy|yen|엔화/], ['INR', /inr|indian rupee/]];

function parse(text, today, names = [], prev = null) {
  const t = clean(text), { list, rest } = periods(t, today), is = k => RE[k].test(t), lang = langOf(text), nums = amounts(rest).filter(a => a.v > 0), p = list[0] || null;
  const cat = (CATWORDS.find(([, re]) => re.test(rest)) || [])[0] || '', person = names.filter(n => n && n.length > 1 && new RegExp('(^|[^a-z])' + n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(t)).sort((a, b) => b.length - a.length)[0] || '';
  const metric = is('remit') || person ? 'remit' : is('savings') ? 'saved' : is('income') || is('salary') ? 'income' : 'expenses';
  const out = (tool, args = {}) => ({ tool, lang, period: p, periods: list, cat, person, ...args });
  if (!t) return null;
  // Words that show that a question is about the user's records. "Compare Seoul and Daegu" is not.
  const records = list.length || is('spending') || is('income') || is('salary') || is('remit') || is('budget') || is('goals') || person || /financ|money|record|transaction|\blast (?:one|entry)\b|재정|가계|기록|거래|돈|마지막|최근|आर्थिक|पैसा|रेकर्ड|अन्तिम|पछिल्लो/.test(t), saved = is('savings') && !/\bsav\w*\b.*\b(?:files?|photos?|pictures?|documents?|drawings?|time|life|lives|energy|electricity|water|battery|contacts?|work)\b/.test(t);
  const sumOnly = t.replace(/=|\?|what is|what's|calculate|얼마|계산해?|कति/g, ' ').trim();
  if (/^[\d\s.,+\-*/×÷x()%]+$/.test(sumOnly) && /\d\s*[+\-*/×÷x]\s*[\d(]/.test(sumOnly)) return out('math', { expr: sumOnly });
  const of = /(\d+(?:\.\d+)?)\s*(?:%|percent|퍼센트|प्रतिशत)\s*(?:of|의|को)?\s*/.exec(rest) || /([\d,.]+)\s*(?:원)?\s*(?:의|को)\s*(\d+(?:\.\d+)?)\s*(?:%|퍼센트|प्रतिशत)/.exec(rest);
  if (is('compound') && nums.length >= 2) { const c = compoundArgs(rest); if (c) return out('compound', c); }
  if (of && nums.length === 2 && !is('compound') && !is('add')) { const a = +of[1], b = nums.map(n => n.v).find(v => v !== a) ?? a; return out('math', { expr: a + '% × ' + b, share: a, base: b }); }
  if (is('del') && !is('explain') && (records || saved || nums.length || cat && !/\bhow\b|photo|file|\bapps?\b|message|사진|파일|फोटो/.test(t))) return out('delete', { kind: kindOf(t), amount: (nums[0] || {}).v || 0 });
  if (is('edit') && !is('explain') && /record|expense|remit|income|saving|last|transaction|기록|지출|마지막|최근|송금|수입|रेकर्ड|खर्च|अन्तिम/.test(t)) return out('edit', { kind: kindOf(t), amount: (nums[0] || {}).v || 0 });
  const cur = CUR.filter(([, re]) => re.test(rest)).map(([c]) => c);
  if (is('convert') && nums.length && cur.length) { const at = c => rest.search(CUR.find(x => x[0] === c)[1]), l = [...new Set(cur)].sort((a, b) => at(a) - at(b)); return out('convert', { amount: nums[0].v, from: l.length > 1 ? l[0] : l[0] === 'KRW' ? 'KRW' : /\b(?:in|to)\b/.test(rest) && at(l[0]) > nums[0].at + 14 ? 'KRW' : l[0], to: l[1] || (l[0] === 'KRW' ? 'NPR' : /\b(?:in|to)\b/.test(rest) && at(l[0]) > nums[0].at + 14 ? l[0] : 'KRW') }); }
  const hours = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h\b|시간|घण्टा|ghanta)/.exec(rest), wage = nums.map(n => n.v).find(v => v >= 5000 && v < 200000);
  if (hours && (is('salary') || is('holiday') || is('overtime') || wage || /week|주|हप्ता/.test(t)) && !is('explain')) return out('wage', { hours: +hours[1], wage: wage || 0, monthly: /month|한\s?달|महिना/.test(t) });
  if (is('add') && nums.length && !/how much|얼마|कति|\?/.test(t)) return out('add', { kind: kindOf(t) || 'tx', amount: nums.sort((a, b) => b.v - a.v)[0].v, to: person || (/\bto (?:my )?([a-z]+)\b/.exec(rest) || [])[1] || '', raw: text });
  if (is('holiday') && !(is('explain') && !is('mine'))) return out('holiday');
  if (is('overtime') && !(is('explain') && !is('mine'))) return out('salary', { focus: 'overtime' });
  if (is('minimum')) return out('minimum');
  if (is('when') && (is('income') || is('salary') || is('remit')) && !is('spending')) return is('remit') && !is('income') ? out('remit', { focus: 'dates' }) : out('paydates', { kind: is('gks') ? 'gks' : is('salary') ? 'job' : '' });
  if (is('open') && !is('ask')) { const g = PAGES.find(([, re]) => re.test(t)); if (g) return out('open', { page: g[0] }); }
  if (is('help') && t.length < 60 && !is('spending')) return out('help');
  if (is('compare') && (list.length > 1 || is('mine') || is('ask')) && (records || saved || cat && !/\bbooks?\b|school|책/.test(t)) && !/difference between/.test(t)) return out('compare', { metric });
  if (is('summary') && (records || is('mine') || t.length < 22 || /financial|재정|आर्थिक/.test(t)) && !/file|document|receipt|slip|contract|statement|pdf|파일|문서|영수증|명세서|계약서|फाइल|कागज|रसिद/.test(t)) return out('summary');
  const wantsIdea = is('explain') && !is('mine') && !list.length && !person;
  if (wantsIdea) return null;
  if (is('compound')) return null;
  if (is('cansave')) return out('cansave');
  if (is('top') && !is('income')) return out('top');
  if (is('goals') && (is('mine') || saved || list.length || t.length < 26 || /how close|progress|reach|얼마|कति/.test(t))) return out('goals');
  if (is('kpass')) return out('kpass');
  if (is('budget')) return out('budget');
  if (is('remit') || person) return out('remit');
  if (is('safe') && !saved) return out('safe');
  if (saved) return out('savings', { focus: is('rate') ? 'rate' : '' });
  if (is('spending') || (cat && (p || is('ask') && (/how much|total|paid|\bpay\b|얼마|총|कति|जम्मा/.test(t))) && !is('explain'))) return out('spending');
  if (is('salary')) return out('salary', { weekly: /week|주급|साप्ताहिक|हप्ता/.test(t) });
  if (is('income')) return out('income', { kind: is('gks') ? 'gks' : '' });
  // "and last year?" continues the question before it
  if (prev && (p || cat) && t.length < 40) return { ...prev, lang, period: p || prev.period, periods: list.length ? list : prev.periods, cat: cat || prev.cat };
  return null;
}
const kindOf = t => /remit|\bsent\b|\bsend\b|nepal|송금|보냈|보낸|पठा/.test(t) ? 'remit' : /income|scholarship|receiv|\bgot\b|salary|수입|장학금|받았|급여|आम्दानी|पाए|छात्रवृत्ति/.test(t) ? 'inc' : /\bsav(e|ed|ing)|저축|बचत/.test(t) && !/^save\b.*(?:expense|spent)/.test(t) ? 'savings' : /expens|spen[dt]|paid|bought|지출|썼|샀|खर्च|किन/.test(t) ? 'tx' : '';
function compoundArgs(t) {
  const r = /(\d+(?:\.\d+)?)\s*(?:%|percent|퍼센트|प्रतिशत)/.exec(t), y = /(\d+(?:\.\d+)?)\s*(?:years?|yrs?|년|वर्ष|साल)/.exec(t); if (!r || !y) return null;
  const used = [r.index, y.index], l = amounts(t).filter(a => !used.includes(a.at)), monthly = /(?:per|every|each|a) month|monthly|매달|매월|प्रति महिना|हरेक महिना/.test(t);
  if (!l.length) return null; const start = l.length > 1 || !monthly ? l[0].v : 0, add = monthly ? l[l.length - 1].v : 0; return { start, add, rate: +r[1], years: +y[1] };
}

/* ---------- exact answers ----------
 c is what the app provides: data, rows, today, plan(ym), calc(ym), week(job, day), month(job, ym), goals, savedTotal, rate(cur), recommend(income) */
const L = {
  ko: { 'Total spent': '총 지출', Records: '기록 수', 'After K-Pass': 'K-Pass 환급 후', Change: '변화', 'Sent to family': '보낸 금액', 'Transfer fees': '송금 수수료', 'Total with fees': '수수료 포함 합계', Transfers: '송금 횟수', Average: '평균', 'Last transfer': '마지막 송금', 'Paid hours': '유급 시간', 'Regular wages': '기본급', 'Overtime and night extra': '연장·야간 가산', '주휴수당': '주휴수당', 'Gross pay': '세전 급여', Deductions: '공제', 'Expected net pay': '예상 실수령액', Workplace: '근무지', Status: '상태', 'Contract hours a week': '주 소정근로시간', 'Hourly wage': '시급', Saved: '저축', Withdrawn: '인출', 'Saved, net': '순저축', Income: '수입', 'Savings rate': '저축률', 'Total saved now': '현재 총저축', 'Already spent': '이미 쓴 금액', 'Living budget': '생활비 예산', 'Family remittance': '가족 송금', 'Already saved': '이미 저축한 금액', 'Savings target': '저축 목표', 'GKS scholarship': 'GKS 장학금', 'Part-time salary': '아르바이트 급여', 'Other income': '기타 수입', Result: '결과', Rate: '환율', 'Rate from': '환율 출처', 'Weekly pay': '주급', 'Average month': '월 평균', 'Money left': '남은 돈', 'Safe to spend': '써도 되는 돈', 'Paid in': '넣은 원금', Growth: '늘어난 금액', 'Usual day': '보통 들어오는 날', 'Earliest and latest day': '가장 빠른 날과 늦은 날' },
  ne: { 'Total spent': 'कुल खर्च', Records: 'रेकर्ड', 'After K-Pass': 'K-Pass पछि', Change: 'फरक', 'Sent to family': 'पठाएको रकम', 'Transfer fees': 'पठाउने शुल्क', 'Total with fees': 'शुल्कसहित जम्मा', Transfers: 'कति पटक', Average: 'औसत', 'Last transfer': 'पछिल्लो पटक', 'Paid hours': 'तलब पाउने घण्टा', 'Regular wages': 'आधारभूत तलब', 'Overtime and night extra': 'ओभरटाइम र रातिको थप', 'Gross pay': 'कुल तलब', Deductions: 'कट्टी', 'Expected net pay': 'हातमा आउने अनुमानित तलब', Workplace: 'काम गर्ने ठाउँ', Status: 'अवस्था', 'Contract hours a week': 'सम्झौताको साप्ताहिक घण्टा', 'Hourly wage': 'प्रति घण्टा ज्याला', Saved: 'बचत', Withdrawn: 'झिकेको', 'Saved, net': 'खुद बचत', Income: 'आम्दानी', 'Savings rate': 'बचत दर', 'Total saved now': 'अहिलेको कुल बचत', 'Already spent': 'खर्च भइसकेको', 'Living budget': 'जीवनयापन बजेट', 'Family remittance': 'परिवारलाई पठाउने', 'Already saved': 'बचत भइसकेको', 'Savings target': 'बचत लक्ष्य', 'GKS scholarship': 'GKS छात्रवृत्ति', 'Part-time salary': 'पार्ट-टाइम तलब', 'Other income': 'अन्य आम्दानी', Result: 'नतिजा', Rate: 'विनिमय दर', 'Rate from': 'दरको स्रोत', 'Weekly pay': 'साप्ताहिक तलब', 'Average month': 'औसत महिना', 'Money left': 'बाँकी पैसा', 'Safe to spend': 'खर्च गर्न सकिने', 'Paid in': 'राखेको रकम', Growth: 'बढेको रकम', 'Usual day': 'प्रायः आउने दिन', 'Earliest and latest day': 'सबैभन्दा चाँडो र ढिलो दिन' }
};
const label = (k, lang) => (L[lang] || {})[k] || k;
const HOLIDAY = { yes: { en: 'eligible', ko: '받을 수 있음', ne: 'योग्य' }, no: { en: 'not eligible', ko: '대상 아님', ne: 'योग्य छैन' }, check: { en: 'needs checking', ko: '확인 필요', ne: 'जाँच गर्नुपर्ने' } };

function run(q, c) {
  const lang = q.lang, now = c.today.slice(0, 7), cap = p => p.to && p.to > c.today ? { ...p, to: c.today } : p;
  const res = (say, lines = [], x = {}) => ({ tool: q.tool, lang, say: say[lang], lines: lines.filter(Boolean).map(([k, v]) => [label(k, lang), v]), notes: [], ...x });
  const pick = (p, f = {}) => S.filter(c.rows, { from: p.from, to: p.to, ...f }), none = (p, what) => res({ en: `There are no ${what.en} records for ${p.en}.`, ko: `${p.ko}에는 ${what.ko} 기록이 없습니다.`, ne: `${p.ne} मा ${what.ne} को रेकर्ड छैन।` }, [], { empty: true });
  const gapNote = p => { if (p.kind === 'day' || p.kind === 'week') return []; const g = S.coverage(pick(p), p.from, p.to, c.today); return g.have.length && g.missing.length ? [{ en: `${g.missing.length} of ${g.all.length} months have no records, so the real total may be higher.`, ko: `${g.all.length}개월 중 ${g.missing.length}개월은 기록이 없어 실제 금액은 더 클 수 있습니다.`, ne: `${g.all.length} मध्ये ${g.missing.length} महिनाको रेकर्ड छैन, त्यसैले वास्तविक रकम बढी हुन सक्छ।` }[lang]] : []; };
  /* Charts use the same exact figures. `rows` says which lines the chart already shows. */
  const CH = { where: { en: 'Where the money went', ko: '지출 항목', ne: 'पैसा कहाँ गयो' }, month: { en: 'By month', ko: '월별', ne: 'महिना अनुसार' }, flow: { en: 'How your income was used', ko: '수입 사용 내역', ne: 'आम्दानी कसरी प्रयोग भयो' }, goals: { en: 'Goals', ko: '목표', ne: 'लक्ष्य' }, plan: { en: 'Suggested budget', ko: '추천 예산', ne: 'सुझाव बजेट' }, grow: { en: 'Growth over the years', ko: '연도별 증가', ne: 'वर्षअनुसार वृद्धि' }, diff: { en: 'Side by side', ko: '비교', ne: 'तुलना' } };
  const bars = (title, l, from) => l.length > 1 ? { kind: 'bars', title: CH[title][lang], items: l.map(([n, v, t]) => ({ n, v, t: t || won(v) })), rows: from === undefined ? null : [from, from + l.length] } : null;
  // One column a month, with the empty months in between. At most the last 24.
  const byMonth = (l, f) => { if (!l.length) return null; const by = {}; l.forEach(x => { const k = x.date.slice(0, 7); by[k] = (by[k] || 0) + f(x); }); const all = [], end = l.reduce((m, x) => (x.date > m ? x.date : m), '').slice(0, 7); for (let k = l.reduce((m, x) => (x.date < m ? x.date : m), '9999').slice(0, 7); k <= end; k = shift(k, 1)) all.push(k); const m = all.slice(-24), many = new Set(m.map(k => k.slice(0, 4))).size > 1; return m.length > 1 ? { kind: 'cols', title: CH.month[lang], items: m.map(k => ({ n: many ? k.slice(2, 4) + '.' + Number(k.slice(5)) : lang === 'ko' ? Number(k.slice(5)) + '월' : lang === 'en' ? monthP(k).en.slice(0, 3) : String(Number(k.slice(5))), full: monthP(k)[lang], v: by[k] || 0, t: won(by[k] || 0) })) } : null; };
  const T = {
    summary() {
      const p = q.period && q.period.kind !== 'day' && q.period.kind !== 'week' ? q.period : monthP(now), l = pick(p), t = S.totals(l), k = p.kind === 'month' && p.ym >= '2027-01' ? c.calc(p.ym) : null; if (!l.length && !(k && k.income)) return none(p, { en: 'financial', ko: '금융', ne: 'आर्थिक' });
      const f = k ? { income: k.income, spent: k.net, home: k.remitted + k.others, saved: k.saved } : { income: t.income, spent: t.expenses - (t.reimb || 0), home: t.remit, saved: t.saved }, left = f.income - f.spent - f.home - f.saved, top = S.breakdown(l, 'cat').slice(0, 3), share = v => (f.income > 0 ? ' · ' + pct(v / f.income * 100) : ''), parts = [['Already spent', f.spent], ['Family remittance', f.home], ['Saved, net', f.saved], ['Money left', left]];
      return res({ en: `Your summary for ${p.en}: income ${won(f.income)}, spent ${won(f.spent)}, sent home ${won(f.home)}, saved ${won(f.saved)}. ${left >= 0 ? won(left) + ' is left.' : 'That is ' + won(-left) + ' more than your income.'}`, ko: `${p.ko} 요약: 수입 ${won(f.income)}, 지출 ${won(f.spent)}, 가족 송금 ${won(f.home)}, 저축 ${won(f.saved)}. ${left >= 0 ? won(left) + ' 남았습니다.' : '수입보다 ' + won(-left) + ' 더 썼습니다.'}`, ne: `${p.ne} को सारांश: आम्दानी ${won(f.income)}, खर्च ${won(f.spent)}, घर पठाएको ${won(f.home)}, बचत ${won(f.saved)}। ${left >= 0 ? won(left) + ' बाँकी छ।' : 'यो आम्दानीभन्दा ' + won(-left) + ' बढी हो।'}` },
        [['Income', won(f.income)], ...parts.map(([n, v]) => [n, won(v) + share(v)]), ...top.map(x => [x.name, won(x.won) + ' · ' + pct(x.share)])], { notes: gapNote(p), page: 'Analytics', chart: f.income > 0 && parts.every(x => x[1] >= 0) ? { kind: 'split', title: CH.flow[lang], items: parts.map(([n, v]) => ({ n: label(n, lang), v, t: won(v) + share(v) })), rows: [1, 5] } : null });
    },
    spending() {
      const p = q.period || monthP(now), l = pick(p, { type: 'Expense', cat: q.cat }), W = { en: q.cat ? q.cat : 'expense', ko: q.cat ? q.cat : '지출', ne: q.cat ? q.cat : 'खर्च' }; if (!l.length) return none(p, W);
      const v = sum(l, r => r.won), k = q.cat ? 0 : sum(pick(p, { type: 'Reimbursement' }), r => r.won), top = S.breakdown(l, q.cat ? 'sub' : 'cat').slice(0, 5), on = q.cat ? { en: ' on ' + q.cat, ko: ' ' + q.cat + '에', ne: ' ' + q.cat + ' मा' } : { en: '', ko: '', ne: '' };
      return res({ en: `You spent ${won(v)}${on.en} in ${p.en}.`, ko: `${p.ko}${on.ko} ${won(v)}을 썼습니다.`, ne: `${p.ne} मा तपाईंले${on.ne} ${won(v)} खर्च गर्नुभयो।` }, [['Total spent', won(v)], ['Records', l.length], k && ['After K-Pass', won(v - k)], ...top.map(x => [x.name || 'Other', won(x.won) + ' · ' + pct(x.share)])], { notes: gapNote(p), page: 'Analytics', chart: p.kind === 'year' || p.kind === 'all' || q.cat ? byMonth(l, r => r.won) || bars('where', top.map(x => [x.name || 'Other', x.won, won(x.won) + ' · ' + pct(x.share)]), k ? 3 : 2) : bars('where', top.map(x => [x.name || 'Other', x.won, won(x.won) + ' · ' + pct(x.share)]), k ? 3 : 2) });
    },
    top() {
      const p = q.period || monthP(now), b = S.breakdown(pick(p)); if (!b.length) return none(p, { en: 'expense', ko: '지출', ne: 'खर्च' }); const x = b[0];
      return res({ en: `Your highest spending category in ${p.en} is ${x.name}: ${won(x.won)}, ${pct(x.share)} of your spending.`, ko: `${p.ko}에 가장 많이 쓴 항목은 ${x.name}이며 ${won(x.won)}, 전체의 ${pct(x.share)}입니다.`, ne: `${p.ne} मा सबैभन्दा धेरै खर्च ${x.name} मा भयो: ${won(x.won)}, कुल खर्चको ${pct(x.share)}।` }, b.slice(0, 6).map(r => [r.name, won(r.won) + ' · ' + pct(r.share)]), { notes: gapNote(p), page: 'Analytics', chart: bars('where', b.slice(0, 6).map(r => [r.name, r.won, won(r.won) + ' · ' + pct(r.share)]), 0) });
    },
    compare() {
      let [a, b] = q.periods; if (!b) { if (!a) { a = monthP(shift(now, -1)); b = monthP(now); } else if (a.kind === 'year') b = a.year === now.slice(0, 4) ? yearP(+a.year - 1) : yearP(now.slice(0, 4)); else if (a.kind === 'month') b = a.ym === now ? monthP(shift(now, -1)) : monthP(now); else b = monthP(now); }
      if (b.from < a.from) [a, b] = [b, a];
      const m = q.metric, name = { expenses: { en: 'expenses', ko: '지출', ne: 'खर्च' }, income: { en: 'income', ko: '수입', ne: 'आम्दानी' }, saved: { en: 'savings', ko: '저축', ne: 'बचत' }, remit: { en: 'money sent home', ko: '송금', ne: 'पठाएको रकम' } }[m];
      const list = p => q.person ? pick(p, { person: q.person }) : pick(p), f = p => { const t = S.totals(list(p)); return m === 'remit' ? t.remit : t[m]; }, x = f(a), y = f(b), d = y - x, up = d > 0, share = x ? ' (' + pct(Math.abs(d) / Math.abs(x) * 100) + ')' : '';
      if (!list(a).length && !list(b).length) return none(a, name);
      const ca = m === 'expenses' ? S.breakdown(pick(a)) : [], cb = m === 'expenses' ? S.breakdown(pick(b)) : [], names = [...new Set([...cb, ...ca].map(r => r.name))], get = (l, n) => (l.find(r => r.name === n) || { won: 0 }).won;
      const each = names.map(n => [n, get(ca, n), get(cb, n)]).sort((r, s) => Math.abs(s[2] - s[1]) - Math.abs(r[2] - r[1])).slice(0, 5);
      const same = !d, en = same ? 'the same' : won(Math.abs(d)) + share + (up ? ' more' : ' less');
      return res({ en: `Your ${name.en}: ${won(x)} in ${a.en} and ${won(y)} in ${b.en}. ${b.en} is ${en}.`, ko: `${name.ko}: ${a.ko} ${won(x)}, ${b.ko} ${won(y)}. ${b.ko}이 ${same ? '같습니다' : won(Math.abs(d)) + share + (up ? ' 더 많습니다' : ' 더 적습니다')}.`, ne: `${name.ne}: ${a.ne} मा ${won(x)} र ${b.ne} मा ${won(y)}। ${b.ne} मा ${same ? 'बराबर छ' : won(Math.abs(d)) + share + (up ? ' बढी छ' : ' कम छ')}।` },
        [[a[lang], won(x)], [b[lang], won(y)], ['Change', (up ? '+' : '') + won(d)], ...each.map(r => [r[0], won(r[1]) + ' → ' + won(r[2])])], { notes: [...new Set([...gapNote(a).map(n => a[lang] + ': ' + n), ...gapNote(b).map(n => b[lang] + ': ' + n)])], page: 'Analytics', chart: each.length ? { kind: 'bars', title: CH.diff[lang], names: [a[lang], b[lang]], items: each.map(([n, v, v2]) => ({ n, v, t: won(v), v2, t2: won(v2) })), rows: [3, 3 + each.length] } : bars('diff', [[a[lang], x], [b[lang], y]], 0) });
    },
    remit() {
      const p = q.period || allP(), all = pick(p, { type: 'Remittance' }).filter(r => q.person ? r.to.toLowerCase() === q.person.toLowerCase() : r.cat === 'Nepal'), who = q.person || (lang === 'ko' ? '네팔' : lang === 'ne' ? 'नेपाल' : 'Nepal'); if (!all.length) return none(p, { en: 'remittance', ko: '송금', ne: 'रेमिट्यान्स' });
      const t = S.totals(all), got = {}; all.forEach(r => { if (r.got) got[r.rcur] = (got[r.rcur] || 0) + r.got; }); const last = all[all.length - 1], by = S.recipients(all);
      return res({ en: `You sent ${won(t.sent)} to ${who} in ${p.kind === 'all' ? 'total' : p.en}, in ${all.length} transfer${all.length > 1 ? 's' : ''}. With fees it cost ${won(t.remit)}.`, ko: `${p.ko}에 ${who}(으)로 ${all.length}번, 모두 ${won(t.sent)}을 보냈습니다. 수수료를 더하면 ${won(t.remit)}입니다.`, ne: `${p.ne} ${who} मा ${all.length} पटक गरी जम्मा ${won(t.sent)} पठाउनुभयो। शुल्कसहित ${won(t.remit)}।` },
        [['Sent to family', won(t.sent)], ['Transfer fees', won(t.fees)], ['Total with fees', won(t.remit)], ...Object.entries(got).map(([k, v]) => [k, plain(v)]), ['Average', won(t.sent / all.length)], ['Last transfer', dateText(last.date, lang) + ' · ' + won(last.won)], ...(by.length > 1 ? by.map(r => [r.name, won(r.total)]) : []), ...(q.focus === 'dates' ? all.slice(-8).reverse().map(r => [dateText(r.date, lang), won(r.won) + ' · ' + r.to]) : [])], { notes: gapNote(p), page: 'Nepal', chart: byMonth(all, r => r.won) });
    },
    salary() {
      if (!c.data.jobs.length) return res({ en: 'Add your workplace on the Job page first. Then I can calculate your pay from your schedule and hours.', ko: '먼저 Job 페이지에 근무지를 추가해 주세요. 그러면 근무표와 시간으로 급여를 계산합니다.', ne: 'पहिले Job पेजमा काम गर्ने ठाउँ थप्नुहोस्। त्यसपछि म तालिका र घण्टाबाट तलब हिसाब गर्छु।' }, [], { empty: true, page: 'Job' });
      const p = q.period || (q.weekly ? weekP(c.today) : monthP(now)), job = c.job();
      if (p.kind === 'week' || p.kind === 'day') {
        const w = c.week(job.id, p.from), d = p.kind === 'day' && w.days.find(x => x.date === p.from);
        if (d) return res({ en: `Your pay for ${p.en} is ${won(d.pay)}.`, ko: `${p.ko} 급여는 ${won(d.pay)}입니다.`, ne: `${p.ne} को तलब ${won(d.pay)} हो।` }, [['Workplace', job.name], ['Paid hours', hrs(d.paid)]], { page: 'Job' });
        const h = w.holiday, ot = w.overtime + w.night;
        return res({ en: `Your expected gross pay for ${p.en} is ${won(w.gross)}, including ${won(h.amount)} of 주휴수당.`, ko: `${p.ko} 예상 세전 급여는 ${won(w.gross)}이고, 이 중 주휴수당은 ${won(h.amount)}입니다.`, ne: `${p.ne} को अनुमानित कुल तलब ${won(w.gross)} हो, जसमा 주휴수당 ${won(h.amount)} समावेश छ।` }, [['Workplace', job.name], ['Paid hours', hrs(w.paid)], ['Regular wages', won(w.regular)], ot && ['Overtime and night extra', won(ot)], ['주휴수당', won(h.amount) + ' · ' + HOLIDAY[h.status][lang]], ['Gross pay', won(w.gross)]], { page: 'Job' });
      }
      if (p.kind !== 'month') { const l = pick(p, { cat: S.SALARY }), v = sum(l, r => r.won); if (!l.length) return none(p, { en: 'salary', ko: '급여', ne: 'तलब' }); return res({ en: `You received ${won(v)} of part-time salary in ${p.en}, in ${l.length} payment${l.length > 1 ? 's' : ''}.`, ko: `${p.ko}에 아르바이트 급여로 ${l.length}번, 모두 ${won(v)}을 받았습니다.`, ne: `${p.ne} मा ${l.length} पटक गरी ${won(v)} पार्ट-टाइम तलब पाउनुभयो।` }, l.slice(-12).map(r => [dateText(r.date, lang), won(r.won)]), { page: 'Job' }); }
      const r = c.month(job.id, p.ym), paid = c.data.pay.find(x => x.job === job.id && x.month === p.ym), ot = r.overtime + r.night;
      const more = paid ? { en: ` You received ${won(paid.amount)} on ${dateText(paid.date)}.`, ko: ` 실제로는 ${dateText(paid.date, 'ko')}에 ${won(paid.amount)}을 받았습니다.`, ne: ` ${dateText(paid.date, 'ne')} मा ${won(paid.amount)} प्राप्त भयो।` } : { en: '', ko: '', ne: '' };
      return res({ en: `Your expected salary for ${p.en} is ${won(r.net)} after deductions.` + more.en, ko: `${p.ko} 예상 급여는 공제 후 ${won(r.net)}입니다.` + more.ko, ne: `${p.ne} को अनुमानित तलब कट्टीपछि ${won(r.net)} हो।` + more.ne }, [['Workplace', job.name], ['Paid hours', hrs(r.paid)], ['Regular wages', won(r.regular)], (ot || q.focus === 'overtime') && ['Overtime and night extra', won(ot)], ['주휴수당', won(r.holiday)], ['Gross pay', won(r.gross)], ['Deductions', won(r.deduction)], ['Expected net pay', won(r.net)]], { page: 'Job' });
    },
    holiday() {
      if (!c.data.jobs.length) return T.salary(); const job = c.job(), p = q.period || weekP(c.today);
      if (p.kind === 'month') { const r = c.month(job.id, p.ym); return res({ en: `Your 주휴수당 for ${p.en} is ${won(r.holiday)}.`, ko: `${p.ko} 주휴수당은 ${won(r.holiday)}입니다.`, ne: `${p.ne} को 주휴수당 ${won(r.holiday)} हो।` }, r.weeks.map(w => [w.from, won(w.holiday.amount) + ' · ' + HOLIDAY[w.holiday.status][lang]]), { page: 'Job' }); }
      const w = c.week(job.id, p.kind === 'week' || p.kind === 'day' ? p.from : c.today), h = w.holiday;
      return res({ en: `Your 주휴수당 for ${weekP(w.from).en} is ${won(h.amount)} (${HOLIDAY[h.status].en}).`, ko: `${weekP(w.from).ko} 주휴수당은 ${won(h.amount)}입니다 (${HOLIDAY[h.status].ko}).`, ne: `${weekP(w.from).ne} को 주휴수당 ${won(h.amount)} हो (${HOLIDAY[h.status].ne})।` }, [['Workplace', job.name], ['Contract hours a week', hrs(h.basis)], h.wage && ['Hourly wage', won(h.wage)], ['Status', HOLIDAY[h.status][lang]], ['주휴수당', won(h.amount)]], { notes: (h.reasons || []).slice(0, 4), page: 'Job' });
    },
    savings() {
      if (!q.period && q.focus !== 'rate') { const v = c.savedTotal(), m = S.totals(pick(monthP(now))); return res({ en: `You have ${won(v)} saved in total. This month you saved ${won(m.saved)}.`, ko: `지금까지 모두 ${won(v)}을 저축했습니다. 이번 달 저축은 ${won(m.saved)}입니다.`, ne: `तपाईंको कुल बचत ${won(v)} छ। यो महिना ${won(m.saved)} बचत गर्नुभयो।` }, [['Total saved now', won(v)], ...c.goals().map(g => [g.name, won(g.saved) + ' / ' + won(g.target)])], { page: 'Savings', chart: c.goals().length ? { kind: 'meters', title: CH.goals[lang], items: c.goals().map(g => ({ n: g.name, v: g.saved, max: g.target, t: won(g.saved) + ' / ' + won(g.target) + (g.target ? ' · ' + pct(g.saved / g.target * 100) : '') })), rows: [1, 1 + c.goals().length] } : null }); }
      const p = q.period || monthP(now), l = pick(p), t = S.totals(l), inc = p.kind === 'month' ? c.income(p.ym) : t.income; if (!l.length) return none(p, { en: 'savings', ko: '저축', ne: 'बचत' });
      return res({ en: `You saved ${won(t.saved)} in ${p.en}.` + (inc ? ` That is ${pct(t.saved / inc * 100)} of your income.` : ''), ko: `${p.ko}에 ${won(t.saved)}을 저축했습니다.` + (inc ? ` 수입의 ${pct(t.saved / inc * 100)}입니다.` : ''), ne: `${p.ne} मा ${won(t.saved)} बचत गर्नुभयो।` + (inc ? ` यो आम्दानीको ${pct(t.saved / inc * 100)} हो।` : '') }, [['Saved', won(t.saveIn)], t.saveOut && ['Withdrawn', won(t.saveOut)], ['Saved, net', won(t.saved)], ['Income', won(inc)], inc && ['Savings rate', pct(t.saved / inc * 100)]], { notes: gapNote(p), page: 'Savings' });
    },
    cansave() {
      const p = q.period && q.period.kind === 'month' ? q.period : monthP(now), k = c.calc(p.ym), home = Math.max(k.p.amt.remit, k.remitted) + k.others, best = Math.max(0, k.income - Math.max(k.budget, k.net) - home), most = Math.max(0, k.income - k.net - home);
      if (!k.income) return res({ en: `No income is entered for ${p.en}, so I cannot work this out yet.`, ko: `${p.ko} 수입이 입력되지 않아 아직 계산할 수 없습니다.`, ne: `${p.ne} को आम्दानी राखिएको छैन, त्यसैले हिसाब गर्न मिल्दैन।` }, [], { empty: true, page: 'Income' });
      return res({ en: `If you keep to your budgets, you can save ${won(best)} in ${p.en}. You have already saved ${won(k.saved)}, so ${won(Math.max(0, best - k.saved))} is still possible.`, ko: `예산을 지키면 ${p.ko}에 ${won(best)}을 저축할 수 있습니다. 이미 ${won(k.saved)}을 저축했으니 ${won(Math.max(0, best - k.saved))} 더 가능합니다.`, ne: `बजेटभित्र रहनुभयो भने ${p.ne} मा ${won(best)} बचत गर्न सक्नुहुन्छ। ${won(k.saved)} बचत भइसक्यो, अझै ${won(Math.max(0, best - k.saved))} सम्भव छ।` }, [['Income', won(k.income)], ['Living budget', won(k.budget)], ['Already spent', won(k.net)], ['Family remittance', won(home)], ['Already saved', won(k.saved)], ['Savings target', won(k.target)]], { notes: most > best ? [{ en: `If you spent nothing more this month, the most would be ${won(most)}.`, ko: `이번 달에 더 쓰지 않으면 최대 ${won(most)}입니다.`, ne: `यो महिना थप खर्च नगरे बढीमा ${won(most)}।` }[lang]] : [], page: 'Savings' });
    },
    safe() {
      const p = q.period && q.period.kind === 'month' ? q.period : monthP(now), k = c.calc(p.ym);
      if (q.cat) { const left = k.p.amt[q.cat] - k.cost(q.cat); return res({ en: left >= 0 ? `You have ${won(left)} left for ${q.cat} in ${p.en}.` : `You are ${won(-left)} over your ${q.cat} budget in ${p.en}.`, ko: left >= 0 ? `${p.ko} ${q.cat} 예산이 ${won(left)} 남았습니다.` : `${p.ko} ${q.cat} 예산을 ${won(-left)} 넘었습니다.`, ne: left >= 0 ? `${p.ne} मा ${q.cat} को ${won(left)} बाँकी छ।` : `${p.ne} मा ${q.cat} को बजेट ${won(-left)} ले नाघ्यो।` }, [['Budget', won(k.p.amt[q.cat])], ['Already spent', won(k.cost(q.cat))]], { page: 'Transactions' }); }
      return res({ en: k.safe >= 0 ? `You can still safely spend ${won(k.safe)} in ${p.en}, after savings and family money.` : `You are ${won(-k.safe)} past what your plan allows in ${p.en}.`, ko: k.safe >= 0 ? `저축과 가족 송금을 빼고 ${p.ko}에 ${won(k.safe)}까지 써도 됩니다.` : `${p.ko} 계획보다 ${won(-k.safe)} 더 썼습니다.`, ne: k.safe >= 0 ? `बचत र परिवारको रकम छुट्याएपछि ${p.ne} मा अझै ${won(k.safe)} खर्च गर्न सकिन्छ।` : `${p.ne} मा योजनाभन्दा ${won(-k.safe)} बढी भयो।` }, [['Income', won(k.income)], ['Already spent', won(k.net)], ['Safe to spend', won(k.safe)], ['Money left', won(k.left)]], { page: 'Transactions' });
    },
    budget() {
      const p = q.period && q.period.kind === 'month' ? q.period : monthP(now), inc = c.income(p.ym); if (!inc || p.ym < '2027-01') return p.ym < '2027-01' ? res({ en: 'Budgets start in January 2027. Earlier months are history only.', ko: '예산은 2027년 1월부터 시작합니다. 그 이전은 기록만 있습니다.', ne: 'बजेट सन् 2027 जनवरीबाट सुरु हुन्छ। त्यसअघि रेकर्ड मात्र छ।' }, [], { empty: true }) : T.cansave();
      const a = c.recommend(inc), names = { savings: 'Savings', reserve: 'Emergency reserve', remit: 'Family remittance' }, l = Object.entries(a).filter(([, v]) => v > 0);
      return res({ en: `Here is a budget for ${p.en} from your income of ${won(inc)}. Savings and family come first, and it never adds up to more than your income.`, ko: `${p.ko} 수입 ${won(inc)}으로 만든 예산입니다. 저축과 가족이 먼저이고 합계는 수입을 넘지 않습니다.`, ne: `${p.ne} को आम्दानी ${won(inc)} बाट बनाइएको बजेट। बचत र परिवार पहिले, र जम्मा रकम आम्दानीभन्दा बढी हुँदैन।` }, l.map(([k, v]) => [names[k] || k, won(v) + ' · ' + pct(v / inc * 100)]), { action: { type: 'budget', ym: p.ym, amt: a }, page: 'Transactions', chart: bars('plan', l.map(([k, v]) => [names[k] || k, v, won(v) + ' · ' + pct(v / inc * 100)]), 0) });
    },
    goals() { const g = c.goals(); return res({ en: g.map(x => `${x.name}: ${won(x.saved)} of ${won(x.target)}`).slice(0, 3).join('. ') + '.', ko: g.map(x => `${x.name}: ${won(x.target)} 중 ${won(x.saved)}`).slice(0, 3).join('. ') + '.', ne: g.map(x => `${x.name}: ${won(x.target)} मध्ये ${won(x.saved)}`).slice(0, 3).join('। ') + '।' }, g.map(x => [x.name, won(x.saved) + ' / ' + won(x.target) + (x.target ? ' · ' + pct(x.saved / x.target * 100) : '')]), { page: 'Savings', chart: g.length ? { kind: 'meters', title: CH.goals[lang], items: g.map(g => ({ n: g.name, v: g.saved, max: g.target, t: won(g.saved) + ' / ' + won(g.target) + (g.target ? ' · ' + pct(g.saved / g.target * 100) : '') })), rows: [0, 0 + g.length] } : null }); },
    income() {
      const p = q.period || monthP(now), l = pick(p, { type: 'Income' }).filter(r => q.kind !== 'gks' || r.cat === S.SCHOLARSHIP), t = S.totals(l); if (!l.length) return none(p, { en: q.kind === 'gks' ? 'scholarship' : 'income', ko: q.kind === 'gks' ? '장학금' : '수입', ne: q.kind === 'gks' ? 'छात्रवृत्ति' : 'आम्दानी' });
      return res({ en: `You received ${won(t.income)} in ${p.en}.`, ko: `${p.ko}에 ${won(t.income)}을 받았습니다.`, ne: `${p.ne} मा ${won(t.income)} प्राप्त गर्नुभयो।` }, [t.scholarship && ['GKS scholarship', won(t.scholarship)], t.salary && ['Part-time salary', won(t.salary)], t.otherIncome && ['Other income', won(t.otherIncome)], ...l.slice(-12).map(r => [dateText(r.date, lang), won(r.won) + ' · ' + r.cat])], { notes: gapNote(p), page: 'Income', chart: p.kind === 'month' ? null : byMonth(l, r => r.won) });
    },
    paydates() {
      const p = q.period, kinds = q.kind === 'gks' ? [S.SCHOLARSHIP] : q.kind === 'job' ? [S.SALARY] : [S.SCHOLARSHIP, S.SALARY], all = S.arrivals(c.data).filter(x => kinds.includes(x.kind)), l = p && p.kind !== 'all' ? all.filter(x => p.kind === 'month' ? x.ym === p.ym || x.date.startsWith(p.ym) : x.date >= p.from && x.date <= p.to) : all;
      const what = q.kind === 'job' ? { en: 'salary', ko: '급여', ne: 'तलब' } : q.kind === 'gks' ? { en: 'scholarship', ko: '장학금', ne: 'छात्रवृत्ति' } : { en: 'income', ko: '수입', ne: 'आम्दानी' }; if (!l.length) return none(p || allP(), what);
      const x = l[l.length - 1], pat = kinds.length === 1 && S.payPattern(all), f = monthP(x.ym);
      return res({ en: `Your ${p ? '' : 'last '}${what.en} for ${f.en} arrived on ${dateText(x.date)}: ${won(x.won)}.`, ko: `${f.ko}분 ${what.ko}은 ${dateText(x.date, 'ko')}에 ${won(x.won)} 들어왔습니다.`, ne: `${f.ne} को ${what.ne} ${dateText(x.date, 'ne')} मा आयो: ${won(x.won)}।` }, [pat && pat.n > 1 && ['Usual day', String(pat.middle)], pat && pat.n > 1 && ['Earliest and latest day', pat.first + ' – ' + pat.latest], ...l.slice(-12).reverse().map(r => [monthP(r.ym)[lang] + (kinds.length > 1 ? ' · ' + label(r.kind, lang) : ''), dateText(r.date, lang) + ' · ' + won(r.won)])], { page: 'Income' });
    },
    kpass() { const p = q.period || monthP(now), t = S.totals(pick(p)); return res({ en: `Transportation in ${p.en}: ${won(t.transport)} paid, ${won(t.reimb)} returned by K-Pass.`, ko: `${p.ko} 교통비는 ${won(t.transport)}, K-Pass 환급은 ${won(t.reimb)}입니다.`, ne: `${p.ne} मा यातायात खर्च ${won(t.transport)}, K-Pass फिर्ता ${won(t.reimb)}।` }, [['Total spent', won(t.transport)], ['After K-Pass', won(t.transport - t.reimb)]], { page: 'Transport' }); },
    minimum() { const y = q.period ? (q.period.year || q.period.from.slice(0, 4) || c.today.slice(0, 4)) : c.today.slice(0, 4), w = P.minimumOn(y + '-01-01'), m = w && MINIMUM_SOURCE[y]; return m ? res({ en: `Korea’s minimum wage for ${y} is ${won(w)} an hour. For a 40-hour week that is ${won(w * 209)} a month (209 hours).`, ko: `${y}년 최저임금은 시간당 ${won(w)}입니다. 주 40시간이면 월 209시간 기준 ${won(w * 209)}입니다.`, ne: `सन् ${y} मा कोरियाको न्यूनतम ज्याला प्रति घण्टा ${won(w)} हो। हप्ताको ४० घण्टा काममा महिनाको ${won(w * 209)} (209 घण्टा)।` }, [['Hourly wage', won(w)]], { notes: [m] }) : res({ en: `I do not have the official minimum wage for ${y}. Please check the Ministry of Employment and Labor.`, ko: `${y}년 최저임금 자료가 없습니다. 고용노동부에서 확인해 주세요.`, ne: `सन् ${y} को आधिकारिक न्यूनतम ज्याला मसँग छैन। रोजगार तथा श्रम मन्त्रालयमा हेर्नुहोस्।` }, [], { empty: true }); },
    wage() {
      const w = q.wage || c.wage() || P.minimumOn(c.today), h = q.hours, min = Math.round(h * 60);
      if (q.monthly) { const v = Math.round(h * w); return res({ en: `${plain(h)} hours at ${won(w)} is ${won(v)}, before 주휴수당 and deductions.`, ko: `${plain(h)}시간 × ${won(w)} = ${won(v)}입니다 (주휴수당과 공제 전).`, ne: `${plain(h)} घण्टा × ${won(w)} = ${won(v)} (주휴수당 र कट्टी अघि)।` }, [['Hourly wage', won(w)], ['Result', won(v)]], { formula: [`${plain(h)} \\times ${tn(w)} = ${tn(v)}`] }); }
      const base = Math.round(Math.min(h, 40) * w), over = Math.round(Math.max(0, h - 40) * w), hol = min >= 900 ? Math.round(Math.min(h, 40) / 40 * 8 * w) : 0, all = base + over + hol;
      return res({ en: `${plain(h)} hours a week at ${won(w)} is ${won(all)} a week, including ${won(hol)} of 주휴수당.`, ko: `주 ${plain(h)}시간, 시급 ${won(w)}이면 주휴수당 ${won(hol)}을 포함해 주 ${won(all)}입니다.`, ne: `हप्तामा ${plain(h)} घण्टा, ${won(w)} का दरले हप्ताको ${won(all)}, जसमा 주휴수당 ${won(hol)} छ।` }, [['Hourly wage', won(w)], ['Regular wages', won(base + over)], ['주휴수당', won(hol)], ['Weekly pay', won(all)], ['Average month', won(all * 365 / 7 / 12)]], { formula: [`${plain(h)} \\times ${tn(w)} = ${tn(base + over)}`, ...(hol ? [`\\frac{${plain(Math.min(h, 40))}}{40} \\times 8 \\times ${tn(w)} = ${tn(hol)}`] : [])], notes: [{ en: min < 900 ? 'Under 15 contract hours a week there is no 주휴수당.' : 'It assumes these are your contract hours and you work every scheduled day. Overtime extra and deductions are not included.', ko: min < 900 ? '주 소정근로시간이 15시간 미만이면 주휴수당이 없습니다.' : '소정근로시간이고 정해진 날에 모두 일했다고 보고 계산했습니다. 연장 가산과 공제는 빠져 있습니다.', ne: min < 900 ? 'सम्झौतामा हप्ताको १५ घण्टाभन्दा कम भए 주휴수당 हुँदैन।' : 'यो सम्झौताको घण्टा र सबै तोकिएको दिन काम गरेको मानेर हो। ओभरटाइम थप र कट्टी समावेश छैन।' }[lang]] });
    },
    convert() {
      const r = c.rate(q.from === 'KRW' ? q.to : q.from), other = q.from === 'KRW' ? q.to : q.from; if (!r || (q.from !== 'KRW' && q.to !== 'KRW')) return res({ en: `I have no saved ${other} rate. I am offline, so I will not guess one. Set a rate under Assistant settings.`, ko: `저장된 ${other} 환율이 없습니다. 오프라인이라 추측하지 않습니다. Assistant 설정에서 환율을 입력해 주세요.`, ne: `${other} को सुरक्षित दर छैन। म अफलाइन छु, त्यसैले अनुमान गर्दिनँ। Assistant सेटिङमा दर राख्नुहोस्।` }, [], { empty: true, needRate: other });
      const v = q.from === 'KRW' ? q.amount * r.per : q.amount / r.per, show = (cur, n) => cur === 'KRW' ? won(n) : cur + ' ' + plain(n);
      return res({ en: `${show(q.from, q.amount)} is ${show(q.to, v)} at your saved rate.`, ko: `저장된 환율로 ${show(q.from, q.amount)}은 ${show(q.to, v)}입니다.`, ne: `तपाईंको सुरक्षित दरमा ${show(q.from, q.amount)} = ${show(q.to, v)}।` }, [['Result', show(q.to, v)], ['Rate', `₩1 = ${other} ${Number(r.per.toPrecision(6))}`], ['Rate from', r.from + (r.date ? ' · ' + r.date : '')]], { notes: [{ en: 'This is a saved rate, not today’s market rate.', ko: '저장된 환율이며 오늘의 시장 환율이 아닙니다.', ne: 'यो सुरक्षित दर हो, आजको बजार दर होइन।' }[lang]] });
    },
    compound() {
      const m = q.rate / 100 / 12, n = Math.round(q.years * 12); let v = q.start; const by = [[0, v, v]]; for (let i = 1; i <= n; i++) { v = v * (1 + m) + q.add; if (i % 12 === 0 || i === n) by.push([i / 12, q.start + q.add * i, v]); } const paid = q.start + q.add * n, every = Math.ceil(by.length / 41), pts = by.filter((_, i) => i % every === 0 || i === by.length - 1), rate = `\\frac{${Number((q.rate / 100).toFixed(8))}}{12}`;
      const formula = m ? [q.start ? `${tn(q.start)}\\left(1+${rate}\\right)^{${n}}` + (q.add ? ' + ' : '') : '', q.add ? `${tn(q.add)}\\cdot\\frac{\\left(1+${rate}\\right)^{${n}}-1}{${rate}}` : ''].join('') + ` \\approx ${tn(Math.round(v))}` : '';
      return res({ en: `After ${plain(q.years)} years at ${plain(q.rate)}% a year, compounded monthly, you would have ${won(v)}. You paid in ${won(paid)}, so ${won(v - paid)} is growth.`, ko: `연 ${plain(q.rate)}%, 월복리로 ${plain(q.years)}년 뒤 ${won(v)}이 됩니다. 넣은 돈은 ${won(paid)}, 늘어난 돈은 ${won(v - paid)}입니다.`, ne: `वार्षिक ${plain(q.rate)}% मासिक चक्रवृद्धिमा ${plain(q.years)} वर्षपछि ${won(v)} हुन्छ। राखेको ${won(paid)}, बढेको ${won(v - paid)}।` }, [['Paid in', won(paid)], ['Growth', won(v - paid)], ['Result', won(v)]], { formula: formula ? [formula] : [], chart: pts.length > 1 ? { kind: 'lines', title: CH.grow[lang], names: [label('Paid in', lang), label('Result', lang)], x: pts.map(x => plain(x[0]) + { en: ' y', ko: '년', ne: ' वर्ष' }[lang]), sets: [pts.map(x => Math.round(x[1])), pts.map(x => Math.round(x[2]))] } : null, notes: [{ en: 'A calculation, not a promise. Real returns change, and tax and inflation are not included.', ko: '계산 결과일 뿐 보장된 수익이 아닙니다. 세금과 물가는 반영하지 않았습니다.', ne: 'यो हिसाब मात्र हो, ग्यारेन्टी होइन। कर र महँगी समावेश छैन।' }[lang]] });
    },
    math() { const v = q.share !== undefined ? q.base * q.share / 100 : arithmetic(q.expr); if (v === null) return res({ en: 'I could not read that calculation.', ko: '계산식을 읽지 못했습니다.', ne: 'यो हिसाब पढ्न सकिनँ।' }, [], { empty: true }); const s = plain(v); return res({ en: `The answer is ${s}.`, ko: `답은 ${s}입니다.`, ne: `उत्तर ${s} हो।` }, [[q.expr, s]], { formula: [q.share !== undefined ? `\\frac{${plain(q.share)}}{100} \\times ${tn(q.base)} = ${tn(v)}` : `${texOf(q.expr)} = ${tn(v)}`] }); },
    delete() { return found('delete'); }, edit() { return found('edit'); },
    add() {
      const d = (q.period && q.period.kind === 'day' && q.period.from) || c.today, k = q.kind, e = { date: d, amount: q.amount };
      const last = c.data.remit.slice().sort((a, b) => a.date < b.date ? 1 : -1)[0], form = k === 'remit' ? { ...e, person: q.to && !['nepal', 'home', 'family'].includes(q.to) ? q.to[0].toUpperCase() + q.to.slice(1) : (last || {}).person || '' } : k === 'inc' ? { ...e, kind: RE.gks.test(clean(q.raw)) ? S.SCHOLARSHIP : RE.salary.test(clean(q.raw)) ? S.SALARY : 'Other income' } : k === 'savings' ? { ...e, type: 'in' } : { ...e, category: q.cat || 'Miscellaneous', desc: '' };
      const name = { tx: { en: 'expense', ko: '지출', ne: 'खर्च' }, inc: { en: 'income', ko: '수입', ne: 'आम्दानी' }, savings: { en: 'saving', ko: '저축', ne: 'बचत' }, remit: { en: 'remittance', ko: '송금', ne: 'रेमिट्यान्स' } }[k];
      return res({ en: `Shall I add this ${name.en} of ${won(q.amount)} on ${dateText(d)}? Nothing is saved until you confirm.`, ko: `${dateText(d, 'ko')} ${name.ko} ${won(q.amount)}을 추가할까요? 확인하기 전에는 저장하지 않습니다.`, ne: `${dateText(d, 'ne')} को ${name.ne} ${won(q.amount)} थपौं? तपाईंले पुष्टि नगरेसम्म केही सुरक्षित हुँदैन।` }, [], { action: { type: 'add', kind: k, rec: form } });
    },
    open() { return res({ en: `Opening ${q.page}.`, ko: `${q.page} 화면을 엽니다.`, ne: `${q.page} खोल्दै।` }, [], { action: { type: 'open', page: q.page } }); },
    help() { return res({ en: 'Hello! Ask me about your spending, income, savings, salary, 주휴수당 or money sent home. I can compare months and years, prepare a budget, explain money ideas and read your files. Everything stays on this device.', ko: '안녕하세요! 지출, 수입, 저축, 급여, 주휴수당, 송금에 대해 물어보세요. 기간 비교, 예산 작성, 금융 설명, 파일 읽기도 할 수 있습니다. 모든 내용은 이 기기에만 있습니다.', ne: 'नमस्ते! खर्च, आम्दानी, बचत, तलब, 주휴수당 वा घर पठाएको पैसाबारे सोध्नुहोस्। महिना र वर्ष तुलना, बजेट, आर्थिक जानकारी र फाइल पढ्न पनि सक्छु। सबै कुरा यही उपकरणमा रहन्छ।' }); }
  };
  function found(type) {
    const l = c.rows.filter(r => ['tx', 'inc', 'savings', 'remit'].includes(r.k) && (!q.kind || r.k === q.kind) && (!q.amount || r.won === q.amount) && (!q.period || (r.date >= q.period.from && (!q.period.to || r.date <= q.period.to)))), x = l.slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)))[0];
    if (!x) return res({ en: 'I found no matching record.', ko: '맞는 기록을 찾지 못했습니다.', ne: 'मिल्ने रेकर्ड भेटिएन।' }, [], { empty: true });
    const d = `${x.text || x.to || x.sub || x.cat} · ${won(x.won)}`; return res(type === 'delete' ? { en: `Delete this record? It is only deleted if you confirm.`, ko: '이 기록을 삭제할까요? 확인해야만 삭제합니다.', ne: 'यो रेकर्ड मेटाउने? पुष्टि गरेपछि मात्र मेटिन्छ।' } : { en: 'I found this record. Open it to change it.', ko: '이 기록을 찾았습니다. 열어서 수정하세요.', ne: 'यो रेकर्ड भेटियो। खोलेर सच्याउनुहोस्।' }, [[dateText(x.date, lang), d]], { action: { type, kind: x.k, id: x.id, text: x.date + ' · ' + d } });
  }
  return T[q.tool]();
}
// The same numbers and signs as a formula.
const tn = v => plain(v).replace(/,/g, '{,}').replace(/−/g, '-'), texOf = e => e.replace(/\d[\d,.]*/g, x => x.replace(/,/g, '{,}')).replace(/[*×x]/g, ' \\times ').replace(/[/÷]/g, ' \\div ').replace(/%/g, '\\%');
const MINIMUM_SOURCE = { 2024: 'Source: Ministry of Employment and Labor notice for 2024.', 2025: 'Source: Ministry of Employment and Labor notice for 2025.', 2026: 'Source: Ministry of Employment and Labor notice for 2026.', 2027: 'Source: Ministry of Employment and Labor notice of 5 August 2026.' };
// + − × ÷ and brackets only; nothing is ever run as code.
function arithmetic(s) {
  const t = s.replace(/,/g, '').replace(/[×x]/g, '*').replace(/÷/g, '/').match(/\d+(?:\.\d+)?|[-+*/()%]/g); if (!t || t.join('') !== s.replace(/,/g, '').replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/\s/g, '')) return null; let i = 0;
  const atom = () => { if (t[i] === '-') { i++; const v = atom(); return v === null ? null : -v; } if (t[i] === '(') { i++; const v = add(); if (t[i++] !== ')') return null; return after(v); } const n = t[i++]; return n !== undefined && /^\d/.test(n) ? after(Number(n)) : null; };
  const after = v => { while (t[i] === '%') { v /= 100; i++; } return v; };
  const mul = () => { let v = atom(); while (v !== null && (t[i] === '*' || t[i] === '/')) { const o = t[i++], b = atom(); if (b === null) return null; v = o === '*' ? v * b : v / b; } return v; };
  const add = () => { let v = mul(); while (v !== null && (t[i] === '+' || t[i] === '-')) { const o = t[i++], b = mul(); if (b === null) return null; v = o === '+' ? v + b : v - b; } return v; };
  const v = add(); return i === t.length && Number.isFinite(v) ? v : null;
}

/* ---------- finding passages in the library ---------- */
const STOP = new Set('a an the is are was were do does did i me my you your it its of in on at to for from by with and or not be been can could should would will what which who how why when where this that these those have has had about tell explain help understand please mean means meaning so if as we they them there here than then some any more most much many get good better best important 이 그 저 것 수 는 은 를 을 에 의 가 도 로 뭐야 무엇 설명 해줘 알려줘 के हो को मा र छ हुन्छ भनेको कसरी'.split(' '));
function words(t) {
  const out = []; for (const w of clean(t).match(/[a-z][a-z0-9&'-]*|\d+|[가-힣]+|[ऀ-ॿ]+/g) || []) {
    if (STOP.has(w)) continue;
    if (/[가-힣]/.test(w)) { if (w.length < 3) out.push(w); else for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2)); }
    else out.push(/^[a-z]/.test(w) ? w.replace(/'s$/, '').replace(/ies$/, 'y').replace(/(?<=[a-z]{3})(?:ing|ed|es|s)$/, '') : w.replace(/(?:हरू|लाई|को|मा|ले)$/, ''));
  } return out;
}
// Each passage: {id, title, words, text, ...}. Standard BM25; title and key words count three times.
function index(passages) {
  const docs = passages.map(p => { const m = new Map(); const put = (t, n) => words(t).forEach(w => m.set(w, (m.get(w) || 0) + n)); put(p.title, 3); put(p.keys || '', 3); put(p.text, 1); return { p, m, n: [...m.values()].reduce((a, b) => a + b, 0) }; });
  const df = new Map(); docs.forEach(d => d.m.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1))); return { docs, df, avg: docs.length ? sum(docs, d => d.n) / docs.length : 1 };
}
function search(ix, question, n = 3) {
  const q = [...new Set(words(question))], N = ix.docs.length; if (!q.length) return [];
  const out = ix.docs.map(d => { let s = 0, hit = 0; for (const w of q) { const f = d.m.get(w); if (!f) continue; hit++; const df = ix.df.get(w); s += Math.log(1 + (N - df + .5) / (df + .5)) * f * 2.2 / (f + 1.2 * (.25 + .75 * d.n / ix.avg)); } return { p: d.p, score: s, part: hit / q.length }; }).filter(x => x.score > 2.2 && x.part >= .3).sort((a, b) => b.score - a.score);
  return out.filter(x => x.score >= out[0].score * .45).slice(0, n);
}

/* ---------- the AI model ---------- */
const TOOLS = ['spending', 'top', 'compare', 'remit', 'salary', 'holiday', 'savings', 'cansave', 'safe', 'budget', 'income', 'paydates', 'goals', 'talk'];
const GRAMMAR = 'root ::= ' + TOOLS.map(t => `"${t}"`).join(' | ');
const CHOOSE = `Pick the one word that fits the message. The user is a student in Korea asking about their own money.
top = where most of the money goes
spending = how much was spent
compare = two months or years, more or less than before
remit = money sent to family or home
salary = pay from the part-time job
holiday = extra weekly holiday pay (주휴수당)
savings = how much is already saved
cansave = how much can still be saved or put aside
safe = how much can still be spent
budget = make a budget
income = money received
paydates = when scholarship or salary arrived
goals = progress to a saving goal
talk = anything else, ideas, advice, explanations

where does it all go? -> top
did my parents get more than last year -> compare
집에 부친 돈 총액 -> remit
कमाइ कति भयो -> income
is my stipend here yet -> paydates
how far am I from the bike I want -> goals
should I buy stocks -> talk`;
const NAMES = { en: 'English', ko: 'Korean', ne: 'Nepali' };
const RULES = (lang, aloud, q) => `You are a warm, calm assistant inside a student's private money app in Korea. You run on the user's own device without internet.
Rules:
- For the user's own money, and for laws, taxes, wages, rates and prices, use only the FACTS and LIBRARY below. If they do not contain it, say you do not know.
- Answer other everyday questions helpfully from general knowledge. If you are not sure, say so.
- Never calculate. Copy numbers exactly as written. Never add a number that is not there.
- You have no current prices, rates or news. Library rules may be outdated.
- Do not tell the user to buy a specific investment.
- Answer in ${NAMES[lang]}. ${aloud ? 'Your answer is read aloud: 2 to 4 short plain sentences. No lists, no headings, no symbols.' : 'Be short and clear. You may use Markdown: **bold** for key words, a short list for steps, a small table to compare.' + (/formula|equation|공식|수식|सूत्र/i.test(q || '') ? ' Write the formula between $ signs.' : '')}`;
// Text from files and records can never pass as a control mark of the model.
const safe = t => String(t || '').replace(/[<>|]/g, ' ');
const familyOf = arch => /gemma-?4|gemma4/i.test(arch) ? 'gemma4' : /gemma/i.test(arch) ? 'gemma' : /^llama/i.test(arch) ? 'llama' : 'chatml';
function prompt(family, system, user) {
  user = safe(user); system = safe(system);
  if (family === 'gemma4') return `<|turn>system\n${system}<turn|>\n<|turn>user\n${user}<turn|>\n<|turn>model\n`;
  if (family === 'gemma') return `<start_of_turn>user\n${system}\n\n${user}<end_of_turn>\n<start_of_turn>model\n`;
  if (family === 'llama') return `<|start_header_id|>system<|end_header_id|>\n\n${system}<|eot_id|><|start_header_id|>user<|end_header_id|>\n\n${user}<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n`;
  return `<|im_start|>system\n${system}<|im_end|>\n<|im_start|>user\n${user}<|im_end|>\n<|im_start|>assistant\n` + (family === 'chatml' ? '<think>\n\n</think>\n\n' : '');
}
const factsOf = r => [r.say, ...r.lines.map(([k, v]) => k + ': ' + v), ...r.notes].join('\n');
function ask(family, lang, question, facts, passages, before = '', aloud = false) {
  const lib = passages.map(p => `[${p.title}${p.outdated ? ', may be outdated' : ''}] ${p.text}`).join('\n').slice(0, 2600);
  return prompt(family, RULES(lang, aloud, question), (facts ? 'FACTS\n' + facts.slice(0, 1500) + '\n\n' : '') + (lib ? 'LIBRARY\n' + lib + '\n\n' : '') + (before ? 'EARLIER\n' + before.slice(-500) + '\n\n' : '') + 'QUESTION\n' + String(question).slice(0, 600) + '\n\nAnswer in ' + NAMES[lang] + '.');
}
const chooser = (family, question) => prompt(family, CHOOSE, String(question).slice(0, 300));

/* Every number the model writes must be in the facts, the passages or the question. Others are taken out, so an invented amount
 is never shown. Small counts without a currency or percent sign, and years, are left alone. */
function guard(text, sources) {
  const ok = new Set(); sources.forEach(s => { amounts(String(s)).forEach(a => ok.add(a.v)); }); const share = [...ok]; let removed = 0;
  const t = digits(text); let out = '', from = 0;
  for (const a of amounts(t)) {
    const before = t.slice(Math.max(0, a.at - 5), a.at), after = t.slice(a.at + a.text.length, a.at + a.text.length + 6), money = /[₩$€]\s*$|(?:npr|krw|usd|rs)\.?\s*$/i.test(before) || /^\s*(?:원|won|krw|npr|usd|वोन|रु|रुपैयाँ|dollar)/i.test(after), part = /^\s*(?:%|퍼센트|प्रतिशत|percent)/i.test(after);
    const fine = ok.has(a.v) || (part && share.some(v => Math.abs(v - a.v) < .06 || Math.round(v) === a.v)) || (!money && !part && !a.unit && (a.v <= 12 || (a.v >= 1990 && a.v < 2100 && !a.text.includes(',') && Number.isInteger(a.v))));
    if (fine) continue;
    const s = /[₩$€]\s*$/.exec(before) ? a.at - /[₩$€]\s*$/.exec(before)[0].length : a.at, e = a.at + a.text.length + (part ? /^\s*(?:%|퍼센트|प्रतिशत|percent)/i.exec(after)[0].length : 0);
    out += t.slice(from, s) + '[…]'; from = e; removed++;
  }
  return { text: out + t.slice(from), removed };
}

// Speech recognition often writes 네팔 (Nepal) as 내 팔 (my arm).
const heard = t => String(t || '').trim().replace(/내\s?팔(?=[\s에의로은는이가을를,.?!]|$)/g, '네팔').replace(/네팔의(?= 돈을? 보)/g, '네팔에');

root.GKSBrain = { heard, parse, run, periods, amounts, langOf, dateText, monthP, yearP, weekP, index, search, words, guard, ask, chooser, factsOf, familyOf, prompt, arithmetic, won, label, TOOLS, GRAMMAR, RULES };
})(typeof window === 'undefined' ? globalThis : window);
