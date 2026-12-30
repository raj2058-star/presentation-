// Online voice: one open line that carries the microphone to the voice model and its voice back, plus the words of both.
// The server gives a one-time pass for each line. Works the same way for both companies; only their messages differ.
(() => {
'use strict';
const O = window.GKSOnline, b64 = a => { const u = new Uint8Array(a); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }, unb64 = t => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Int16Array(u.buffer, 0, u.length >> 1); };
const loud = x => Math.min(1, Math.max(0, Math.log(Math.max(x, .0045) / .0045) / 4.4));
// Microphone → 16-bit sound at the rate the model wants.
async function microphone(rate, on) {
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); } catch (e) { throw new O.Fail('mic', e && e.name === 'NotFoundError' ? 'No microphone was found.' : 'Allow the microphone for this app first.'); }
  const X = window.AudioContext || window.webkitAudioContext, c = new X(), src = c.createMediaStreamSource(s), n = c.createScriptProcessor(2048, 1, 1), step = c.sampleRate / rate; let off = false, rest = new Float32Array(0), at = 0;
  n.onaudioprocess = e => {
    const d = e.inputBuffer.getChannelData(0); let z = 0; for (const v of d) z += v * v; if (off) return; on('level', loud(Math.sqrt(z / d.length))); const all = new Float32Array(rest.length + d.length); all.set(rest); all.set(d, rest.length);
    const out = new Int16Array(Math.max(0, Math.floor((all.length - 1 - at) / step))); let p = at; for (let i = 0; i < out.length; i++, p += step) { const k = Math.floor(p), v = all[k] + (all[k + 1] - all[k]) * (p - k); out[i] = Math.max(-1, Math.min(1, v)) * 32767; } const used = Math.floor(p); rest = all.slice(used); at = p - used; if (out.length) on('sound', out);
  };
  const still = c.createGain(); still.gain.value = 0; src.connect(n); n.connect(still); still.connect(c.destination); if (c.state === 'suspended') c.resume();
  return { set off(v) { off = v; s.getAudioTracks().forEach(t => { t.enabled = !v; }); }, close() { off = true; n.onaudioprocess = null; s.getTracks().forEach(t => t.stop()); c.close(); } };
}
// Plays pieces of speech one after the other without gaps, and tells how loud it is.
function speaker(on) {
  const c = new (window.AudioContext || window.webkitAudioContext)(), g = c.createGain(), a = c.createAnalyser(), buf = new Uint8Array(512); a.fftSize = 512; g.connect(a); a.connect(c.destination); let next = 0, live = new Set(), began = 0;
  const t = setInterval(() => { if (!live.size || c.state !== 'running') return; a.getByteTimeDomainData(buf); let z = 0; for (const v of buf) z += (v - 128) * (v - 128); on('level', loud(Math.sqrt(z / buf.length) / 128)); }, 50);
  return { play(pcm) { if (!pcm.length) return; const b = c.createBuffer(1, pcm.length, 24000), d = b.getChannelData(0); for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768; const s = c.createBufferSource(); s.buffer = b; s.connect(g); if (!live.size) began = 0; next = Math.max(c.currentTime + .04, next); if (!began) began = next; s.start(next); next += b.duration; live.add(s); s.onended = () => { live.delete(s); if (!live.size) on('silent'); }; },
    stop() { const l = [...live]; live.clear(); l.forEach(s => { s.onended = null; try { s.stop(); } catch (e) { } }); next = 0; }, played: () => (began ? Math.max(0, (c.currentTime - began) * 1000) : 0), get busy() { return live.size > 0; }, set mute(v) { g.gain.value = v ? 0 : 1; }, set volume(v) { g.gain.value = v; }, hold: v => (v ? c.suspend() : c.resume()), close() { clearInterval(t); this.stop(); c.close(); } };
}
/* on(event, value): ready, level, you (words so far), say (words so far), listening, thinking, speaking, turn ({you, say}), tool → must return the
 answer text, note, end (reason). mode: talk or dictate. */
async function open({ provider, mode, voice, langs, system, tools, volume, confirmed, ask }, on) {
  let pass; const id = O.newId(), want = { id, provider, mode, voice, langs, system, tools, confirmed }; try { pass = await O.call('live', want); } catch (e) { if (e.code !== 'confirm' || !ask(e.message)) throw e; pass = await O.call('live', { ...want, confirmed: true }); }
  const use = { in: 0, out: 0, audioIn: 0, audioOut: 0, seconds: 0 }, talk = mode !== 'dictate', google = provider === 'gemini'; let ws, mic = null, out = null, over = false, ready = false, you = '', say = '', item = null, done = false, ending = false, began = 0, dropped = false;
  const send = x => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(x)); };
  const finish = why => { if (over) return; over = true; clearTimeout(limit); if (mic) mic.close(); if (out) out.close(); try { ws.close(); } catch (e) { } if (began) use.seconds = Math.round((Date.now() - began) / 1000); if (talk && (you || say)) on('turn', { you, say }); O.call('liveUsage', { id: pass.id, usage: use }).catch(() => {}); on('end', why); };
  const limit = setTimeout(() => finish({ code: 'time', message: `A voice line stays open for ${pass.minutes} minutes. Start again to go on.` }), pass.minutes * 60000 - 15000);
  const turn = () => { if (you.trim() || say.trim()) on('turn', { you: you.trim(), say: say.trim() }); you = ''; say = ''; dropped = false; }, sound = d => { if (dropped) return; on('speaking'); out.play(unb64(d)); };
  const cut = () => { if (out.busy && item) send({ type: 'conversation.item.truncate', item_id: item, content_index: 0, audio_end_ms: Math.round(out.played()) }); out.stop(); };
  const start = async () => { if (ready) return; ready = true; began = Date.now(); on('ready'); try { const m = await microphone(pass.rate, (e, x) => { if (e === 'level') { if (!out || !out.busy) on('level', x); } else if (google) send({ realtimeInput: { audio: { data: b64(x.buffer), mimeType: 'audio/pcm;rate=16000' } } }); else send({ type: 'input_audio_buffer.append', audio: b64(x.buffer) }); }); if (over) return m.close(); mic = m; on('listening'); } catch (e) { finish(e); } };
  const runTool = async (callId, name, args) => { on('thinking'); const text = await on('tool', { name, args }); if (over) return; if (google) send({ toolResponse: { functionResponses: [{ id: callId, name, response: { output: text } }] } }); else { send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: text } }); } };
  const fromGoogle = async m => {
    if (m.setupComplete) return start(); if (m.usageMetadata) { const u = m.usageMetadata, add = (l, total, t, a) => { const s = (l || []).filter(d => d.modality === 'AUDIO').reduce((n, d) => n + (d.tokenCount || 0), 0); use[a] += s; use[t] += Math.max(0, (total || 0) - s); }; add(u.promptTokensDetails, u.promptTokenCount, 'in', 'audioIn'); add(u.responseTokensDetails, (u.responseTokenCount || 0) + (u.thoughtsTokenCount || 0), 'out', 'audioOut'); }
    if (m.toolCall) for (const f of m.toolCall.functionCalls || []) await runTool(f.id, f.name, f.args || {}); if (m.goAway) on('note', 'This voice line closes soon.');
    const s = m.serverContent; if (!s) return; if (s.interrupted) { out.stop(); dropped = false; on('listening'); }
    if (s.interimInputTranscription && s.interimInputTranscription.text) on('you', you + s.interimInputTranscription.text); if (s.inputTranscription && s.inputTranscription.text) { you += s.inputTranscription.text; on('you', you); } if (s.outputTranscription && s.outputTranscription.text) { say += s.outputTranscription.text; on('say', say); }
    for (const p of (s.modelTurn && s.modelTurn.parts) || []) if (p.inlineData && /^audio\/pcm/.test(p.inlineData.mimeType || 'audio/pcm') && out) sound(p.inlineData.data); if (s.turnComplete && talk) { done = true; if (!out.busy) { done = false; turn(); on('listening'); } }
  };
  let calls = 0;
  const fromOpenAI = async m => {
    const t = m.type; if (t === 'session.created' || t === 'session.updated') return start(); if (t === 'input_audio_buffer.speech_started') { if (talk) { cut(); if (say) turn(); on('listening'); } return; } if (t === 'input_audio_buffer.speech_stopped') return talk && on('thinking');
    if (t === 'conversation.item.input_audio_transcription.delta') { you += m.delta || ''; return on('you', you); } if (t === 'conversation.item.input_audio_transcription.completed') { if (m.usage && m.usage.seconds) use.seconds += m.usage.seconds; if (!talk) { you = you.trimEnd() + ' '; } else if (m.transcript) { you = m.transcript; on('you', you); } return; }
    if (t === 'response.created') { dropped = false; calls = 0; return; } if (t === 'response.output_audio.delta') { item = m.item_id; return sound(m.delta); } if (t === 'response.output_audio_transcript.delta') { say += m.delta; return on('say', say); }
    if (t === 'response.function_call_arguments.done') { calls++; let a = null; try { a = JSON.parse(m.arguments || '{}'); } catch (e) { } return runTool(m.call_id, m.name, a); }
    if (t === 'response.done') { const u = (m.response || {}).usage || {}, i = u.input_token_details || {}, o = u.output_token_details || {}; use.audioIn += i.audio_tokens || 0; use.in += i.text_tokens || 0; use.audioOut += o.audio_tokens || 0; use.out += o.text_tokens || 0; if (calls) { calls = 0; return send({ type: 'response.create' }); } if ((m.response || {}).status === 'cancelled') return; done = true; if (!out.busy) { done = false; turn(); on('listening'); } return; }
    if (t === 'error' && !ending && !/cancel|truncat|no active response/i.test(((m.error || {}).message || '') + ((m.error || {}).code || ''))) finish(new O.Fail('voice', 'The voice service reported a problem. Try again.'));
  };
  if (talk) { out = speaker((e, x) => { if (e === 'level') on('level', x); else if (done) { done = false; turn(); on('listening'); } }); out.volume = volume ?? 1; }
  // Messages are handled one after the other, so words and sounds never change places.
  let line = Promise.resolve(); ws = new WebSocket(pass.url, pass.protocols); ws.onopen = () => { if (pass.first) send(pass.first); }; ws.onmessage = e => { line = line.then(async () => { if (over) return; const t = typeof e.data === 'string' ? e.data : await e.data.text(); let m; try { m = JSON.parse(t); } catch (x) { return; } await (google ? fromGoogle(m) : fromOpenAI(m)); }).catch(() => {}); };
  ws.onclose = ws.onerror = () => { line.then(() => finish(new O.Fail('cut', ready ? 'The voice line was closed.' : 'The voice service did not open a line. Its key may not include voice.'))); }; setTimeout(() => { if (!ready) finish(new O.Fail('cut', 'The voice service did not answer.')); }, 15000);
  return { model: pass.name, get words() { return you; }, mic(v) { if (mic) mic.off = !v; }, mute(v) { if (out) out.volume = v ? 0 : volume ?? 1; }, hold(v) { if (mic) mic.off = v; if (out) out.hold(v); }, interrupt() { dropped = true; if (!google) { cut(); send({ type: 'response.cancel' }); } else out.stop(); turn(); dropped = true; on('listening'); }, get playing() { return !!(out && out.busy); }, 
    // Ends a dictation: the last words are waited for before the line is closed.
    async done() { if (mic) mic.off = true; ending = true; send(google ? { realtimeInput: { audioStreamEnd: true } } : { type: 'input_audio_buffer.commit' }); let was = ''; for (let i = 0; i < 10 && !over; i++) { await O.wait(300); if (i > 2 && you === was) break; was = you; } const t = you.trim(); finish(null); return t; }, close: () => finish(null) };
}
window.GKSLive = { open, supported: () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.WebSocket) };
})();
