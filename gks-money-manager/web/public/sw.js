// Lets the web app open without internet. Always prefers the newest version when online. Financial data is never cached here.
const CACHE = 'gks-app-4', FILES = ['./', 'pay.js', 'stats.js', 'pdf.js', 'brain.js', 'library.js', 'docs.js', 'assistant.js', 'cloud.js', 'app.webmanifest', 'icon.png'];
// The parts that read files and run the model. Stored when the Assistant is first opened, so they never slow down the rest of the app.
const AI = ['ai/files.html', 'ai/files.js', 'ai/llm.html', 'ai/llm.js', 'ai/files/fflate.js', 'ai/files/tesseract.min.js', 'ai/files/worker.min.js', 'ai/files/tesseract-core-simd-lstm.wasm.js', 'ai/files/wasm/jbig2.wasm', 'ai/files/wasm/openjpeg.wasm', 'ai/files/wasm/qcms_bg.wasm', 'ai/files/cmaps/UniKS-UCS2-H.bcmap', 'ai/files/cmaps/KSCms-UHC-H.bcmap', 'ai/files/cmaps/KSC-EUC-H.bcmap', 'ai/files/cmaps/Adobe-Korea1-UCS2.bcmap', 'ai/files/fonts/LiberationSans-Regular.ttf', 'ai/files/pdf.min.mjs', 'ai/files/older.js', 'ai/files/pdf.worker.older.mjs', 'ai/files/pdf.worker.min.mjs', 'ai/files/eng.traineddata.gz', 'ai/files/kor.traineddata.gz', 'ai/files/nep.traineddata.gz', 'ai/llm/wllama.js', 'ai/llm/wllama.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('gks-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'assistant') e.waitUntil(caches.open(CACHE).then(async c => { for (const f of AI) if (!await c.match(f)) await c.add(f).catch(() => {}); })); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/__/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || Response.error())));
});
