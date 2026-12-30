// Writes a report as a PDF without any outside service. Pages are drawn first, so Korean and Nepali text use the
// device's own fonts, and the file is plain text (ASCII85), which the Android app can save like any other file.
(() => {
'use strict';
const W = 1240, H = 1754, M = 90, INK = '#1d2c3d', SOFT = '#5b6b7e', LINE = '#dce3eb', FONT = 'px Inter, system-ui, "Noto Sans CJK KR", "Noto Sans KR", sans-serif';
function ascii85(bytes) {
  const out = []; let s = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i); let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? bytes[i + k] : 0);
    if (!v && n === 4) s += 'z';
    else { const c = []; for (let k = 0; k < 5; k++) { c.unshift(String.fromCharCode(v % 85 + 33)); v = Math.floor(v / 85); } s += c.slice(0, n + 1).join(''); }
    if (s.length > 100) { out.push(s); s = ''; }
  }
  return out.concat(s + '~>').join('\n');
}
// sections: { title, note, rows: [[label, value, share 0..1]] } for bars, or { title, note, head: [...], table: [[...]] }
function draw({ title, subtitle, sections, footer }) {
  const pages = []; let c, y;
  const page = () => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); pages.push(cv); y = M; };
  const fit = (t, w) => { t = String(t ?? ''); if (c.measureText(t).width <= w) return t; while (t.length > 1 && c.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };
  const text = (t, x, size, o = {}) => { c.font = (o.bold ? '700 ' : '400 ') + size + FONT; c.fillStyle = o.color || INK; c.textAlign = o.right ? 'right' : 'left'; c.fillText(o.w ? fit(t, o.w) : t, x, y); };
  const need = h => { if (y + h > H - M - 30) page(); };
  const wrap = (t, size) => { c.font = '400 ' + size + FONT; let line = ''; const out = []; for (const w of String(t).split(' ')) { if (c.measureText(line + ' ' + w).width > W - 2 * M && line) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; } return out.concat(line); };
  const para = (t, size) => wrap(t, size).forEach(l => { need(size + 12); text(l, M, size, { color: SOFT }); y += size + 10; });
  page(); y += 30; text(title, M, 44, { bold: true, w: W - 2 * M }); y += 44; para(subtitle, 23); y += 16;
  for (const s of sections) {
    need(170); y += 34; text(s.title, M, 29, { bold: true }); y += 34; if (s.note) para(s.note, 20);
    if (s.rows) for (const [l, v, part] of s.rows) {
      need(56); y += 20; text(l, M, 22, { w: 640 }); text(v, W - M, 22, { bold: true, right: true }); y += 13;
      if (part !== undefined) { c.fillStyle = '#e9eef3'; c.fillRect(M, y, W - 2 * M, 9); c.fillStyle = '#257de0'; c.fillRect(M, y, (W - 2 * M) * Math.max(0, Math.min(1, part)), 9); y += 18; } else { c.fillStyle = LINE; c.fillRect(M, y, W - 2 * M, 1.5); y += 12; }
    }
    if (s.table) {
      const n = s.head.length, first = Math.min(330, (W - 2 * M) * .3), w = (W - 2 * M - first) / (n - 1), size = n > 8 ? 15 : n > 6 ? 17 : 20;
      const line = (r, bold) => { y += 22; r.forEach((v, i) => text(v, i ? M + first + w * i : M, size, { bold: bold || !i, right: !!i, w: (i ? w : first) - 10, color: bold ? SOFT : INK })); y += 12; c.fillStyle = LINE; c.fillRect(M, y, W - 2 * M, 1.5); y += 7; };
      line(s.head, true); for (const r of s.table) { const p = pages.length; need(48); if (pages.length > p) line(s.head, true); line(r); }
    }
    y += 14;
  }
  pages.forEach((p, i) => { c = p.getContext('2d'); y = H - 50; text(footer, M, 18, { color: SOFT, w: 850 }); text('Page ' + (i + 1) + ' of ' + pages.length, W - M, 18, { color: SOFT, right: true }); });
  return pages;
}
function make(report) {
  const pages = draw(report), objs = [], add = s => objs.push(s);
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ') + '] >>');
  pages.forEach((cv, i) => {
    const raw = atob(cv.toDataURL('image/jpeg', .85).split(',')[1]), bytes = new Uint8Array(raw.length); for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
    const img = ascii85(bytes), n = 3 + i * 3, put = 'q 595 0 0 842 0 0 cm /I Do Q';
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    add(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCII85Decode /DCTDecode] /Length ${img.length} >>\nstream\n${img}\nendstream`);
    add(`<< /Length ${put.length} >>\nstream\n${put}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const pos = [];
  objs.forEach((s, i) => { pos.push(out.length); out += `${i + 1} 0 obj\n${s}\nendobj\n`; });
  const x = out.length;
  return out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
}
window.GKSPdf = { make, draw };
})();
