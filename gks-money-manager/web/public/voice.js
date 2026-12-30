// The voice conversation screen: only what is seen. What is heard and said is decided in assistant.js.
// Each state has its own colour, shape and movement, and its own word and sign, so it never depends on colour alone.
(() => {
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// two colours, how much the shape moves, how fast, how large; ring = bars around it, wave = ribbons, orbit = circling points
const LOOK = {
  ready: { a: [96, 165, 250], b: [45, 212, 191], move: .05, speed: .5, size: .9, ring: 0, wave: .15, orbit: 0 },
  listening: { a: [34, 211, 238], b: [37, 99, 235], move: .07, speed: .9, size: 1, ring: 1, wave: .25, orbit: 0 },
  thinking: { a: [167, 139, 250], b: [99, 60, 220], move: .1, speed: 1.9, size: .74, ring: 0, wave: .06, orbit: 1 },
  speaking: { a: [251, 191, 36], b: [244, 63, 94], move: .12, speed: 1.3, size: .98, ring: 0, wave: 1, orbit: 0 },
  still: { a: [148, 163, 184], b: [71, 85, 105], move: .02, speed: .22, size: .8, ring: 0, wave: 0, orbit: 0 }
};
let box = null, on = null, look = null, want = LOOK.ready, level = 0, target = 0, hist = new Array(64).fill(0), raf = 0, rest = 0, pause = 0, lag = 16, t0 = 0, clock = 0, back = null;
const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches, copy = l => ({ ...l, a: [...l.a], b: [...l.b] });
function html(I) {
  return `<div class="vo-top"><div class="vo-langs" role="group" aria-label="Language">${[['en', 'English'], ['ko', '한국어'], ['ne', 'नेपाली']].map(([k, t]) => `<button type="button" data-voice-do="lang" data-k="${k}">${t}</button>`).join('')}</div></div>
  <div class="vo-mid"><button type="button" class="vo-orb" data-voice-do="orb" aria-label="Talk"><canvas></canvas></button>
  <div class="vo-state" role="status" aria-live="polite"><span class="vo-sign" aria-hidden="true"></span><b></b></div><p class="vo-hint"></p><div class="vo-you"></div><div class="vo-say" aria-live="off"></div><div class="vo-ask"></div></div>
  <div class="vo-bar"><button type="button" data-voice-do="mic"><span></span><em>Mic</em></button><button type="button" data-voice-do="pause"><span></span><em>Pause</em></button><button type="button" data-voice-do="mute"><span></span><em>Mute</em></button><button type="button" class="vo-end" data-voice-do="end" aria-label="End conversation"><span>${I.x}</span><em>End</em></button></div>`;
}
function draw(now) {
  const cv = box.querySelector('canvas'), slow = calm(), gap = t0 ? now - t0 - pause : 16, dt = Math.min(.05, (now - (t0 || now)) / 1000); t0 = now;
  // On a weak device the picture gives way to the sound: the longer a frame takes, the longer the next one waits.
  lag += (Math.min(400, Math.max(0, gap)) - lag) * .2; pause = Math.max(slow ? 100 : 0, lag > 34 ? lag * 2 : 0);
  if (pause) rest = setTimeout(() => { raf = requestAnimationFrame(draw); }, pause); else raf = requestAnimationFrame(draw);
  const size = cv.clientWidth, dpr = lag > 34 ? 1 : Math.min(2, devicePixelRatio || 1); if (!size) return; if (cv.width !== Math.round(size * dpr)) cv.width = cv.height = Math.round(size * dpr);
  // Colours and sizes glide from one state to the next.
  const k = 1 - Math.pow(.02, dt); for (const n of ['move', 'speed', 'size', 'ring', 'wave', 'orbit']) look[n] += (want[n] - look[n]) * k; for (const c of ['a', 'b']) for (let i = 0; i < 3; i++) look[c][i] += (want[c][i] - look[c][i]) * k;
  level += (target - level) * (target > level ? .45 : .14); target *= .93; clock += dt * look.speed * (slow ? .15 : 1); if (!slow || Math.random() < .3) { hist.pop(); hist.unshift(level); }
  const g = cv.getContext('2d'), W = size, C = W / 2, R = W * .21 * look.size * (1 + level * .22), rgb = (c, a) => `rgba(${c.map(Math.round)},${a})`; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, W);
  let q = g.createRadialGradient(C, C, R * .5, C, C, R * 2.3); q.addColorStop(0, rgb(look.a, .3 + level * .25)); q.addColorStop(1, rgb(look.b, 0)); g.fillStyle = q; g.fillRect(0, 0, W, W);
  // Sound waves: three ribbons across the whole width, thin at both ends.
  if (look.wave > .02) for (let n = 0; n < 3; n++) { const h = W * .17 * look.wave * (.1 + level * 1.25) * (1 - n * .24); g.beginPath(); for (let x = 0; x <= W; x += 4) { const u = x / W, y = C + Math.sin(u * (9 + n * 4) + clock * (3.4 + n) * (n % 2 ? -1 : 1) + n) * h * Math.pow(Math.sin(Math.PI * u), 2); x ? g.lineTo(x, y) : g.moveTo(x, y); } g.lineWidth = 2.5 - n * .6; g.strokeStyle = rgb(n % 2 ? look.b : look.a, .75 - n * .18); g.stroke(); }
  // Listening: bars around the circle, each one a moment of what the microphone has just picked up.
  if (look.ring > .02) { const N = 72; g.lineCap = 'round'; g.lineWidth = Math.max(2, W * .0085); for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2 - Math.PI / 2, m = hist[Math.min(hist.length - 1, Math.floor(Math.abs((i <= N / 2 ? i : N - i)) * 1.2))], r1 = R * 1.24, r2 = r1 + (W * .012 + m * W * .15) * look.ring; g.strokeStyle = rgb(i % 2 ? look.a : look.b, .85 * look.ring); g.beginPath(); g.moveTo(C + Math.cos(a) * r1, C + Math.sin(a) * r1); g.lineTo(C + Math.cos(a) * r2, C + Math.sin(a) * r2); g.stroke(); } }
  // Thinking: points that circle on tilted paths and leave a trail.
  if (look.orbit > .02) for (let n = 0; n < 3; n++) for (let j = 0; j < 16; j++) { const a = clock * 1.7 + n * 2.09 - j * .075, r = R * 1.55, tilt = n * 1.05, x = Math.cos(a) * r, y = Math.sin(a) * r * .46; g.beginPath(); g.arc(C + x * Math.cos(tilt) - y * Math.sin(tilt), C + x * Math.sin(tilt) + y * Math.cos(tilt), Math.max(.5, W * .012 * (1 - j / 17)), 0, 7); g.fillStyle = rgb(n === 1 ? look.b : look.a, look.orbit * (1 - j / 16)); g.fill(); }
  // The shape itself: three soft layers whose edge is made of slow and fast waves.
  for (let n = 2; n >= 0; n--) { const r0 = R * (1 + n * .09), mv = look.move * (1 + n * .5) + level * .13; g.beginPath(); for (let i = 0; i <= 90; i++) { const a = i / 90 * Math.PI * 2, r = r0 * (1 + mv * (Math.sin(a * 3 + clock * 2 + n) * .5 + Math.sin(a * 5 - clock * 2.7 + n * 2) * .3 + Math.sin(a * 2 + clock * 1.3) * .4)); const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); q = g.createLinearGradient(C - R, C - R, C + R, C + R); q.addColorStop(0, rgb(look.a, n ? .22 : 1)); q.addColorStop(1, rgb(look.b, n ? .22 : 1)); g.fillStyle = q; g.fill(); }
  q = g.createRadialGradient(C - R * .35, C - R * .45, 0, C - R * .35, C - R * .45, R * .95); q.addColorStop(0, 'rgba(255,255,255,.5)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.beginPath(); g.arc(C, C, R * .93, 0, 7); g.fill();
}
const click = e => { const b = e.target.closest('[data-voice-do]'); if (b) on(b.dataset.voiceDo, b.dataset.k); };
const keys = e => { if (!box) return; if (e.key === 'Escape') { e.preventDefault(); return on('end'); } if (e.key !== 'Tab') return; const l = [...box.querySelectorAll('button:not([disabled])')].filter(b => b.offsetParent), i = l.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === l.length - 1) { e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus(); } };
window.GKSVoiceView = {
  open(handler, icons) {
    if (box) this.close(true); on = handler; back = document.activeElement; box = document.createElement('div'); box.id = 'aiVoice'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Voice conversation'); box.innerHTML = html(icons); box.icons = icons; box.addEventListener('click', click); document.addEventListener('keydown', keys);
    look = copy(LOOK.still); want = LOOK.ready; level = target = 0; hist.fill(0); document.body.append(box); t0 = pause = 0; lag = 16; raf = requestAnimationFrame(draw); requestAnimationFrame(() => box && box.classList.add('on')); box.querySelector('.vo-orb').focus({ preventScroll: true });
  },
  close(now) { if (!box) return; const b = box; box = null; cancelAnimationFrame(raf); clearTimeout(rest); document.removeEventListener('keydown', keys); b.classList.remove('on'); b.style.pointerEvents = 'none'; setTimeout(() => b.remove(), now ? 0 : 320); if (back && back.isConnected) back.focus({ preventScroll: true }); },
  // s: state, word, hint, you, say, ask (html made by assistant.js), lang, mic, mute, paused
  show(s) {
    if (!box) return; const I = box.icons, $ = q => box.querySelector(q), set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    want = LOOK[s.state] || LOOK.still; box.dataset.state = s.state; set($('.vo-state b'), s.word); $('.vo-sign').innerHTML = { listening: I.mic, thinking: I.spark, speaking: I.sound, still: s.paused ? I.pause : I.micOff, ready: I.wave }[s.state] || ''; set($('.vo-hint'), s.hint || ''); const y = $('.vo-you'); y.hidden = !s.you; set(y, s.you || ''); set($('.vo-say'), s.say || ''); const a = $('.vo-ask'); if (a.dataset.h !== (s.ask || '')) { a.dataset.h = s.ask || ''; a.innerHTML = s.ask || ''; }
    box.querySelectorAll('.vo-langs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === s.lang)));
    const put = (k, icon, word, label, on) => { const b = $(`[data-voice-do=${k}]`); if (b.dataset.i !== word) { b.dataset.i = word; b.firstElementChild.innerHTML = icon; set(b.lastElementChild, word); } b.setAttribute('aria-label', label); b.classList.toggle('off', !on); };
    put('mic', s.mic ? I.mic : I.micOff, s.mic ? 'Mic on' : 'Mic off', s.mic ? 'Turn the microphone off' : 'Turn the microphone on', s.mic); put('pause', s.paused ? I.play : I.pause, s.paused ? 'Resume' : 'Pause', s.paused ? 'Resume the conversation' : 'Pause the conversation', !s.paused); put('mute', s.mute ? I.soundOff : I.sound, s.mute ? 'Unmute' : 'Mute', s.mute ? 'Let the assistant speak aloud' : 'Mute the assistant’s voice', !s.mute);
    $('.vo-orb').setAttribute('aria-label', s.tap || s.word);
  },
  level(x) { target = Math.max(target, Math.min(1, x)); }, get isOpen() { return !!box; }, debug: () => ({ level, want: Object.keys(LOOK).find(k => LOOK[k] === want), look }), esc
};
})();
