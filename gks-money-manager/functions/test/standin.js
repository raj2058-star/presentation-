// Stand-ins for the three AI companies, for tests only. They speak the same wire format, so the real adapters and SDKs run unchanged.
// They prove how this app behaves, not that a company accepted a real key.
import { createServer } from 'node:http';
const MODELS = { gemini: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-live-1', 'gemini-transcribe-live-1'], claude: ['claude-opus-5-6', 'claude-haiku-5-5'], openai: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-realtime-2.1-mini', 'gpt-live-transcribe'] };
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function standin(port = 0) {
  const seen = [], state = { plan: null, key: 'good', delay: 5 };
  // plan(question, results) → { call: { name, args } } or { text } or { status, error }
  const decide = (q, res) => (state.plan && state.plan(q, res)) || (q.includes('ERR') ? { status: Number(q.match(/ERR(\d+)/)[1]), error: q.includes('quota') ? 'insufficient_quota' : 'nope' } : /spen[dt]/.test(q) && !res.length ? { call: { name: 'spending', args: { period: 'this month' } } } : { text: res.length ? 'From your records: ' + res.at(-1) : 'Hello from the stand-in. You asked: ' + q });
  const s = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c; const body = b ? JSON.parse(b) : null, who = req.url.split('/')[1], key = req.headers['x-goog-api-key'] || req.headers['x-api-key'] || (req.headers.authorization || '').slice(7); seen.push({ who, url: req.url, body, headers: req.headers });
    const json = (c, x) => { res.writeHead(c, { 'content-type': 'application/json', 'retry-after-ms': '1' }); res.end(JSON.stringify(x)); }, err = (c, m) => json(c, who === 'claude' ? { type: 'error', error: { type: 'x', message: m } } : who === 'gemini' ? { error: { code: c, message: m, status: 'X' } } : { error: { message: m, code: m, type: 'x' } });
    if (key !== state.key) return err(401, 'invalid x-api-key ' + key);
    if (req.method === 'GET') return json(200, who === 'gemini' ? { models: MODELS.gemini.map(n => ({ name: 'models/' + n })) } : { data: MODELS[who].map(id => ({ id, type: 'model', object: 'model' })), has_more: false, object: 'list' });
    if (/auth_?tokens/i.test(req.url)) return json(200, { name: 'auth_tokens/one-time' }); if (/client_secrets/.test(req.url)) return json(200, { value: 'ek_onetime', expires_at: 1, session: {} });
    let q, out;
    if (who === 'gemini') { const c = body.contents, last = c.findLastIndex(m => m.parts.some(p => p.text) && m.role === 'user'); q = c[last].parts.map(p => p.text || '').join(''); out = c.slice(last).flatMap(m => m.parts).filter(p => p.functionResponse).map(p => p.functionResponse.response.output || p.functionResponse.response.error); }
    else if (who === 'claude') { const c = body.messages, t = m => typeof m.content === 'string' ? m.content : m.content.filter(p => p.type === 'text').map(p => p.text).join(''), last = c.findLastIndex(m => m.role === 'user' && t(m)); q = t(c[last]); out = c.slice(last).flatMap(m => Array.isArray(m.content) ? m.content : []).filter(p => p.type === 'tool_result').map(p => p.content); }
    else { const c = body.input, last = c.findLastIndex(m => m.role === 'user'); q = c[last].content.map(p => p.text || '').join(''); out = c.slice(last).filter(x => x.type === 'function_call_output').map(x => x.output); }
    const d = decide(q, out); if (d.status) return err(d.status, d.error); res.writeHead(200, { 'content-type': 'text/event-stream' }); const words = (d.text || '').match(/\S+\s*/g) || [], ev = (n, x) => res.write((who === 'gemini' ? '' : `event: ${n}\n`) + `data: ${JSON.stringify(who === 'gemini' ? x : { type: n, ...x })}\n\n`);
    if (who === 'gemini') {
      ev('', { candidates: [{ content: { role: 'model', parts: [{ thought: true, text: 'hm' }] } }] }); for (const w of words) { ev('', { candidates: [{ content: { role: 'model', parts: [{ text: w }] } }] }); await wait(d.delay || state.delay); }
      if (d.call) ev('', { candidates: [{ content: { role: 'model', parts: [{ functionCall: { id: 'g1', ...d.call }, thoughtSignature: 'c2ln' }] } }] }); ev('', { candidates: [{ content: { role: 'model', parts: [{ text: '' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 80, thoughtsTokenCount: 20, totalTokenCount: 1100 } });
    } else if (who === 'claude') {
      ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1 } } }); ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }); ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } }); ev('content_block_stop', { index: 0 });
      if (d.call) { ev('content_block_start', { index: 1, content_block: { type: 'tool_use', id: 'c1', name: d.call.name, input: {} } }); ev('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(d.call.args) } }); } else { ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } }); for (const w of words) { ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: w } }); await wait(d.delay || state.delay); } }
      ev('content_block_stop', { index: 1 }); ev('message_delta', { delta: { stop_reason: d.stop || (d.call ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 100 } }); ev('message_stop', {});
    } else {
      const item = d.call ? { type: 'function_call', id: 'f1', call_id: 'o1', name: d.call.name, arguments: JSON.stringify(d.call.args), status: 'completed' } : { type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: d.text, annotations: [] }] }, rs = { type: 'reasoning', id: 'r1', summary: [], encrypted_content: 'enc' };
      ev('response.created', { response: { id: 'r' } }); ev('response.output_item.added', { output_index: 0, item: rs }); for (const w of words) { ev('response.output_text.delta', { delta: w, output_index: 1, content_index: 0, item_id: 'm1' }); await wait(d.delay || state.delay); }
      ev('response.completed', { response: { id: 'r', status: 'completed', output: [rs, item], usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 0 } } } });
    }
    res.end();
  });
  await new Promise(r => s.listen(port, '127.0.0.1', r)); const u = 'http://127.0.0.1:' + s.address().port;
  return { url: u, seen, state, bases: { gemini: u + '/gemini', claude: u + '/claude', openai: u + '/openai/v1' }, close: () => { s.closeAllConnections(); s.close(); } };
}
