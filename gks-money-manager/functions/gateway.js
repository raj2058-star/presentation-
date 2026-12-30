// The one door between the app and the AI companies. Order of checks: signed in with Google, is the owner, sensible request, not a
// repeat, within the limits. Only then is a key used. Questions, records and files pass through and are not stored or logged.
import { randomUUID } from 'node:crypto';
import { CATALOG, PRICES_CHECKED, modelOf, costOf } from './catalog.js';
import { Refuse, begin, finish, view, limitsOf, cleanLimits, known, monthOf } from './ledger.js';
import { explain, refusal } from './errors.js';
import * as gemini from './providers/gemini.js'; import * as claude from './providers/claude.js'; import * as openai from './providers/openai.js';
const ADAPTERS = { gemini, claude, openai }, MAX_OUT = 12000, MAX_FILES = 12e6, MAX_TEXT = 400000, LIVE_MINUTES = 15;
const MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], STATUS = { auth: 401, owner: 403, input: 400, server: 500 };
const bad = m => { throw new Refuse('input', m); }, text = (x, max, what) => typeof x === 'string' && x.length <= max ? x : bad(`The ${what} is missing or too long.`);
const cleanTools = l => (Array.isArray(l) ? l : []).slice(0, 40).map(t => /^[a-z_]{1,40}$/.test(t && t.name) && t.parameters && typeof t.parameters === 'object' ? { name: t.name, description: text(t.description, 2000, 'tool text'), parameters: t.parameters } : bad('A tool is not valid.'));
export function cleanMessages(list, provider) {
  if (!Array.isArray(list) || !list.length || list.length > 200) bad('The conversation is empty or too long.'); let chars = 0, bytes = 0;
  const out = list.map(m => {
    if (m.role === 'user') { const files = (m.files || []).map(f => { if (!MIME.includes(f.mime) || !/^[A-Za-z0-9+/]+=*$/.test(f.data || '')) bad('This kind of file cannot be sent.'); bytes += f.data.length * .75; return { mime: f.mime, name: String(f.name || 'file').slice(0, 120), data: f.data }; }); chars += text(m.text, MAX_TEXT, 'message').length; return { role: 'user', text: m.text || ' ', files }; }
    if (m.role === 'assistant') { if (m.raw) { if (m.provider !== provider) bad('An answer in progress cannot move to another provider.'); chars += JSON.stringify(m.raw).length; return { role: 'assistant', raw: m.raw }; } chars += text(m.text, MAX_TEXT, 'answer').length; return { role: 'assistant', text: m.text || ' ' }; }
    if (m.role === 'tool' && Array.isArray(m.results)) return { role: 'tool', results: m.results.map(r => { chars += text(r.text, MAX_TEXT, 'result').length; return { id: String(r.id), name: String(r.name), given: r.given === true, text: r.text, error: r.error === true }; }) };
    return bad('The conversation has an unknown part.');
  });
  if (chars > MAX_TEXT) bad('This conversation is too long. Start a new chat.'); if (bytes > MAX_FILES) bad('Files can be at most 12 MB together.');
  if (!['user', 'tool'].includes(out.at(-1).role)) bad('The last part must be a question.'); return { list: out, chars, bytes };
}
// deps: { keys, bases, verify(token) → { uid, provider }, owner() → uid, read(uid, id), change(uid, id, fn), now, log }
export function gateway(deps) {
  const now = deps.now || Date.now, seen = {}, key = p => { const k = String(deps.keys(CATALOG[p].secret) || '').trim(); return /^(|none)$/i.test(k) ? '' : k; }, base = p => (deps.bases || {})[p];
  // "Connected" means this: the provider accepted the key just now and named the models it may use.
  async function check(p, fresh) {
    if (!key(p)) return { state: 'off', models: [] }; const c = seen[p]; if (!fresh && c && now() - c.at < (c.state === 'ready' ? 6e5 : 3e4)) return c;
    try { return seen[p] = { state: 'ready', at: now(), models: await ADAPTERS[p].list(key(p), base(p)) }; } catch (e) { return seen[p] = { state: 'error', at: now(), models: [], ...explain(CATALOG[p].name, e) }; }
  }
  const ops = {
    async status(uid, b) {
      const L = limitsOf(await deps.read(uid, 'limits')), all = Object.keys(CATALOG), r = await Promise.all(all.map(p => check(p, b.fresh === true))), u = view(await deps.read(uid, monthOf(now())), L);
      return { checked: now(), prices: PRICES_CHECKED, limits: L, usage: u, providers: all.map((p, i) => { const c = CATALOG[p], s = r[i], has = id => s.models.includes(id), extra = m => m && { id: m.id, name: m.name, on: has(m.id), voices: m.voices, audioIn: m.audioIn, audioOut: m.audioOut, minute: m.minute };
        return { id: p, name: c.name, company: c.company, secret: c.secret, console: c.console, default: c.default, state: s.state, code: s.code, message: s.message, at: s.at, okAt: u.okAt[p] || 0, live: extra(c.live), dictate: extra(c.dictate), models: c.models.map(m => ({ id: m.id, name: m.name, in: m.in, out: m.out, long: m.long, free: !!m.free, tag: m.tag, on: has(m.id) })) }; }) };
    },
    async usage(uid) { const L = limitsOf(await deps.read(uid, 'limits')), t = monthOf(now()), [y, m] = t.split('-').map(Number), ids = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7)), l = await Promise.all(ids.map(i => deps.read(uid, i))); return { limits: L, prices: PRICES_CHECKED, months: ids.map((id, i) => ({ id, ...view(l[i], L) })).filter((x, i) => !i || x.requests) }; },
    async limits(uid, b) { const l = cleanLimits(b); await deps.change(uid, 'limits', () => l); return { limits: l }; },
    async live(uid, b) {
      const p = b.provider, c = CATALOG[p]; if (!known(p) || !c.live) bad('This provider has no voice service.'); if (!key(p)) throw new Refuse('off', `${c.name} is not set up on your server yet.`);
      const mode = b.mode === 'dictate' ? 'dictate' : 'talk', m = mode === 'dictate' ? c.dictate : c.live, voice = (c.live.voices.find(v => v[0] === b.voice) || c.live.voices[0])[0], langs = (Array.isArray(b.langs) ? b.langs : []).filter(x => /^[a-z]{2}(-[A-Z]{2})?$/.test(x)).slice(0, 3), system = mode === 'talk' ? text(b.system, 60000, 'instructions') : '', tools = mode === 'talk' ? cleanTools(b.tools) : [];
      // About five minutes of talk each way are set aside; the app reports the real figures when the talk ends.
      const s = mode === 'talk' ? 300 : 120, est = costOf(p, m.id, { seconds: s, audioIn: s * 25, audioOut: mode === 'talk' ? s * 25 : 0, in: system.length / 3 }), id = await hold(uid, { id: b.id, provider: p, model: m.id, kind: mode, estimate: est, confirmed: b.confirmed === true });
      try { return { id, model: m.id, name: m.name, minutes: LIVE_MINUTES, ...await ADAPTERS[p].live({ key: key(p), base: base(p), model: m, mode, voice, langs, system, tools, now: now(), minutes: LIVE_MINUTES }) }; }
      catch (e) { await deps.change(uid, monthOf(now()), d => finish(d, id, [], 'failed')); throw Object.assign(new Refuse('x', ''), explain(c.name, e)); }
    },
    async liveUsage(uid, b) { const n = k => Math.min(5e6, Math.max(0, Number((b.usage || {})[k]) || 0)); await deps.change(uid, monthOf(now()), d => d ? finish(d, String(b.id), [{ in: n('in'), out: n('out'), audioIn: n('audioIn'), audioOut: n('audioOut'), seconds: n('seconds') }], 'ok', true) : d); return { ok: true }; }
  };
  async function hold(uid, r) { if (!/^[\w-]{8,64}$/.test(r.id || '')) bad('The request has no number.'); const L = limitsOf(await deps.read(uid, 'limits')); await deps.change(uid, monthOf(now()), d => begin(d, L, now(), r)); return r.id; }
  async function chat(uid, b, out) {
    const p = b.provider, c = CATALOG[p]; if (!known(p)) bad('Choose an AI provider.'); if (!key(p)) throw new Refuse('off', `${c.name} is not set up on your server yet.`); const m = c.models.find(x => x.id === b.model) || bad('Choose a model.');
    const x = cleanMessages(b.messages, p), system = text(b.system, 60000, 'instructions'), tools = cleanTools(b.tools), level = m.levels[b.depth] || m.levels.normal, inTok = (x.chars + system.length + JSON.stringify(tools).length) / 2.5 + x.bytes / 40, guess = costOf(p, m.id, { in: inTok, out: MAX_OUT / 4 }), month = monthOf(now());
    await hold(uid, { id: b.id, provider: p, model: m.id, kind: 'chat', free: m.free, estimate: guess, confirmed: b.confirmed === true });
    const stop = new AbortController(); let wrote = 0, thought = false, r = null, err = null; out.open(() => stop.abort()); const ping = setInterval(() => out.send('ping', {}), 10000);
    try { r = await ADAPTERS[p].chat({ key: key(p), base: base(p), model: m, level, max: MAX_OUT, system, list: x.list, tools, signal: stop.signal, on: { text: t => { wrote += t.length; out.send('text', { t }); }, think: () => { if (!thought) { thought = true; out.send('think', {}); } }, note: t => out.send('note', { t }) } }); }
    catch (e) { err = e; }
    clearInterval(ping); const quit = stop.signal.aborted, lost = !r && (wrote || thought || quit);
    // A stopped or broken answer has no final count from the provider, so it is estimated from what was sent and received.
    const parts = r ? r.parts : lost ? [{ model: m.id, in: inTok, out: wrote / 2.5 + (thought ? 500 : 0) }] : [], L = limitsOf(await deps.read(uid, 'limits')); let d;
    await deps.change(uid, month, z => d = finish(z, b.id, parts, r ? 'ok' : quit ? 'stopped' : 'failed', lost)); const l = d.log.find(z => z.id === b.id) || {}, v = view(d, L), usage = { in: l.in, out: l.out, cost: l.cost, guess: !!lost, spent: v.cost, limit: L.on ? L.usd : null, near: v.near };
    if (!r) { const e = explain(c.name, err); if (!quit) (deps.log || console.warn)('provider error', p, m.id, Number(err && err.status) || 0, e.code); out.send('error', { ...e, usage }); }
    else if (r.end === 'refused') out.send('error', { ...refusal(c.name), usage }); else out.send('end', { end: r.end, raw: r.end === 'tools' ? r.raw : null, calls: r.calls, usage });
    out.close();
  }
  return async function handle({ method, token, body }, out) {
    if (method === 'OPTIONS') return out.json(204, null); if (method !== 'POST') return out.json(405, { code: 'input', message: 'Use the app.' });
    try {
      let who; try { who = await deps.verify(String(token || '')); } catch { throw new Refuse('auth', 'Sign in again to use online AI.'); }
      if (who.provider !== 'google.com') throw new Refuse('auth', 'Sign in with Google to use online AI.'); if (!who.uid || who.uid !== await deps.owner()) throw new Refuse('owner', 'Online AI is only for the owner of this app.');
      const b = body && typeof body === 'object' ? body : bad('Empty request.'); if (b.op === 'chat') return await chat(who.uid, b, out); if (!Object.hasOwn(ops, b.op)) bad('Unknown request.'); out.json(200, await ops[b.op](who.uid, b));
    } catch (e) {
      const mine = e instanceof Refuse, id = randomUUID().slice(0, 8); if (!mine) (deps.log || console.error)('gateway error', id, e && e.name, e && e.code);
      const x = mine ? { code: e.code, message: e.message, ...e.more } : { code: 'server', message: `Your AI server had a problem (${id}). Try again.` }; if (out.isOpen && out.isOpen()) { out.send('error', x); out.close(); } else out.json(STATUS[x.code] || 409, x);
    }
  };
}
