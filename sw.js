/* 앱 파일을 캐시해 오프라인에서도 즉시 실행한다.
   캐시된 파일로 먼저 열고, 뒤에서 서버 파일과 비교해 하나라도 바뀌었으면 전부 새로 받아 한꺼번에 교체한 뒤 화면에 알린다.
   따라서 파일만 새로 올리면 되고 버전 번호를 따로 올릴 필요가 없다. (FILES 목록을 바꿀 때만 이 파일을 함께 올린다.) */
const CACHE = 'worklog-v2';
const FILES = ['./', 'css/app.css', 'js/core.js', 'js/store.js', 'js/charts.js', 'js/changelog.js', 'js/main.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
/* GitHub Pages는 max-age=600을 붙인다. 그대로 저장하면 캐시를 교체해도 브라우저가 최대 10분간 옛 파일을 쓰므로 no-store로 바꿔 저장한다. */
const fresh = () => Promise.all(FILES.map(async f => {
  const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f);
  return { f, body: await r.arrayBuffer(), type: r.headers.get('content-type') || '' };
}));
const save = (cache, files) => Promise.all(files.map(({ f, body, type }) => cache.put(f, new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-store' } }))));

self.addEventListener('install', e => e.waitUntil((async () => {
  const files = await fresh(), cache = await caches.open(CACHE);
  await save(cache, files);
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('worklog-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

let checking = null;
async function check() {
  const cache = await caches.open(CACHE), files = await fresh();
  let changed = false;
  for (const { f, body } of files) {
    const old = await cache.match(f), x = old && new Uint8Array(await old.arrayBuffer()), y = new Uint8Array(body);
    if (!x || x.length !== y.length || x.some((v, i) => v !== y[i])) { changed = true; break; }
  }
  if (!changed) return;
  await save(cache, files);
  for (const c of await self.clients.matchAll()) c.postMessage('updated');
}
const checkOnce = () => checking || (checking = check().catch(() => {}).finally(() => { checking = null; }));
self.addEventListener('message', e => { if (e.data === 'check') e.waitUntil(checkOnce()); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
