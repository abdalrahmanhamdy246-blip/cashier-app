/* Offline app shell. Auth and Supabase requests are never cached. */
var CACHE='cashier-v11';
var SHELL=['./','index.html','store.js','app.js','sync.js','config.js','qrcode.js','zxing-0.23.0.min.js',
  'manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png','favicon-32.png'];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(cache){
    return cache.addAll(SHELL.map(function(path){return new Request(path,{cache:'reload'});}));
  }).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(key){return key!==CACHE&&key.startsWith('cashier-v');}).map(function(key){return caches.delete(key);}));
  }).then(function(){return self.clients.claim();}));
});
self.addEventListener('fetch',function(e){
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope)) return;
  var asset=new URL(e.request.url).pathname.split('/').pop();
  if(e.request.mode!=='navigate'&&SHELL.indexOf(asset)===-1) return;
  e.respondWith(caches.open(CACHE).then(async function(cache){
    var hit=await cache.match(e.request,{ignoreSearch:true});
    if(hit)return hit;
    try{var res=await fetch(e.request);if(res.ok)return res;if(e.request.mode!=='navigate')return res;}
    catch(err){if(e.request.mode!=='navigate')throw err;}
    return cache.match('index.html');
  }));
});
