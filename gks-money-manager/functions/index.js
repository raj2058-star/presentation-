import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { gateway } from './gateway.js';
initializeApp();
// The keys live in Google Secret Manager. Only this function can read them, and it never sends them anywhere but to their own company.
const secrets = ['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'].map(n => defineSecret(n)), db = () => getFirestore(), doc = (uid, id) => db().doc(`users/${uid}/aiUsage/${id}`), test = process.env.FUNCTIONS_EMULATOR === 'true';
let owner = '';
const handle = gateway({
  keys: n => secrets.find(s => s.name === n).value(), bases: test ? JSON.parse(process.env.TEST_PROVIDER_URLS || '{}') : {},
  verify: async t => { const d = await getAuth().verifyIdToken(t); return { uid: d.uid, provider: d.firebase && d.firebase.sign_in_provider }; },
  owner: async () => owner || (owner = ((await db().doc('app/owner').get()).data() || {}).uid || ''),
  read: async (uid, id) => (await doc(uid, id).get()).data() || null,
  change: (uid, id, fn) => db().runTransaction(async t => { const r = doc(uid, id), x = fn((await t.get(r)).data() || null); if (x) t.set(r, JSON.parse(JSON.stringify(x))); })
});
// Any page may call it, because a call without the owner's own sign-in token is refused and no cookies are used. The Android app has no web address of its own.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
export const gks = onRequest({ region: 'asia-northeast1', secrets, memory: '512MiB', timeoutSeconds: 300, maxInstances: 3, concurrency: 20, invoker: 'public' }, async (req, res) => {
  res.set(CORS); let open = false;
  await handle({ method: req.method, token: (req.get('authorization') || '').replace(/^Bearer /, ''), body: req.body }, {
    json: (code, x) => { res.status(code); x ? res.json(x) : res.end(); }, isOpen: () => open,
    open(gone) { open = true; res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); res.on('close', () => { if (!res.writableEnded) gone(); }); },
    send(event, x) { if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(x)}\n\n`); }, close: () => res.end()
  });
});
