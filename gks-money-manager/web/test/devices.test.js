// The real app on three separate "devices" (isolated browsers) sharing one Firestore emulator.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../build/test/', import.meta.url);
const server = http.createServer((q, r) => {
  const f = new URL('.' + (q.url === '/' ? '/index.html' : q.url.split('?')[0]), root);
  if (!existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': f.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(readFileSync(f));
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-gks/databases/(default)/documents', { method: 'DELETE' });
const browser = await chromium.launch();
let n = 0;
const ok = name => { n++; console.log('ok', name); };
const errors = [];
async function device(name, raw, size = { width: 390, height: 800 }) {
  const c = await browser.newContext({ viewport: size, timezoneId: 'Asia/Seoul' });
  if (raw) await c.addInitScript(v => { if (!localStorage['seeded']) { localStorage['seeded'] = 1; localStorage['gks-money-2027'] = v; } }, raw);
  const p = await c.newPage(); p.setDefaultTimeout(15000); p.dialogs = []; p.name = name;
  p.on('pageerror', e => errors.push(name + ': ' + e.message)); p.on('dialog', d => { p.dialogs.push(d.message()); d.accept(); });
  await p.goto(url);
  p.tab = x => p.click(`#nav [data-page="${x}"]`);
  p.db = () => p.evaluate(() => JSON.parse(localStorage['gks-money-2027'] || '{"tx":[]}'));
  p.st = () => p.evaluate(() => GKSCloud.status());
  p.until = async (f, arg, what) => { try { await p.waitForFunction(f, arg, { polling: 100 }); } catch (e) { throw Error(`${name}: timed out waiting for ${what}; ${JSON.stringify(await p.st())} ${p.dialogs}`); } };
  p.synced = () => p.until(() => GKSCloud.status().key === 'synced', null, 'synced');
  p.data = (f, arg, what) => p.until(`(()=>{const d=JSON.parse(localStorage['gks-money-2027']||'{"tx":[]}');return (${f})(d,${JSON.stringify(arg)})})()`, null, what || String(f));
  p.signIn = async user => { if (user) await p.evaluate(u => { window.TEST_USER = u; }, user); await p.tab('Settings'); await p.click('[data-act=signIn]'); };
  p.expense = async (amount, note, date = '2027-03-10') => { await p.tab('Transactions'); await p.selectOption('#txType', 'Expense'); await p.selectOption('#txCat', 'Food & groceries'); await p.fill('#txDate', date); await p.fill('#txAmount', String(amount)); await p.fill('#txNote', note); await p.click('[data-act=addTx]'); };
  p.budget = async (group, won, month = '2') => { await p.tab('Transactions'); await p.selectOption('#dashMonth', month); await p.fill(`.smartWon[data-id=${group}]`, String(won)); await p.click('[data-act=saveSmart]'); };
  return p;
}
const cloud = async (path, extra = '') => (await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-gks/databases/(default)/documents/${path}?pageSize=300${extra}`, { headers: { Authorization: 'Bearer owner' } })).json());
const by = (d, note) => d.tx.filter(t => t.note === note);
const all = (...p) => Promise.all(p.map(x => x.synced()));

// Existing records on the phone, in the shape version 3.0 saved them.
const old = { version: 3, plans: [], notice: '', opening: 50000, items: { 'Food & groceries|Groceries|Rice': { on: true } }, limits: { 'iM Bank': { once: '1000000', daily: '', date: '' } }, transfers: [],
  goals: [{ id: 'g1', name: 'Emergency fund', target: 1000000, start: 70000, emergency: true }, { id: '1798000000000-9', name: 'Laptop', target: 900000, start: 0, emergency: false }],
  tx: Array.from({ length: 45 }, (_, i) => ({ id: `17980000${String(10000 + i)}-${i + 1}`, amount: 1000 + i, date: `2027-0${1 + i % 3}-15`, category: 'Food & groceries', item: 'Rice', method: 'Cash', bank: 'Cash', essential: true, trips: 0, note: 'old ' + i, desc: '' })),
  savings: [{ id: '1798000000100-1', amount: 30000, date: '2027-01-20', type: 'in', goal: '1798000000000-9', bank: 'KakaoBank', note: '' }],
  remit: [{ id: '1798000000200-1', date: '2027-01-25', krw: 200000, fee: 5000, rate: 0.098, npr: 19600, person: 'आमा', service: 'Hanpass', note: 'दशैं' }],
  kpass: [{ id: '1798000000300-1', date: '2027-02-05', amount: 600, eligible: 3000, note: '' }] };
try {
  const phone = await device('phone', JSON.stringify(old)), before = await phone.db();
  await phone.until(() => GKSCloud.status().label === 'Backup required', null, 'Backup required');
  await phone.signIn(); await phone.waitForSelector('[data-act=link]');
  assert.match(await phone.innerText('#view'), /Move your records to the cloud[^]*Records on this device\s*48/);
  await phone.click('[data-act=link]'); await phone.synced();
  const after = await phone.db();
  for (const k of ['tx', 'savings', 'remit', 'kpass']) assert.deepEqual(after[k], (await phone.evaluate(k => GKSApp && JSON.parse(localStorage['gks-money-2027-before-cloud'])[k], k)));
  assert.deepEqual(after.remit[0].note, 'दशैं'); assert.equal(after.tx.length, before.tx.length); assert.equal(after.opening, 50000);
  const uid = (await cloud('app/owner')).fields.uid.stringValue, U = `users/${uid}`;
  assert.equal((await cloud(`${U}/transactions`)).documents.length, 45);
  assert.equal((await cloud(`${U}/migrations`)).documents[0].fields.verified.booleanValue, true);
  ok('migration: 48 records moved, verified, kept on the phone, safety copy made');

  const tablet = await device('tablet', null, { width: 820, height: 1180 }), computer = await device('computer', null, { width: 1360, height: 850 });
  await tablet.signIn(); await computer.signIn(); await all(tablet, computer);
  assert.deepEqual((await tablet.db()).tx.map(t => t.note).sort(), after.tx.map(t => t.note).sort());
  assert.deepEqual((await computer.db()).goals.map(g => g.name), ['Emergency fund', 'Laptop']);
  assert.equal((await phone.db()).goals.length, 2);
  ok('new devices download everything; their untouched starting values do not leak into the cloud');

  await phone.expense(8500, 'lunch');
  for (const d of [tablet, computer]) await d.data((d, a) => d.tx.some(t => t.note === a && t.amount === 8500), 'lunch');
  ok('TEST 1: expense on the phone appears on the tablet (and computer)');

  await tablet.budget('housing', 512000);
  for (const d of [phone, computer]) await d.data(d => d.plans[2].amt['Housing & utilities'] === 512000, 0);
  await phone.tab('Transactions'); assert.equal(await phone.inputValue('.smartWon[data-id=housing]'), '512000');
  ok('TEST 2: budget edited on the tablet updates the phone, on screen too');

  await computer.tab('Transactions'); await computer.selectOption('#txType', 'Family remittance'); await computer.fill('#txDate', '2027-03-12'); await computer.fill('#txAmount', '300000'); await computer.fill('#rRate', '0.098'); await computer.fill('#rFee', '4000'); await computer.fill('#rPerson', 'Mother'); await computer.fill('#rService', 'SentBe'); await computer.click('[data-act=addTx]');
  for (const d of [phone, tablet]) await d.data(d => d.remit.some(r => r.krw === 300000 && r.fee === 4000 && r.npr === 29400), 0);
  ok('TEST 3: remittance on the computer appears on both other devices');

  await all(phone, tablet, computer); await phone.context().setOffline(true);
  await phone.expense(1550, 'offline bus'); await phone.until(() => GKSCloud.status().key === 'offline' && GKSCloud.status().waiting === 1, null, 'offline with 1 waiting');
  assert.match(await phone.innerText('#sync'), /Offline · 1 waiting/);
  await tablet.waitForTimeout(800); assert.equal(by(await tablet.db(), 'offline bus').length, 0);
  await phone.context().setOffline(false);
  for (const d of [tablet, computer]) await d.data(d => d.tx.some(t => t.note === 'offline bus'), 0);
  await phone.synced(); await phone.evaluate(() => GKSCloud.syncNow()); await all(phone, tablet);
  for (const d of [phone, tablet, computer]) assert.equal(by(await d.db(), 'offline bus').length, 1);
  assert.equal((await cloud(`${U}/transactions`)).documents.filter(d => d.fields.note.stringValue === 'offline bus').length, 1);
  ok('TEST 4: offline expense is sent once after reconnecting, no duplicate');

  const total = (await phone.db()).tx.length; await phone.tab('Settings'); await phone.click('[data-act=signOut]'); await phone.until(() => GKSCloud.status().phase === 'signedOut', null, 'signed out');
  await computer.expense(700, 'while phone was out'); await phone.expense(800, 'while signed out');
  await phone.signIn(); await phone.data((d, a) => d.tx.length === a + 2, total); await phone.synced();
  await computer.data(d => d.tx.some(t => t.note === 'while signed out'), 0);
  ok('TEST 5: after logging out and in, every record is there; edits made meanwhile are kept');

  // Edit and delete
  const id = by(await phone.db(), 'lunch')[0].id;
  await computer.tab('Transactions'); await computer.selectOption('#dashMonth', '2'); await computer.click(`[data-act=edit][data-id="${id}"]`);
  assert.equal(await computer.inputValue('#txAmount'), '8500'); await computer.fill('#txAmount', '9000'); await computer.click('[data-act=addTx]');
  for (const d of [phone, tablet]) await d.data((d, id) => d.tx.filter(t => t.id === id && t.amount === 9000).length === 1, id);
  ok('editing on the computer updates the others under the same id');

  // Simultaneous offline edits: older vs newer
  await all(phone, tablet, computer);
  await phone.context().setOffline(true); await tablet.context().setOffline(true);
  const change = async (d, amount) => { await d.tab('Transactions'); await d.selectOption('#dashMonth', '2'); await d.click(`[data-act=edit][data-id="${id}"]`); await d.fill('#txAmount', String(amount)); await d.click('[data-act=addTx]'); };
  await change(phone, 1111); await phone.budget('food', 250000); await tablet.waitForTimeout(50);
  await change(tablet, 2222); await tablet.budget('transport', 60000);
  await tablet.context().setOffline(false); await computer.data((d, id) => d.tx.find(t => t.id === id).amount === 2222, id);
  await phone.context().setOffline(false);
  for (const d of [phone, tablet, computer]) await d.data((d, id) => d.tx.find(t => t.id === id).amount === 2222 && d.plans[2].amt['Food & groceries'] === 250000 && d.plans[2].amt.Transportation === 60000, id, 'merged conflict');
  await all(phone, tablet, computer);
  await computer.tab('Settings'); await computer.click('[data-act=recover][data-v=replaced]'); await computer.waitForSelector('text=₩1,111');
  ok('older offline edit does not overwrite the newer one, is kept under Replaced versions; different budget edits are both kept');

  // Typing is not lost when a change arrives
  await tablet.tab('Transactions'); await tablet.selectOption('#dashMonth', '2'); await tablet.selectOption('#txCat', 'Transportation'); await tablet.selectOption('#txItem', 'Taxi'); await tablet.fill('#txNote', 'half typed'); await tablet.fill('#txAmount', '4321'); await tablet.fill('.smartWon[data-id=personal]', '77000');
  await computer.budget('studio', 99000); await tablet.data(d => d.plans[2].amt['Architecture & education'] === 99000, 0);
  assert.deepEqual(await tablet.evaluate(() => ['txCat', 'txItem', 'txNote', 'txAmount'].map(i => document.getElementById(i).value).concat([...document.querySelectorAll('.smartWon')].filter(e => ['studio', 'personal'].includes(e.dataset.id)).map(e => e.value))), ['Transportation', 'Taxi', 'half typed', '4321', '99000', '77000']);
  assert.equal(await tablet.evaluate(() => document.activeElement.dataset.id), 'personal');
  await tablet.click('[data-act=saveSmart]'); await computer.data(d => d.plans[2].amt['Miscellaneous'] > 0 && d.plans[2].amt['Architecture & education'] === 99000, 0); await all(tablet, computer);
  assert.equal((await computer.db()).plans[2].amt['Architecture & education'], 99000);
  ok('a change arriving while typing keeps the typed values and is not overwritten on save');

  // Delete and recover
  await phone.tab('Transactions'); await phone.selectOption('#dashMonth', '2'); await phone.click(`[data-act=delete][data-id="${id}"]`);
  for (const d of [tablet, computer]) await d.data((d, id) => !d.tx.some(t => t.id === id), id);
  assert.equal((await cloud(`${U}/transactions/${id}`)).fields.deleted.booleanValue, true);
  await computer.tab('Settings'); await computer.click('[data-act=recover][data-v=deleted]'); await computer.click('[data-act=putBack]');
  for (const d of [phone, tablet]) await d.data((d, id) => d.tx.some(t => t.id === id && t.amount === 2222), id);
  ok('deleting removes it everywhere but keeps it recoverable; recovery works');

  // Reload mid-way, wiped storage
  await computer.reload(); await computer.synced(); const count = (await computer.db()).tx.length;
  await tablet.evaluate(() => { localStorage.removeItem('gks-money-2027'); }); await tablet.reload();
  await tablet.data((d, a) => d.tx.length === a, count); await tablet.synced(); await phone.synced();
  assert.equal((await phone.db()).tx.length, count); assert.equal((await phone.db()).plans[2].amt['Housing & utilities'], (await computer.db()).plans[2].amt['Housing & utilities']);
  assert.deepEqual((await tablet.db()).plans, (await computer.db()).plans);
  ok('a device whose storage was wiped gets everything back and deletes nothing');

  // Cloud backup and destructive restore
  await computer.tab('Settings'); await computer.click('[data-act=backupNow]'); await computer.waitForSelector('text=Full copy saved');
  await computer.expense(333, 'after backup'); await phone.data(d => d.tx.some(t => t.note === 'after backup'), 0); await computer.synced();
  await computer.tab('Settings'); await computer.click('[data-act=recover][data-v=backups]'); await computer.click('[data-act=openBackup] >> nth=0'); assert.match(await computer.innerText('#offer'), /not in this backup\s*1/);
  await computer.click('[data-act=restoreAll]'); assert.match(computer.dialogs.at(-1), /Replace everything/);
  await phone.data(d => !d.tx.some(t => t.note === 'after backup'), 0);
  assert.equal((await phone.db()).tx.length, count);
  ok('cloud backup and full restore work, with a confirmation, on every device');

  // A second device that already holds records, one of them a copy under a different id
  const mine = structuredClone(old); mine.tx = [{ ...old.tx[0], id: '1798111111111-1' }, { ...old.tx[0], id: '1798111111112-2', note: 'only here' }]; mine.savings = []; mine.remit = []; mine.kpass = []; mine.goals = [{ id: 'g1', name: 'Emergency fund', target: 1000000, start: 0, emergency: true }, { id: '1798000000000-9', name: 'Camera', target: 5, start: 0, emergency: false }];
  const second = await device('second', JSON.stringify(mine)); await second.signIn(); await second.waitForSelector('[data-act=link]');
  assert.match(await second.innerText('#view'), /1 record on this device looks identical/);
  await second.click('[data-act=link][data-v=join]'); await second.synced();
  await phone.data(d => d.tx.some(t => t.note === 'only here') && d.goals.some(g => g.name === 'Camera') && d.goals.some(g => g.name === 'Laptop'), 0);
  assert.equal(by(await phone.db(), 'old 0').length, 1); assert.equal((await phone.db()).tx.length, count + 1); assert.equal((await phone.db()).goals.find(g => g.name === 'Emergency fund').start, 70000);
  await second.reload(); await second.synced(); assert.equal(await second.locator('[data-act=link]').count(), 0);
  ok('merging a device that already has records: nothing lost, nothing doubled, asked only once');

  // Another Google account
  const thief = await device('other account'); await thief.signIn({ sub: 'thief', email: 'thief@example.com', email_verified: true });
  await thief.until(() => GKSCloud.status().key === 'error', null, 'refusal'); assert.equal((await thief.db()).tx.length, 0);
  ok('another Google account is refused and sees nothing');

  // Shared computer
  await computer.synced(); await computer.tab('Settings'); await computer.click('[data-act=signOutErase]'); await computer.until(() => GKSCloud.status().phase === 'signedOut', null, 'signed out');
  assert.ok(!(await computer.evaluate(() => JSON.stringify(localStorage))).includes('only here')); await phone.waitForTimeout(500); assert.equal((await phone.db()).tx.length, count + 1);
  await computer.signIn(); await computer.data((d, a) => d.tx.length === a, count + 1);
  ok('logging out with removal clears the computer only; signing in brings everything back');

  const states = await Promise.all([phone, tablet, computer, second].map(async d => { await d.synced(); return d.evaluate(() => { const o = GKSApp.docs(); return JSON.stringify(Object.keys(o).sort().map(k => [k, Object.entries(o[k]).sort()])); }); }));
  assert.ok(states.every(s => s === states[0])); assert.deepEqual(errors, []);
  ok('all four devices hold exactly the same data, no page errors');
  console.log('DEVICES OK', n);
  if (process.env.SHOTS) for (const [d, pages] of [[phone, ['Dashboard', 'Settings']], [tablet, ['Dashboard', 'Settings']], [computer, ['Dashboard', 'Settings', 'Transactions']]]) for (const x of pages) { await d.tab(x); if (x === 'Dashboard') await d.selectOption('#dashMonth', '2'); await d.screenshot({ path: `${process.env.SHOTS}/${d.name}-${x}.png` }); }
} catch (e) { console.error(e); process.exitCode = 1; }
await browser.close(); server.close(); process.exit();
