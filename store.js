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
    if (global.crypto && typeof global.crypto.randomUUID==='function') return (prefix?prefix+'_':'')+global.crypto.randomUUID();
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
      this.init();
      throw new Error('تعذر الحفظ على الجهاز. راجع المساحة المتاحة وحاول تاني.');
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
  LocalAdapter.prototype.commitMovement = async function(c,doc) {
    var next=JSON.parse(JSON.stringify(this._db));
    if(next[c].some(function(row){return row.id===doc.id;})) return doc;
    var deltaDebt=0;
    if(c==='sales'||c==='returns'){
      doc.items.forEach(function(i){
        var p=next.products.find(function(row){return row.id===i.productId;});
        if(p) p.stock=Math.round((p.stock+i.qty*(i.factor||1)*(c==='sales'?-1:1))*1000)/1000;
      });
      if(c==='sales'){
        next.meta.settings=Object.assign({},next.meta.settings,{counter:doc.no});
        if(doc.method==='credit') deltaDebt=doc.total;
      }else if(doc.refundMethod==='credit') deltaDebt=-doc.total;
    }else if(c==='payments') deltaDebt=-doc.amount;
    if(deltaDebt){
      var customer=next.customers.find(function(row){return row.id===doc.customerId;});
      if(!customer) throw new Error('العميل مش موجود');
      customer.balance=Math.round(((customer.balance||0)+deltaDebt)*100)/100;
    }
    next[c].push(doc);
    this._db=next;
    this._flush();
    return doc;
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
    commitMovement: function(c,doc) { return this.adapter.commitMovement(c,doc); },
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
    var headers={apikey:this.key,'Content-Type':'application/json'};
    if(t) headers.Authorization='Bearer '+t;
    return headers;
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
    return fetch(this.url + '/auth/v1/logout?scope=local', {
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

  SupabaseClient.prototype._request = async function(path, init, retried) {
    init=init||{};
    var opts=Object.assign({},init,{headers:Object.assign({},init.headers||{},this._authHeaders())});
    var abort=new AbortController(), timer=setTimeout(function(){abort.abort();},15000);
    opts.signal=abort.signal;
    try {
      var r=await fetch(this.url+path,opts), txt=await r.text();
      if(r.status===401 && !retried && this.session && this.session.refresh_token) {
        this.loadSession();
        if(opts.headers.Authorization===this._authHeaders().Authorization) await this.refresh();
        return this._request(path,init,true);
      }
      var out=null;
      if(txt) { try { out=JSON.parse(txt); } catch(e) { out=txt; } }
      if(!r.ok) {
        var error=new Error((out && (out.message||out.error_description))||('HTTP '+r.status));
        error.status=r.status; error.code=out&&out.code; throw error;
      }
      return out;
    } finally { clearTimeout(timer); }
  };

  POS.SupabaseClient = SupabaseClient;
})(window);
