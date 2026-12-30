// Usage and spending. One small document for each month holds the totals and the last requests; it is written only by this server.
// Times are Korean time, so a "day" and a "month" mean the same as in the app. No question, answer or record is ever stored here.
import { CATALOG, costOf } from './catalog.js';
export const DEFAULTS = { usd: 5, on: true, day: 200, geminiFree: false }, PER_MINUTE = 20, KEEP = 60, HOLD_MS = 20 * 60000;
export const kst = ms => new Date(ms + 9 * 3600e3).toISOString(), monthOf = ms => kst(ms).slice(0, 7);
const round = n => Math.round(n * 1e6) / 1e6, blank = () => ({ cost: 0, requests: 0, byModel: {}, days: {}, log: [], holds: {} });
export class Refuse extends Error { constructor(code, message, more = {}) { super(message); this.code = code; this.more = more; } }
export const limitsOf = d => ({ ...DEFAULTS, ...(d || {}) });
export function cleanLimits(x) {
  const usd = Number(x.usd), day = Number(x.day); if (!(usd >= 0 && usd <= 1000) || !(day >= 1 && day <= 5000)) throw new Refuse('input', 'Enter a monthly limit from $0 to $1,000 and 1 to 5,000 requests a day.');
  return { usd: round(usd), day: Math.round(day), on: x.on !== false, geminiFree: x.geminiFree === true };
}
function add(d, at, e) {
  const k = e.provider + ' ' + e.model, day = kst(at).slice(8, 10), m = d.byModel[k] = d.byModel[k] || { requests: 0, in: 0, out: 0, cost: 0 }, y = d.days[day] = d.days[day] || { requests: 0, cost: 0 };
  m.in += e.in; m.out += e.out; m.cost = round(m.cost + e.cost); y.cost = round(y.cost + e.cost); d.cost = round(d.cost + e.cost);
}
const settleOld = (d, now) => { for (const [id, h] of Object.entries(d.holds)) if (now - h.at > HOLD_MS) { add(d, h.at, { provider: h.provider, model: h.model, in: 0, out: 0, cost: h.cost }); const l = d.log.find(x => x.id === id); if (l) Object.assign(l, { cost: h.cost, end: 'lost', guess: true }); delete d.holds[id]; } };
// Before a request: refuses a repeat, too many requests, or one that could pass the limit. Otherwise sets money aside for it.
export function begin(doc, limits, now, r) {
  const d = { ...blank(), ...(doc ? structuredClone(doc) : {}) }, free = r.provider === 'gemini' && limits.geminiFree && r.free, day = kst(now).slice(8, 10); settleOld(d, now);
  if (d.log.some(x => x.id === r.id)) throw new Refuse('duplicate', 'This request was already sent.');
  if (d.log.filter(x => now - x.at < 60000).length >= PER_MINUTE) throw new Refuse('pace', 'Too many requests in one minute. Wait a moment and try again.');
  if (((d.days[day] || {}).requests || 0) >= limits.day) throw new Refuse('limit', `Your limit of ${limits.day} requests a day is reached. You can change it under Usage and cost.`);
  const cost = free ? 0 : round(r.estimate), held = Object.values(d.holds).reduce((s, h) => s + h.cost, 0), so = d.cost + held;
  if (limits.on && !free && so >= limits.usd) throw new Refuse('limit', `Your monthly limit of $${limits.usd.toFixed(2)} is reached. No more paid requests are sent this month unless you raise it.`, { spent: d.cost, limit: limits.usd });
  if (limits.on && !free && so + cost > limits.usd && !r.confirmed) throw new Refuse('confirm', `This request could cost up to about $${cost.toFixed(3)} and pass your monthly limit of $${limits.usd.toFixed(2)}.`, { spent: d.cost, limit: limits.usd, estimate: cost });
  const k = r.provider + ' ' + r.model, y = d.days[day] = d.days[day] || { requests: 0, cost: 0 }, m = d.byModel[k] = d.byModel[k] || { requests: 0, in: 0, out: 0, cost: 0 };
  d.requests++; y.requests++; m.requests++; d.holds[r.id] = { at: now, cost, provider: r.provider, model: r.model, free };
  d.log = [...d.log, { id: r.id, at: now, provider: r.provider, model: r.model, kind: r.kind, in: 0, out: 0, cost: 0, end: '' }].slice(-KEEP); return d;
}
// After a request: the real usage takes the place of the money set aside. parts = [{ model, in, out, cached… }], one for each model that ran.
export function finish(doc, id, parts, end, guess) {
  const d = structuredClone(doc), h = d.holds[id]; if (!h) return d; delete d.holds[id]; const l = d.log.find(x => x.id === id) || {}, t = { in: 0, out: 0, cost: 0 };
  for (const u of parts) { const e = { provider: h.provider, model: u.model || h.model, in: Math.round((u.in || 0) + (u.audioIn || 0)), out: Math.round((u.out || 0) + (u.audioOut || 0)), cost: h.free ? 0 : round(costOf(h.provider, u.model || h.model, u)) }; add(d, h.at, e); d.byModel[e.provider + ' ' + e.model].requests ||= 1; t.in += e.in; t.out += e.out; t.cost = round(t.cost + e.cost); }
  Object.assign(l, t, { end }, guess ? { guess: true } : {}); if (end === 'ok') d.okAt = { ...d.okAt, [h.provider]: h.at }; return d;
}
export const view = (d, limits) => { const x = { ...blank(), ...(d || {}) }; return { cost: x.cost, requests: x.requests, byModel: x.byModel, days: x.days, log: x.log.slice().reverse(), okAt: x.okAt || {}, near: limits.on && x.cost >= limits.usd * .8 }; };
export const known = p => Object.hasOwn(CATALOG, p);
