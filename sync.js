/* ============================================================
   sync.js — المزامنة بين الجهاز والقاعدة الأونلاين
   الفكرة: الجهاز هو دايماً شغال (يبيع أوفلاين)، وكل حركة بتتحفظ
   محليًا وبتتحط في طابور. لما النت يرجع، الطابور بيتبعت للسيرفر.
   • البيع/المرتجع/الدفعة بيتبعتوا لدوال في السيرفر بتخصم المخزون
     جوّه معاملة واحدة وبتتجاهل التكرار بنفس الرقم (idempotent).
   • تعديل المخزون بيتبعت كفرق (delta) مش رقم مطلق، عشان جهازين
     يبيعوا نفس الصنف في نفس الوقت ما يدعموش بعض.
   • القراءة بتيجي من الجهاز، والسحب من السيرفر بيحدّث المنتجات
     والعملاء مع الحفاظ على أي حركات لسه ما اتبعتتش.
   ============================================================ */
(function (global) {
  'use strict';
  var POS = global.POSStore, uid = POS.uid;

  function SyncAdapter(local, client, opts) {
    opts = opts || {};
    this.id = 'sync';
    this.local = local;
    this.client = client;
    this.queueKey = opts.queueKey || 'pos.queue.v1';
    this.pollMs = opts.pollMs || 15000;
    this._subs = [];
    this._timer = null;
    this._busy = false;
    this.state = { online: false, signedIn: false, pending: 0, lastPush: 0, lastPull: 0, error: '', storeId: '' };
  }

  /* ---------- طابور العمليات ---------- */
  SyncAdapter.prototype._readQueue = function () {
    try { return JSON.parse(localStorage.getItem(this.queueKey) || '[]'); } catch (e) { return []; }
  };
  SyncAdapter.prototype._writeQueue = function (q) {
    try { localStorage.setItem(this.queueKey, JSON.stringify(q)); } catch (e) {}
    this.state.pending = q.length;
  };
  SyncAdapter.prototype.enqueue = function (op) {
    var q = this._readQueue();
    op.id = op.id || uid('op');
    op.ts = op.ts || Date.now();
    q.push(op);
    this._writeQueue(q);
    this._emit();
    this.flush();
    return op;
  };

  /* ---------- واجهة التخزين ---------- */
  SyncAdapter.prototype.init = function () {
    var self = this;
    this.local.init();
    this.client.loadSession();
    this.state.signedIn = !!this.client.user();
    this.state.pending = this._readQueue().length;
    this.state.online = navigator.onLine !== false;
    window.addEventListener('online', function () { self.state.online = true; self.syncNow(); });
    window.addEventListener('offline', function () { self.state.online = false; self._emit(); });
    if (this.state.signedIn) this.start();
    return Promise.resolve(this);
  };

  SyncAdapter.prototype.all = function (c) { return this.local.all(c); };
  SyncAdapter.prototype.get = function (c, id) { return this.local.get(c, id); };
  SyncAdapter.prototype.snapshot = function () { return this.local.snapshot(); };
  SyncAdapter.prototype.restore = function (s) { return this.local.restore(s); };
  SyncAdapter.prototype.getMeta = function () { return this.local.getMeta(); };
  SyncAdapter.prototype.subscribe = function (fn) {
    this._subs.push(fn);
    var self = this;
    return function () { self._subs = self._subs.filter(function (f) { return f !== fn; }); };
  };
  SyncAdapter.prototype._emit = function () {
    var self = this;
    this._subs.forEach(function (f) { try { f(); } catch (e) {} });
    if (global.POSApp && global.POSApp.refresh) { try { global.POSApp.refresh(); } catch (e) {} }
  };

  SyncAdapter.prototype.localPut = function (c, doc) { return this.local.put(c, doc); };
  SyncAdapter.prototype.applyStockDelta = function (items) { return this.local.applyStockDelta(items); };

  SyncAdapter.prototype.put = function (c, doc) {
    var self = this;
    return this.local.put(c, doc).then(function () {
      if (c === 'sales') self.enqueue({ type: 'sale', payload: doc });
      else if (c === 'returns') self.enqueue({ type: 'return', payload: doc });
      else if (c === 'payments') self.enqueue({ type: 'payment', payload: doc });
      else if (c === 'products') self.enqueue({ type: 'product', payload: doc });
      else if (c === 'customers') self.enqueue({ type: 'customer', payload: doc });
      else if (c === 'shifts') self.enqueue({ type: 'shift', payload: doc });
      return doc;
    });
  };

  SyncAdapter.prototype.putMany = function (c, docs) {
    var self = this;
    return this.local.putMany(c, docs).then(function () {
      docs.forEach(function (d) {
        if (c === 'products') self.enqueue({ type: 'product', payload: d });
        else if (c === 'customers') self.enqueue({ type: 'customer', payload: d });
      });
      return docs.length;
    });
  };

  SyncAdapter.prototype.remove = function (c, id) {
    var self = this;
    return this.local.remove(c, id).then(function () {
      if (c === 'products') self.enqueue({ type: 'productDelete', payload: { id: id } });
      return true;
    });
  };

  SyncAdapter.prototype.setMeta = function (patch) {
    var self = this;
    return this.local.setMeta(patch).then(function (meta) {
      self.enqueue({ type: 'settings', payload: meta });
      return meta;
    });
  };

  /* تعديل مخزون بالفرق (توريد / جرد / +- سريع) */
  SyncAdapter.prototype.adjustStock = function (id, delta, buyPrice) {
    var self = this;
    return this.local.adjustStock(id, delta, buyPrice).then(function (p) {
      self.enqueue({ type: 'stock', payload: { id: id, delta: delta, buyPrice: buyPrice || null } });
      return p;
    });
  };

  /* ---------- الدفع للسيرفر ---------- */
  SyncAdapter.prototype.flush = function () {
    var self = this;
    if (!this.state.signedIn || !this.state.online || this._busy) return Promise.resolve();
    this._busy = true;
    var q = this._readQueue();
    if (!q.length) { this._busy = false; return Promise.resolve(); }

    var i = 0;
    function next() {
      if (i >= q.length) {
        self._busy = false;
        self.state.lastPush = Date.now();
        self.state.error = '';
        self._emit();
        return Promise.resolve();
      }
      var op = q[i];
      return self._send(op).then(function () {
        var cur = self._readQueue().filter(function (x) { return x.id !== op.id; });
        self._writeQueue(cur);
        i++;
        return next();
      }).catch(function (err) {
        self._busy = false;
        self.state.error = (err && err.message) || 'مزامنة فاشلة';
        self.state.online = !(err && /Failed to fetch|NetworkError|load failed/i.test(self.state.error));
        self._emit();
        throw err;
      });
    }
    return next().catch(function () {});
  };

  SyncAdapter.prototype._send = function (op) {
    var p = op.payload || {};
    switch (op.type) {
      case 'sale': return this.client.rpc('apply_sale', { p: p });
      case 'return': return this.client.rpc('apply_return', { p: p });
      case 'payment': return this.client.rpc('apply_payment', { p: p });
      case 'stock': return this.client.rpc('adjust_stock', {
        p_id: p.id, p_delta: p.delta, p_buy_price: p.buyPrice
      });
      case 'product': {
        var row = cleanProduct(p);
        var known = !!(this._serverIds && this._serverIds[p.id]);
        if (known) {
          /* تعديل بيانات: المخزون بيتغيّر بدالة منفصلة بالفرق، مش برقم مطلق */
          delete row.stock; delete row.createdAt;
          return this.client.patch('products', p.id, row);
        }
        return this.client.upsert('products', row);
      }
      case 'productDelete': return this.client._request('/rest/v1/products?id=eq.' + encodeURIComponent(p.id), { method: 'DELETE' });
      case 'customer': return this.client.upsert('customers', cleanCustomer(p));
      case 'shift': return this.client.upsert('shifts', cleanShift(p));
      case 'settings': return this.client.upsert('settings', [{ id: 'main', data: p.settings || {} }]);
      default: return Promise.resolve();
    }
  };

  function cleanProduct(p) {
    return {
      id: p.id, name: p.name || '', barcode: p.barcode || '', category: p.category || '',
      unit: p.unit || 'قطعة', buyPrice: num(p.buyPrice), sellPrice: num(p.sellPrice),
      stock: num(p.stock), minStock: num(p.minStock), expiry: p.expiry || null,
      note: p.note || '', sort: p.sort || 0, createdAt: p.createdAt || null, updatedAt: p.updatedAt || Date.now()
    };
  }
  function cleanCustomer(c) {
    return { id: c.id, name: c.name || '', phone: c.phone || '', balance: num(c.balance), note: c.note || '', updatedAt: c.updatedAt || Date.now() };
  }
  function cleanShift(s) {
    return {
      id: s.id, cashier: s.cashier || '', openedAt: s.openedAt || null, openingCash: num(s.openingCash),
      closedAt: s.closedAt || null, countedCash: s.countedCash == null ? null : num(s.countedCash),
      expectedCash: s.expectedCash == null ? null : num(s.expectedCash),
      diff: s.diff == null ? null : num(s.diff), totals: s.totals || null
    };
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  /* ---------- السحب من السيرفر ---------- */
  SyncAdapter.prototype.pull = function () {
    var self = this;
    if (!this.state.signedIn || !this.state.online) return Promise.resolve();
    var pending = this._pendingDeltas();
    return Promise.all([
      this.client.select('products'),
      this.client.select('customers'),
      this.client.select('settings')
    ]).then(function (res) {
      var serverProducts = res[0] || [];
      self._serverIds = {};
      serverProducts.forEach(function (p) { self._serverIds[p.id] = true; });
      var serverCustomers = res[1] || [];
      var serverSettings = res[2] || [];
      return Promise.all([
        self.local.all('products'),
        self.local.all('customers')
      ]).then(function (localRes) {
        var localProducts = localRes[0], localCustomers = localRes[1];
        var byId = {};
        serverProducts.forEach(function (p) {
          var merged = Object.assign({}, p);
          merged.stock = num(p.stock) + (pending[p.id] || 0);
          byId[p.id] = merged;
        });
        /* منتجات محلية لسه ما اتبعتتش: نسيبها */
        localProducts.forEach(function (p) { if (!byId[p.id]) byId[p.id] = p; });
        var products = Object.keys(byId).map(function (k) { return byId[k]; });

        var custById = {};
        serverCustomers.forEach(function (c) { custById[c.id] = Object.assign({}, c); });
        localCustomers.forEach(function (c) { if (!custById[c.id]) custById[c.id] = c; });
        var customers = Object.keys(custById).map(function (k) { return custById[k]; });

        return Promise.all([
          self.local.replaceAll('products', products),
          self.local.replaceAll('customers', customers)
        ]).then(function () {
          if (serverSettings && serverSettings[0] && serverSettings[0].data && serverSettings[0].data.settings) {
            return self.local.setMeta({ settings: Object.assign({}, serverSettings[0].data.settings) });
          }
        }).then(function () {
          self.state.lastPull = Date.now();
          self._emit();
        });
      });
    }).catch(function (err) {
      self.state.error = (err && err.message) || 'سحب فاشل';
      self._emit();
    });
  };

  /* مجموع الفروق اللي لسه ما اتبعتتش لكل صنف */
  SyncAdapter.prototype._pendingDeltas = function () {
    var out = {};
    this._readQueue().forEach(function (op) {
      var p = op.payload || {};
      if (op.type === 'sale') (p.items || []).forEach(function (i) { out[i.productId] = (out[i.productId] || 0) - num(i.qty); });
      else if (op.type === 'return') (p.items || []).forEach(function (i) { out[i.productId] = (out[i.productId] || 0) + num(i.qty); });
      else if (op.type === 'stock') out[p.id] = (out[p.id] || 0) + num(p.delta);
    });
    return out;
  };

  /* ---------- الحلقة ---------- */
  SyncAdapter.prototype.syncNow = function () {
    var self = this;
    return this.flush().then(function () { return self.pull(); });
  };

  SyncAdapter.prototype.start = function () {
    var self = this;
    if (this._timer) return;
    this.syncNow();
    this._timer = setInterval(function () {
      if (navigator.onLine !== false) self.syncNow();
    }, this.pollMs);
  };

  SyncAdapter.prototype.stop = function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  };

  SyncAdapter.prototype.signIn = function (email, password, code) {
    var self = this;
    return this.client.signIn(email, password).then(function () {
      self.state.signedIn = true;
      if (code) {
        return self.client.rpc('join_store', { p_code: code }).catch(function (e) {
          if (!/already|exists/i.test(e.message)) throw e;
        });
      }
    }).then(function () {
      self.start();
      return self.syncNow();
    }).then(function () {
      self._emit();
      return true;
    });
  };

  SyncAdapter.prototype.signOut = function () {
    var self = this;
    this.stop();
    return this.client.signOut().then(function () {
      self.state.signedIn = false;
      self._emit();
    });
  };

  POS.SyncAdapter = SyncAdapter;
})(window);
