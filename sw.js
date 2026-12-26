/* Service Worker（うたトレ）：オフラインでも ひらける ように ファイルを ためて おく
   ファイルを 変えたら CACHE_NAME を 上げる。ファイルを ふやしたら FILES にも。
   install は cache: 'reload'（GitHub Pages の 10分 キャッシュで 古い ファイルが 入るのを ふせぐ） */
const CACHE_NAME = 'utatore-v16';
const AI_CACHE = 'utatore-ai-v1';   // AI のモデルと部品（js/ai.js が入れる・186MB）。版が上がっても消さない
const FONT_CACHE = 'utatore-fonts-v1';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './js/pitch.js', './js/song.js', './js/melody.js', './js/train.js', './js/ytlink.js', './js/share.js', './vendor/qr/qrcode.js', './js/ai.js', './js/ai-worker.js', './js/app.js', './js/songui.js', './js/modes.js', './js/tunes.js', './js/meloui.js',
  './assets/icon-192.png', './assets/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE_NAME).then(function (c) {
    return Promise.all(FILES.map(function (u) { return c.add(new Request(u, { cache: 'reload' })); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME && k !== FONT_CACHE && k !== AI_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  if (/fonts\.(googleapis|gstatic)\.com/.test(e.request.url)) {
    e.respondWith(caches.open(FONT_CACHE).then(function (c) {
      return c.match(e.request).then(function (r) {
        return r || fetch(e.request).then(function (res) { if (res && res.ok) c.put(e.request, res.clone()); return res; });
      });
    }));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || fetch(e.request); }));
});
