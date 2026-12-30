import test, { after, before, beforeEach } from 'node:test'; import assert from 'node:assert/strict'; import { gateway } from '../gateway.js'; import { standin } from './standin.js'; import { begin, finish, DEFAULTS, kst } from '../ledger.js'; import { costOf } from '../catalog.js';
const eq = assert.deepEqual, TOOL = { name: 'spending', description: 'Spending', parameters: { type: 'object', properties: { period: { type: 'string' } } } }; let S, docs, keys, time, n = 0, logs; const id = () => 'request-' + ++n;
before(async () => { S = await standin(); }); after(() => S.close()); beforeEach(() => { docs = {}; time = Date.parse('2027-03-20T03:00:00Z'); keys = { GEMINI_API_KEY: 'good', ANTHROPIC_API_KEY: 'good', OPENAI_API_KEY: 'good' }; S.state.plan = null; S.state.key = 'good'; S.seen.length = 0; logs = []; });
const make = (more = {}) => gateway({ keys: k => keys[k], bases: S.bases, now: () => time, log: (...x) => logs.push(x.join(' ')), verify: async t => { if (!t.startsWith('ok')) throw Error('bad'); return { uid: t.split(':')[1] || 'me', provider: t.includes('pw') ? 'password' : 'google.com' }; }, owner: async () => 'me', read: async (u, i) => docs[u + '/' + i] || null, change: async (u, i, f) => { const x = f(docs[u + '/' + i] || null); if (x) docs[u + '/' + i] = structuredClone(x); }, ...more });
async function call(body, { token = 'ok', g = make(), stopAfter } = {}) { const r = { events: [], text: '' }; let gone; await g({ method: 'POST', token, body }, { json: (c, x) => { r.code = c; r.body = x; }, isOpen: () => !!r.open, open: f => { r.open = true; gone = f; }, send: (e, x) => { if (e === 'ping') return; r.events.push([e, x]); if (e === 'text') { r.text += x.t; if (stopAfter && r.text.length > stopAfter) gone(); } }, close: () => { r.closed = true; } }); r.last = r.events.at(-1); return r; }
const ask = (provider, model, text, more = {}) => ({ op: 'chat', id: id(), provider, model, system: 'You help.', tools: [TOOL], messages: [{ role: 'user', text }], ...more }), ALL = [['gemini', 'gemini-3.5-flash-lite'], ['claude', 'claude-opus-5-6'], ['openai', 'gpt-6-luna']];
test('only the signed-in Google owner gets through, and no key is used otherwise', async () => {
  for (const [t, c, code] of [['', 401, 'auth'], ['okpw', 401, 'auth'], ['ok:other', 403, 'owner']]) { const r = await call(ask(...ALL[0], 'hi'), { token: t }); eq([r.code, r.body.code], [c, code]); } eq(S.seen.length, 0);
});
for (const [p, m] of ALL) test(p + ': streams text, uses a tool, returns the result, counts the cost', async () => {
  const q = ask(p, m, 'How much did I spend?'), a = await call(q); eq(a.last[0], 'end'); eq([a.last[1].end, a.last[1].calls[0].name, a.last[1].calls[0].args], ['tools', 'spending', { period: 'this month' }]); assert.ok(a.events.some(e => e[0] === 'think'));
  const c = a.last[1].calls[0], b = await call({ ...q, id: id(), messages: [...q.messages, { role: 'assistant', provider: p, raw: a.last[1].raw }, { role: 'tool', results: [{ id: c.id, given: c.given, name: c.name, text: '₩42,000' }] }] });
  eq(b.text, 'From your records: ₩42,000'); assert.ok(b.events.filter(e => e[0] === 'text').length > 2); eq([b.last[1].end, b.last[1].calls], ['ok', []]);
  const d = docs['me/2027-03']; eq([d.requests, Object.keys(d.holds).length, d.days['20'].requests], [2, 0, 2]); assert.ok(Math.abs(d.cost - 2 * costOf(p, m, { in: 1000, out: 100 })) < 1e-6); assert.ok(d.okAt[p]); assert.ok(!JSON.stringify(docs).includes('42,000')); assert.ok(!JSON.stringify(docs).includes('spend?'));
});
test('files go to each provider in its own form; other kinds are refused', async () => {
  const f = [{ mime: 'application/pdf', name: 'a.pdf', data: 'JVBERg==' }, { mime: 'image/png', name: 'b.png', data: 'iVBORw==' }]; for (const [p, m] of ALL) { const r = await call(ask(p, m, 'Read this', { messages: [{ role: 'user', text: 'Read this', files: f }] })); eq(r.last[1].end, 'ok'); assert.ok(JSON.stringify(S.seen.at(-1).body).includes('JVBERg==')); }
  eq((await call(ask(...ALL[0], 'x', { messages: [{ role: 'user', text: 'x', files: [{ mime: 'text/html', data: 'aaaa' }] }] }))).body.code, 'input');
});
test('provider problems become plain words without key text, and cost nothing', async () => {
  for (const [p, m] of ALL) for (const [q, code] of [['ERR429', 'rate'], ['ERR429 quota', 'billing'], ['ERR500', 'busy'], ['ERR404', 'model']]) { time += 61000; const r = await call(ask(p, m, q)); eq([p, q, r.last[0], r.last[1].code], [p, q, 'error', code]); } eq(docs['me/2027-03'].cost, 0);
  S.state.key = 'other'; time += 61000; const r = await call(ask(...ALL[1], 'hi')); eq(r.last[1].code, 'badkey'); assert.ok(!JSON.stringify([r, logs]).includes('good'));
});
test('status is "ready" only after the provider accepts the key', async () => {
  keys.OPENAI_API_KEY = 'none'; keys.ANTHROPIC_API_KEY = 'wrong'; const r = (await call({ op: 'status' })).body, by = Object.fromEntries(r.providers.map(p => [p.id, p])); eq([by.gemini.state, by.claude.state, by.claude.code, by.openai.state], ['ready', 'error', 'badkey', 'off']); eq([by.gemini.models.find(m => m.id === 'gemini-3.8-flash').on, by.gemini.models.find(m => m.id === 'gemini-4-neon').on, by.gemini.live.on, by.gemini.okAt], [true, false, true, 0]);
  assert.ok(!JSON.stringify(r).includes('wrong')); eq((await call(ask('openai', 'gpt-6-luna', 'hi'))).body.code, 'off');
});
test('a repeat is refused; limits warn, ask and stop; the free tier costs nothing', async () => {
  const q = ask('claude', 'claude-opus-5-6', 'hi'); await call(q); eq((await call(q)).body.code, 'duplicate');
  eq((await call({ op: 'limits', usd: -1, day: 5 })).body.code, 'input'); await call({ op: 'limits', usd: .02, day: 200, on: true }); const r = await call(ask('claude', 'claude-opus-5-6', 'hi')); eq(r.body.code, 'confirm'); assert.ok(r.body.estimate > .01); const y = await call(ask('claude', 'claude-opus-5-6', 'hi', { confirmed: true })); eq(y.last[0], 'end'); docs['me/2027-03'].cost = .02; eq((await call(ask('claude', 'claude-opus-5-6', 'hi', { confirmed: true }))).body.code, 'limit');
  await call({ op: 'limits', usd: .02, day: 200, on: true, geminiFree: true }); const f = await call(ask(...ALL[0], 'hi')); eq([f.last[0], f.last[1].usage.cost], ['end', 0]); eq(f.last[1].usage.near, true);
  await call({ op: 'limits', usd: 5, day: 3, on: true }); eq((await call(ask(...ALL[0], 'hi'))).body.code, 'limit'); assert.equal((await call({ op: 'usage' })).body.months[0].requests, 3);
});
test('twenty a minute; money set aside for a lost request is still counted', () => {
  let d = null; const r = i => ({ id: 'aaaaaaaa' + i, provider: 'claude', model: 'claude-opus-5-6', kind: 'chat', estimate: .01 }); for (let i = 0; i < 20; i++) d = begin(d, DEFAULTS, time + i, r(i)); assert.throws(() => begin(d, DEFAULTS, time + 30, r(21)), { code: 'pace' });
  d = begin(finish(d, 'aaaaaaaa0', [{ in: 10, out: 10 }], 'ok'), DEFAULTS, time + 30 * 60000, r(22)); eq([Object.keys(d.holds).length, d.cost], [1, .19024]); eq(kst(Date.parse('2027-03-31T15:30:00Z')).slice(0, 7), '2027-04');
});
test('stopping ends the request at the provider and counts an estimate', async () => {
  S.state.plan = () => ({ text: 'word '.repeat(200), delay: 10 }); for (const [p, m] of ALL) { const r = await call(ask(p, m, 'Long'), { stopAfter: 60 }); assert.ok(r.text.length < 300, r.text.length + ''); const l = docs['me/2027-03'].log.at(-1); eq([l.end, l.guess], ['stopped', true]); assert.ok(l.out > 0); }
});
test('voice: a one-time pass, never the real key', async () => {
  for (const p of ['gemini', 'openai']) for (const mode of ['talk', 'dictate']) { const r = (await call({ op: 'live', id: id(), provider: p, mode, langs: ['en', 'ko'], voice: 'nobody', system: 'Talk.', tools: [TOOL] })).body; assert.match(r.url + r.protocols.join(), /one-time|onetime/); assert.ok(!JSON.stringify(r).includes('good')); await call({ op: 'liveUsage', id: r.id, usage: { audioIn: 1000, audioOut: 1000, seconds: 40 } }); }
  const g = S.seen.find(x => /auth_?tokens/i.test(x.url)).body; assert.match(JSON.stringify(g), /gemini-live-1/); assert.match(JSON.stringify(g), /Aoede/); eq(g.uses, 1); const o = S.seen.find(x => /client_secrets/.test(x.url)).body; eq([o.session.type, o.session.audio.output.voice, o.expires_after.seconds], ['realtime', 'marin', 60]); assert.ok(docs['me/2027-03'].cost > 0); eq((await call({ op: 'live', id: id(), provider: 'claude' })).body.code, 'input');
});
test('an answer in progress cannot move to another provider', async () => { eq((await call(ask(...ALL[0], 'x', { messages: [{ role: 'user', text: 'x' }, { role: 'assistant', provider: 'claude', raw: [] }, { role: 'tool', results: [] }] }))).body.code, 'input'); });
