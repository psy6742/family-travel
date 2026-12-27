/* 우리 가족 여행 기록 — 오프라인에서도 열리는 PWA 서비스 워커 */
const CACHE = 'family-travel-v1.0.0';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/geo-data.js',
  './js/parser.js',
  './js/store.js',
  './js/sync.js',
  './js/photos.js',
  './js/ai.js',
  './js/demo.js',
  './js/ui-kid.js',
  './js/ui-adult.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './assets/geo/world-shapes.svg',
  './assets/geo/lens-shapes.svg',
  './assets/geo/korea-shapes.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 앱 밖(드라이브·Gemini)으로 가는 요청은 건드리지 않는다

  if (req.mode === 'navigate') {
    // 페이지는 네트워크 우선, 없으면 캐시
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 정적 파일은 캐시 우선, 없으면 받아서 캐시
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }))
  );
});
