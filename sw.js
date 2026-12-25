/* 앱 파일을 캐시해 오프라인에서도 실행. 파일을 고쳐 다시 올릴 때는 VERSION을 올리세요. */
const VERSION = 'worklog-v1';
const FILES = ['./', 'index.html', 'css/style.css', 'js/logic.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('worklog-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
/* 온라인이면 새 파일, 느리거나 오프라인이면 캐시 */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const net = fetch(e.request).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    e.waitUntil(net.catch(() => {}));
    try {
      const res = await Promise.race([net, new Promise((_, rej) => setTimeout(rej, 2500))]);
      if (res.ok) return res;
    } catch (err) {}
    return (await cache.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await cache.match('index.html')) || net;
  })());
});
