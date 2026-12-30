import Anthropic from '@anthropic-ai/sdk';
const client = (key, base) => new Anthropic({ apiKey: key, maxRetries: 1, timeout: 240000, ...(base ? { baseURL: base } : {}) });
export async function list(key, base) { const ids = []; for await (const m of client(key, base).models.list({ limit: 100 }, { timeout: 15000 })) ids.push(m.id); return ids; }
const part = f => f.mime === 'application/pdf' ? { type: 'document', title: f.name, source: { type: 'base64', media_type: f.mime, data: f.data } } : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } };
export const messages = list => list.map(m => m.role === 'tool' ? { role: 'user', content: m.results.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.text, ...(r.error ? { is_error: true } : {}) })) }
  : m.role === 'assistant' ? { role: 'assistant', content: m.raw || m.text } : { role: 'user', content: m.files && m.files.length ? [...m.files.map(part), { type: 'text', text: m.text }] : m.text });
export async function chat({ key, base, model, level, max, system, list, tools, signal, on }) {
  const fall = model.fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
  const s = client(key, base).beta.messages.stream({ model: model.id, max_tokens: max, system, messages: messages(list), thinking: { type: 'adaptive' }, output_config: { effort: level }, cache_control: { type: 'ephemeral' }, ...fall,
    ...(tools.length ? { tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters, eager_input_streaming: true })) } : {}) }, { signal });
  for await (const e of s) {
    if (e.type === 'content_block_start' && e.content_block.type === 'thinking') on.think();
    if (e.type === 'content_block_start' && e.content_block.type === 'fallback') on.note(`${e.content_block.from.model} declined, so ${e.content_block.to.model} continued.`);
    if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') on.text(e.delta.text);
  }
  const m = await s.finalMessage(), u = m.usage, use = (x, id) => ({ model: id, in: (x.input_tokens || 0) + (x.cache_read_input_tokens || 0) + (x.cache_creation_input_tokens || 0), cached: x.cache_read_input_tokens || 0, out: x.output_tokens || 0 });
  const ran = (u.iterations || []).filter(x => x.model), parts = ran.length > 1 ? ran.map(x => use(x, x.model)) : [use(u, m.model)];
  const end = { tool_use: 'tools', end_turn: 'ok', stop_sequence: 'ok', max_tokens: 'cut', model_context_window_exceeded: 'cut', refusal: 'refused' }[m.stop_reason] || 'cut';
  // Tools run only when the model stopped to use them; a call cut off by a limit or a refusal is never run.
  return { end, raw: m.content, parts, calls: end === 'tools' ? m.content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input })) : [] };
}
