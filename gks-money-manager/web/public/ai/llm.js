// The AI model in a browser: llama.cpp built for the web (wllama). Model files stay in this browser's private storage.
import { Wllama } from './llm/wllama.js';
const send = (m, t) => parent.postMessage(m, '*', t);
// Which control marks the model was trained with, read from its own chat template.
const familyOf = t => (/<\|turn>/.test(t) ? 'gemma4' : /<start_of_turn>/.test(t) ? 'gemma' : /<\|start_header_id\|>/.test(t) ? 'llama' : /<think>|enable_thinking/.test(t) ? 'chatml' : t ? 'plain' : '');
let server = '', w = null, open = '', stop = null, halt = new Map();
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('gks-models', { create: true });
const file = async (name, create) => (await folder()).getFileHandle(name, { create });
const sizeOf = async name => { try { return (await (await file(name)).getFile()).size; } catch (e) { return 0; } };
const GGUF = async f => { const b = new Uint8Array(await f.slice(0, 4).arrayBuffer()); return b[0] === 0x47 && b[1] === 0x47 && b[2] === 0x55 && b[3] === 0x46; };
async function store(name, from, stream, total, say, signal) {
  const h = await file(name, true), out = await h.createWritable({ keepExistingData: from > 0 }); let n = from, last = 0; if (from) await out.seek(from);
  const r = stream.getReader();
  // What has arrived is kept when a download stops, so it can go on from there later.
  try { for (;;) { const { done, value } = await r.read(); if (done) break; await out.write(value); n += value.length; if (Date.now() - last > 300) { last = Date.now(); say(n, total); } } } catch (e) { await out.close(); throw signal && signal.aborted ? Error('stopped') : Error('The download was interrupted. Start it again to go on from here.'); }
  await out.close(); say(n, total); return n;
}
const jobs = {
  async info() { const l = {}; for await (const [k, h] of (await folder()).entries()) if (h.kind === 'file') l[k] = (await h.getFile()).size; const q = await navigator.storage.estimate(); return { files: l, free: Math.max(0, (q.quota || 0) - (q.usage || 0)), threads: crossOriginIsolated, open }; },
  async download({ url, name, size }, say) {
    const c = new AbortController(), part = name + '.part'; halt.set(name, c);
    try {
      let from = await sizeOf(part); if (from > size) { await (await folder()).removeEntry(part); from = 0; }
      if (from < size) { const r = await fetch(url, { headers: from ? { Range: 'bytes=' + from + '-' } : {}, signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => { throw Error(c.signal.aborted ? 'stopped' : 'The download site could not be reached.'); }); if (!r.ok) throw Error('The download site answered with error ' + r.status + '.'); if (from && r.status !== 206) from = 0; await store(part, from, r.body, size, say, c.signal); }
      const f = await (await file(part)).getFile(); if (f.size < size && await GGUF(f)) throw Error('The download was interrupted. Start it again to go on from here.'); if (f.size !== size || !await GGUF(f)) { await (await folder()).removeEntry(part); throw Error('The downloaded file is not complete. Please try again.'); }
      const h = await file(part); if (h.move) await h.move(name); else { await store(name, 0, f.stream(), size, () => {}); await (await folder()).removeEntry(part); }
      if (navigator.storage.persist) navigator.storage.persist().catch(() => {}); return true;
    } finally { halt.delete(name); }
  },
  async cancel({ name }) { const c = halt.get(name); if (c) c.abort(); },
  async import({ blob, name }, say) { if (!await GGUF(blob)) throw Error('This is not a GGUF model file.'); await store(name, 0, blob.stream(), blob.size, say); if (navigator.storage.persist) navigator.storage.persist().catch(() => {}); return true; },
  async remove({ name }) { if (open === name) await jobs.unload(); for (const n of [name, name + '.part']) await (await folder()).removeEntry(n).catch(() => {}); },
  async load({ name, context }) {
    server = '';
    if (open === name) return jobs.about(); await jobs.unload(); w = new Wllama({ default: new URL('llm/wllama.wasm', location.href).href }, { suppressNativeLog: true, allowOffline: true });
    try { await w.loadModel([await (await file(name)).getFile()], { n_ctx: context, n_batch: 256, n_gpu_layers: 0, warmup: false, jinja: false, n_threads: crossOriginIsolated ? Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1 }); } catch (e) { await jobs.unload(); throw Error('The model could not be opened. There may not be enough free memory. Try a smaller one.'); }
    open = name; return jobs.about();
  },
  about() { const m = w ? w.getModelMetadata() : { meta: {} }; return { arch: (m.meta || {})['general.architecture'] || '', name: (m.meta || {})['general.name'] || '', family: familyOf((m.meta || {})['tokenizer.chat_template'] || '') }; },
  // A llama.cpp server on this same computer, for models that are too large for a browser tab.
  async server({ url }) { server = ''; await jobs.unload(); if (!url) return true; if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(url)) throw Error('Only an address on this computer is accepted.'); const p = await fetch(url + '/props').then(r => r.json()).catch(() => { throw Error('No model answered at ' + url + '. Start it first, and allow access to this computer if the browser asks.'); }); server = url; return { arch: '', name: String(p.model_alias || p.model_path || '').split(/[\\/]/).pop().replace(/\.gguf$/, ''), family: familyOf(p.chat_template || '') }; },
  async unload() { if (w) { const x = w; w = null; open = ''; await x.exit().catch(() => {}); } },
  async generate({ prompt, grammar, limit, temp }, say) {
    stop = new AbortController(); let text = '';
    if (server) {
      const r = await fetch(server + '/completion', { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, n_predict: limit, temperature: temp, top_k: 40, top_p: .9, cache_prompt: true, stream: true, ...(grammar ? { grammar } : {}) }) }).catch(() => { throw Error('The model on this computer does not answer.'); }); if (!r.ok) throw Error(r.status === 400 ? 'too long' : 'The model on this computer stopped.');
      const read = r.body.getReader(), d = new TextDecoder(); let held = '';
      try { for (;;) { const { done, value } = await read.read(); if (done) break; held += d.decode(value, { stream: true }); const l = held.split('\n'); held = l.pop(); for (const x of l) if (x.startsWith('data: ')) { const t = JSON.parse(x.slice(6)).content || ''; if (t) { text += t; say(text); } } } } catch (e) { if (!stop.signal.aborted) throw Error('The model on this computer stopped.'); }
      return text;
    }
    if (!w) throw Error('No model is open.');
    try { for await (const c of await w.createCompletion({ prompt, max_tokens: limit, temperature: temp, top_k: 40, top_p: .9, ...(grammar ? { grammar } : {}), cache_prompt: true, stream: true, abortSignal: stop.signal })) { const t = ((c.choices || [])[0] || {}).text || ''; if (t) { text += t; say(text); } } } catch (e) { if (!stop.signal.aborted) throw Error(/context|n_ctx|exceed/i.test(e.message) ? 'too long' : 'The model stopped unexpectedly.'); }
    return text;
  },
  async stop() { if (stop) stop.abort(); }
};
addEventListener('message', async e => {
  if (e.source !== parent || !e.data || !Object.hasOwn(jobs, e.data.job)) return; const { id, job, args } = e.data;
  try { send({ id, done: await jobs[job](args || {}, (...v) => send({ id, progress: v })) }); } catch (x) { send({ id, error: x.message || String(x) }); }
});
send({ ready: 'llm' });
