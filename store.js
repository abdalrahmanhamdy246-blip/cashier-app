/* ============================================================
   store.js — طبقة البيانات (Storage adapter)
   كل التطبيق بيتكلم مع الواجهة دي بس، فالتبديل لقاعدة أونلاين
   (Supabase أو غيرها) بيبقى بتغيير سطر واحد في app.js:
       await Store.use(new SupabaseAdapter({ url, key }));
   ============================================================ */
(function (global) {
  'use strict';

  var COLLECTIONS = ['products', 'sales', 'returns', 'customers', 'payments', 'shifts'];

  function uid(prefix) {
    return (prefix ? prefix + '_' : '') + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 8);
  }

  function emptyDb() {
    return {
      version: 1,
      meta: { settings: null, seeded: false, counter: 1000 },
      products: [], sales: [], returns: [], customers: [], payments: [], shifts: []
    };
  }

  /* ---------- 1) الجهاز نفسه (localStorage) ---------- */
  function LocalAdapter(opts) {
    opts = opts || {};
    this.id = 'local';
    this.storageKey = opts.storageKey || 'pos.db.v1';
    this._db = null;
    this._subs = [];
  }

  LocalAdapter.prototype.init = function () {
    var raw = null;
    try { raw = global.localStorage.getItem(this.storageKey); } catch (e) { raw = null; }
    if (raw) {
      try { this._db = JSON.parse(raw); } catch (e) { this._db = emptyDb(); }
    } else {
      this._db = emptyDb();
    }
    if (!this._db.meta) this._db.meta = { settings: null };
    for (var i = 0; i < COLLECTIONS.length; i++) {
      if (!Array.isArray(this._db[COLLECTIONS[i]])) this._db[COLLECTIONS[i]] = [];
    }
    return this;
  };

  LocalAdapter.prototype._flush = function () {
    try {
      global.localStorage.setItem(this.storageKey, JSON.stringify(this._db));
    } catch (e) {
      console.warn('تعذر الحفظ على الجهاز (المساحة ممتلئة؟)', e);
    }
    var subs = this._subs.slice();
    for (var i = 0; i < subs.length; i++) { try { subs[i](); } catch (e) {} }
  };

  LocalAdapter.prototype.all = function (c) { return Promise.resolve((this._db[c] || []).slice()); };
  LocalAdapter.prototype.get = function (c, id) {
    var arr = this._db[c] || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return Promise.resolve(arr[i]);
    return Promise.resolve(null);
  };
  LocalAdapter.prototype.put = function (c, doc) {
    var arr = this._db[c];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === doc.id) { arr[i] = doc; this._flush(); return Promise.resolve(doc); }
    arr.push(doc); this._flush(); return Promise.resolve(doc);
  };
  LocalAdapter.prototype.putMany = function (c, docs) {
    var arr = this._db[c];
    for (var k = 0; k < docs.length; k++) {
      var doc = docs[k], found = false;
      for (var i = 0; i < arr.length; i++) if (arr[i].id === doc.id) { arr[i] = doc; found = true; break; }
      if (!found) arr.push(doc);
    }
    this._flush();
    return Promise.resolve(docs.length);
  };
  LocalAdapter.prototype.remove = function (c, id) {
    this._db[c] = (this._db[c] || []).filter(function (d) { return d.id !== id; });
    this._flush();
    return Promise.resolve(true);
  };
  LocalAdapter.prototype.adjustStock = function (id, delta, buyPrice) {
    var arr = this._db.products || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id) {
        arr[i].stock = Math.round((arr[i].stock + Number(delta || 0)) * 1000) / 1000;
        if (buyPrice != null && Number(buyPrice) > 0) arr[i].buyPrice = Number(buyPrice);
        arr[i].updatedAt = Date.now();
        this._flush();
        return Promise.resolve(arr[i]);
      }
    }
    return Promise.resolve(null);
  };
  LocalAdapter.prototype.applyStockDelta = function (items) {
    var arr = this._db.products || [];
    (items || []).forEach(function (it) {
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].id === it.productId) {
          arr[i].stock = Math.round((arr[i].stock + Number(it.qty || 0)) * 1000) / 1000;
          break;
        }
      }
    });
    this._flush();
    return Promise.resolve(true);
  };
  LocalAdapter.prototype.localPut = function (c, doc) { return this.put(c, doc); };
  LocalAdapter.prototype.replaceAll = function (c, docs) {
    this._db[c] = (docs || []).slice();
    this._flush();
    return Promise.resolve(true);
  };
  LocalAdapter.prototype.getMeta = function () { return Promise.resolve(this._db.meta); };
  LocalAdapter.prototype.setMeta = function (patch) {
    this._db.meta = Object.assign({}, this._db.meta, patch);
    this._flush();
    return Promise.resolve(this._db.meta);
  };
  LocalAdapter.prototype.snapshot = function () { return Promise.resolve(JSON.parse(JSON.stringify(this._db))); };
  LocalAdapter.prototype.restore = function (snap) {
    this._db = Object.assign(emptyDb(), snap);
    this._flush();
    return Promise.resolve(true);
  };
  LocalAdapter.prototype.subscribe = function (fn) {
    this._subs.push(fn);
    var self = this;
    return function () { self._subs = self._subs.filter(function (f) { return f !== fn; }); };
  };

  /* ---------- 2) قاعدة أونلاين (Supabase / PostgREST) ----------
     نفس الواجهة بالحرف. لما تعمل حساب Supabase:
       1) SQL Editor → شغّل الجداول (موجودة في ملف README-جداول.sql)
       2) في app.js:  await Store.use(new SupabaseAdapter({url:'...', key:'...'}))
     وبكده أكتر من كاشير على أكتر من جهاز بيشوفوا نفس المخزون.
     ملاحظة: الجدول meta هنا اسمه settings وفيه صف واحد id='main'.
  ------------------------------------------------------------- */
  function SupabaseAdapter(opts) {
    opts = opts || {};
    if (!opts.url || !opts.key) throw new Error('SupabaseAdapter محتاج url و key');
    this.id = 'supabase';
    this.url = String(opts.url).replace(/\/+$/, '');
    this.key = opts.key;
    this._subs = [];
    this._timer = null;
  }

  SupabaseAdapter.prototype._req = function (path, init) {
    init = init || {};
    var headers = Object.assign({
      'apikey': this.key,
      'Authorization': 'Bearer ' + this.key,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates,return=representation'
    }, init.headers || {});
    return fetch(this.url + '/rest/v1/' + path, Object.assign({}, init, { headers: headers }))
      .then(function (res) {
        if (!res.ok) return res.text().then(function (t) { throw new Error('Supabase ' + res.status + ': ' + t); });
        return res.text();
      })
      .then(function (txt) { return txt ? JSON.parse(txt) : null; });
  };

  SupabaseAdapter.prototype.init = function () {
    var self = this;
    return this._req('settings?select=id&limit=1').then(function () {
      self._timer = setInterval(function () {
        self._subs.forEach(function (f) { try { f(); } catch (e) {} });
      }, 8000); /* تحديث تلقائي كل 8 ثواني — الاستبدال الأنضف: Supabase Realtime */
      return self;
    });
  };
  SupabaseAdapter.prototype.all = function (c) { return this._req(c + '?select=*'); };
  SupabaseAdapter.prototype.get = function (c, id) {
    return this._req(c + '?id=eq.' + encodeURIComponent(id) + '&select=*')
      .then(function (rows) { return (rows && rows[0]) || null; });
  };
  SupabaseAdapter.prototype.put = function (c, doc) {
    return this._req(c, { method: 'POST', body: JSON.stringify([doc]) })
      .then(function (rows) { return (rows && rows[0]) || doc; });
  };
  SupabaseAdapter.prototype.putMany = function (c, docs) {
    if (!docs.length) return Promise.resolve(0);
    return this._req(c, { method: 'POST', body: JSON.stringify(docs) }).then(function () { return docs.length; });
  };
  SupabaseAdapter.prototype.remove = function (c, id) {
    return this._req(c + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE' }).then(function () { return true; });
  };
  SupabaseAdapter.prototype.getMeta = function () {
    return this._req('settings?id=eq.main&select=data')
      .then(function (rows) { return (rows && rows[0] && rows[0].data) || { settings: null }; });
  };
  SupabaseAdapter.prototype.setMeta = function (patch) {
    var self = this;
    return this.getMeta().then(function (cur) {
      var next = Object.assign({}, cur, patch);
      return self._req('settings', { method: 'POST', body: JSON.stringify([{ id: 'main', data: next }]) })
        .then(function () { return next; });
    });
  };
  SupabaseAdapter.prototype.snapshot = function () {
    var self = this;
    var out = {};
    return COLLECTIONS.reduce(function (p, c) {
      return p.then(function () {
        return self.all(c).then(function (rows) { out[c] = rows || []; });
      });
    }, Promise.resolve()).then(function () {
      return self.getMeta().then(function (meta) { out.meta = meta || { settings: null }; return out; });
    });
  };
  SupabaseAdapter.prototype.restore = function (snap) {
    var self = this;
    var jobs = COLLECTIONS.map(function (c) {
      if (!Array.isArray(snap[c]) || !snap[c].length) return Promise.resolve();
      return self.putMany(c, snap[c]);
    });
    return Promise.all(jobs).then(function () {
      return snap.meta ? self.setMeta(snap.meta) : null;
    });
  };
  SupabaseAdapter.prototype.subscribe = function (fn) {
    this._subs.push(fn);
    var self = this;
    return function () { self._subs = self._subs.filter(function (f) { return f !== fn; }); };
  };

  /* ---------- الواجهة الموحّدة ---------- */
  var Store = {
    adapter: null,
    use: function (adapter) {
      this.adapter = adapter;
      return Promise.resolve(adapter.init()).then(function () { return adapter; });
    },
    all: function (c) { return this.adapter.all(c); },
    get: function (c, id) { return this.adapter.get(c, id); },
    put: function (c, doc) { return this.adapter.put(c, doc); },
    putMany: function (c, docs) { return this.adapter.putMany(c, docs); },
    remove: function (c, id) { return this.adapter.remove(c, id); },
    adjustStock: function (id, delta, buyPrice) { return this.adapter.adjustStock(id, delta, buyPrice); },
    applyStockDelta: function (items) { return this.adapter.applyStockDelta(items); },
    localPut: function (c, doc) { return this.adapter.localPut ? this.adapter.localPut(c, doc) : this.adapter.put(c, doc); },
    replaceAll: function (c, docs) { return this.adapter.replaceAll(c, docs); },
    getMeta: function () { return this.adapter.getMeta(); },
    setMeta: function (p) { return this.adapter.setMeta(p); },
    snapshot: function () { return this.adapter.snapshot(); },
    restore: function (s) { return this.adapter.restore(s); },
    subscribe: function (fn) { return this.adapter.subscribe(fn); },
    mode: function () { return this.adapter ? this.adapter.id : 'none'; }
  };

  global.POSStore = {
    COLLECTIONS: COLLECTIONS,
    uid: uid,
    emptyDb: emptyDb,
    LocalAdapter: LocalAdapter,
    SupabaseAdapter: SupabaseAdapter,
    Store: Store
  };
})(window);

/* ============================================================
   عميل Supabase: تسجيل الدخول + قراءة/كتابة REST + استدعاء الدوال
   (بيستخدمه sync.js — مش بيكتب على الجهاز)
   ============================================================ */
(function (global) {
  'use strict';
  var POS = global.POSStore;

  function SupabaseClient(opts) {
    opts = opts || {};
    this.url = String(opts.url || '').replace(/\/+$/, '');
    this.key = opts.key || '';
    this.sessionKey = opts.sessionKey || 'pos.session.v1';
    this.session = null;
  }

  SupabaseClient.prototype.configured = function () {
    return !!(this.url && this.key);
  };

  SupabaseClient.prototype._saveSession = function (s) {
    this.session = s;
    try {
      if (s) localStorage.setItem(this.sessionKey, JSON.stringify(s));
      else localStorage.removeItem(this.sessionKey);
    } catch (e) {}
  };

  SupabaseClient.prototype.loadSession = function () {
    try {
      var raw = localStorage.getItem(this.sessionKey);
      this.session = raw ? JSON.parse(raw) : null;
    } catch (e) { this.session = null; }
    return this.session;
  };

  SupabaseClient.prototype.user = function () {
    return this.session && this.session.user ? this.session.user : null;
  };

  SupabaseClient.prototype._authHeaders = function () {
    var t = this.session && this.session.access_token;
    return {
      'apikey': this.key,
      'Authorization': 'Bearer ' + (t || this.key),
      'Content-Type': 'application/json'
    };
  };

  SupabaseClient.prototype.signIn = function (email, password) {
    var self = this;
    return fetch(this.url + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'apikey': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.error_description || j.msg || j.error || 'بيانات الدخول غلط');
        self._saveSession(j);
        return j;
      });
    });
  };

  SupabaseClient.prototype.refresh = function () {
    var self = this;
    if (!this.session || !this.session.refresh_token) return Promise.reject(new Error('مفيش جلسة'));
    return fetch(this.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: this.session.refresh_token })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error('انتهت الجلسة');
        self._saveSession(j);
        return j;
      });
    });
  };

  SupabaseClient.prototype.signOut = function () {
    var self = this;
    var done = function () { self._saveSession(null); };
    if (!this.session) { done(); return Promise.resolve(); }
    return fetch(this.url + '/auth/v1/logout', {
      method: 'POST', headers: this._authHeaders()
    }).catch(function () {}).then(done);
  };

  /* REST: GET /rest/v1/<table>?select=* */
  SupabaseClient.prototype.select = function (table, query) {
    return this._request('/rest/v1/' + table + '?select=*' + (query || ''));
  };

  SupabaseClient.prototype.upsert = function (table, rows) {
    return this._request('/rest/v1/' + table, {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(Array.isArray(rows) ? rows : [rows])
    });
  };

  SupabaseClient.prototype.patch = function (table, id, patch) {
    return this._request('/rest/v1/' + table + '?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Prefer': 'return=minimal' },
      body: JSON.stringify(patch)
    });
  };

  SupabaseClient.prototype.rpc = function (fn, args) {
    return this._request('/rest/v1/rpc/' + fn, {
      method: 'POST',
      body: JSON.stringify(args || {})
    });
  };

  SupabaseClient.prototype._request = function (path, init) {
    var self = this;
    init = init || {};
    init.headers = Object.assign({}, this._authHeaders(), init.headers || {});
    return fetch(this.url + path, init).then(function (r) {
      return r.text().then(function (txt) {
        if (r.status === 401 && self.session && self.session.refresh_token) {
          return self.refresh().then(function () { return self._request(path, init); });
        }
        if (!r.ok) {
          var msg = txt;
          try { var j = JSON.parse(txt); msg = j.message || j.hint || j.error_description || txt; } catch (e) {}
          var err = new Error('HTTP ' + r.status + ': ' + msg);
          err.status = r.status;
          throw err;
        }
        if (!txt) return null;
        try { return JSON.parse(txt); } catch (e) { return txt; }
      });
    });
  };

  POS.SupabaseClient = SupabaseClient;
})(window);
