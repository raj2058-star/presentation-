// Turns an answer into a formatted page part: Markdown, tables, code, formulas and charts. Every piece of text is escaped first,
// so nothing an AI model or a file contains can ever run as code or load anything from the internet.
(root => {
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- formulas (KaTeX, loaded from the app itself when the first formula appears) ---------- */
let loading = null; const drawn = new Map();
function tex(t, block) {
  t = t.trim().replace(/\[…\]/g, '\\ldots ').slice(0, 600); const key = (block ? 'b' : 'i') + t;
  if (!root.katex) return `<${block ? 'div' : 'span'} class="tex${block ? ' big-tex' : ''} wait">${esc(t)}</${block ? 'div' : 'span'}>`;
  if (!drawn.has(key)) { let h; try { h = root.katex.renderToString(t, { displayMode: !!block, throwOnError: false, strict: false, trust: false, maxSize: 12, maxExpand: 200 }); } catch (e) { h = esc(t); } if (drawn.size > 300) drawn.clear(); drawn.set(key, h); }
  return `<${block ? 'div' : 'span'} class="tex${block ? ' big-tex' : ''}">${drawn.get(key)}</${block ? 'div' : 'span'}>`;
}
// Resolves to true when the formulas on the screen have to be drawn again.
function formulas() {
  if (root.katex) return Promise.resolve(false);
  return loading || (loading = new Promise(ok => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'ai/katex/katex.min.css'; document.head.append(l); const s = document.createElement('script'); s.src = 'ai/katex/katex.min.js'; s.onload = () => ok(true); s.onerror = () => { loading = null; s.remove(); l.remove(); ok(false); }; document.head.append(s); }));
}

/* ---------- Markdown ---------- */
// "$5 and $10" is money, "$P(1+r)^n$" is a formula.
const MATH = /\\\((.+?)\\\)|\$(?![\s$])((?:[^$\\\n]|\\.)+?)(?<!\s)\$(?![\d$])/g;
function inline(s) {
  const kept = [], keep = h => '\u0001' + (kept.push(h) - 1) + '\u0001';
  s = s.replace(/(`+)(.+?)\1(?!`)/g, (_, a, c) => keep('<code>' + esc(c.trim()) + '</code>'))
    .replace(/\$\$(.+?)\$\$/g, (_, t) => keep(tex('\\displaystyle ' + t))).replace(MATH, (all, a, b) => { const t = a || b; return a || /[a-zA-Z\\^_=+*/<>]/.test(t) ? keep(tex(t)) : all; })
    .replace(/\\([\\`*_{}[\]()#+\-.!|~$>])/g, (_, c) => keep(esc(c)))
    // An address is shown as text. The app is offline, and an answer can never lead away from it.
    .replace(/!?\[([^\]\n]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, t, u) => (t && t !== u ? t + ' (' + u + ')' : u));
  s = esc(s).replace(/\[…\]/g, '<span class="cut">[…]</span>').replace(/&lt;br\s*\/?&gt;/gi, '<br>')
    .replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<b>$1</b>').replace(/(?<![\w])__(?=\S)(.+?)(?<=\S)__(?![\w])/g, '<b>$1</b>')
    .replace(/(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/g, '<i>$1</i>').replace(/(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])/g, '<i>$1</i>').replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<s>$1</s>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[i]);
}
const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/, HR = /^\s*([-*_])(?:\s*\1){2,}\s*$/, RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/, HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const cells = l => { const out = ['']; l = l.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, ''); let code = false; for (let i = 0; i < l.length; i++) { if (l[i] === '`') code = !code; if (l[i] === '\\' && l[i + 1] === '|') { out[out.length - 1] += '|'; i++; } else if (l[i] === '|' && !code) out.push(''); else out[out.length - 1] += l[i]; } return out.map(c => c.trim()); };
const isTable = (a, i) => a[i].includes('|') && i + 1 < a.length && a[i + 1].includes('-') && a[i + 1].includes('|') && RULE.test(a[i + 1]);
function html(src, depth = 0) {
  const a = String(src ?? '').replace(/\u0001/g, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), out = []; let i = 0;
  const starts = j => /^\s*(```|~~~|\$\$|\\\[|>)/.test(a[j]) || HEAD.test(a[j]) || HR.test(a[j]) || ITEM.test(a[j]) || isTable(a, j);
  while (i < a.length) {
    const l = a[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(l))) { const b = []; i++; while (i < a.length && !a[i].trim().startsWith(m[1])) b.push(a[i++]); i++; out.push(`<div class="codebox"><div class="code-top"><span>${esc(m[2] || 'text')}</span><button type="button" data-copy-code aria-label="Copy this code">Copy</button></div><pre><code>${esc(b.join('\n'))}</code></pre></div>`); continue; }
    if ((m = /^\s*(\$\$|\\\[)(.*)$/.exec(l))) { const end = m[1] === '$$' ? '$$' : '\\]'; let t = m[2], at = t.indexOf(end); i++; if (at < 0) { const b = [t]; while (i < a.length && a[i].indexOf(end) < 0) b.push(a[i++]); if (i < a.length) { b.push(a[i].slice(0, a[i].indexOf(end))); i++; } t = b.join('\n'); } else t = t.slice(0, at); if (t.trim()) out.push(tex(t, true)); continue; }
    if ((m = HEAD.exec(l))) { const n = Math.min(m[1].length + 1, 5); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (HR.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) { const b = []; while (i < a.length && /^\s*>/.test(a[i])) b.push(a[i++].replace(/^\s*>\s?/, '')); out.push('<blockquote>' + (depth < 4 ? html(b.join('\n'), depth + 1) : esc(b.join(' '))) + '</blockquote>'); continue; }
    if (isTable(a, i)) {
      const h = cells(l), side = cells(a[i + 1]).map(c => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : '')), rows = []; i += 2; while (i < a.length && a[i].includes('|') && a[i].trim()) rows.push(cells(a[i++]));
      const num = h.map((_, c) => rows.length > 0 && c > 0 && rows.every(r => /^[^a-zA-Z가-힣ऀ-ॿ]*[\d…][^a-zA-Z가-힣ऀ-ॿ]*$/.test(r[c] || '')) ? 'right' : ''), s = c => { const x = side[c] || num[c]; return x ? ` style="text-align:${x}"` : ''; };
      out.push(`<div class="grid-box" tabindex="0"><table><thead><tr>${h.map((c, k) => `<th${s(k)}>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${h.map((_, k) => `<td${s(k)}>${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); continue;
    }
    if (ITEM.test(l)) { const b = []; while (i < a.length) { if (ITEM.test(a[i]) || (a[i].trim() && /^\s{2,}/.test(a[i]) && b.length) || (!a[i].trim() && i + 1 < a.length && (ITEM.test(a[i + 1]) || /^\s{2,}\S/.test(a[i + 1])))) b.push(a[i++]); else if (a[i].trim() && b.length && a[i - 1].trim() && !starts(i)) b.push('  ' + a[i++].trim()); else break; } out.push(listHtml(b, depth)); continue; }
    const b = [l]; i++; while (i < a.length && a[i].trim() && !starts(i)) b.push(a[i++]); out.push('<p>' + b.map(x => inline(x.trim())).join('<br>') + '</p>');
  }
  return out.join('');
}
function listHtml(b, depth) {
  const items = []; let base = null, out = '', open = '';
  for (const l of b) { const m = ITEM.exec(l), ind = m ? m[1].length : 99; if (base === null && m) base = ind; if (m && ind <= base + 1) items.push({ mark: m[2], text: [m[3]], at: ind }); else if (items.length) items[items.length - 1].text.push(l.slice(Math.min(l.length - l.trimStart().length, base + 2))); }
  for (const x of items) {
    const kind = /\d/.test(x.mark) ? 'ol' : 'ul', box = /^\[([ xX])\]\s+/.exec(x.text[0]), first = x.text[0].replace(/^\[[ xX]\]\s+/, ''), more = x.text.slice(1).join('\n');
    if (kind !== open) { out += (open ? `</${open}>` : '') + `<${kind}${kind === 'ol' && parseInt(x.mark, 10) !== 1 ? ` start="${parseInt(x.mark, 10)}"` : ''}>`; open = kind; }
    out += `<li${box ? ' class="todo"' : ''}>${box ? `<span class="box">${box[1] === ' ' ? '☐' : '☑'}</span> ` : ''}${inline(first)}${more.trim() ? (depth < 5 ? html(more, depth + 1) : esc(more)) : ''}</li>`;
  }
  return out + (open ? `</${open}>` : '');
}
// The same text without marks, for reading aloud, titles and search.
const FORMULA = { en: 'the formula on the screen', ko: '화면의 공식', ne: 'स्क्रिनमा भएको सूत्र' };
function plain(src, lang) {
  const f = lang ? ' ' + FORMULA[lang] + ' ' : null;
  return String(src ?? '').replace(/(```+|~~~+)[\s\S]*?(\1|$)/g, m => (lang ? ' ' : m.replace(/^.*\n?|(```+|~~~+)$/g, ''))).replace(/\$\$([\s\S]*?)(\$\$|$)|\\\[([\s\S]*?)(\\\]|$)/g, (_, a, b, c) => (lang ? ' ' : a || c || ''))
    .replace(MATH, (all, a, b) => { const t = a || b; return a || /[a-zA-Z\\^_=+*/<>]/.test(t) ? (f === null ? t : f) : all; })
    .split('\n').filter(l => !(RULE.test(l) && l.includes('|')) && !HR.test(l)).map(l => (/^\s*\|.*\|\s*$/.test(l) ? cells(l).join(', ') + '.' : l.replace(/^\s*>\s?/, '').replace(HEAD, '$2').replace(ITEM, '$3').replace(/^\[[ xX]\]\s+/, ''))).join('\n')
    .replace(/!?\[([^\]\n]*)\]\((\S+?)\)/g, '$1').replace(/(\*\*\*|\*\*|~~|`+)/g, '').replace(/(?<![\w*])\*(?=\S)|(?<=\S)\*(?![\w*])/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- charts, drawn only from exact figures of the app ----------
 {kind:'bars', items:[{n,v,t,v2,t2}], names?}  {kind:'cols', items:[{n,v,t}]}  {kind:'split', items:[{n,v,t}]}  {kind:'lines', x:[], names:[], sets:[[]]}  {kind:'meters', items:[{n,v,max,t}]} */
const won = v => (v < 0 ? '−' : '') + '₩' + Math.round(Math.abs(v)).toLocaleString('en-US');
const short = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : Math.round(a)); };
const legend = names => `<div class="ch-legend">${names.map((n, i) => `<span><i class="s${i + 1}"></i>${esc(n)}</span>`).join('')}</div>`;
function chart(c) {
  if (!c) return ''; const wrap = b => `<figure class="chart">${c.title ? `<figcaption>${esc(c.title)}</figcaption>` : ''}${b}</figure>`, tip = (n, t) => `data-tip="${esc(n + '\n' + t)}" tabindex="0"`;
  if (c.kind === 'bars') {
    const max = Math.max(1, ...c.items.map(x => Math.max(x.v, x.v2 || 0))), bar = (v, s) => `<span class="ch-track"><i class="${s}" style="width:${(Math.max(0, v) / max * 100).toFixed(2)}%"></i></span>`;
    return wrap((c.names ? legend(c.names) : '') + `<div class="ch-bars${c.names ? ' two' : ''}">` + c.items.map(x => `<div ${tip(x.n, c.names ? `${c.names[0]}: ${x.t}\n${c.names[1]}: ${x.t2}` : x.t)}><span class="ch-name">${esc(x.n)}</span>${c.names ? `<span class="ch-pair">${bar(x.v, 's1')}<b>${esc(x.t)}</b>${bar(x.v2, 's2')}<b>${esc(x.t2)}</b></span>` : `${bar(x.v, 's1')}<b>${esc(x.t)}</b>`}</div>`).join('') + '</div>');
  }
  if (c.kind === 'meters') return wrap('<div class="ch-meters">' + c.items.map(x => `<div ${tip(x.n, x.t)}><span class="ch-name">${esc(x.n)}</span><b>${esc(x.t)}</b><span class="ch-track"><i class="s1" style="width:${Math.min(100, Math.max(0, x.max ? x.v / x.max * 100 : 0)).toFixed(2)}%"></i></span></div>`).join('') + '</div>');
  if (c.kind === 'split') { const all = c.items.reduce((s, x) => s + x.v, 0) || 1; return wrap('<div class="ch-split">' + c.items.map((x, i) => (x.v > 0 ? `<i class="s${i + 1}" style="flex:${(x.v / all).toFixed(5)} 0 0" ${tip(x.n, x.t)}></i>` : '')).join('') + '</div><div class="ch-keys">' + c.items.map((x, i) => `<div><i class="s${i + 1}"></i><span>${esc(x.n)}</span><b>${esc(x.t)}</b></div>`).join('') + '</div>'); }
  if (c.kind === 'cols') {
    const max = Math.max(1, ...c.items.map(x => x.v)), n = c.items.length, best = c.items.reduce((b, x, i) => (x.v > c.items[b].v ? i : b), 0), every = Math.ceil(n / 12);
    return wrap(`<div class="ch-cols">${c.items.map((x, i) => `<div ${tip(x.full || x.n, x.t)}><span class="ch-plot">${i === best || i === n - 1 && n < 9 ? `<b>${esc(short(x.v))}</b>` : ''}<i class="s1" style="height:${x.v > 0 ? Math.max(1.5, x.v / max * 84).toFixed(2) : 0}%"></i></span><span>${i % every ? '' : esc(x.n)}</span></div>`).join('')}</div>`);
  }
  if (c.kind === 'lines') {
    const W = 640, H = 220, L = 54, R = 12, T = 14, B = 26, max = Math.max(1, ...c.sets.flat()), n = c.x.length, X = i => L + (W - L - R) * (n > 1 ? i / (n - 1) : 0), Y = v => H - B - (H - T - B) * v / max, step = Math.ceil(n / 6), path = s => s.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    return wrap(legend(c.names) + `<svg class="ch-lines" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc((c.title || '') + ': ' + c.names.map((m, k) => m + ' ' + won(c.sets[k][n - 1])).join(', '))}">${[0, .5, 1].map(f => `<line class="ch-line0" x1="${L}" x2="${W - R}" y1="${Y(max * f)}" y2="${Y(max * f)}"/><text x="${L - 8}" y="${Y(max * f) + 4}" text-anchor="end">${esc(short(max * f))}</text>`).join('')}${c.x.map((x, i) => (i % step && i !== n - 1 || (i !== n - 1 && n - 1 - i < step * .6) ? '' : `<text x="${X(i)}" y="${H - 6}" text-anchor="${i === n - 1 ? 'end' : i ? 'middle' : 'start'}">${esc(x)}</text>`)).join('')}${c.sets.map((s, k) => `<path class="p${k + 1}" d="${path(s)}" pathLength="1"/><circle class="d${k + 1}" cx="${X(n - 1)}" cy="${Y(s[n - 1])}" r="4.5"/>`).join('')}${c.x.map((x, i) => `<rect x="${X(i) - (W - L - R) / Math.max(1, n - 1) / 2}" y="${T}" width="${(W - L - R) / Math.max(1, n - 1)}" height="${H - T - B}" data-tip="${esc(x + '\n' + c.names.map((m, k) => m + ': ' + won(c.sets[k][i])).join('\n'))}"/>`).join('')}</svg>`);
  }
  return '';
}
root.GKSRich = { html, plain, chart, formulas, tex, hasTex: t => /class="tex[^"]* wait"/.test(t) };
})(typeof window === 'undefined' ? globalThis : window);
