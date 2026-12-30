import { GoogleGenAI, Modality } from '@google/genai';
const client = (key, base, version) => new GoogleGenAI({ apiKey: key, vertexai: false, httpOptions: { timeout: 240000, ...(base ? { baseUrl: base } : {}), ...(version ? { apiVersion: version } : {}) } });
export async function list(key, base) { const ids = []; for await (const m of await client(key, base).models.list({ config: { pageSize: 200, httpOptions: { timeout: 15000 } } })) ids.push(String(m.name).replace(/^models\//, '')); return ids; }
export const contents = list => list.map(m => m.role === 'tool' ? { role: 'user', parts: m.results.map(r => ({ functionResponse: { ...(r.given ? { id: r.id } : {}), name: r.name, response: r.error ? { error: r.text } : { output: r.text } } })) }
  : m.role === 'assistant' ? m.raw || { role: 'model', parts: [{ text: m.text }] } : { role: 'user', parts: [...(m.files || []).map(f => ({ inlineData: { mimeType: f.mime, data: f.data } })), { text: m.text }] });
export async function chat({ key, base, model, level, max, system, list, tools, signal, on }) {
  const s = await client(key, base).models.generateContentStream({ model: model.id, contents: contents(list), config: { systemInstruction: system, maxOutputTokens: max, abortSignal: signal, thinkingConfig: { thinkingLevel: level.toUpperCase() }, ...(tools.length ? { tools: [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] } : {}) } });
  const parts = []; let use = {}, reason = '', blocked = false;
  for await (const c of s) {
    if (c.usageMetadata) use = c.usageMetadata; if (c.promptFeedback && c.promptFeedback.blockReason) blocked = true; const x = (c.candidates || [])[0]; if (!x) continue; if (x.finishReason) reason = x.finishReason;
    for (const p of (x.content && x.content.parts) || []) { parts.push(p); if (p.thought) on.think(); else if (p.text) on.text(p.text); }
  }
  const calls = parts.filter(p => p.functionCall).map((p, i) => ({ id: p.functionCall.id || 'call' + i, given: !!p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args || {} }));
  const end = blocked || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(reason) ? 'refused' : reason === 'STOP' ? calls.length ? 'tools' : 'ok' : 'cut';
  return { end, raw: { role: 'model', parts }, calls: end === 'tools' ? calls : [], parts: [{ model: model.id, in: (use.promptTokenCount || 0) + (use.toolUsePromptTokenCount || 0), cached: use.cachedContentTokenCount || 0, out: (use.candidatesTokenCount || 0) + (use.thoughtsTokenCount || 0) }] };
}
// A one-time pass for a voice session. It opens one connection with exactly this set-up, and the phone never sees the real key.
export async function live({ key, base, model, mode, voice, langs, system, tools, now, minutes }) {
  const config = mode === 'dictate' ? { responseModalities: [Modality.TEXT], inputAudioTranscription: { languageCodes: langs } }
    : { responseModalities: [Modality.AUDIO], systemInstruction: system, speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }, inputAudioTranscription: {}, outputAudioTranscription: {}, tools: [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] };
  const t = await client(key, base, 'v1alpha').authTokens.create({ config: { uses: 1, newSessionExpireTime: new Date(now + 60000).toISOString(), expireTime: new Date(now + minutes * 60000).toISOString(), liveConnectConstraints: { model: model.id, config } } });
  return { url: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=' + encodeURIComponent(t.name), protocols: [], first: { setup: { model: 'models/' + model.id } }, rate: 16000 };
}
