// Turns a PDF, Word, Excel, text or picture file into plain text or rows, on this device only.
const here = new URL('files/', location.href).href, LIMIT = 40, dec = new TextDecoder();
const xml = (z, name) => (z[name] ? new DOMParser().parseFromString(dec.decode(z[name]), 'application/xml') : null);
const all = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];
// A small file can unpack to a huge one, so the unpacked size is checked first.
function unzip(bytes) {
  let size = 0; return fflate.unzipSync(bytes, { filter: f => { if (!/\.(xml|rels)$/.test(f.name)) return false; size += f.originalSize; if (size > 80e6) throw Error('This file is too large to open.'); return true; } });
}
function docx(bytes) {
  const d = xml(unzip(bytes), 'word/document.xml'); if (!d) throw Error('This Word file could not be read.');
  const para = p => all(p, '*').map(n => (n.localName === 't' ? n.textContent : n.localName === 'tab' ? '\t' : n.localName === 'br' ? '\n' : '')).join('');
  const out = []; (function walk(n) { for (const c of n.children) { if (c.localName === 'p') out.push(para(c)); else if (c.localName === 'tbl') all(c, 'tr').forEach(r => out.push([...r.children].filter(x => x.localName === 'tc').map(x => all(x, 'p').map(para).join(' ')).join(' '))); else walk(c); } })(all(d, 'body')[0]);
  return { text: out.join('\n') };
}
function xlsx(bytes) {
  const z = unzip(bytes), book = xml(z, 'xl/workbook.xml'), rel = xml(z, 'xl/_rels/workbook.xml.rels'); if (!book || !rel) throw Error('This Excel file could not be read.');
  const strings = z['xl/sharedStrings.xml'] ? all(xml(z, 'xl/sharedStrings.xml'), 'si').map(s => all(s, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')) : [];
  const where = Object.fromEntries(all(rel, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/xl\/|^\//, '')])), rows = [];
  for (const s of all(book, 'sheet').slice(0, 20)) {
    const id = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id'), sheet = xml(z, 'xl/' + where[id]); if (!sheet) continue;
    for (const r of all(sheet, 'row')) {
      const line = []; for (const c of all(r, 'c')) {
        const m = /^[A-Z]+/.exec(c.getAttribute('r') || ''), at = m ? [...m[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : line.length, t = c.getAttribute('t'), v = all(c, 'v')[0]; if (at > 200) continue;
        line[at] = t === 's' ? strings[+(v || {}).textContent] || '' : t === 'inlineStr' ? all(c, 't').map(x => x.textContent).join('') : v ? v.textContent : '';
      }
      if (line.some(Boolean)) rows.push(Array.from(line, x => x || '')); if (rows.length > 20000) return { rows };
    }
  } return { rows };
}
let reader = null, readerFor = '';
async function ocr(image, langs, say) {
  needRecent();
  if (readerFor !== langs) { if (reader) await reader.terminate(); reader = null;
    const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    reader = await Tesseract.createWorker(langs.split('+'), 1, { workerPath: here + 'worker.min.js', corePath: here + (simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'), langPath: here.replace(/\/$/, ''), workerBlobURL: false, gzip: true, cacheMethod: 'none', logger: m => { if (m.status === 'recognizing text') say(m.progress); } }); readerFor = langs; }
  const r = await reader.recognize(image); return { text: r.data.text, sure: r.data.confidence };
}
// Small pictures are enlarged and very large ones reduced, which reads better and saves memory.
async function picture(bytes, type) {
  const b = await createImageBitmap(new Blob([bytes], { type })), big = Math.max(b.width, b.height), k = big > 3200 ? 3200 / big : big < 1200 ? Math.min(3, 1800 / big) : 1, c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}
// PDF and picture reading need a browser from 2022 or newer, which allows WebAssembly under this page's strict safety rule.
const recent = (() => { try { return !!new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch { return false; } })();
const needRecent = () => { if (!recent) throw Error('This device is too old for reading PDFs and pictures. On Android, update “Android System WebView” and Chrome in the Play Store, then try again. Word, Excel, CSV and text files work.'); };
const old = !Promise.withResolvers || !Uint8Array.fromBase64 || !Map.prototype.getOrInsertComputed; // Asked once, before the missing functions are added.
async function pdf(bytes, langs, say) {
  needRecent();
  if (old) await import(here + 'older.js'); // Adds what older browsers lack.
  const P = await import(here + 'pdf.min.mjs'); P.GlobalWorkerOptions.workerSrc = here + (old ? 'pdf.worker.older.mjs' : 'pdf.worker.min.mjs');
  let d, task; try { task = P.getDocument({ data: bytes, cMapUrl: here + 'cmaps/', cMapPacked: true, standardFontDataUrl: here + 'fonts/', wasmUrl: here + 'wasm/', isEvalSupported: false, enableXfa: false }); d = await task.promise; } catch (e) { throw Error(e.name === 'PasswordException' ? 'This PDF is locked with a password. Save a copy without the password first.' : 'This PDF could not be read.'); }
  const n = Math.min(d.numPages, LIMIT), out = []; let sure = 100, read = false;
  for (let i = 1; i <= n; i++) {
    const page = await d.getPage(i), items = (await page.getTextContent()).items.filter(x => x.str !== undefined && x.str.trim()), lines = [];
    for (const x of items) { const y = x.transform[5], l = lines.find(l => Math.abs(l.y - y) < Math.max(3, (x.height || 8) * .5)); if (l) l.w.push(x); else lines.push({ y, w: [x] }); }
    let text = lines.sort((a, b) => b.y - a.y).map(l => l.w.sort((a, b) => a.transform[4] - b.transform[4]).map(x => x.str).join(' ')).join('\n');
    if (text.replace(/\s/g, '').length < 20 && i <= 8) { const v = page.getViewport({ scale: Math.min(3, 2000 / page.getViewport({ scale: 1 }).width) }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await page.render({ canvas: c, viewport: v }).promise; const r = await ocr(c, langs, p => say((i - 1 + p) / n)); text = r.text; sure = Math.min(sure, r.sure); read = true; }
    out.push(text); say(i / n); page.cleanup();
  }
  const pages = d.numPages; await task.destroy(); return { text: out.join('\n'), pages, read, sure: read ? sure : undefined, cut: pages > n };
}
function plain(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder(bytes[0] === 0xFF && bytes[1] === 0xFE ? 'utf-16le' : 'euc-kr').decode(bytes); } }
async function open({ name, type, bytes, langs }, say) {
  const b = new Uint8Array(bytes), ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase() || '', is = (...s) => s.every((x, i) => b[i] === x);
  if (is(0x25, 0x50, 0x44, 0x46)) return pdf(b, langs, say);
  if (is(0x50, 0x4B)) return ext === 'docx' || (ext !== 'xlsx' && /word/.test(type)) ? docx(b) : xlsx(b);
  if (is(0xFF, 0xD8) || is(0x89, 0x50, 0x4E, 0x47)) { const r = await ocr(await picture(b, type || 'image/png'), langs, say); return { ...r, read: true }; }
  if (is(0xD0, 0xCF, 0x11, 0xE0)) throw Error('This is an old Office file or it is locked with a password. Save it as .xlsx or .docx first.');
  if (['csv', 'tsv', 'txt', ''].includes(ext) || /^text\//.test(type)) return { [ext === 'csv' || ext === 'tsv' ? 'csv' : 'text']: plain(b) };
  throw Error('This kind of file is not supported. Use PDF, DOCX, XLSX, CSV, TXT, JPG or PNG.');
}
const send = m => parent.postMessage(m, '*');
addEventListener('message', async e => {
  if (e.source !== parent || !e.data || !e.data.read) return; const id = e.data.read;
  try { send({ id, done: await open(e.data, p => send({ id, progress: p })) }); } catch (x) { send({ id, error: x.message || 'This file could not be read.' }); }
});
send({ ready: 'files' });
