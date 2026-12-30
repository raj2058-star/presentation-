// Security rules, checked by Google's Firestore emulator.
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection, serverTimestamp } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'demo-gks', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
const google = { firebase: { sign_in_provider: 'google.com' } };
const me = env.authenticatedContext('me', google).firestore(), other = env.authenticatedContext('other', google).firestore();
const password = env.authenticatedContext('me', { firebase: { sign_in_provider: 'password' } }).firestore(), nobody = env.unauthenticatedContext().firestore();
const rec = (rev, t = 5, more = {}) => ({ amount: 1, rev, updatedAt: t, deleted: false, syncedAt: serverTimestamp(), ...more });
const T = db => doc(db, 'users/me/transactions/a');
let n = 0;
const no = async (name, p) => { await assertFails(p).catch(() => { throw Error('should be refused: ' + name); }); n++; };
const yes = async (name, p) => { await assertSucceeds(p).catch(e => { throw Error('should work: ' + name + ' ' + e.message); }); n++; };
await no('writing before being the owner', setDoc(T(me), rec(1)));
await no('claiming for someone else', setDoc(doc(other, 'app/owner'), { uid: 'me' }));
await no('claiming without sign-in', setDoc(doc(nobody, 'app/owner'), { uid: 'me' }));
await yes('first account becomes owner', setDoc(doc(me, 'app/owner'), { uid: 'me' }));
await no('second account takes over', setDoc(doc(other, 'app/owner'), { uid: 'other' }));
await no('second account reads owner', getDoc(doc(other, 'app/owner')));
await no('owner changes owner', setDoc(doc(me, 'app/owner'), { uid: 'other' }));
await yes('owner creates', setDoc(T(me), rec(1)));
for (const [name, db] of [['other account', other], ['not signed in', nobody], ['password account', password]]) {
  await no(name + ' reads', getDoc(T(db)));
  await no(name + ' lists', getDocs(collection(db, 'users/me/transactions')));
  await no(name + ' writes', setDoc(T(db), rec(2)));
}
await no('other account makes its own space', setDoc(doc(other, 'users/other/transactions/a'), rec(1)));
await no('stale version overwrites', setDoc(T(me), rec(1)));
await no('older edit overwrites', setDoc(T(me), rec(2, 4)));
await no('skipping a version', setDoc(T(me), rec(3, 6)));
await no('fake server time', setDoc(T(me), rec(2, 6, { syncedAt: new Date(0) })));
await yes('next version', setDoc(T(me), rec(2, 6)));
await no('real deletion', deleteDoc(T(me)));
await yes('marking as deleted', setDoc(T(me), rec(3, 7, { deleted: true })));
for (const k of ['employment', 'wageHistory', 'workSchedules', 'workLogs', 'payrollAdjustments', 'salaryPayments']) {
  await yes('owner writes ' + k, setDoc(doc(me, 'users/me', k, 'a'), rec(1))); await no('other account writes ' + k, setDoc(doc(other, 'users/me', k, 'a'), rec(2)));
  await no('other account reads ' + k, getDoc(doc(other, 'users/me', k, 'a'))); await no('real deletion of ' + k, deleteDoc(doc(me, 'users/me', k, 'a')));
}
await no('unknown collection', setDoc(doc(me, 'users/me/other/a'), rec(1)));
await yes('backup', setDoc(doc(me, 'users/me/backups/b'), { parts: 1 }));
await yes('backup part', setDoc(doc(me, 'users/me/backups/b/parts/0'), { text: 'x' }));
await no('changing a backup', setDoc(doc(me, 'users/me/backups/b'), { parts: 2 }));
await no('changing a backup part', setDoc(doc(me, 'users/me/backups/b/parts/0'), { text: 'y' }));
await no('deleting a backup', deleteDoc(doc(me, 'users/me/backups/b')));
await env.clearFirestore(); await env.cleanup();
console.log('RULES OK', n); process.exit(0);
