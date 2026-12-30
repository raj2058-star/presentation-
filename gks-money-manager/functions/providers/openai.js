import OpenAI from 'openai';
const client = (key, base) => new OpenAI({ apiKey: key, maxRetries: 1, timeout: 240000, ...(base ? { baseURL: base } : {}) });
export async function list(key, base) { const ids = []; for await (const m of client(key, base).models.list({ timeout: 15000 })) ids.push(m.id); return ids; }
const part = f => f.mime === 'application/pdf' ? { type: 'input_file', filename: f.name, file_data: `data:${f.mime};base64,${f.data}` } : { type: 'input_image', detail: 'auto', image_url: `data:${f.mime};base64,${f.data}` };
export const input = list => list.flatMap(m => m.role === 'tool' ? m.results.map(r => ({ type: 'function_call_output', call_id: r.id, output: r.text })) : m.role === 'assistant' ? m.raw || [{ role: 'assistant', content: m.text }] : [{ role: 'user', content: [...(m.files || []).map(part), { type: 'input_text', text: m.text }] }]);
export async function chat({ key, base, model, level, max, system, list, tools, signal, on }) {
  const s = await client(key, base).responses.create({ model: model.id, stream: true, store: false, include: ['reasoning.encrypted_content'], instructions: system, input: input(list), max_output_tokens: max, reasoning: { effort: level }, ...(tools.length ? { tools: tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false })) } : {}) }, { signal });
  let r = null, no = false;
  for await (const e of s) {
    if (e.type === 'response.output_text.delta') on.text(e.delta); else if (e.type === 'response.output_item.added' && e.item.type === 'reasoning') on.think(); else if (e.type === 'response.refusal.delta') no = true;
    else if (e.type === 'response.completed' || e.type === 'response.incomplete') r = e.response; else if (e.type === 'response.failed') throw Object.assign(Error((e.response.error || {}).message || 'failed'), { status: 500, code: (e.response.error || {}).code }); else if (e.type === 'error') throw Object.assign(Error(e.message || 'failed'), { status: 500, code: e.code });
  }
  if (!r) throw Object.assign(Error('stream ended early'), { status: 500 });
  const calls = r.output.filter(x => x.type === 'function_call').map(x => { let args = null; try { args = JSON.parse(x.arguments || '{}'); } catch { /* reported to the model as a wrong call */ } return { id: x.call_id, name: x.name, args }; }), u = r.usage || {};
  const end = no || (r.incomplete_details || {}).reason === 'content_filter' ? 'refused' : r.status !== 'completed' ? 'cut' : calls.length ? 'tools' : 'ok';
  return { end, raw: r.output, calls: end === 'tools' ? calls : [], parts: [{ model: model.id, in: u.input_tokens || 0, cached: (u.input_tokens_details || {}).cached_tokens || 0, out: u.output_tokens || 0 }] };
}
export async function live({ key, base, model, mode, voice, langs, system, tools }) {
  const pcm = { type: 'audio/pcm', rate: 24000 }, transcription = { model: 'gpt-live-transcribe', ...(langs.length ? { languages: langs } : {}) };
  const session = mode === 'dictate' ? { type: 'transcription', audio: { input: { format: pcm, transcription, turn_detection: { type: 'server_vad' } } } }
    : { type: 'realtime', model: model.id, instructions: system, output_modalities: ['audio'], audio: { input: { format: pcm, transcription, turn_detection: { type: 'server_vad', create_response: true, interrupt_response: true } }, output: { format: pcm, voice } }, tools: tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters })) };
  const s = await client(key, base).realtime.clientSecrets.create({ expires_after: { anchor: 'created_at', seconds: 60 }, session });
  return { url: 'wss://api.openai.com/v1/realtime' + (mode === 'dictate' ? '' : '?model=' + encodeURIComponent(model.id)), protocols: ['realtime', 'openai-insecure-api-key.' + s.value], first: null, rate: 24000 };
}
