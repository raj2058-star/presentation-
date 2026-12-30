// Provider errors in plain words. The provider's own text is not passed on, because it can quote parts of a key or a request.
const TEXT = {
  badkey: n => `${n} did not accept the API key saved on your server.`, billing: n => `${n} reports no credit or billing for this key. Add credit or billing in its console.`,
  rate: n => `${n} is limiting requests for this key right now. Wait a minute, or choose another model.`, model: n => `${n} does not offer this model to your key. Choose another model.`,
  busy: n => `${n} is overloaded or has a problem. Try again in a moment.`, timeout: n => `${n} took too long to answer.`, network: n => `The server could not reach ${n}.`,
  toolong: n => `This conversation or file is too large for the model. Start a new chat or send less.`, bad: n => `${n} could not use this request.`, refused: n => `${n} declined to answer this.`
};
export function explain(name, e) {
  const s = Number(e && e.status) || 0, t = String((e && (e.message || '')) || '') + ' ' + String((e && e.code) || '') + ' ' + String((e && e.type) || ''), n = String((e && e.name) || '') + String((e && e.constructor && e.constructor.name) || '');
  const code = /insufficient_quota|credit balance|billing|prepay|payment/i.test(t) || s === 402 ? 'billing' : s === 401 || /API[_ ]key not valid|API_KEY_INVALID|invalid.{0,3}api.{0,3}key/i.test(t) ? 'badkey' : s === 403 ? 'badkey' : s === 404 ? 'model' : s === 429 ? 'rate' : s === 413 || /too (long|large)|context.{0,10}(length|window)|exceeds the maximum|token count/i.test(t) ? 'toolong' : /timeout/i.test(n) || s === 408 || s === 504 ? 'timeout' : s >= 500 ? 'busy' : s >= 400 ? 'bad' : 'network';
  return { code, message: TEXT[code](name) };
}
export const refusal = name => ({ code: 'refused', message: TEXT.refused(name) });
