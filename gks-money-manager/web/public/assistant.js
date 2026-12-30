// The offline assistant: chat, voice, files and set-up. Everything runs on this device. Exact figures come from brain.js and
// the app's own records; the AI model only explains. Chats and settings are kept apart from the records and never synced.
(() => {
'use strict';
const B = window.GKSBrain, Lib = window.GKSLibrary, Docs = window.GKSDocs, native = !!window.GKSLocal;
const MODELS = [
  { id: 'qwen35-08', name: 'Qwen3.5 0.8B', by: 'Alibaba, Apache 2.0', file: 'qwen35-08.gguf', size: 532517120, ram: 3, note: 'Fast and small. Simple answers, weak in Nepali.', repo: 'ai/qwen3.5', sha: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517' },
  { id: 'qwen35-2', name: 'Qwen3.5 2B', by: 'Alibaba, Apache 2.0', file: 'qwen35-2.gguf', size: 1280835840, ram: 5, note: 'Better answers in English and Korean.', repo: 'ai/qwen3.5', sha: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223' },
  { id: 'gemma4-e2b', name: 'Gemma 4 E2B', by: 'Google, Apache 2.0', file: 'gemma4-e2b.gguf', size: 2620370976, ram: 7, note: 'Best tested. Good English, Korean and Nepali.', repo: 'ai/gemma4', sha: 'e531007218dfab990486a5de7676a6932d6ea8dea233d1f698d7c21cf8a16889' },
  { id: 'gemma4-e4b', name: 'Gemma 4 E4B', by: 'Google, Apache 2.0', file: 'gemma4-e4b.gguf', size: 4215695776, ram: 11, note: 'Larger. For tablets with 12 GB of memory or more.', repo: 'ai/gemma4', sha: 'df0fd4ee07072c607c29a0a1cb4f98918426cca12f45a2776bdd6ee6d09a4de3', native: true }];
const PACKS = [
  { id: 'voice', name: 'Female voice: English and Korean', size: 128774318, by: 'Supertonic 3, OpenRAIL-M' }, { id: 'voice-ne', name: 'Female voice: Nepali', size: 33214875, by: 'Piper, CC BY-SA 4.0' },
  { id: 'listen', name: 'Speech recognition: English and Korean', size: 207557382, by: 'Whisper base, MIT' }, { id: 'listen-ne', name: 'Speech recognition: Nepali (approximate)', size: 292571207, by: 'Omnilingual ASR, Apache 2.0' }];
const LANGS = { en: 'English', ko: '한국어', ne: 'नेपाली' }, CODE = { en: 'en-US', ko: 'ko-KR', ne: 'ne-NP' };
const IDEAS = ['How much did I spend this month?', 'How much can I save this month?', 'Calculate my weekly salary.', 'When did my scholarship arrive?', 'How much did I send to Nepal?', 'Help me understand compound interest.'];
const DEF = { lang: 'auto', voice: 0, speed: 1, volume: 1, speak: false, talk: false, comment: true, model: '', server: '', rates: {}, webVoice: {} };
let tab = 'Chat', msgs = [], set = { ...DEF }, prev = null, busy = '', info = null, model = null, voice = {}, work = {}, doc = null, note = '', loaded = false, listening = false, speaking = '', job = 0, webVoices = [], hearing = {}, redone = false, asked = false;
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = () => window.GKSApp.ai, today = () => app().today(), gb = n => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
const btn = (t, a, v = '', cls = '', x = '') => `<button class="btn ${cls}" data-act="ai" data-v="${a}" data-id="${esc(v)}" ${x}>${t}</button>`;
const say = t => window.GKSApp.toast(t), shown = () => !!$('aiPage'), draw = () => { if (shown()) window.GKSApp.ai.redraw(); };

/* ---------- storage: a small database of its own ---------- */
let mem = {}, dbp = null;
const db = () => dbp || (dbp = new Promise(res => { try { const r = indexedDB.open('gks-ai', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }));
const kv = async (mode, f) => { const d = await db(); if (!d) return null; return new Promise(res => { try { const t = d.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => res(null); } catch (e) { res(null); } }); };
const get = async k => (await kv('readonly', s => s.get(k))) ?? mem[k], put = (k, v) => { mem[k] = v; return kv('readwrite', s => s.put(v, k)); };
const keepChat = () => put('chat', JSON.parse(JSON.stringify(msgs.slice(-60).map(m => ({ ...m, live: undefined }))))), keepSet = () => put('settings', JSON.parse(JSON.stringify(set)));

/* ---------- the engine: Android's own library, or a page of this app that runs the model in the browser ---------- */
const waiting = new Map(), frames = {}; let calls = 0;
function reply(id, kind, value) { const w = waiting.get(id); if (!w) return; if (kind === 'progress') return w.on && w.on(...[].concat(value)); waiting.delete(id); if (kind === 'done') w.ok(value); else w.no(Error(value || 'This did not work.')); }
addEventListener('message', e => { const m = e.data || {}; for (const f of Object.values(frames)) if (f.el.contentWindow === e.source) { if (m.ready) f.open(); else if ('done' in m) reply(m.id, 'done', m.done); else if (m.error) reply(m.id, 'error', m.error); else if ('progress' in m) reply(m.id, 'progress', m.progress); } });
function frame(name, src) {
  if (frames[name]) return frames[name].ready; const el = document.createElement('iframe'); el.title = name; el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'position:fixed;width:1px;height:1px;left:-9px;top:0;border:0;visibility:hidden'; el.allow = 'cross-origin-isolated; local-network-access'; el.src = src;
  const f = frames[name] = { el }; f.ready = new Promise((ok, no) => { f.open = () => ok(el.contentWindow); setTimeout(() => no(Error(native ? 'Please update “Android System WebView” in the Play Store to use this.' : 'This part of the app could not be opened. Open the app once with internet, then try again.')), 20000); }); f.ready.catch(() => { el.remove(); delete frames[name]; }); document.body.append(el); return f.ready;
}
async function engine(name, args, on) {
  const id = 'c' + (++calls); const p = new Promise((ok, no) => waiting.set(id, { ok, no, on })); p.catch(() => {});
  if (native) window.GKSLocal.call(id, name, JSON.stringify(args || {}));
  else { let w; try { w = await frame('llm', 'ai/llm.html'); } catch (e) { waiting.delete(id); throw e; } w.postMessage({ id, job: name, args }, '*'); }
  return p;
}
async function readFile(f, on) {
  const w = await frame('files', native ? 'https://appassets.androidplatform.net/ai/files.html' : 'ai/files.html'), id = 'c' + (++calls), bytes = await f.arrayBuffer(), langs = set.lang === 'ne' ? 'nep+eng' : 'kor+eng';
  const p = new Promise((ok, no) => waiting.set(id, { ok, no, on })); w.postMessage({ read: id, name: f.name, type: f.type, bytes, langs }, '*', [bytes]); return p;
}
const ram = () => (info && info.ram ? info.ram / 1e9 : navigator.deviceMemory || 4), room = () => (ram() >= 5.5 ? 4096 : 2048);
const list = () => { const own = Object.keys((info || {}).files || {}).filter(f => /\.gguf$/.test(f) && !MODELS.some(m => m.file === f)).map(f => ({ id: f, name: f.replace(/\.gguf$/, ''), by: 'your own file', file: f, size: info.files[f], ram: info.files[f] / 1e9 * 1.3 + 1.5, note: '', own: true })); return [...MODELS.filter(m => native || !m.native), ...own]; };
const has = m => ((info || {}).files || {})[m.file] >= m.size, best = () => [...MODELS].filter(m => (native || !m.native) && m.ram <= ram() + .6).pop();
async function refreshInfo() { try { info = await engine('info'); } catch (e) { info = { files: {}, error: e.message }; } if (native) voice = info.voice || {}; }
async function useModel(id) {
  if (set.server && !native) { work.load = 'Connecting to the model on this computer…'; draw(); try { const a = await engine('server', { url: set.server }); model = { id: 'server', name: a.name || 'Local server', ...a, family: a.family || B.familyOf(a.arch) }; } catch (e) { model = null; note = e.message; } delete work.load; return draw(); }
  const m = list().find(x => x.id === id); if (!m || !has(m)) return; work.load = 'Opening ' + m.name + '…'; draw();
  try { const a = await engine('load', { name: m.file, context: room() }); model = { id, name: m.name, ...a, family: a.family || B.familyOf(a.arch) }; set.model = id; keepSet(); note = ''; } catch (e) { model = null; note = e.message; }
  delete work.load; draw();
}
async function start() {
  if (loaded) return; loaded = true; set = { ...DEF, ...(await get('settings')) }; msgs = (await get('chat')) || []; if (window.speechSynthesis) { const f = () => { webVoices = speechSynthesis.getVoices().filter(v => v.localService); }; f(); speechSynthesis.onvoiceschanged = () => { f(); if (tab === 'Set-up') draw(); }; } if (!native) { if (navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.active.postMessage('assistant')).catch(() => {}); }
  draw(); if (native || set.model || set.server) { await refreshInfo(); draw(); await useModel(set.model || (list().find(has) || {}).id); }
}
// Some browsers built on Chromium stop the whole page at this question, so it is asked only when the user wants to speak.
async function webListen() { asked = true; const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (R && R.available) for (const l of Object.keys(LANGS)) try { hearing[l] = await R.available({ langs: [CODE[l]], processLocally: true }); } catch (e) { } }

/* ---------- conversation ---------- */
const summary = lang => { try { const c = app().ctx(set.rates), q = t => ({ tool: t, lang, period: null, periods: [], cat: '', person: '' }); return [B.run(q('cansave'), c), B.run(q('savings'), c), B.run(q('top'), c)].filter(r => !r.empty).map(B.factsOf).join('\n'); } catch (e) { return ''; } };
const WORDS = { nomodel: { en: 'I can answer this better with an AI model. Download one under Set-up, or ask about your own records.', ko: '이 질문은 AI 모델이 있으면 더 잘 답할 수 있습니다. Set-up에서 모델을 받거나, 내 기록에 대해 물어보세요.', ne: 'यो प्रश्नको उत्तर AI मोडेल भए राम्ररी दिन सक्छु। Set-up मा मोडेल डाउनलोड गर्नुहोस्, वा आफ्नो रेकर्डबारे सोध्नुहोस्।' } };
async function generate(m, prompt, sources, limit = 260) {
  const mine = job; let last = ''; m.live = true; m.text = ''; draw();
  const show = t => { last = String(t).replace(/<\|?[a-z_|]*\|?>/gi, '').replace(/<think>[\s\S]*?(<\/think>|$)/, ''); m.text = B.guard(last, sources).text; const e = $('live'); if (e) { e.textContent = m.text || '…'; down(); } };
  const done = await engine('generate', { prompt, grammar: '', limit, temp: .3 }, show); if (typeof done === 'string') show(done); const g = B.guard(last.trim(), sources); m.text = g.text; m.removed = g.removed; m.live = false; return mine === job;
}
async function ask(text, spoken) {
  text = String(text || '').trim().slice(0, 1000); if (!text || busy) return; quiet(); const mine = ++job; note = '';
  msgs.push({ me: true, text }); busy = 'Thinking…'; draw(); await new Promise(r => setTimeout(r, 20));
  const c = app().ctx(set.rates), names = app().people(); let q = B.parse(text, today(), names, prev), m = { text: '', at: Date.now() }; const lang = set.lang !== 'auto' && B.langOf(text) === 'en' && spoken ? set.lang : B.langOf(text); if (q) q.lang = lang;
  try {
    const hits = q ? [] : found(text, lang);
    if (!q && model && !hits.length && !doc) { const t = String(await engine('generate', { prompt: B.chooser(model.family, text), grammar: B.GRAMMAR, limit: 8, temp: 0 })).trim(); if (mine !== job) return; if (B.TOOLS.includes(t) && t !== 'talk') { const p = B.periods(text.toLowerCase(), today()).list; q = { tool: t, lang, period: p[0] || null, periods: p, cat: '', person: '', metric: 'expenses', kind: '' }; m.guess = true; } }
    if (q) {
      const r = B.run(q, c), add = r.action && r.action.type === 'add' && r.action.kind === 'tx' && r.action.rec; if (add && !add.item) { const k = Docs.kindOf(text); if (k.category === add.category || add.category === 'Miscellaneous') Object.assign(add, k); } prev = ['add', 'delete', 'edit', 'open', 'help', 'math'].includes(q.tool) ? null : q; Object.assign(m, { text: r.say, lines: r.lines, notes: r.notes, page: r.page, action: r.action, from: ['math', 'convert', 'wage', 'compound', 'minimum'].includes(q.tool) ? 'Calculator' : q.tool === 'help' || q.tool === 'open' ? '' : 'Your records' }); msgs.push(m); draw();
      if (r.action && r.action.type === 'open') { msgs = msgs.slice(); keepChat(); busy = ''; return app().open(r.action.page); }
      if (spoken || set.speak) speak(r.say, lang, spoken);
      if (model && set.comment && !r.empty && !r.action && ['spending', 'top', 'compare', 'remit', 'cansave', 'savings', 'goals', 'compound'].includes(q.tool)) {
        const n = { text: '', at: Date.now(), from: 'AI comment', ai: true }, facts = B.factsOf(r); msgs.push(n); await generate(n, B.ask(model.family, lang, text + '\n(The figures are already shown. Add one helpful observation in two short sentences.)', facts, []), [facts, text], 120); if (!n.text.replace(/\[…\]|\s/g, '')) msgs = msgs.filter(x => x !== n);
      }
    } else {
      const src = hits.map(h => ({ title: h.p.title, source: h.p.source, date: h.p.date, old: h.p.outdated, id: h.p.id })), pass = hits.map(h => h.p), about = /\b(i|my|me)\b|내|제가|나는|मेरो|मैले|म /i.test(text); m.src = src;
      if (!model) { if (pass.length) Object.assign(m, { text: pass[0].text, from: pass[0].file ? 'Your file' : 'Library', src: src.slice(0, 1) }); else m.text = WORDS.nomodel[lang]; msgs.push(m); if (spoken || set.speak) speak(m.text, lang, spoken); }
      else {
        m.from = pass.length ? 'AI on this device, from the ' + (pass.some(p => p.file) ? 'file' : 'library') : 'AI on this device, no source: check important facts'; m.ai = true; msgs.push(m); const facts = about ? summary(lang) : '', before = msgs.filter(x => !x.me && x.text && x !== m).slice(-1).map(x => x.text).join(''), S = n => [facts, text, before, ...pass.slice(0, n).map(p => p.title + ' ' + p.text)];
        try { await generate(m, B.ask(model.family, lang, text, facts, pass, before), S(3)); } catch (e) { if (e.message !== 'too long') throw e; await generate(m, B.ask(model.family, lang, text, facts.slice(0, 500), pass.slice(0, 1).map(p => ({ ...p, text: p.text.slice(0, 600) }))), S(1)); }
        if (!m.text && pass.length) Object.assign(m, { text: pass[0].text, from: 'Library', ai: false }); if (spoken || set.speak) speak(m.text, lang, spoken);
      }
    }
  } catch (e) { if (mine === job) { m.live = false; if (!msgs.includes(m)) msgs.push(m); m.text = m.text || (e.message === 'stopped' ? 'Stopped.' : e.message); } }
  msgs.forEach(x => { x.live = false; }); if (mine === job) busy = ''; keepChat(); draw(); down();
}
// Passages from the open file first, then from the library.
let libs = {};
function found(text, lang) {
  const ix = libs[lang + today()] || (libs[lang + today()] = B.index(Lib.passages(lang, today()))), l = B.search(ix, text, 3); if (!doc || !doc.text) return l;
  if (!doc.ix) { const parts = [], lines = doc.text.split('\n'); for (let i = 0; i < lines.length; i += 12) parts.push({ id: 'f' + i, title: doc.name, text: lines.slice(i, i + 16).join('\n').slice(0, 900), source: 'Your file', date: '', file: true }); doc.ix = B.index(parts); }
  const d = B.search(doc.ix, text, 3), named = /\b(file|document|receipt|slip|contract|statement|pdf)\b|파일|문서|영수증|명세서|계약서|फाइल|कागज|रसिद/i.test(text); return d.length ? [...d, ...(named ? [] : l)].slice(0, 3) : named ? doc.ix.docs.slice(0, 2).map(x => ({ p: x.p, score: 1 })) : l;
}
function stop() { job++; busy = ''; quiet(); engineQuiet('stop'); msgs.forEach(m => { m.live = false; }); draw(); }
const engineQuiet = n => { if (model || native) engine(n).catch(() => {}); };

/* ---------- voice ---------- */
const KO = '영일이삼사오육칠팔구', koNum = n => { if (!n) return '영'; let s = ''; [[1e8, '억'], [1e4, '만'], [1, '']].forEach(([u, w]) => { const p = Math.floor(n / u) % 1e4; if (!p) return; let t = ''; [[1000, '천'], [100, '백'], [10, '십'], [1, '']].forEach(([a, b]) => { const d = Math.floor(p / a) % 10; if (d) t += (d > 1 || a === 1 ? KO[d] : '') + b; }); s += (t === '일' && w === '만' ? '' : t) + w; }); return s; };
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const enNum = n => (n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : n < 1000 ? ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + enNum(n % 100) : '') : n < 1e6 ? enNum(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + enNum(n % 1000) : '') : enNum(Math.floor(n / 1e6)) + ' million' + (n % 1e6 ? ' ' + enNum(n % 1e6) : ''));
// Written amounts as they are said aloud, so the voice reads every number correctly.
function spoken(t, lang) {
  t = t.replace(/\[…\]/g, ' ').replace(/−/g, '-').replace(/주휴수당/g, lang === 'ko' ? '주휴수당' : lang === 'ne' ? 'साप्ताहिक बिदा भत्ता' : 'weekly holiday pay').replace(/₩\s?([\d,]+)/g, (_, n) => n + (lang === 'ko' ? '원' : lang === 'ne' ? ' वोन' : ' won')).replace(/%/g, lang === 'ko' ? '퍼센트' : lang === 'ne' ? ' प्रतिशत' : ' percent').replace(/\bNPR\s?/g, lang === 'ko' ? '네팔 루피 ' : lang === 'ne' ? 'नेपाली रुपैयाँ ' : 'Nepali rupees ').replace(/(\d),(?=\d{3})/g, '$1');
  if (lang === 'en') t = t.replace(/\b(20\d\d)\b(?! won)/g, (_, y) => 'twenty ' + (y % 100 < 10 ? 'oh ' : '') + enNum(y % 100 || 0)); const num = lang === 'ko' ? koNum : lang === 'en' ? enNum : null;
  if (num) t = t.replace(/\d+(?:\.\d+)?/g, x => { const [a, b] = x.split('.'); if (a.length > 12) return x; return num(Number(a)) + (b ? (lang === 'ko' ? '점' : ' point ') + [...b].map(d => (lang === 'ko' ? KO[d] : ONES[d])).join(lang === 'ko' ? '' : ' ') : ''); }); return t.replace(/[#*_`|]/g, ' ').replace(/\s+/g, ' ').trim();
}
const sentences = t => (t.match(/[^.!?।。\n]+[.!?।。]*/g) || [t]).map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
const canSpeak = l => (native ? !!voice[l === 'ne' ? 'voice-ne' : 'voice'] : !!pickVoice(l)), canHear = l => (native ? !!voice[l === 'ne' ? 'listen-ne' : 'listen'] : hearing[l] === 'available');
const FEMALE = /female|zira|aria|jenny|samantha|karen|moira|tessa|fiona|serena|susan|hazel|heera|yuna|heami|sunhi|sun-hi|suhyun|sora|flo|sandy|shelley|google uk english female|여성/i;
function pickVoice(l) { const m = webVoices.filter(v => v.lang.toLowerCase().startsWith(l)); return m.find(v => v.voiceURI === set.webVoice[l]) || m.find(v => FEMALE.test(v.name)) || null; }
async function speak(text, lang, goOn) {
  lang = lang || B.langOf(text); if (!canSpeak(lang)) { if (goOn) note = 'There is no offline ' + LANGS[lang] + ' voice on this device yet. See Set-up.'; return draw(); }
  quiet(); const id = speaking = 's' + (++calls); draw(); const parts = sentences(spoken(text, lang));
  try { if (native) await engine('speak', { parts, lang, sid: lang === 'ne' ? 0 : set.voice, speed: set.speed, volume: set.volume }); else await new Promise(ok => { let left = parts.length; if (!left) ok(); parts.forEach(p => { const u = new SpeechSynthesisUtterance(p); u.voice = pickVoice(lang); u.lang = u.voice.lang; u.rate = set.speed; u.volume = set.volume; u.onend = u.onerror = () => { if (!--left) ok(); }; speechSynthesis.speak(u); }); }); } catch (e) { note = e.message; }
  if (speaking !== id) return; speaking = ''; draw(); if (goOn && set.talk && shown() && !busy) listen();
}
function quiet() { const was = speaking; speaking = ''; held = false; if (!was) return; if (native) engine('hush').catch(() => {}); else if (window.speechSynthesis) speechSynthesis.cancel(); }
let held = false; function hold() { held = !held; if (native) engine(held ? 'pause' : 'resume').catch(() => {}); else held ? speechSynthesis.pause() : speechSynthesis.resume(); draw(); }
let rec = null;
async function listen() {
  const lang = set.lang === 'auto' ? 'en' : set.lang; if (listening) { if (native) engine('endListen').catch(() => {}); else if (rec) rec.stop(); return; }
  if (busy) stop(); quiet(); if (!native && !asked) await webListen(); if (!canHear(lang)) { note = native ? 'Download “' + PACKS.find(p => p.id === (lang === 'ne' ? 'listen-ne' : 'listen')).name + '” under Set-up first.' : hearing[lang] === 'downloadable' ? 'This browser can listen offline in ' + LANGS[lang] + '. Install its language pack under Set-up first.' : 'This browser cannot listen offline in ' + LANGS[lang] + ', so the microphone stays off. Please type, or use the Android app.'; return draw(); }
  listening = true; note = ''; draw(); let heard = '';
  try {
    if (native) heard = await engine('listen', { lang }, x => { const e = $('aiHear'); if (e) e.textContent = x === 'reading' ? 'Understanding…' : 'Listening in ' + LANGS[lang] + '…'; });
    else heard = await new Promise((ok, no) => { const R = window.SpeechRecognition || window.webkitSpeechRecognition; rec = new R(); rec.lang = CODE[lang]; rec.processLocally = true; if (rec.processLocally !== true) return no(Error('This browser cannot listen offline.')); let t = ''; rec.onresult = e => { t = [...e.results].map(r => r[0].transcript).join(' '); }; rec.onerror = e => no(Error(e.error === 'not-allowed' ? 'Allow the microphone for this page first.' : e.error === 'no-speech' ? 'I did not hear anything.' : 'Listening did not work: ' + e.error)); rec.onend = () => ok(t); rec.start(); });
  } catch (e) { note = e.message; }
  listening = false; rec = null; heard = String(heard || '').trim(); if (!heard) { note = note || 'I did not hear anything.'; return draw(); }
  // Approximate recognition is shown for checking first, instead of being answered blindly.
  if (lang === 'ne') { draw(); if ($('aiText')) { $('aiText').value = heard; $('aiText').focus(); } note = 'Check what I heard, then press Send.'; const e = $('aiNote'); if (e) e.textContent = note; return; } ask(heard, true);
}

/* ---------- files ---------- */
const TYPES = { tx: 'Expense', inc: 'Income', pay: 'Salary', remit: 'Family remittance', savings: 'Savings' };
async function openFile(f) {
  if (!f) return; if (f.size > 40e6) { note = 'This file is larger than 40 MB.'; return draw(); } doc = null; note = ''; work.file = 'Reading ' + f.name + '…'; draw();
  try { const r = await readFile(f, p => { const e = $('aiWork'); if (e) e.textContent = 'Reading ' + f.name + '… ' + Math.round(p * 100) + '%'; }), rows = r.rows || (r.csv !== undefined ? Docs.csv(r.csv) : null), x = rows ? Docs.fromRows(rows, today()) : Docs.fromText(r.text, today()), data = app().data();
    doc = { name: f.name, ...x, text: rows ? rows.slice(0, 3000).map(l => l.join(' ')).join('\n') : r.text, pages: r.pages, cut: r.cut, read: r.read, sure: r.sure }; doc.drafts = x.drafts.slice(0, 1000).map(d => { const dup = Docs.already(d, data); return { ...d, dup, on: d.sure && !dup && !(r.read && r.sure < 60) }; }); redone = true;
  } catch (e) { note = e.message; } delete work.file; draw();
}
const WHAT = { receipt: 'Receipt', salary: 'Salary slip', remit: 'Remittance receipt', contract: 'Work contract', statement: 'Bank statement', own: 'Money Manager export', text: 'Text' };
function readDrafts() { if (!doc || !$('aiDoc')) return; document.querySelectorAll('[data-draft]').forEach(e => { const d = doc.drafts[+e.dataset.draft], r = d.rec, v = k => { const x = e.querySelector(`[data-k="${k}"]`); return x ? x.value.trim() : undefined; }, n = k => Math.round(Number(v(k)) || 0); d.on = e.querySelector('[data-k="on"]').checked; r.date = v('date') ?? r.date; const a = v('amount') !== undefined ? n('amount') : 0; if (d.kind === 'remit') { r.krw = a || r.krw; if (v('fee') !== undefined) r.fee = n('fee'); if (v('got') !== undefined) { if (r.rcur) r.got = Number(v('got')) || 0; else r.npr = Number(v('got')) || 0; } r.person = v('person') ?? r.person; r.service = v('service') ?? r.service; } else r.amount = a || r.amount; if (v('category') !== undefined && v('category') !== r.category) { r.category = v('category'); r.item = ''; } if (v('kind') !== undefined) r.kind = v('kind'); if (v('month') !== undefined) r.month = v('month'); }); }
function draftHtml(d, i) {
  const r = d.rec, f = (l, k, v, t = 'text', x = '') => `<label class="label">${l}<input class="field" data-k="${k}" type="${t}" value="${esc(v)}" ${x}></label>`, sel = (l, k, o, v) => `<label class="label">${l}<select class="field" data-k="${k}">${o.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`, L = app().lists();
  return `<div class="smart" data-draft="${i}"><label style="display:flex;gap:9px;align-items:center;min-height:40px"><input type="checkbox" data-k="on" ${d.on ? 'checked' : ''} style="width:20px;height:20px"><span><b>${TYPES[d.kind]} · ${B.won(r.amount || r.krw)}</b> <span class="muted">${esc([r.date || 'no date', r.desc || r.person || r.note].filter(Boolean).join(' · '))}</span></span></label>${d.error ? `<div class="alert over">${esc(d.error)}</div>` : ''}${d.dup ? '<span class="tag near">Looks already recorded</span>' : !d.sure ? '<span class="tag info">Please check</span>' : ''}
  <details class="more"><summary>Check or change</summary><div class="twocol" style="margin:0">${sel('Type', 'type', Object.values(TYPES), TYPES[d.kind])}${f('Date', 'date', r.date, 'date')}${f(d.kind === 'remit' ? 'Sent (₩), without fee' : 'Amount (₩)', 'amount', r.amount || r.krw, 'number')}${d.kind === 'tx' ? sel('Category', 'category', L.cats, r.category) : d.kind === 'inc' ? sel('Kind', 'kind', L.income, r.kind) : d.kind === 'pay' ? f('Salary for the month', 'month', r.month, 'month') : d.kind === 'remit' ? f('Fee (₩)', 'fee', r.fee, 'number') + f('Received (' + (r.rcur || 'NPR') + ')', 'got', r.rcur ? r.got : r.npr, 'number', 'step="any"') + f('Receiving person', 'person', r.person) + f('Service', 'service', r.service) : ''}</div></details></div>`;
}
function filesHtml() {
  return `<div class="panel"><b>Read a file on this device</b><p class="muted">Salary slips, bank statements, contracts, receipts and spreadsheets. PDF, DOCX, XLSX, CSV, TXT, JPG or PNG. The file is never uploaded and is forgotten when you close the app. Nothing is saved until you confirm.</p>${work.file ? `<p id="aiWork"><b>${esc(work.file)}</b></p>` : `<label class="btn" style="display:flex;align-items:center;justify-content:center">Choose a file<input type="file" id="aiFile" style="position:absolute;opacity:0;width:1px;height:1px" ${native ? '' : 'accept=".pdf,.docx,.xlsx,.csv,.tsv,.txt,.jpg,.jpeg,.png"'}></label>`}${note ? `<div class="alert near" id="fileNote" style="margin-top:10px"><span>${esc(note)}</span></div>` : ''}</div>
  ${doc ? `<div class="panel" id="aiDoc"><b>${esc(doc.name)}</b><p class="muted">${esc([WHAT[doc.type], doc.pages && doc.pages + ' page' + (doc.pages > 1 ? 's' : ''), doc.read && 'read from a picture, so check every number', doc.cut && 'only the first 40 pages were read'].filter(Boolean).join(' · '))}</p>${doc.facts.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}${doc.notes.map(n => `<div class="alert info"><span>${esc(n)}</span></div>`).join('')}
  ${doc.drafts.length ? `<p style="margin:12px 0 0"><b>${doc.drafts.length} record${doc.drafts.length > 1 ? 's' : ''} found.</b> <span class="muted">Tick the ones to add.</span></p>${doc.drafts.slice(0, 200).map(draftHtml).join('')}${doc.drafts.length > 200 ? '<p class="muted">The first 200 are shown. The rest follow after you add or untick these.</p>' : ''}<div style="height:10px"></div>${btn('Add the ticked records', 'import', '', '', 'style="width:100%"')}` : '<p class="muted">No record could be read from this file with certainty. You can still ask about its text in Chat.</p>'}
  <details class="more"><summary>Show the text that was read</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:300px;overflow:auto">${esc((doc.text || '').slice(0, 20000))}</pre></details>${btn('Ask about this file', 'tab', 'Chat', 'soft')} ${btn('Close file', 'closeDoc', '', 'soft')}</div>` : ''}`;
}
function importDrafts() {
  readDrafts(); const l = doc.drafts.slice(0, 200).filter(d => d.on); if (!l.length) return alert('Tick at least one record.'); if (!confirm('Add ' + l.length + ' record' + (l.length > 1 ? 's' : '') + ' to your Money Manager?')) return; let n = 0;
  l.forEach(d => { d.error = app().add(d.kind, d.rec, true); if (!d.error) { n++; d.gone = true; } }); doc.drafts = doc.drafts.filter(d => !d.gone); redone = true; app().saved(); if (!doc.drafts.some(d => d.error)) note = ''; draw(); say(n + ' record' + (n === 1 ? '' : 's') + ' added.' + (n < l.length ? ' ' + (l.length - n) + ' still need a correction.' : ''));
}

/* ---------- screens ---------- */
const down = () => { const e = $('aiEnd'); if (e && tab === 'Chat') e.scrollIntoView({ block: 'nearest' }); };
const row = (l, v) => `<div class="row"><span>${esc(l)}</span><b class="right">${esc(v)}</b></div>`;
function bubble(m, i) {
  if (m.me) return `<div class="bub me">${esc(m.text)}</div>`;
  return `<div class="bub">${m.from ? `<div class="muted" style="margin-bottom:4px">${esc(m.from)}</div>` : ''}<div ${m.live ? 'id="live"' : ''} style="white-space:pre-line">${esc(m.text || (m.live ? '…' : ''))}</div>${m.guess ? '<p class="muted">This is my best guess at what you asked.</p>' : ''}${m.lines && m.lines.length ? `<div style="margin-top:6px">${m.lines.map(([k, v]) => row(k, v)).join('')}</div>` : ''}${(m.notes || []).map(n => `<p class="muted" style="margin:8px 0 0">${esc(n)}</p>`).join('')}${m.removed ? '<p class="muted">[…] marks a number I took out, because it was not in your records or the library.</p>' : ''}
  ${(m.src || []).map(s => `<p class="muted" style="margin:8px 0 0">Source: ${esc(s.title)}. ${esc(s.source)}${s.source === 'Your file' ? '' : s.date ? ', ' + esc(s.date) : ', date not confirmed'}.${s.old ? ' <span class="tag near">May be outdated</span>' : ''}</p>`).join('')}
  ${m.action && !m.done ? actionHtml(m, i) : m.done ? `<p><b>${esc(m.done)}</b></p>` : ''}<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">${!m.live && m.text ? btn('Listen', 'say', i, 'soft small') : ''}${m.page && !m.live ? `<button class="btn soft small" data-page="${m.page}">Open ${m.page}</button>` : ''}</div></div>`;
}
function actionHtml(m, i) {
  const a = m.action, r = a.rec || {}; if (a.type === 'edit') return btn('Open the record', 'doIt', i); if (a.type === 'delete') return `<div class="alert over"><span>${esc(a.text)}</span></div>${btn('Yes, delete it', 'doIt', i)} ${btn('Keep it', 'no', i, 'soft')}`;
  if (a.type === 'budget') return `<p class="muted">Use these amounts as your budgets for this month? Your current budgets for the month are replaced.</p>${btn('Yes, use this budget', 'doIt', i)} ${btn('No', 'no', i, 'soft')}`;
  const f = (l, k, v, t = 'text', x = '') => `<label class="label">${l}<input class="field" id="f${k}${i}" type="${t}" value="${esc(v)}" ${x}></label>`, L = app().lists(), sel = (l, k, o, v) => `<label class="label">${l}<select class="field" id="f${k}${i}">${o.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
  return `<div class="twocol" style="margin:10px 0 0">${f('Date', 'date', r.date, 'date')}${f('Amount (₩)', 'amount', r.amount, 'number')}${a.kind === 'tx' ? sel('Category', 'category', L.cats, r.category) + f('Description', 'desc', r.desc) : a.kind === 'inc' ? sel('Kind', 'kind', L.income, r.kind) : a.kind === 'remit' ? f('Received (NPR)', 'npr', r.npr || '', 'number', 'step="any"') + f('Fee (₩)', 'fee', 0, 'number') + f('Receiving person', 'person', r.person) + f('Transfer service', 'service', L.service) : ''}</div>${btn('Yes, add it', 'doIt', i)} ${btn('Cancel', 'no', i, 'soft')}`;
}
function chatHtml() {
  const mic = (!native && !asked && !!(window.SpeechRecognition || window.webkitSpeechRecognition)) || canHear(set.lang === 'auto' ? 'en' : set.lang);
  return `<div class="panel" id="aiChat">${msgs.length ? msgs.slice(-30).map((m, i) => bubble(m, msgs.length - Math.min(30, msgs.length) + i)).join('') : `<b>Ask about your money</b><p class="muted">In English, 한국어 or नेपाली. Figures are calculated from your own records, never guessed.</p><div class="chips">${IDEAS.map(t => `<button class="btn soft" style="text-align:left" data-act="ai" data-v="idea" data-id="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}<div id="aiEnd"></div></div>
  <div class="composer"><p class="muted" id="aiNote" style="margin:0 0 6px">${esc(work.load || note)}</p>${doc ? `<p class="muted" style="margin:0 0 6px">Open file: ${esc(doc.name)}</p>` : ''}${listening ? '<p id="aiHear" style="margin:0 0 6px;font-weight:700">Listening…</p>' : ''}
  <div style="display:flex;gap:8px"><input id="aiText" class="field" style="margin:0" autocomplete="off" placeholder="Type a question" aria-label="Your question" ${busy ? 'disabled' : ''}>${busy ? btn('Stop', 'stop') : btn('Send', 'send')}</div>
  <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">${btn(listening ? 'Finish' : '🎤 Speak', 'mic', '', mic ? '' : 'soft', `aria-label="${listening ? 'Finish speaking' : 'Speak your question'}"`)}<select class="field" id="aiLang" style="width:auto;margin:0" aria-label="Language I speak">${[['auto', 'Speak: English'], ['ko', 'Speak: 한국어'], ['ne', 'Speak: नेपाली']].map(([v, t]) => `<option value="${v}" ${v === set.lang || (v === 'auto' && set.lang === 'en') ? 'selected' : ''}>${t}</option>`).join('')}</select>${speaking ? btn(held ? 'Go on' : 'Pause', 'hold', '', 'soft') + btn('Quiet', 'quiet', '', 'soft') : ''}</div></div>`;
}
const libraryHtml = () => `<div class="panel"><b>Offline finance library</b><p class="muted">Short articles written for this app, with the source to check them against. Last checked ${Lib.CHECKED}. This is general information, not financial, legal or tax advice.</p></div>${Lib.passages(set.lang === 'auto' ? 'en' : set.lang, today()).map(a => `<details class="panel"><summary>${esc(a.title)} ${a.outdated ? '<span class="tag near">May be outdated</span>' : a.changes ? '<span class="tag info">Changes over time</span>' : ''}</summary><p style="line-height:1.6">${esc(a.text)}</p><p class="muted">Source: ${esc(a.source)}${a.date ? ', ' + a.date : ', date not confirmed'}</p></details>`).join('')}`;
function meter(id) { const p = work[id]; return p ? `<div class="line" style="margin:8px 0"><span id="bar-${esc(id)}" style="width:${p.share || 0}%;background:#16835b"></span></div><span class="muted" id="txt-${esc(id)}">${esc(p.text || 'Starting…')}</span> ${btn('Pause', 'cancel', id, 'soft small')}` : ''; }
function setupHtml() {
  const b = best(), ch = (k, t) => `<label class="row"><span>${t}</span><input type="checkbox" data-ai="${k}" ${set[k] ? 'checked' : ''} style="width:20px;height:20px"></label>`, free = info && info.free;
  return `<div class="panel"><b>This device</b>${info ? row('Memory', info.ram ? gb(info.ram) : navigator.deviceMemory ? navigator.deviceMemory + ' GB or more' : 'Not told by this browser') + row('Free storage', free ? gb(free) : 'Unknown') + row('AI model', model ? model.name : 'None open') + (b ? row('Suggested model', b.name) : '') : '<p class="muted">Checking…</p>'}${ram() < 3.5 ? '<p class="muted">This device has little memory. The calculator, records and library work fully without a model.</p>' : ''}${info && info.error ? `<p class="muted">${esc(info.error)}</p>` : ''}</div>
  <div class="panel"><b>AI models</b><p class="muted">Optional and free. Download once on Wi-Fi, then it works without internet. The model runs on this device and nothing you ask leaves it.</p><p class="muted">${esc(work.load || note)}</p>
  ${list().map(m => `<div class="smart"><b>${esc(m.name)}</b> ${b && b.id === m.id ? '<span class="tag ok">Suggested</span>' : m.ram > ram() + .6 ? '<span class="tag near">May need more memory</span>' : ''}<div class="muted">${gb(m.size)} storage · about ${Math.ceil(m.ram)} GB memory or more · ${esc(m.by)}</div><div class="muted">${esc(m.note)}</div>${meter(m.file)}${work[m.file] ? '' : `<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">${has(m) ? (model && model.id === m.id ? '<span class="tag ok">✓ In use</span>' : btn('Use', 'use', m.id)) + btn('Remove', 'removeModel', m.id, 'soft') : btn((info || {}).files && info.files[m.file + '.part'] ? 'Continue download' : 'Download', 'getModel', m.id) + (native ? '' : ' ' + '')}</div>`}</div>`).join('')}
  <div style="height:8px"></div>${native ? btn('Open a model file (GGUF)', 'importModel', '', 'soft') : `<label class="btn soft" style="display:inline-flex;align-items:center">Open a model file (GGUF)<input type="file" id="aiModel" style="position:absolute;opacity:0;width:1px;height:1px"></label>`}<p class="muted">Any other GGUF chat model can be used the same way.</p>${native ? '' : `<details class="more" ${set.server ? 'open' : ''}><summary>Larger models on a computer</summary><p class="muted">A browser tab can hold a model of about 3 GB. For larger and faster ones, run the free program llama.cpp on this same computer and give its address here. Only addresses on this computer are accepted.</p><label class="label">Address<input class="field" id="aiServer" value="${esc(set.server)}" placeholder="http://127.0.0.1:8080"></label>${btn('Connect', 'server', '', 'soft')}</details>`}</div>
  <div class="panel"><b>Voice</b>${native ? `<p class="muted">Download once. Speaking and listening then work without internet. The microphone is on only after you press Speak, and recordings are never saved.</p>${PACKS.map(p => `<div class="row"><span><b>${p.name}</b><div class="muted">${gb(p.size)} · ${p.by}</div>${meter(p.id)}</span>${work[p.id] ? '' : voice[p.id] ? `<span><span class="tag ok">✓ Ready</span><br><br>${btn('Remove', 'removePack', p.id, 'soft small')}</span>` : btn('Download', 'getPack', p.id)}</div>`).join('')}` : `<p class="muted">Only voices and recognition that work inside this computer are used. Online ones are never used.</p>${Object.keys(LANGS).map(l => { const v = webVoices.filter(x => x.lang.toLowerCase().startsWith(l)), p = pickVoice(l); return `<div class="row"><span><b>${LANGS[l]}</b><div class="muted">Listening: ${hearing[l] === 'available' ? 'ready' : hearing[l] === 'downloadable' ? btn('Install offline pack', 'installLang', l, 'soft small') : asked ? 'not available offline in this browser' : btn('Check', 'checkListen', '', 'soft small')}</div></span>${v.length ? `<select class="field" style="width:auto;margin:0" data-voice="${l}" aria-label="${LANGS[l]} voice">${p ? '' : '<option value="">Choose a voice</option>'}${v.map(x => `<option value="${esc(x.voiceURI)}" ${p && x.voiceURI === p.voiceURI ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '<span class="muted">No offline voice</span>'}</div>`; }).join('')}`}
  ${native ? `<label class="label" style="margin-top:12px">Voice<select class="field" data-ai="voice">${['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4', 'Voice 5'].map((t, i) => `<option value="${i}" ${+set.voice === i ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}<label class="label" style="margin-top:12px">Speed <input type="range" data-ai="speed" min="0.6" max="1.6" step="0.1" value="${set.speed}" style="width:100%"></label><label class="label">Volume <input type="range" data-ai="volume" min="0.1" max="1" step="0.1" value="${set.volume}" style="width:100%"></label>
  ${ch('speak', 'Read every answer aloud')}${ch('talk', 'Conversation: listen again after each spoken answer')}<div style="height:10px"></div><div style="display:flex;gap:8px;flex-wrap:wrap">${Object.keys(LANGS).filter(canSpeak).map(l => btn('Hear ' + LANGS[l], 'hear', l, 'soft')).join('')}${native && voice.voice && voice.listen ? btn('Test voice and listening', 'selfTest', '', 'soft') : ''}</div><p class="muted">${esc(work.test || '')}</p></div>
  <div class="panel"><b>Exchange rates I may use</b><p class="muted">Offline I cannot know today’s rate. I use your last recorded rate, or the one you type here.</p>${['NPR', 'USD'].map(c => { const r = set.rates[c]; return `<label class="label">${c === 'NPR' ? 'NPR for ₩1' : 'Won for 1 USD'}${r ? ' · set ' + r.date : ''}<input class="field" id="rate${c}" type="number" step="any" min="0" value="${r ? (c === 'NPR' ? r.per : Number((1 / r.per).toFixed(4))) : ''}" placeholder="${c === 'NPR' ? 'e.g. 0.098' : 'e.g. 1400'}"></label>`; }).join('')}${btn('Save rates', 'rates', '', 'soft')}</div>
  <div class="panel"><b>Answers</b>${ch('comment', 'Add a short AI comment to calculated answers')}<label class="label" style="margin-top:10px">Language for the library and speaking<select class="field" data-ai="lang">${[['auto', 'English'], ['ko', '한국어'], ['ne', 'नेपाली']].map(([v, t]) => `<option value="${v}" ${v === set.lang ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${btn('Clear this chat', 'clear', '', 'soft')}<p class="muted">Chats, models and voices stay on this device. They are not part of your backups or cloud sync.</p></div>`;
}
const html = () => { start(); if (!redone) readDrafts(); redone = false; const T = { Chat: chatHtml, Files: filesHtml, Library: libraryHtml, 'Set-up': setupHtml }; return `<div id="aiPage"><div class="title">Assistant</div><p class="muted">Works on this device without internet. ${model ? esc(model.name) + ' is ready.' : 'Calculator, records and library are ready. An AI model is optional.'}</p><div class="tabs" style="grid-template-columns:repeat(4,1fr)" role="tablist">${Object.keys(T).map(t => `<button role="tab" aria-selected="${t === tab}" class="${t === tab ? 'on' : ''}" data-act="ai" data-v="tab" data-id="${t}">${t}</button>`).join('')}</div>${T[tab]()}</div>`; };
function progress(id, n, total) { const w = work[id]; if (!w) return; w.share = total ? Math.min(100, n / total * 100) : 0; w.text = total && n >= total ? 'Checking the file…' : gb(n || 0) + ' of ' + gb(total); const b = $('bar-' + id), t = $('txt-' + id); if (b) b.style.width = w.share + '%'; if (t) t.textContent = w.text; }
async function fetchIt(id, name, args, after) { if (work[id]) return; work[id] = { text: '' }; note = ''; draw(); try { await engine(name, args, (n, t) => progress(id, n, t)); delete work[id]; await refreshInfo(); if (after) await after(); } catch (e) { delete work[id]; await refreshInfo(); note = e.message === 'stopped' ? 'Paused. What has arrived is kept.' : e.message; say(note); } draw(); }
const DEMO = { en: 'Hello, I am your money assistant. You are doing well.', ko: '안녕하세요. 저는 당신의 가계부 도우미입니다.', ne: 'नमस्ते, म तपाईंको पैसाको सहायक हुँ।' };
const acts = {
  tab(t) { readDrafts(); tab = t; note = ''; draw(); if (t === 'Set-up' && !info) refreshInfo().then(draw); if (t === 'Chat') down(); },
  send() { const t = $('aiText').value; $('aiText').value = ''; ask(t); }, idea: t => ask(t), stop, mic: listen, hold, quiet() { quiet(); draw(); }, say(i) { const m = msgs[i]; speak(m.text, B.langOf(m.text), false); if (!canSpeak(B.langOf(m.text))) { note = 'There is no offline ' + LANGS[B.langOf(m.text)] + ' voice on this device yet. See Set-up.'; draw(); } },
  hear: l => speak(DEMO[l], l), clear() { if (!confirm('Clear this chat? Your financial records are not touched.')) return; msgs = []; prev = null; keepChat(); draw(); }, closeDoc() { doc = null; note = ''; draw(); }, import: importDrafts,
  no(i) { msgs[i].done = 'Nothing was changed.'; keepChat(); draw(); },
  doIt(i) {
    const m = msgs[i], a = m.action, v = k => { const e = $('f' + k + i); return e ? e.value.trim() : undefined; }; if (m.done) return;
    if (a.type === 'edit') { m.done = 'Opened.'; keepChat(); return app().edit(a.kind, a.id); }
    if (a.type === 'delete') { m.done = app().remove(a.kind, a.id) ? 'Deleted.' : 'This record is no longer there.'; }
    else if (a.type === 'budget') { app().budget(a.ym, a.amt); m.done = 'Budget saved.'; }
    else { const n = Math.round(Number(v('amount')) || 0), r = { ...a.rec, date: v('date'), note: '' }; if (a.kind === 'remit') Object.assign(r, { krw: n, fee: Math.round(Number(v('fee')) || 0), npr: Number(v('npr')) || 0, person: v('person'), service: v('service') }); else Object.assign(r, { amount: n, category: v('category'), kind: v('kind'), desc: v('desc') || '' }); const bad = app().add(a.kind, r); if (bad) return alert(bad); m.done = 'Added.'; }
    keepChat(); draw(); say(m.done);
  },
  use: useModel, async getModel(id) { const m = MODELS.find(x => x.id === id); if (info && info.free && info.free < m.size * 1.05 + 3e8) { note = 'There is not enough free storage. This model needs ' + gb(m.size) + '.'; return draw(); } await fetchIt(m.file, 'download', { name: m.file, size: m.size, repo: m.repo, sha: m.sha, url: m.url }, () => useModel(id)); },
  async removeModel(id) { const m = list().find(x => x.id === id); if (!confirm('Remove ' + m.name + ' from this device? You can download it again.')) return; await engine('remove', { name: m.file }); if (model && model.id === id) model = null; if (set.model === id) { set.model = ''; keepSet(); } await refreshInfo(); draw(); },
  cancel: id => engine('cancel', { name: id }), async importModel() { try { work.load = 'Copying the model…'; draw(); const f = await engine('import', { known: Object.fromEntries(MODELS.map(m => [m.size, m.file])) }); await refreshInfo(); delete work.load; if (f) await useModel((MODELS.find(m => m.file === f) || { id: f }).id); } catch (e) { note = e.message; } delete work.load; draw(); },
  getPack: id => fetchIt(id, 'pack', { id }), async removePack(id) { if (!confirm('Remove this voice pack? You can download it again.')) return; await engine('removePack', { id }); await refreshInfo(); draw(); },
  async checkListen() { await webListen(); draw(); },
  async installLang(l) { note = 'Installing…'; draw(); try { const ok = await (window.SpeechRecognition || window.webkitSpeechRecognition).install({ langs: [CODE[l]], processLocally: true }); await webListen(); say(ok ? 'Installed.' : 'The browser could not install it.'); } catch (e) { say('The browser could not install it.'); } note = ''; draw(); },
  async selfTest() { work.test = 'Speaking to myself…'; draw(); try { const out = []; for (const l of ['en', 'ko', 'ne']) if (voice[l === 'ne' ? 'voice-ne' : 'voice'] && voice[l === 'ne' ? 'listen-ne' : 'listen']) out.push(LANGS[l] + ' heard: “' + await engine('selfTest', { lang: l, text: DEMO[l], sid: l === 'ne' ? 0 : +set.voice }) + '”'); work.test = out.join(' '); } catch (e) { work.test = e.message; } draw(); },
  rates() { const d = today(); for (const c of ['NPR', 'USD']) { const v = Number($('rate' + c).value); if (v > 0) set.rates[c] = { per: c === 'NPR' ? v : 1 / v, date: d, from: 'the rate you typed' }; else delete set.rates[c]; } keepSet(); draw(); say('Rates saved on this device.'); },
  async server() { const u = $('aiServer').value.trim().replace(/\/+$/, ''); if (u && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(u)) return alert('Only an address on this computer is accepted, such as http://127.0.0.1:8080'); set.server = u; keepSet(); if (!u) { model = null; await engine('server', { url: '' }); return draw(); } await useModel(); }
};
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'aiText' && !e.isComposing) { e.preventDefault(); acts.send(); } });
document.addEventListener('change', e => {
  const t = e.target; if (t.id === 'aiFile' && t.files[0]) return openFile(t.files[0]);
  if (t.id === 'aiModel' && t.files[0]) { const f = t.files[0], name = f.name.replace(/[^\w.-]+/g, '_').replace(/(\.gguf)?$/i, '.gguf'), known = MODELS.find(m => m.size === f.size), as = known ? known.file : name; return fetchIt(as, 'import', { blob: f, name: as }, () => useModel(known ? known.id : as)); }
  if (t.id === 'aiLang') { set.lang = t.value; keepSet(); return draw(); } if (t.dataset.voice) { set.webVoice[t.dataset.voice] = t.value; keepSet(); return draw(); }
  if (t.dataset.ai) { const k = t.dataset.ai; set[k] = t.type === 'checkbox' ? t.checked : k === 'lang' ? t.value : Number(t.value); keepSet(); if (k === 'lang') draw(); return; }
  const d = t.closest && t.closest('[data-draft]'); if (d && t.dataset.k === 'type') { readDrafts(); const x = doc.drafts[+d.dataset.draft], k = Object.keys(TYPES).find(y => TYPES[y] === t.value), r = x.rec, won = r.amount || r.krw; x.kind = k; x.sure = false; x.rec = { date: r.date, bank: r.bank || '', note: r.note || '', desc: r.desc || '', ...(k === 'remit' ? { krw: won, fee: 0, npr: 0, person: '', service: '' } : { amount: won }), ...(k === 'tx' ? { category: 'Miscellaneous' } : k === 'inc' ? { kind: 'Other income' } : k === 'pay' ? { month: (r.date || today()).slice(0, 7) } : k === 'savings' ? { type: 'in', goal: '' } : {}) }; redone = true; draw(); }
});
window.GKSAssistant = { html, act: (v, id) => acts[v](id), reply, ask, back() { quiet(); if (tab !== 'Chat') { tab = 'Chat'; draw(); return true; } return false; }, leave() { quiet(); if (listening) listen(); },
  // Part of "remove records from this device": chats hold figures from the records, so they go too. Models stay; they hold nothing personal.
  async erase() { msgs = []; prev = null; doc = null; set = { ...DEF, model: set.model, server: set.server }; mem = {}; await kv('readwrite', s => s.clear()); await keepSet(); },
  debug: () => ({ model, voice, info, msgs, busy, doc, set, spoken }) };
})();
