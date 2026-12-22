/* دكانة — مخزن التطبيق للاستخدام من غير نت (v12)
   - كل ملف بيتحفظ لوحده، فلو ملف واحد فشل تحميله مش بيوقف الباقي.
   - التنقل بين الصفحات: من المخزن الأول (سريع وبيشتغل أوفلاين)، وبعدين بيحدّث نفسه من النت في الخلفية.
   - أي طلب تاني على نفس الموقع: من المخزن الأول، وبعدين النت.
   - طلبات قاعدة البيانات (Supabase) مش بتتحفظ هنا خالص. */
var VERSION = 'cashier-v12';
var CORE = ['./','index.html','app.js','store.js','sync.js','config.js','qrcode.js',
  'manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png',
  'apple-touch-icon.png','favicon-32.png'];
var EXTRA = ['zxing-0.23.0.min.js'];

function fullUrl(path) { return new URL(path, self.registration.scope).toString(); }

function cacheOne(cache, path, tries) {
  tries = tries || 2;
  var req = new Request(fullUrl(path), { cache: 'reload' });
  return fetch(req).then(function (res) {
    if (!res || !res.ok) throw new Error('bad ' + (res && res.status));
    return cache.put(req, res.clone()).then(function () { return true; });
  }).catch(function () {
    if (tries > 1) return cacheOne(cache, path, tries - 1);
    return false;
  });
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (cache) {
    return Promise.all(CORE.map(function (p) { return cacheOne(cache, p); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k !== VERSION && k.indexOf('cashier-') === 0;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }).then(function () {
    return caches.open(VERSION).then(function (cache) {
      return Promise.all(EXTRA.map(function (p) { return cacheOne(cache, p); }));
    });
  }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (u.href.indexOf(self.registration.scope) !== 0) return;

  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      if (req.mode === 'navigate') {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) cache.put(req, res.clone()).catch(function () {});
          return res;
        }).catch(function () { return null; });
        if (hit) return hit;
        return net.then(function (res) {
          if (res) return res;
          return cache.match(fullUrl('index.html')).then(function (shell) {
            return shell || new Response(
              '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دكانة</title>' +
              '<body style="font-family:system-ui;padding:24px;text-align:center">' +
              '<h2>دكانة</h2><p>التطبيق لسه ما اتحفظش على الجهاز. افتحه مرة والنت شغال، وبعد كده هيشتغل من غير نت.</p>',
              { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
          });
        });
      }
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok) cache.put(req, res.clone()).catch(function () {});
        return res;
      }).catch(function () {
        return new Response('', { status: 504, statusText: 'offline' });
      });
    });
  }));
});

self.addEventListener('message', function (e) {
  var data = e.data || {};
  if (data.type === 'SKIP_WAITING') { self.skipWaiting(); return; }
  if (data.type !== 'PRECACHE') return;
  e.waitUntil(caches.open(VERSION).then(function (cache) {
    return Promise.all(CORE.concat(EXTRA).map(function (p) { return cacheOne(cache, p); }));
  }).then(function (res) {
    var ok = res.filter(Boolean).length;
    if (e.source) e.source.postMessage({ type: 'PRECACHE_DONE', ok: ok, total: res.length });
  }));
});
