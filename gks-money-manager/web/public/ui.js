/* Look and menu: theme, the left menu and small preferences of this device. Holds no financial data. */
(() => {
'use strict';
const KEY = 'gks-ui', DEF = { theme: 'system', slim: false, open: {}, name: '', hide: [], mute: [], veil: false, figures: false };
let ui = { ...DEF }; try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); if (v && typeof v === 'object') ui = { ...DEF, ...v, open: { ...v.open } }; } catch (e) { }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(ui)); } catch (e) { } };
const P = {
  menu: 'M4 7h16M4 12h16M4 17h10', x: 'M6 6l12 12M18 6L6 18', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', wallet: 'M4 7h14a2 2 0 012 2v9H6a2 2 0 01-2-2zM4 7l11-3v3M16 13h.01', target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8z',
  work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', train: 'M7 4h10a2 2 0 012 2v9a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2zM5 11h14M8 21l2-4M16 21l-2-4', send: 'M21 4L3 11l7 3 3 7zM10 14l4-4', chart: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6', tool: 'M5 4h14v16H5zM8 8h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
  gear: 'M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8', bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z', down: 'M7 10l5 5 5-5', right: 'M9 6l6 6-6 6', side: 'M4 5h16v14H4zM9 5v14', plus: 'M12 5v14M5 12h14'
};
const icon = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const dark = () => (ui.theme === 'dark' ? true : ui.theme === 'light' ? false : window.GKSLocal && window.GKSLocal.dark ? !!window.GKSLocal.dark() : !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
const heard = [];
function paint() {
  const d = dark(); document.documentElement.classList.toggle('dark', d); document.documentElement.classList.toggle('veil', ui.veil); document.documentElement.classList.toggle('slim', ui.slim);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = d ? '#0d131c' : '#ffffff'; if (window.AndroidApp && window.AndroidApp.bars) window.AndroidApp.bars(d);
}
const set = (k, v) => { ui[k] = v; keep(); paint(); heard.forEach(f => f(k)); };
paint(); if (window.matchMedia) { const q = matchMedia('(prefers-color-scheme: dark)'), f = () => { paint(); heard.forEach(g => g('theme')); }; if (q.addEventListener) q.addEventListener('change', f); }

/* The menu. Every id is a page of the app, or "page/part" for one part of it. */
const NAV = [
  ['', '', [['Dashboard', 'Dashboard', 'home'], ['Assistant', 'AI assistant', 'spark']]],
  ['Money', 'wallet', [['Income', 'Income'], ['Expenses', 'Expenses'], ['Transactions', 'Transactions'], ['Accounts', 'Accounts'], ['Accounts/Transfers', 'Transfers'], ['History', 'All records'], ['Expenses/Library', 'Expense library']]],
  ['Savings and goals', 'target', [['Savings', 'Savings overview'], ['Savings/Goals', 'Savings goals'], ['Savings/Emergency', 'Emergency fund'], ['Income/Allocation', 'Monthly allocation']]],
  ['Work and salary', 'work', [['Job/Contract', 'Employment settings'], ['Job/Schedule', 'Work schedule'], ['Job/Calendar', 'Daily work log'], ['Job/Pay', 'Payroll calculator'], ['Job/Analytics', 'Salary history'], ['Job/Weeks', '주휴수당 calculator']]],
  ['Transportation', 'train', [['Transport', 'K-Pass overview'], ['Transport/Expenses', 'Transport expenses'], ['Transport/Travel', 'Travel history'], ['Transport/Reports', 'Transport reports']]],
  ['Nepal remittance', 'send', [['Nepal', 'Overview'], ['Nepal/Send', 'Send money record'], ['Nepal/Recipients', 'Recipients'], ['Nepal/Rates', 'Exchange rates'], ['Nepal/Fees', 'Transfer fees'], ['Nepal/History', 'Remittance history'], ['Nepal/Reports', 'Remittance reports']]],
  ['Reports', 'chart', [['Reports/Month', 'Monthly report'], ['Reports/Week', 'Weekly report'], ['Reports/Day', 'Daily report'], ['Reports', 'Annual report'], ['Analytics', 'Full analytics'], ['Reports/Income', 'Income analysis'], ['Analytics/Categories', 'Expense analysis'], ['Analytics/Savings', 'Savings analysis'], ['Analytics/Banks', 'Account analysis'], ['Reports/Export', 'Export reports']]],
  ['Tools', 'tool', [['Tools/Calculator', 'Financial calculator'], ['Transactions/Budget', 'Budget planner'], ['Savings/Goals', 'Financial goals'], ['Assistant/Files', 'Document import'], ['Settings/Backup', 'Backup and restore']]],
  ['Settings', 'gear', [['Settings/Profile', 'Profile'], ['Settings/AI', 'AI providers'], ['Settings/Voice', 'Voice'], ['Settings/Look', 'Appearance'], ['Settings/Alerts', 'Notifications'], ['Settings/Security', 'Security'], ['Settings', 'Data synchronization'], ['Settings/About', 'About']]]
];
const $ = id => document.getElementById(id), wide = () => matchMedia('(min-width:900px)').matches;
let opened = false, from = null;
function shell() {
  $('nav').innerHTML = NAV.map(([name, ic, items], g) => (name ? `<div class="nav-g" data-g="${g}"><button type="button" class="nav-h" data-group="${name}" title="${name}">${icon(ic)}<span>${name}</span>${icon('down')}</button><div class="nav-sub">` : '<div class="nav-top">') + items.map(([id, t, i]) => `<button type="button" data-page="${id}"${i ? ` title="${t}"` : ''}>${i ? icon(i) : ''}<span>${t}</span></button>`).join('') + (name ? '</div></div>' : '</div>')).join('');
  document.querySelectorAll('[data-ico]').forEach(e => { e.innerHTML = icon(e.dataset.ico); });
  const s = $('side'); let x0 = null, y0 = 0;
  $('shade').addEventListener('click', close); $('menu').addEventListener('click', () => (opened ? close() : open())); $('slim').addEventListener('click', () => (wide() ? set('slim', !ui.slim) : close()));
  for (const e of [s, $('shade')]) { e.addEventListener('touchstart', t => { x0 = t.touches[0].clientX; y0 = t.touches[0].clientY; }, { passive: true }); e.addEventListener('touchend', t => { if (x0 === null) return; const dx = t.changedTouches[0].clientX - x0, dy = t.changedTouches[0].clientY - y0; x0 = null; if (dx < -50 && Math.abs(dx) > Math.abs(dy) * 1.4) close(); }, { passive: true }); }
  $('nav').addEventListener('click', e => {
    const h = e.target.closest('[data-group]'); if (!h) return; const n = h.dataset.group;
    if (wide() && getComputedStyle(h.querySelector('span')).display === 'none') { ui.open[n] = true; set('slim', false); } else { ui.open[n] = !isOpen(h.parentNode, n); keep(); } groups();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && opened) { e.stopPropagation(); close(); } if (e.key === 'Tab' && opened) { const l = [...s.querySelectorAll('button')].filter(b => b.offsetParent), a = document.activeElement; if (!s.contains(a) || (e.shiftKey ? a === l[0] : a === l[l.length - 1])) { e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus(); } } }, true);
  addEventListener('resize', () => { if (opened && wide()) close(); });
}
const isOpen = (g, n) => (ui.open[n] === undefined ? !!g.querySelector('.active') : ui.open[n]);
function groups() { document.querySelectorAll('.nav-g').forEach(g => { const h = g.querySelector('.nav-h'), o = isOpen(g, h.dataset.group); g.classList.toggle('open', o); g.classList.toggle('has', !!g.querySelector('.active')); h.setAttribute('aria-expanded', o); }); }
function open() { opened = true; from = document.activeElement; document.body.classList.add('menu-on'); $('menu').setAttribute('aria-expanded', 'true'); const a = $('nav').querySelector('.active'); if (a && a.offsetParent) { a.scrollIntoView({ block: 'nearest' }); a.focus({ preventScroll: true }); } else $('slim').focus({ preventScroll: true }); }
function close() { if (!opened) return false; opened = false; document.body.classList.remove('menu-on'); $('menu').setAttribute('aria-expanded', 'false'); if (from && from.offsetParent) from.focus({ preventScroll: true }); return true; }
// Shows where you are. A group with the open page unfolds by itself, unless you folded it.
let last = '';
function mark(id) {
  document.querySelectorAll('#nav [data-page]').forEach(b => { const on = b.dataset.page === id; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (id !== last) { document.querySelectorAll('.nav-g .active').forEach(b => { const n = b.closest('.nav-g').querySelector('.nav-h').dataset.group; if (ui.open[n] === false) delete ui.open[n]; }); last = id; }
  groups();
}
const titleOf = id => { for (const [, , l] of NAV) for (const [i, t] of l) if (i === id) return t; return ''; };
window.GKSUi = { get: k => ui[k], set, icon, dark, on: f => heard.push(f), shell, open, close, mark, titleOf, NAV, all: () => ui };
})();
