// A stand-in for the microphone and the voice of a browser. The browser used for tests has neither; opening its speech functions even ends the page.
// Texts put in window.hears are "heard" one after another. window.spoken collects what was said aloud.
export const speech = () => {
  window.hears = []; window.spoken = []; window.mics = 0; window.sayTime = 500;
  class Recognition {
    static async available() { return window.noEars ? 'unavailable' : 'available'; }
    start() { window.mics++; this.on = true; setTimeout(() => { if (!this.on) return; if (this.onstart) this.onstart(); this.t = setInterval(() => { if (!window.hears.length) return; clearInterval(this.t); const t = window.hears.shift(); if (t === null) return this.end('no-speech'); this.got = t; this.onresult({ results: [[{ transcript: t }]] }); this.t = setTimeout(() => this.end(), 250); }, 60); }, 40); }
    end(error) { if (!this.on) return; this.on = false; window.mics--; clearInterval(this.t); clearTimeout(this.t); if (error && this.onerror) this.onerror({ error }); if (this.onend) this.onend(); }
    stop() { this.end(); } abort() { this.end('aborted'); }
  }
  for (const n of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, n, { value: Recognition, configurable: true, writable: true });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  let q = [], now = null, timer = 0; const voices = ['en-US', 'ko-KR'].map(l => ({ lang: l, name: 'Female ' + l, voiceURI: l, localService: true }));
  const next = () => { if (now || S.paused || !q.length) return; now = q.shift(); window.spoken.push(now.text); now.onstart && now.onstart(); now.left = window.sayTime; run(); };
  const run = () => { clearInterval(timer); timer = setInterval(() => { if (S.paused || !now) return; now.onboundary && now.onboundary(); now.left -= 60; if (now.left <= 0) { clearInterval(timer); const u = now; now = null; u.onend && u.onend(); next(); } }, 60); };
  const S = { paused: false, getVoices: () => voices, speak(u) { q.push(u); setTimeout(next, 0); }, cancel() { const l = [now, ...q].filter(Boolean); clearInterval(timer); now = null; q = []; S.paused = false; l.forEach(u => u.onerror && u.onerror({ error: 'canceled' })); }, pause() { S.paused = true; }, resume() { S.paused = false; next(); } };
  Object.defineProperty(window, 'speechSynthesis', { value: S, configurable: true });
};
