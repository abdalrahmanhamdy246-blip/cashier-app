(function (global) {
  'use strict';
  var POS = global.POSStore, uid = POS.uid;
  var collections = ['products', 'customers', 'shifts', 'sales', 'returns', 'payments'];
  var moves = { products:'product', customers:'customer', shifts:'shift', sales:'sale', returns:'return', payments:'payment' };
  var shopKeys = ['shopName','phone','currency','lowStock','expiryDays','quickIds','cashierNames'];
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function num(v) { var n=Number(v); return Number.isFinite(n)?n:0; }
  function round(n, digits) { var m=Math.pow(10,digits); return Math.round((n+Number.EPSILON)*m)/m; }
  function get(db,c,id) { return db[c].find(function (x) { return x.id===id; }); }
  function up(db,c,p) {
    var i=db[c].findIndex(function (x) { return x.id===p.id; });
    if (p._deleted) { if (i!==-1) db[c].splice(i,1); }
    else if (i!==-1) db[c][i]=p;
    else db[c].push(p);
  }
  function patch(old, p) {
    return Object.keys(p).reduce(function (out,k) {
      if (!old || k==='id' || JSON.stringify(old[k])!==JSON.stringify(p[k])) out[k]=p[k];
      return out;
    },{});
  }
  function checkedSet(key,value) {
    try { localStorage.setItem(key,JSON.stringify(value)); }
    catch (e) { throw new Error('مساحة الحفظ على الجهاز مش كفاية أو التخزين مقفول. العملية ما اتحفظتش على الجهاز.'); }
  }
  function load(key,fallback) {
    var s=localStorage.getItem(key);
    if (!s) return fallback;
    try { return JSON.parse(s); }
    catch(e) { throw new Error('بيانات الحفظ على الجهاز مش قابلة للقراءة. ما تمسحش بيانات المتصفح.'); }
  }
  function emptyCloud() { return {rev:null, base:POS.emptyDb(), queue:[], issues:[], settings:{}}; }
  function version(db) { return db.rev==null ? -1 : db.rev; }
  function merge(base, changes) {
    if(changes.reset) base=POS.emptyDb();
    collections.forEach(function(c) { (changes[c]||[]).forEach(function (p) { up(base,c,p); }); });
    if(changes.settings) base.meta.settings=changes.settings;
    return base;
  }
  function projected(cache) {
    var db=clone(cache.base);
    db.meta.settings=Object.assign({},db.meta.settings,cache.settings);
    function stock(id,qty) {
      var item=get(db,'products',id);
      if(item) item.stock=round(num(item.stock)+qty,3);
    }
    function debt(id,value) {
      var customer=get(db,'customers',id);
      if(customer) customer.balance=round(num(customer.balance)+value,2);
    }
    cache.queue.forEach(function (op) {
      var p=op.payload, row, old;
      switch(op.type) {
        case 'product':
          old=get(db,'products',p.id);
          row=Object.assign({},old,p,{stock:round(num(old?old.stock:p.stock)+num(p.stockDelta),3)});
          delete row.stockDelta;
          up(db,'products',row); break;
        case 'productDelete': up(db,'products',{id:p.id,_deleted:true}); break;
        case 'stock':
          stock(p.id,num(p.delta)); row=get(db,'products',p.id);
          if(row && p.buyPrice!=null) row.buyPrice=num(p.buyPrice);
          break;
        case 'customer':
          old=get(db,'customers',p.id);
          row=Object.assign({},old,p,{balance:round(num(old&&old.balance)+num(p.balanceDelta),2)});
          delete row.balanceDelta;
          up(db,'customers',row); break;
        case 'shift': up(db,'shifts',p); break;
        case 'settings': db.meta.settings=Object.assign({},db.meta.settings,p); break;
        case 'sale':
          up(db,'sales',p);
          p.items.forEach(function(i) { stock(i.productId,-num(i.qty)*num(i.factor||1)); });
          if(p.method==='credit') debt(p.customerId,num(p.total));
          break;
        case 'payment': up(db,'payments',p); debt(p.customerId,-num(p.amount)); break;
        // Do not display an unconfirmed refund or change balances before server acknowledgment.
      }
    });
    return db;
  }
  function SyncAdapter(local,client,opts) {
    this.id='sync'; this.local=local; this.client=client;
    this.pollMs=(opts||{}).pollMs||15000;
    this.project=client.url;
    this.deviceId=load('pos.device.v2',null);
    if(!this.deviceId) { this.deviceId=uid('device'); checkedSet('pos.device.v2',this.deviceId); }
    this._timer=null; this._refresh=null; this._flight=null;
    this.state={signedIn:false,online:navigator.onLine!==false,pending:0,lastPull:0,error:'',issues:[]};
  }
  SyncAdapter.prototype._scope=function () {
    var u=this.client.user();
    return u && 'pos.shared.v2:'+this.project+':'+u.id;
  };
  SyncAdapter.prototype._cache=function () { return load(this._scope(),emptyCloud()); };
  SyncAdapter.prototype._save=function (scope,db) { checkedSet(scope,db); };
  SyncAdapter.prototype._display=function () {
    if(!this.state.signedIn) return this.local;
    var raw=localStorage.getItem(this._scope());
    if(raw!==this._projectedRaw || !this._projected) {
      this._projected=projected(this._cache()); this._projectedRaw=raw;
    }
    var db=this._projected;
    return {
      all:function (c) { return Promise.resolve(clone(db[c])); },
      get:function (c,id) { var x=get(db,c,id); return Promise.resolve(x?clone(x):null); },
      getMeta:function () { return Promise.resolve(clone(db.meta)); },
      snapshot:function () { return Promise.resolve(clone(db)); }
    };
  };
  ['all','get','getMeta','snapshot'].forEach(function (m) {
    SyncAdapter.prototype[m]=function () { var src=this._display(); return src[m].apply(src,arguments); };
  });
  SyncAdapter.prototype.init=function () {
    var self=this;
    this.local.init(); this.client.loadSession();
    this.state.signedIn=!!(this.client.user() && this._cache().rev!==null);
    this._update();
    global.addEventListener('online',function () { self.syncNow().catch(function(){}); });
    global.addEventListener('offline',function () { self.state.online=false; self._update(true); });
    if (this.state.signedIn) this.start();
    return Promise.resolve(this);
  };
  SyncAdapter.prototype._update=function (notify) {
    var c=this.state.signedIn?this._cache():emptyCloud();
    this.state.pending=c.queue.length; this.state.issues=c.issues.slice();
    var mark=[this.state.signedIn, c.rev, c.queue.length, c.issues.length].join(':');
    var changed=this._mark!==mark; this._mark=mark;
    if(notify && this.onChange) this.onChange(changed);
  };
  SyncAdapter.prototype._enqueue=function (type,payload,meta) {
    var scope=this._scope(), c=this._cache();
    if(!scope || c.rev===null) throw new Error('وصّل الجهاز بالمحل أول مرة قبل أي عملية مشتركة');
    if(c.queue.length>=1500) throw new Error('في عمليات كتير مستنية. رجّع النت وزامن قبل إضافة عمليات تانية.');
    var op={id:uid('op'),type:type,payload:clone(payload)};
    c.queue.push(op);
    if(meta) c.settings=Object.assign({},c.settings,meta);
    this._save(scope,c); this._update();
    this._kick();
    return op;
  };
  SyncAdapter.prototype._kick=function () {
    var self=this;
    if(this._refresh) return;
    this._refresh=setTimeout(function () { self._refresh=null; self.syncNow().catch(function(){}); },400);
  };
  SyncAdapter.prototype.put=async function (c,doc) {
    if(!this.state.signedIn) return this.local.put(c,doc);
    var p=doc;
    if(c==='products' || c==='customers') {
      var old=doc._editBase || await this.get(c,doc.id);
      p=patch(old,doc);
      delete p._editBase;
      if(c==='products' && old) delete p.stock;
      if(c==='customers') {
        delete p.balance;
        if(!old || doc._balanceTouched) p.balanceDelta=round(num(doc.balance)-num(doc._balanceBase),2);
        delete p._balanceBase; delete p._balanceTouched;
      }
    }
    if(c==='returns') {
      if(navigator.onLine===false) throw new Error('المرتجع المشترك محتاج نت عشان نتأكد إنه ما اتردش على جهاز تاني.');
      if(this._cache().queue.some(function(x){return x.type==='return' && x.payload.saleId===p.saleId;})) {
        throw new Error('في مرتجع للفاتورة دي لسه مستني تأكيد. ما تكررهوش.');
      }
    }
    var op=this._enqueue(moves[c],p);
    if(c==='returns') {
      try { await this.syncNow(); }
      catch(e) { throw new Error('مش قادرين نأكد المرتجع. ما تردش الفلوس تاني. راجع حالة المزامنة من المزيد.'); }
      var after=this._cache(), issue=after.issues.find(function(i){ return i.op.id===op.id; });
      if(issue) throw new Error(issue.error);
      if(after.queue.some(function(i){ return i.id===op.id; })) throw new Error('المرتجع لسه مستني تأكيد. ما تكررهوش.');
    }
    return doc;
  };
  SyncAdapter.prototype.saveProduct=async function (doc, old, delta) {
    var p=patch(old,doc);
    if(old) { delete p.stock; if(delta!==0) p.stockDelta=delta; }
    else p.stock=delta;
    this._enqueue('product',p);
  };
  SyncAdapter.prototype.receiptNumber=function (now) {
    var key='pos.receipt.v2', rand=new Uint32Array(1);
    crypto.getRandomValues(rand);
    var no=Math.max(now*1000+rand[0]%1000,Number(localStorage.getItem(key)||0)+1);
    checkedSet(key,no);
    return no;
  };
  SyncAdapter.prototype.commitMovement=function(c,doc) {
    return this.state.signedIn ? this.put(c,doc) : this.local.commitMovement(c,doc);
  };
  SyncAdapter.prototype.putMany=async function(c,docs) {
    if(!this.state.signedIn) return this.local.putMany(c,docs);
    for(var i=0;i<docs.length;i++) await this.put(c,docs[i]);
    return docs.length;
  };
  SyncAdapter.prototype.adjustStock=async function(id,delta,buyPrice) {
    if(!this.state.signedIn) return this.local.adjustStock(id,delta,buyPrice);
    this._enqueue('stock',{id:id,delta:delta,buyPrice:buyPrice==null?null:buyPrice});
  };
  SyncAdapter.prototype.remove=async function(c,id) {
    if(!this.state.signedIn) return this.local.remove(c,id);
    if(c!=='products') throw new Error('الحذف غير متاح للسجل ده');
    this._enqueue('productDelete',{id:id});
  };
  SyncAdapter.prototype.setMeta=async function(meta) {
    if(!this.state.signedIn) return this.local.setMeta(meta);
    var scope=this._scope(), cache=this._cache(), old=projected(cache).meta.settings;
    var shared={}, own={};
    Object.keys(meta.settings||{}).forEach(function(k) {
      var val=meta.settings[k];
      if(shopKeys.indexOf(k)>=0) { if(JSON.stringify(val)!==JSON.stringify(old[k])) shared[k]=val; }
      else if(k==='cashierName') own[k]=val;
    });
    if(Object.keys(shared).length) this._enqueue('settings',shared,own);
    else if(Object.keys(own).length) { cache.settings=Object.assign({},cache.settings,own); this._save(scope,cache); }
    return this.getMeta();
  };
  SyncAdapter.prototype.restore=async function (snap) {
    if(this.state.signedIn) throw new Error('الاستيراد والمسح للوضع المحلي فقط. خرج من المحل الأول.');
    return this.local.restore(snap);
  };
  SyncAdapter.prototype.localPut=function(c,p) { return this.local.put(c,p); };
  SyncAdapter.prototype.applyStockDelta=function(d) { return this.local.applyStockDelta(d); };
  SyncAdapter.prototype._pull=async function (scope) {
    var cache=load(scope,emptyCloud());
    var changes=await this.client.rpc('dakkana_pull',{p_since:version(cache),p_pending:cache.queue.map(function(op){return op.id;})});
    if(!changes || !Number.isSafeInteger(changes.rev)) throw new Error('رد غير متوقع من قاعدة المحل');
    if(scope!==this._scope()) throw new Error('الحساب اتغير');
    cache=load(scope,emptyCloud());
    if(changes.rev<version(cache) && !changes.reset) return;
    cache.rev=changes.rev; cache.base=merge(cache.base,changes);
    var acked=new Set(changes.acked||[]);
    cache.queue=cache.queue.filter(function(op){return !acked.has(op.id);});
    this._save(scope,cache);
    this.state.lastPull=Date.now();
    this.state.stockConflicts=Number(changes.stockConflicts)||0;
  };
  SyncAdapter.prototype.syncNow=function () {
    var self=this;
    if(this._flight) return this._flight;
    if(!this.state.signedIn) return Promise.reject(new Error('سجّل الدخول للمحل الأول'));
    if(navigator.onLine===false) return Promise.reject(new Error('مفيش نت. الحركات المحفوظة مستنية.'));
    var scope=this._scope();
    var startMark=self._mark;
    async function run() {
      // Pull first, so an already-committed operation isn't projected twice after a timeout.
      await self._pull(scope);
      var q=load(scope,emptyCloud()).queue.slice();
      for(var i=0;i<q.length;i++) {
        var op=q[i];
        try { await self.client.rpc('dakkana_apply',{p_op:op}); }
        catch(e) {
          if(e.status!==400 && e.status!==409 && e.status!==422) throw e;
          if(e.code && /^(PGRST|42(?!601))/.test(e.code)) throw e;
          var c=load(scope,emptyCloud());
          c.issues.push({op:op,error:e.message,time:Date.now()});
          c.queue=c.queue.filter(function(x){return x.id!==op.id;});
          self._save(scope,c);
        }
      }
      if(q.length) await self._pull(scope);
      self.state.error=''; self.state.online=true;
    }
    this._flight=(global.navigator.locks ? global.navigator.locks.request(scope,run) : run()).catch(function(e){
      self.state.error=e.message;
      self.state.online=!!e.status;
      throw e;
    }).finally(function(){self._flight=null;self._mark=startMark;self._update(true);});
    return this._flight;
  };
  SyncAdapter.prototype.start=function () {
    var self=this;
    if(this._timer) return;
    this.syncNow().catch(function(){});
    this._timer=setInterval(function(){
      if(navigator.onLine!==false && document.visibilityState!=='hidden') self.syncNow().catch(function(){});
    },this.pollMs);
  };
  SyncAdapter.prototype.stop=function () { clearInterval(this._timer);this._timer=null; };
  SyncAdapter.prototype.signIn=async function (email,password) {
    if(this.state.signedIn) throw new Error('اخرج من الحساب الحالي الأول');
    await this.client.signIn(email,password);
    try { await this._pull(this._scope()); }
    catch(e) { this.client._saveSession(null); throw e; }
    this.state.signedIn=true; this.state.online=true; this.state.error=''; this._update(); this.start();
  };
  SyncAdapter.prototype.signOut=async function () {
    this.stop(); clearTimeout(this._refresh); this._refresh=null;
    if(this._flight) await this._flight.catch(function(){});
    await this.client.signOut();
    this.state.signedIn=false; this.state.error=''; this.state.lastPull=0; this._update();
  };
  SyncAdapter.prototype.issueBackup=function () {
    var c=this._cache();
    return {pending:c.queue,issues:c.issues};
  };
  POS.SyncAdapter=SyncAdapter;
})(window);
