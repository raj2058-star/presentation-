// Cloud sync for GKS Money Manager. index.html works without this file; this adds the account and Firestore.
//
// The app's own localStorage stays the working copy, so every screen works offline. Sync compares it with
// "base", what this device last saw in the cloud. Whatever differs is a waiting change. There is no separate
// queue that could be lost or sent twice: record ids are stable, so sending a change again finds it already there.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, onAuthStateChanged, GoogleAuthProvider, signInWithCredential, signInWithPopup, signOut,
  browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator,
} from 'firebase/auth';
import {
  initializeFirestore, memoryLocalCache, connectFirestoreEmulator, collection, doc, query, where, orderBy, limit,
  onSnapshot, getDoc, getDocFromServer, getDocsFromServer, setDoc, writeBatch, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { resolve, findCopies, contentOf, stable } from './merge.js';

const App = window.GKSApp;
const native = window.AndroidApp;
const COLLECTIONS = ['income', 'budgets', 'transactions', 'savingsContributions', 'remittances', 'reimbursements',
  'ownTransfers', 'savingsGoals', 'bankAccounts', 'expenseCategories', 'settings',
  'employment', 'wageHistory', 'workSchedules', 'workLogs', 'payrollAdjustments', 'salaryPayments'];
const JOB = COLLECTIONS.slice(11);
const MERGED = ['income', 'budgets', 'savingsGoals', 'bankAccounts', 'expenseCategories', 'settings', 'employment', 'workSchedules', 'payrollAdjustments'];
const CONFIG = 'gks-firebase', USER = 'gks-cloud-user', BEFORE = 'gks-money-2027-before-cloud';
const CHUNK = 20, OVERLAP = 10 * 60000, WEEK = 7 * 86400000;
const col = path => path.slice(0, path.indexOf('/'));

// String fingerprint: enough to notice a change without storing every record twice.
// Every step stays inside 32-bit integers, so all JavaScript engines agree on the result.
function hash(value) {
  const s = stable(value);
  let a = 1779033703, b = 1013904242;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 1597334677); b = Math.imul(b ^ c, 16777619);
    a ^= a >>> 15; b ^= b >>> 13;
  }
  return s.length.toString(36) + '.' + (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
}
const load = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
const store = (key, v) => localStorage.setItem(key, JSON.stringify(v));

let deviceId = localStorage.getItem('gks-device');
if (!deviceId) {
  deviceId = [...crypto.getRandomValues(new Uint8Array(9))].map(n => n.toString(36).padStart(2, '0')).join('');
  localStorage.setItem('gks-device', deviceId);
}
const ua = navigator.userAgent;
const deviceName = native ? (Math.min(screen.width, screen.height) >= 600 ? 'Android tablet' : 'Android phone')
  : (/Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser')
    + ' on ' + (/Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : 'this computer');

let config = null, auth, db, user = null, state = null, key = '';
let phase = 'starting'; // starting | setup | signedOut | connecting | link | ready
let error = '', busy = false, again = false, offset = 0, linkInfo = null, stops = [], live = new Set(), online = navigator.onLine;
const inbox = new Map(); // cloud changes not yet applied to this device

const userDoc = (...p) => doc(db, 'users', user.uid, ...p);
const refOf = path => { const i = path.indexOf('/'); return userDoc(path.slice(0, i), path.slice(i + 1)); };
const persist = () => store(key, state);
const changed = () => App.cloudChanged();
const baseOf = d => {
  const c = contentOf(d);
  return { r: d.rev, t: d.updatedAt, h: hash(c), d: !!d.deleted };
};

/* ---------- what is waiting ---------- */
function waiting() {
  if (!state) return [];
  const docs = App.docs(), out = [];
  for (const [path, content] of Object.entries(docs)) {
    const h = hash(content), b = state.base[path];
    if (!b || b.d || b.h !== h) out.push({ path, content, h, deleted: false });
  }
  // Only an explicit deletion counts. A record that is merely missing here is never removed from the cloud.
  for (const path of Object.keys(state.gone)) {
    if (path in docs) delete state.gone[path];
    else if (state.base[path] && !state.base[path].d) out.push({ path, content: null, h: 'deleted', deleted: true });
  }
  return out;
}
// Remembers when each waiting change was made, so an old offline edit can lose to a newer one.
function stamp() {
  const list = waiting(), edits = {};
  for (const w of list) {
    const e = state.edits[w.path];
    edits[w.path] = e && e.h === w.h ? e : { h: w.h, t: Date.now() };
  }
  state.edits = edits;
  persist();
  return list;
}
// Income that was received is one record per payment (income/r-...), beside the monthly plans in the same collection.
const isRecord = path => !MERGED.includes(col(path)) || path.startsWith('income/r-');
const createdAt = path => !isRecord(path) ? 0 : Number((/^\d{13}(?=-)/.exec(path.slice(path.indexOf('/') + 1).replace(/^r-/, '')) || [0])[0]);

/* ---------- sending ---------- */
// Job records go last and apart: if the published security rules are older than the app, everything else still syncs.
function chunks(list) {
  const job = w => JOB.includes(col(w.path)), out = [];
  for (const part of [list.filter(w => !job(w)), list.filter(job)]) for (let i = 0; i < part.length; i += CHUNK) out.push(part.slice(i, i + CHUNK));
  return out;
}
async function push(list) {
  const sent = await runTransaction(db, async tx => {
    const snaps = await Promise.all(list.map(w => tx.get(refOf(w.path))));
    return list.map((w, i) => {
      const remote = snaps[i].exists() ? snaps[i].data() : null, b = state.base[w.path], e = state.edits[w.path];
      const t = e && e.t ? Math.round(e.t + offset) : createdAt(w.path);
      const base = b ? { ...(state.full[w.path] || {}), rev: b.r } : null;
      if (!remote && w.deleted) return { w, doc: null };
      const r = resolve(col(w.path), base, { content: w.content, deleted: w.deleted, t: Math.max(1, t) }, remote);
      if (r.merged && col(w.path) === 'budgets') r.content = App.fitBudget(w.path, r.content);
      const rev = remote ? remote.rev : 0;
      if (r.write) tx.set(refOf(w.path), { ...r.content, rev: rev + 1, updatedAt: r.t, deleted: r.deleted, device: deviceId, syncedAt: serverTimestamp() });
      if (r.lost) {
        tx.set(userDoc('replacedVersions', `${w.path.replace('/', '~')}~${rev}~${Date.now()}`),
          { path: w.path, content: r.lost, replacedAt: serverTimestamp(), device: deviceName });
      }
      return { w, doc: { ...r.content, rev: r.write ? rev + 1 : rev, updatedAt: r.t, deleted: r.deleted } };
    });
  });
  const now = App.docs(), apply = {};
  for (const { w, doc: d } of sent) {
    if (!d) { delete state.base[w.path]; delete state.gone[w.path]; continue; }
    const here = w.path in now ? hash(now[w.path]) : 'deleted', c = contentOf(d);
    // Edited again while it was being sent: keep the old base so the next round merges correctly.
    if (here !== w.h && !(here === 'deleted' && state.gone[w.path])) { if (hash(c) === w.h) setBase(w.path, d); continue; }
    if (here === w.h) {
      if (d.deleted ? here !== 'deleted' : hash(c) !== here) apply[w.path] = d.deleted ? null : c;
      delete state.edits[w.path]; delete state.gone[w.path];
    }
    setBase(w.path, d);
  }
  if (Object.keys(apply).length) App.apply(apply);
  persist();
}
function setBase(path, d) {
  state.base[path] = baseOf(d);
  // Field-by-field merging needs the full earlier version; money records only need its number.
  if (MERGED.includes(col(path))) state.full[path] = contentOf(d);
}

/* ---------- receiving ---------- */
function receive() {
  if (phase !== 'ready' || busy || !inbox.size) return;
  if (App.typing()) { setTimeout(receive, 700); return; }
  const dirty = new Set(waiting().map(w => w.path)), docs = App.docs(), apply = {}, bases = [];
  for (const [path, d] of inbox) {
    const b = state.base[path];
    if (b && b.r >= d.rev) { inbox.delete(path); continue; }
    if (state.gone[path] && !b) { bases.push([path, d]); inbox.delete(path); continue; }
    if (dirty.has(path)) continue; // sending it will merge both versions
    const c = contentOf(d);
    if (d.deleted) { if (path in docs) apply[path] = null; } else if (!(path in docs) || hash(docs[path]) !== hash(c)) apply[path] = c;
    bases.push([path, d]);
    inbox.delete(path);
  }
  // The records are saved before the bookkeeping: if the app is closed in between, nothing looks like a local edit.
  if (Object.keys(apply).length) App.apply(apply);
  bases.forEach(([path, d]) => setBase(path, d));
  if (!inbox.size) Object.assign(state.cursor, seen);
  persist();
  if (waiting().length) sync();
  settle();
}
let seen = {};
function listen() {
  stops.forEach(f => f()); stops = []; live = new Set(); seen = {};
  for (const name of COLLECTIONS) {
    const from = state.cursor[name], all = collection(db, 'users', user.uid, name);
    const q = from ? query(all, where('syncedAt', '>', Timestamp.fromMillis(from - OVERLAP))) : all;
    stops.push(onSnapshot(q, { includeMetadataChanges: true }, snap => {
      snap.docChanges().forEach(ch => {
        if (ch.type === 'removed') return;
        const d = ch.doc.data({ serverTimestamps: 'estimate' });
        inbox.set(name + '/' + ch.doc.id, d);
        seen[name] = Math.max(seen[name] || 0, d.syncedAt.toMillis());
      });
      if (snap.metadata.fromCache) live.delete(name); else live.add(name);
      receive(); settle();
    }, fail));
  }
}

/* ---------- the loop ---------- */
async function sync() {
  if (phase !== 'ready') return;
  if (busy) { again = true; return; }
  if (!navigator.onLine) { online = false; changed(); return; }
  busy = true; changed();
  try {
    let pushed = false;
    for (let round = 0; round < 20; round++) {
      again = false;
      const list = stamp();
      if (!list.length) break;
      for (const part of chunks(list)) await push(part);
      pushed = true;
    }
    online = true; error = '';
    if (pushed) await saveReport();
    if (Date.now() - (state.snapshotAt || 0) > WEEK) await backup('automatic');
  } catch (e) { fail(e); }
  busy = false;
  receive(); settle();
  if (again && !error) sync();
}
function settle() {
  if (phase === 'ready' && !busy && !error && online && live.size === COLLECTIONS.length && !inbox.size && !waiting().length) {
    state.lastSync = Date.now(); state.lastBackup = Date.now(); persist();
  }
  changed();
}
function fail(e) {
  const code = (e && e.code) || '';
  console.warn('sync', code || e);
  if (/unavailable|deadline|network/.test(code)) online = false;
  else if (/permission-denied/.test(code)) error = 'The cloud refused access. Check that the security rules are published and that this is the Google account that first connected.';
  else if (/resource-exhausted/.test(code)) error = 'The free daily limit was reached. Your changes are safe on this device and will be sent later.';
  else error = 'Sync stopped: ' + (code || (e && e.message) || e);
  changed();
}
let soon;
const poke = () => { clearTimeout(soon); soon = setTimeout(sync, 400); };
setInterval(() => { if (phase === 'ready' && navigator.onLine && (!online || error || waiting().length)) { error = ''; if (!stops.length || live.size < COLLECTIONS.length) listen(); sync(); } }, TEST ? 3000 : 30000);
addEventListener('online', () => { online = true; if (phase === 'ready') { listen(); poke(); } else if (user && phase === 'connecting') connect(); changed(); });
addEventListener('offline', () => { online = false; changed(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); });

/* ---------- connecting an account ---------- */
async function connect() {
  phase = 'connecting'; error = ''; key = 'gks-cloud-' + user.uid;
  state = load(key); changed();
  if (state && state.linked) { recoverMissing(); return start(); }
  state = null;
  try {
    // The first Google account to connect becomes the owner. The security rules refuse everyone else.
    const owner = doc(db, 'app', 'owner');
    if (!(await getDocFromServer(owner)).exists()) await setDoc(owner, { uid: user.uid, since: serverTimestamp() });
    const cloud = await readAll();
    const local = App.docs(), empty = !Object.keys(cloud).length;
    const own = ownDocs();
    linkInfo = { cloud, empty, records: App.count(local), cloudRecords: Object.keys(cloud).filter(p => isRecord(p) && !cloud[p].deleted).length, copies: Object.keys(findCopies(own, cloud)).length, own };
    if (!Object.keys(own).length) return link(true);
    phase = 'link'; changed();
  } catch (e) {
    if (/unavailable|network|offline/.test((e && e.code) || '')) { online = false; changed(); setTimeout(() => { if (user && phase === 'connecting') connect(); }, 5000); } else fail(e);
  }
}
// Everything on this device except untouched starting values.
function ownDocs() {
  const standard = App.standardDocs();
  return Object.fromEntries(Object.entries(App.docs()).filter(([p, c]) => !(p in standard) || hash(c) !== hash(standard[p])));
}
async function readAll() {
  const out = {};
  await Promise.all(COLLECTIONS.map(async name => {
    (await getDocsFromServer(collection(db, 'users', user.uid, name))).forEach(d => { out[name + '/' + d.id] = d.data(); });
  }));
  return out;
}
// One-time move of this device's records into the cloud, or a merge when the cloud already holds some.
async function link(joinCopies) {
  const { cloud, empty } = linkInfo, own = ownDocs(); // looked at again: something may have been added since the question was shown
  phase = 'connecting'; error = ''; changed();
  try {
    if (Object.keys(own).length && !localStorage.getItem(BEFORE)) localStorage.setItem(BEFORE, App.exportData());
    state = { linked: false, base: {}, full: {}, gone: {}, edits: {}, cursor: {}, lastSync: 0, lastBackup: 0 };
    if (!empty) {
      const drop = {}; // untouched starting values never compete with real cloud data
      for (const p of Object.keys(App.docs())) if (!(p in own)) drop[p] = null;
      App.apply(drop);
      App.joinGoals(Object.entries(cloud).filter(([p, d]) => p.startsWith('savingsGoals/') && !d.deleted).map(([p, d]) => [p.slice(13), d.name]));
      if (joinCopies) App.renameRecords(findCopies(App.docs(), cloud));
      const mine = App.docs(), apply = {};
      for (const [p, d] of Object.entries(cloud)) {
        if (p in mine && p in own) continue; // decided by the merge rules when it is sent
        if (!d.deleted) apply[p] = contentOf(d); else if (p in mine) apply[p] = null;
        setBase(p, d);
      }
      App.apply(apply);
    }
    await clock();
    // Records can still be entered while this runs, so it repeats until nothing is waiting.
    let done = 0;
    for (let round = 0, list; round < 10 && (list = waiting()).length; round++) {
      const total = done + list.length;
      for (const part of chunks(list)) { linkInfo.progress = Math.round(done / total * 100); changed(); await push(part); done += part.length; }
    }
    // Read everything back and compare before calling the move complete. Anything newer is sent by normal sync next.
    const check = await readAll(), here = App.docs(), later = new Set(waiting().map(w => w.path));
    const bad = Object.keys(here).filter(p => { const b = state.base[p]; return !later.has(p) && (!check[p] || check[p].deleted || (check[p].rev === b?.r && hash(contentOf(check[p])) !== hash(here[p]))); });
    if (bad.length) throw new Error(bad.length + ' records could not be verified. Nothing was deleted; try again.');
    await setDoc(userDoc('migrations', deviceId), { device: deviceName, records: App.count(here), documents: Object.keys(here).length, verified: true, completedAt: serverTimestamp() });
    await setDoc(userDoc(), { email: user.email || '', name: user.displayName || '', currency: 'KRW', year: 2027, updatedAt: serverTimestamp() });
    state.linked = true; persist(); App.clearReset(); localStorage.setItem(USER, user.uid);
    const moved = Object.keys(own).length;
    linkInfo = null;
    start();
    App.toast(moved ? 'Verified: all your records are in the cloud.' : 'Connected. Your cloud records are here.');
  } catch (e) { const offline = /unavailable|network|offline/.test((e && e.code) || ''); phase = 'link'; if (offline) { online = false; error = 'The connection dropped. Your records are safe on this device. Try again.'; changed(); } else fail(e); }
}
// Storage was cleared or damaged: fetch the records again instead of treating them as deleted.
function recoverMissing() {
  const docs = App.docs(), lost = Object.keys(state.base).filter(p => !state.base[p].d && !(p in docs) && !state.gone[p]);
  if (App.wasReset()) { state.base = {}; state.full = {}; state.cursor = {}; state.edits = {}; } else if (lost.length) { lost.forEach(p => { delete state.base[p]; }); state.cursor = {}; }
}
// Difference between this device's clock and Google's, so a wrong clock cannot make an old edit look new.
async function clock() {
  const ref = userDoc('devices', deviceId), before = Date.now();
  await setDoc(ref, { name: deviceName, lastSeen: serverTimestamp() });
  const after = Date.now(), seenAt = (await getDocFromServer(ref)).data().lastSeen.toMillis();
  offset = seenAt < before - 2000 || seenAt > after + 2000 ? seenAt - (before + after) / 2 : 0;
}
async function start() {
  phase = 'ready'; changed();
  if (App.wasReset()) { // take the cloud copy first, then resume normal sync
    try {
      const cloud = await readAll(), apply = {}, standard = App.standardDocs();
      for (const [p, c] of Object.entries(App.docs())) if (standard[p] && hash(standard[p]) === hash(c)) apply[p] = null;
      for (const [p, d] of Object.entries(cloud)) if (!d.deleted) apply[p] = contentOf(d);
      App.apply(apply);
      for (const [p, d] of Object.entries(cloud)) setBase(p, d);
      App.clearReset(); persist();
    } catch (e) { phase = 'connecting'; fail(e); setTimeout(connect, 5000); return; }
  }
  listen();
  clock().catch(() => {}).then(sync);
}

/* ---------- backups, recovery, reports ---------- */
async function backup(kind) {
  const text = App.exportData(), parts = text.match(/[^]{1,250000}/g), id = String(Date.now()) + '-' + deviceId;
  for (let i = 0; i < parts.length; i++) await setDoc(userDoc('backups', id, 'parts', String(i)), { text: parts[i] });
  await setDoc(userDoc('backups', id), { parts: parts.length, records: App.count(App.docs()), kind, device: deviceName, createdAt: serverTimestamp() });
  state.snapshotAt = Date.now(); persist(); changed();
}
async function saveReport() {
  const r = App.report();
  if (state.report === hash(r)) return;
  await setDoc(userDoc('annualReports', '2027'), { ...r, updatedAt: serverTimestamp() });
  state.report = hash(r); persist();
}
const need = () => { if (phase !== 'ready') throw new Error('Connect your Google account first.'); if (!navigator.onLine) throw new Error('This needs an internet connection.'); };

/* ---------- account ---------- */
function configure(c) {
  config = c;
  const app = initializeApp({ apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, appId: c.appId });
  auth = initializeAuth(app, native ? { persistence: browserLocalPersistence }
    : { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  if (TEST) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); }
  onAuthStateChanged(auth, u => {
    if (u && user && u.uid === user.uid) return;
    stops.forEach(f => f()); stops = []; inbox.clear();
    user = u;
    if (u) connect(); else { phase = 'signedOut'; resume(); changed(); }
  });
}
// Signed out: keep noting edit times for the account that was connected here.
function resume() {
  const uid = localStorage.getItem(USER);
  key = 'gks-cloud-' + uid; state = uid ? load(key) : null;
}
const valid = c => c && typeof c.apiKey === 'string' && typeof c.projectId === 'string' && /^[a-z0-9-]+$/.test(c.projectId);

window.GKSCloud = {
  TEST,
  // Where the owner's AI server is, and the short-lived proof of who is asking. The sign-in itself is not touched.
  async ai() { if (!user || !config || phase === 'signedOut') return null; return { url: TEST ? 'http://127.0.0.1:5001/demo-gks/asia-northeast1/gks' : `https://asia-northeast1-${config.projectId}.cloudfunctions.net/gks`, token: await user.getIdToken() }; },
  status() {
    const n = state && phase === 'ready' ? waiting().length : 0;
    const connected = phase === 'ready', s = { phase, email: user && user.email, project: config && config.projectId, native: !!native, waiting: n, error, link: linkInfo && { ...linkInfo, cloud: null, own: null },
      lastSync: state && state.lastSync, lastBackup: state && state.lastBackup, snapshotAt: state && state.snapshotAt, device: deviceName, hasSetupCode: !!(config && config.clientId),
      total: state ? Object.keys(state.base).filter(p => !state.base[p].d && isRecord(p)).length : 0 };
    s.key = error ? 'error' : phase === 'link' ? 'required' : !connected ? (phase === 'connecting' || phase === 'starting' ? (online ? 'syncing' : 'offline') : 'required')
      : !online || !navigator.onLine ? 'offline' : busy || n || live.size < COLLECTIONS.length ? 'syncing' : 'synced';
    s.label = { error: 'Synchronization error', required: 'Backup required', offline: 'Offline', syncing: 'Synchronizing', synced: 'Synced' }[s.key];
    return s;
  },
  changed() { if (state && state.linked) { stamp(); if (phase === 'ready') poke(); } },
  removed(paths) { if (state && state.linked) { paths.forEach(p => { state.gone[p] = 1; }); persist(); } },
  async signIn() {
    if (TEST) return void signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(window.TEST_USER || { sub: 'owner', email: 'owner@example.com', email_verified: true }))).catch(fail);
    if (native) { if (!config.clientId) throw new Error('This device needs the setup code from the web app.'); return native.googleSignIn(config.clientId); }
    const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const token = GoogleAuthProvider.credentialFromResult(await signInWithPopup(auth, provider));
      // The token names the project's web client id, which the Android app needs. It is an identifier, not a secret.
      const aud = token && token.idToken && JSON.parse(atob(token.idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aud;
      if (aud) { config.clientId = aud; localStorage.setItem('gks-client-id', aud); changed(); }
    } catch (e) {
      if (/popup-closed|cancelled-popup/.test(e.code)) return;
      throw new Error(/unauthorized-domain/.test(e.code) ? 'Add this web address under Authentication > Settings > Authorized domains.' : /popup-blocked/.test(e.code) ? 'Allow pop-ups for this page, then try again.' : 'Sign-in failed: ' + e.code);
    }
  },
  googleToken(token) { signInWithCredential(auth, GoogleAuthProvider.credential(token)).catch(e => App.alert('Sign-in failed: ' + (e.code || e.message))); },
  googleFailed(message) { App.alert(message); },
  async signOut(erase) {
    if (erase) {
      need(); await sync();
      if (waiting().length || error) throw new Error('Some changes are not in the cloud yet, so nothing was removed from this device.');
    }
    const uid = user.uid;
    stops.forEach(f => f()); stops = []; phase = 'signedOut';
    if (erase) { state = null; localStorage.removeItem('gks-cloud-' + uid); localStorage.removeItem(USER); App.erase(); }
    if (native && native.googleSignOut) native.googleSignOut();
    await signOut(auth);
  },
  link,
  // Sync now also re-reads every record, as a full check rather than only the latest changes.
  async syncNow() { need(); error = ''; state.cursor = {}; listen(); await sync(); },
  async backupNow() { need(); await sync(); if (error) throw new Error(error); await backup('manual'); },
  safetyBackup: () => (phase === 'ready' && navigator.onLine ? backup('before restore') : Promise.resolve()),
  async backups() { need(); return (await getDocsFromServer(query(collection(db, 'users', user.uid, 'backups'), orderBy('createdAt', 'desc'), limit(10)))).docs.map(d => ({ id: d.id, ...d.data(), at: d.data().createdAt.toMillis() })); },
  async readBackup(id) {
    need(); const n = (await getDoc(userDoc('backups', id))).data().parts, text = [];
    for (let i = 0; i < n; i++) text.push((await getDocFromServer(userDoc('backups', id, 'parts', String(i)))).data().text);
    return text.join('');
  },
  async deleted() {
    need(); const out = [];
    await Promise.all(COLLECTIONS.map(async name => (await getDocsFromServer(query(collection(db, 'users', user.uid, name), where('deleted', '==', true)))).forEach(d => out.push({ path: name + '/' + d.id, content: contentOf(d.data()), at: d.data().updatedAt }))));
    return out.sort((a, b) => b.at - a.at).slice(0, 30);
  },
  async replaced() { need(); return (await getDocsFromServer(query(collection(db, 'users', user.uid, 'replacedVersions'), orderBy('replacedAt', 'desc'), limit(20)))).docs.map(d => ({ ...d.data(), at: d.data().replacedAt.toMillis() })); },
  setupCode() { return config && config.clientId ? 'GKS1.' + btoa(JSON.stringify({ apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, appId: config.appId, clientId: config.clientId })) : ''; },
  readSetup(text) { try { const c = JSON.parse(atob(text.trim().replace(/^GKS1\./, ''))); return valid(c) ? c : null; } catch (e) { return null; } },
  useSetup(c) { store(CONFIG, c); location.reload(); },
  resetSetup() { localStorage.removeItem(CONFIG); location.reload(); },
};

(async () => {
  let c = load(CONFIG);
  if (TEST) c = { apiKey: 'test', projectId: 'demo-gks', authDomain: 'localhost', clientId: 'test' };
  // Firebase Hosting serves the project's own settings, so the web app needs no configuration.
  if (!c && location.protocol === 'https:') {
    try {
      const r = await fetch('/__/firebase/init.json');
      if (r.ok) { c = await r.json(); store('gks-hosting-config', c); }
    } catch (e) { c = load('gks-hosting-config'); }
  }
  if (valid(c)) configure({ clientId: localStorage.getItem('gks-client-id') || '', ...c });
  else phase = 'setup';
  changed();
})();
