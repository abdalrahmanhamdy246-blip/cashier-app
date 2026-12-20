/* ============================================================
   app.js — كاشير البقالة
   ============================================================ */
(function () {
  'use strict';

  var Store = POSStore.Store, uid = POSStore.uid;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var State = {
    settings: { shopName: 'بقالة', cashierName: 'كاشير ١', currency: 'ج.م', phone: '', lowStock: 5, expiryDays: 30 },
    products: [], sales: [], returns: [], customers: [], payments: [], shifts: [],
    cart: [], view: 'sale', shift: null, reportRange: 'today', stockFilter: 'all', lastSale: null
  };

  /* ---------------- helpers ---------------- */
  function num(n) {
    var v = Math.round((Number(n) || 0) * 100) / 100;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function money(n) { return num(n) + ' ' + (State.settings.currency || 'ج.م'); }
  function shownCurrency(value) { var x=String(value||'ج.م'); return /^[\p{L}\p{Sc}. ]{1,12}$/u.test(x)?x:'ج.م'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function asciiDigits(value) {
    return String(value == null ? '' : value).replace(/[٠-٩۰-۹]/g,function(c){return String(c.charCodeAt(0)-(c<='٩'?1632:1776));});
  }
  function decimal(value) {
    var text=asciiDigits(value).trim().replace(/٬/g,'').replace(/٫/g,'.').replace(/−/g,'-');
    if (text.includes(',') && text.includes('.')) text=text.replace(/,/g,'');
    else if (text.includes(',')) text=text.replace(',','.');
    return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : NaN;
  }
  function startOfDay(t) { var d = new Date(t || Date.now()); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function arDate(t) {
    var d = new Date(t);
    var days = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function arTime(t) {
    var d = new Date(t), h = d.getHours(), m = ('0' + d.getMinutes()).slice(-2);
    var ap = h < 12 ? 'ص' : 'م'; h = h % 12; if (h === 0) h = 12;
    return h + ':' + m + ' ' + ap;
  }
  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function vibrate(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms || 12); } catch (e) {} } }

  /* ---------------- sheet ---------------- */
  function openSheet(html) {
    $('#sheet').innerHTML = html;
    $('#modal-root').classList.add('open');
  }
  function closeSheet() {
    $('#modal-root').classList.remove('open');
    $('#sheet').innerHTML = '';
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) closeSheet();
  });

  /* ---------------- data ---------------- */
  async function reload() {
    var res = await Promise.all([
      Store.all('products'), Store.all('sales'), Store.all('returns'),
      Store.all('customers'), Store.all('payments'), Store.all('shifts'), Store.getMeta()
    ]);
    State.products = res[0]; State.sales = res[1]; State.returns = res[2];
    State.customers = res[3]; State.payments = res[4]; State.shifts = res[5];
    var meta = res[6] || {};
    State.settings = Object.assign({
      shopName: 'بقالة', cashierName: sharedMode() ? '' : 'كاشير ١', currency: 'ج.م', phone: '',
      lowStock: 5, expiryDays: 30, seeded: false, counter: 1000
    }, meta.settings || {});
    State.settings.currency=shownCurrency(State.settings.currency);
    State.meta = meta;
    State.shift = State.shifts.filter(function (s) { return !s.closedAt && (!sharedMode() || s.deviceId === Store.adapter.deviceId); }).sort(function(a,b){return b.openedAt-a.openedAt;})[0] || null;
  }

  function sharedMode() { var st = syncState(); return !!(st && st.signedIn); }

  async function saveMeta(patch) {
    State.meta = Object.assign({}, State.meta, patch);
    await Store.setMeta(patch);
  }
  async function saveSettings(patch) {
    State.settings = Object.assign({}, State.settings, patch);
    await saveMeta({ settings: sharedMode() ? patch : State.settings });
  }

  /* ---------------- seeding ---------------- */
  var SEED = [
    ['لبن جهينة ١ لتر', '6221001123456', 'ألبان', 26, 30, 24, 6, ''],
    ['لبن المراعي ١ لتر', '6221001123463', 'ألبان', 28, 33, 12, 6, ''],
    ['جبنة رومي (كجم)', '6221001220017', 'ألبان', 185, 215, 4, 2, 'كجم'],
    ['جبنة بيضاء ٥٠٠ جم', '6221001220024', 'ألبان', 45, 56, 9, 3, ''],
    ['بيض (طبق ٣٠)', '6221001330019', 'ألبان', 150, 175, 7, 3, ''],
    ['عيش فينو ٥ أرغفة', '', 'مخبوزات', 5, 7.5, 30, 10, ''],
    ['أرز مصري (كجم)', '6221001440014', 'بقالة جافة', 28, 34, 40, 10, 'كجم'],
    ['سكر (كجم)', '6221001440021', 'بقالة جافة', 30, 36, 35, 10, 'كجم'],
    ['زيت عافية ١ لتر', '6221001550013', 'زيوت', 85, 99, 18, 6, ''],
    ['شاي العروسة ٢٥٠ جم', '6221001660012', 'مشروبات', 55, 68, 15, 5, ''],
    ['مكرونة إيطالية ٤٠٠ جم', '6221001770011', 'بقالة جافة', 18, 24, 26, 8, ''],
    ['صلصة طماطم ٣٢٠ جم', '6221001770028', 'بقالة جافة', 12, 16, 3, 6, ''],
    ['نسكافيه ٥٠ جم', '6221001880010', 'مشروبات', 60, 75, 8, 3, ''],
    ['مياه معدنية ١.٥ لتر', '6221001990019', 'مشروبات', 5, 7, 48, 12, ''],
    ['بيبسي ١ لتر', '6221001990026', 'مشروبات', 18, 25, 20, 6, ''],
    ['شيبسي كبير', '6221002000015', 'سناكس', 10, 15, 32, 10, ''],
    ['بسكويت شاي', '6221002000022', 'سناكس', 12, 18, 22, 8, ''],
    ['مسحوق غسيل ٢.٥ كجم', '6221002110014', 'منظفات', 180, 210, 5, 2, ''],
    ['صابون سائل ١ لتر', '6221002110021', 'منظفات', 40, 52, 6, 2, ''],
    ['مناديل ورقية', '6221002220013', 'منظفات', 20, 28, 14, 4, ''],
    ['تونة ١٤٠ جم', '6221002330012', 'معلبات', 40, 52, 11, 4, ''],
    ['فول مدمس ٤٠٠ جم', '6221002330029', 'معلبات', 14, 19, 25, 6, ''],
    ['حلاوة طحينية ٢٥٠ جم', '6221002440011', 'حلويات', 30, 40, 7, 3, ''],
    ['قهوة تركي ١٠٠ جم', '6221002550010', 'مشروبات', 70, 90, 9, 3, ''],
    ['عسل نحل ٥٠٠ جم', '6221002660019', 'حلويات', 120, 150, 4, 2, ''],
    ['شامبو ٤٠٠ مل', '6221002770018', 'عناية', 90, 115, 6, 2, ''],
    ['لانشون ٢٥٠ جم', '6221002880017', 'لحوم', 35, 45, 5, 2, ''],
    ['بطاريات AA', '6221002990016', 'متنوعة', 15, 22, 12, 4, '']
  ];

  async function seedIfEmpty() {
    if (State.settings.seeded) return;
    var now = Date.now();
    var expiryPlan = {
      '6221001123456': 12, '6221001330019': 20, '6221001220024': 45,
      '6221002880017': 6, '6221001990026': 120
    };
    var docs = SEED.map(function (row, i) {
      var expDays = expiryPlan[row[1]];
      return {
        id: uid('p'), name: row[0], barcode: row[1], category: row[2],
        buyPrice: row[3], sellPrice: row[4], stock: row[5], minStock: row[6],
        unit: row[7] || 'قطعة', expiry: expDays ? new Date(now + expDays * 864e5).toISOString().slice(0, 10) : '',
        createdAt: now, sort: i
      };
    });
    await Store.putMany('products', docs);
    await saveSettings({ seeded: true });
  }

  /* ================= SALE ================= */
  function round3(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }
  function qty3(n) {
    var v = Math.round((Number(n) || 0) * 1000) / 1000;
    return v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  }
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  var WEIGHT_UNITS = ['كجم', 'جرام', 'نصف كجم', 'ربع كجم', 'لتر'];

  function productUnits(p) {
    var list = [{ name: p.unit || 'قطعة', factor: 1, price: Number(p.sellPrice) || 0 }];
    (p.units || []).forEach(function (u) {
      if (u && u.name && Number(u.factor) > 0) {
        list.push({ name: u.name, factor: Number(u.factor), price: Number(u.price) || 0 });
      }
    });
    return list;
  }
  function isWeightUnit(name) { return WEIGHT_UNITS.indexOf(name) >= 0; }

  /* إجمالي السطر مع مراعاة عرض الكمية (اشتري N بـ X) */
  function lineTotal(l) {
    var qty = Number(l.qty) || 0, price = Number(l.price) || 0;
    var off = l.offer;
    if (off && Number(off.qty) > 0 && Number(off.price) > 0 && !isWeightUnit(l.unitName)) {
      var n = Number(off.qty);
      var bundles = Math.floor(qty / n);
      var rest = qty - bundles * n;
      return round2(bundles * Number(off.price) + rest * price);
    }
    return round2(qty * price);
  }
  function lineHasOffer(l) {
    var off = l.offer;
    return !!(off && Number(off.qty) > 0 && Number(l.qty) >= Number(off.qty) && !isWeightUnit(l.unitName));
  }
  function lineBuy(l) { return round2((Number(l.buyPrice) || 0) * (Number(l.qty) || 0)); }

  function cartTotals() {
    var sub = 0, qty = 0;
    State.cart.forEach(function (l) { sub += lineTotal(l); qty += Number(l.qty) || 0; });
    return { subtotal: round2(sub), qty: Math.round(qty * 1000) / 1000 };
  }
  function findProduct(id) {
    for (var i = 0; i < State.products.length; i++) if (State.products[i].id === id) return State.products[i];
    return null;
  }
  function byBarcode(code) {
    code = String(code || '').trim();
    if (!code) return null;
    for (var i = 0; i < State.products.length; i++) {
      if (State.products[i].barcode && String(State.products[i].barcode).trim() === code) return State.products[i];
    }
    return null;
  }
  function inCartBase(productId) {
    var b = 0;
    State.cart.forEach(function (l) {
      if (l.productId === productId) b += (Number(l.qty) || 0) * (Number(l.factor) || 1);
    });
    return b;
  }

  function addToCart(product, opts) {
    opts = opts || {};
    if (!product) return;
    var units = productUnits(product);
    var unit = null;
    if (opts.unit) {
      for (var i = 0; i < units.length; i++) if (units[i].name === opts.unit) unit = units[i];
    } else if (units.length > 1 && !opts.skipUnitChoice) {
      openUnitSheet(product);
      return;
    } else {
      unit = units[0];
    }
    if (!unit) return;
    if (opts.qty == null && isWeightUnit(unit.name)) { openWeightSheet(product, unit); return; }

    var qty = round3(Number(opts.qty) || 1);
    var factor = Number(unit.factor) || 1;
    var stock = Number(product.stock) || 0;
    if (inCartBase(product.id) + qty * factor > stock + 1e-9) {
      toast('المتاح في المخزون: ' + qty3(stock) + ' ' + (product.unit || 'قطعة'));
      return;
    }
    var line = null;
    for (var j = 0; j < State.cart.length; j++) {
      if (State.cart[j].productId === product.id && State.cart[j].unitName === unit.name) line = State.cart[j];
    }
    if (line) line.qty = round3(line.qty + qty);
    else State.cart.push({
      productId: product.id, name: product.name, price: unit.price,
      buyPrice: round2((Number(product.buyPrice) || 0) * factor),
      qty: qty, unitName: unit.name, factor: factor, offer: product.offer || null
    });
    vibrate(10);
    renderCart();
    var s = $('#saleSearch'); if (s) s.value = '';
    renderSaleResults('');
  }

  function changeQty(index, delta) {
    var l=State.cart[index]; if(!l) return;
    var p=findProduct(l.productId), step=isWeightUnit(l.unitName)?0.25:1;
    var next=round3(l.qty+delta*step);
    if(next<=0) State.cart.splice(index,1);
    else if(!p || inCartBase(l.productId)-l.qty*l.factor+next*l.factor>Number(p.stock)+1e-9) {
      toast('المتاح في المخزون: ' + qty3(p ? p.stock : 0));
    } else l.qty=next;
    renderCart();
  }

  function renderCart() {
    var box = $('#cartList'), t = cartTotals();
    if (!State.cart.length) {
      box.innerHTML = '<div class="cart-empty">الفاتورة فاضية — امسح باركود أو دوس على صنف من فوق</div>';
    } else {
      box.innerHTML = State.cart.map(function (l,index) {
        var weighted = isWeightUnit(l.unitName);
        var meta = num(l.price) + ' × ' + qty3(l.qty) + ' ' + esc(l.unitName || 'قطعة');
        if (lineHasOffer(l)) meta += ' · <span style="color:var(--ok);font-weight:800">عرض ' + esc(l.offer.qty) + ' بـ ' + num(l.offer.price) + '</span>';
        return '<div class="line">' +
          '<div class="l-main"><div class="l-name">' + esc(l.name) + '</div>' +
          '<div class="l-meta">' + meta + '</div></div>' +
          '<div class="l-total mono">' + money(lineTotal(l)) + '</div>' +
          '<div class="stepper">' +
          '<button data-qty="' + index + '" data-d="-1">−</button>' +
          '<button class="qty" data-editqty="' + index + '" style="background:none;padding:0;min-width:38px">' + qty3(l.qty) + '</button>' +
          '<button data-qty="' + index + '" data-d="1">+</button>' +
          '</div>' +
          '<button class="del" data-del="' + index + '">حذف</button>' +
          '</div>';
      }).join('');
    }
    $('#cartTotal').textContent = money(t.subtotal);
    $('#cartItems').textContent = t.qty ? qty3(t.qty) + ' وحدة · ' + State.cart.length + ' صنف' : 'الفاتورة فاضية';
    $('#cartCount').textContent = State.cart.length ? State.cart.length + ' صنف' : 'فاضية';
    $('#payBtn').disabled = !State.cart.length;
  }

  /* ---------- اختيار الوحدة ---------- */
  function openUnitSheet(product) {
    var units = productUnits(product);
    openSheet(
      '<div class="sheet-head"><h3>' + esc(product.name) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">اختار الوحدة — المتاح ' + qty3(product.stock) + ' ' + esc(product.unit || 'قطعة') + '</p>' +
      units.map(function (u) {
        return '<button class="row" data-unit="' + esc(u.name) + '" style="width:100%;text-align:right">' +
          '<div class="grow"><div class="n">' + esc(u.name) + '</div>' +
          '<div class="m">' + (u.factor > 1 ? 'الوحدة = ' + num(u.factor) + ' ' + esc(product.unit) : 'الوحدة الأساسية') + '</div></div>' +
          '<div class="end"><b>' + money(u.price) + '</b></div></button>';
      }).join('') +
      '</div>'
    );
    $$('[data-unit]').forEach(function (b) {
      b.addEventListener('click', function () {
        closeSheet();
        addToCart(product, { unit: b.dataset.unit, skipUnitChoice: true });
      });
    });
  }

  /* ---------- البيع بالوزن ---------- */
  function openWeightSheet(product, unit, original) {
    var price = Number(unit.price) || 0;
    openSheet(
      '<div class="sheet-head"><h3>البيع بالوزن — ' + esc(product.name) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">سعر الوحدة (' + esc(unit.name) + '): ' + money(price) + ' · المتاح ' + qty3(product.stock) + ' ' + esc(product.unit || 'قطعة') + '</p>' +
      '<div class="field2">' +
      '<div class="field"><label>الوزن (' + esc(unit.name) + ')</label><input id="wQty" inputmode="decimal" value="' + (original ? original.qty : 1) + '" /></div>' +
      '<div class="field"><label>أو المبلغ المطلوب</label><input id="wAmt" inputmode="decimal" placeholder="ج.م" /></div>' +
      '</div>' +
      '<div class="quick-amt">' +
      [0.25, 0.5, 1, 2].map(function (v) { return '<button data-w="' + v + '">' + v + ' ' + esc(unit.name) + '</button>'; }).join('') +
      [10, 20, 50].map(function (v) { return '<button data-a="' + v + '">' + v + ' ج.م</button>'; }).join('') +
      '</div>' +
      '<div class="card" style="text-align:center;margin-top:10px">' +
      '<span class="k tiny muted">الإجمالي</span><div class="big-num" id="wTotal">0</div></div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="wAdd">أضف للفاتورة</button></div>'
    );

    var q = $('#wQty'), amt = $('#wAmt'), out = $('#wTotal');
    function paint(qty) {
      var v = round3(qty);
      out.textContent = money(round2(v * price));
      return v;
    }
    q.addEventListener('input', function () {
      var v = decimal(q.value || 0) || 0;
      amt.value = price > 0 ? String(round2(v * price)) : '';
      paint(v);
    });
    amt.addEventListener('input', function () {
      var v = decimal(amt.value || 0) || 0;
      var qty = price > 0 ? round3(v / price) : 0;
      q.value = String(qty);
      paint(qty);
    });
    $$('[data-w]').forEach(function (b) {
      b.addEventListener('click', function () {
        q.value = b.dataset.w;
        q.dispatchEvent(new Event('input'));
      });
    });
    $$('[data-a]').forEach(function (b) {
      b.addEventListener('click', function () {
        amt.value = b.dataset.a;
        amt.dispatchEvent(new Event('input'));
      });
    });
    paint(original ? original.qty : 1);
    $('#wAdd').addEventListener('click', function () {
      var qty = decimal(q.value || 0) || 0;
      if (qty <= 0) { toast('اكتب الوزن أو المبلغ'); return; }
      var current=findProduct(product.id);
      var other=inCartBase(product.id)-(original ? original.qty*original.factor : 0);
      if(!current || other+qty*unit.factor>Number(current.stock)+1e-9) { toast('الكمية مش متاحة في المخزون'); return; }
      if(original) { original.qty=round3(qty); renderCart(); }
      else addToCart(current,{unit:unit.name,qty:qty,skipUnitChoice:true});
      closeSheet();
    });
  }

  function renderSaleResults(q) {
    var box = $('#saleResults');
    q = String(q || '').trim();
    if (!q) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var lower = q.toLowerCase();
    var hits = State.products.filter(function (p) {
      return (p.name && p.name.toLowerCase().indexOf(lower) >= 0) ||
        (p.barcode && String(p.barcode).indexOf(q) >= 0) ||
        (p.category && p.category.toLowerCase().indexOf(lower) >= 0);
    }).slice(0, 12);
    if (!hits.length) {
      box.innerHTML = '<div class="empty">مفيش صنف بالاسم ده. <button class="link" id="addFromSearch">ضيف صنف جديد</button></div>';
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = hits.map(function (p) {
      return '<div class="r" data-add="' + esc(p.id) + '">' +
        '<div><div class="n" style="font-weight:700">' + esc(p.name) + '</div>' +
        '<div class="m tiny muted">' + esc(p.barcode || 'بدون باركود') + ' · متاح ' + qty3(p.stock) + '</div></div>' +
        '<div style="text-align:left"><b>' + money(p.sellPrice) + '</b></div>' +
        '</div>';
    }).join('');
    box.classList.remove('hidden');
  }

  function renderQuick() {
    var qty = {};
    State.sales.forEach(function (s) {
      (s.items || []).forEach(function (i) { qty[i.productId] = (qty[i.productId] || 0) + i.qty; });
    });
    var chosen = (State.settings.quickIds || []).map(findProduct).filter(Boolean);
    var list = chosen.length ? chosen : State.products.slice().sort(function (a, b) {
      var qa = qty[a.id] || 0, qb = qty[b.id] || 0;
      if (qb !== qa) return qb - qa;
      return (a.sort || 0) - (b.sort || 0);
    }).slice(0, 12);
    $('#quickGrid').innerHTML = list.map(function (p) {
      return '<button class="tile" data-add="' + esc(p.id) + '">' +
        '<span class="t-name">' + esc(p.name) + '</span>' +
        '<span class="t-price">' + money(p.sellPrice) + '</span>' +
        '<span class="t-stock">' + (p.stock > 0 ? 'متاح ' + qty3(p.stock) : 'خلص') + '</span>' +
        '</button>';
    }).join('');
  }

  /* ---------------- checkout ---------------- */
  function openPaySheet(opts) {
    opts = opts || {};
    var t = cartTotals();
    var customers = State.customers.slice().sort(function (a, b) { return (b.balance || 0) - (a.balance || 0); });
    openSheet(
      '<div class="sheet-head"><h3>الدفع</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:12px"><span class="k tiny muted">الإجمالي المطلوب</span>' +
      '<div class="big-num">' + money(t.subtotal) + '</div>' +
      '<div class="tiny muted">' + t.qty + ' قطعة</div></div>' +
      '<div class="opt" id="payMethods">' +
      '<button class="on" data-method="cash">كاش</button>' +
      '<button data-method="wallet">محفظة</button>' +
      '<button data-method="credit">آجل</button>' +
      '</div>' +
      '<div id="cashPane">' +
      '<div class="field"><label>المبلغ المستلم</label><input id="paidInput" inputmode="decimal" value="' + t.subtotal + '" /></div>' +
      '<div class="quick-amt">' +
      [t.subtotal, 50, 100, 200, 500].filter(function (v, i, a) { return a.indexOf(v) === i; })
        .map(function (v) { return '<button data-amt="' + v + '">' + num(v) + '</button>'; }).join('') +
      '</div>' +
      '<div class="card" style="margin-top:10px;text-align:center"><span class="k tiny muted">الباقي للعميل</span>' +
      '<div class="big-num" id="changeOut">' + money(0) + '</div></div>' +
      '</div>' +
      '<div id="walletPane" class="hidden">' +
      '<div class="field"><label>نوع المحفظة</label><select id="walletType">' +
      '<option>فودافون كاش</option><option>انستاباي</option><option>اتصالات كاش</option><option>أورنج كاش</option><option>محفظة تانية</option>' +
      '</select></div>' +
      '<p class="tiny muted">اتأكد إن التحويل وصل قبل ما تسلّم الطلب.</p>' +
      '</div>' +
      '<div id="creditPane" class="hidden">' +
      (customers.length ?
        '<div class="field"><label>العميل</label><select id="creditCustomer">' +
        customers.map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.name) + (c.balance ? ' — عليه ' + money(c.balance) : '') + '</option>';
        }).join('') + '</select></div>' +
        '<button class="link" id="newCustomerFromPay">+ عميل جديد</button>'
        : '<p class="tiny muted">مفيش عملاء آجل لسه. ضيف عميل الأول.</p>' +
          '<button class="btn soft wide" id="newCustomerFromPay">إضافة عميل آجل</button>') +
      '</div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="confirmPay">تأكيد البيع</button></div>'
    );

    var method = (opts.method === 'credit') ? 'credit' : 'cash';
    if (method === 'credit') {
      $$('#payMethods button').forEach(function (x) { x.classList.toggle('on', x.dataset.method === 'credit'); });
      $('#cashPane').classList.add('hidden');
      $('#walletPane').classList.add('hidden');
      $('#creditPane').classList.remove('hidden');
    }
    if (opts.customerId) { var _selC = $('#creditCustomer'); if (_selC) _selC.value = opts.customerId; }
    function refreshCash() {
      var paid = decimal(($('#paidInput') || {}).value || 0) || 0;
      $('#changeOut').textContent = money(Math.max(0, paid - t.subtotal));
    }
    $('#paidInput').addEventListener('input', refreshCash);
    $$('#payMethods button').forEach(function (b) {
      b.addEventListener('click', function () {
        method = b.dataset.method;
        $$('#payMethods button').forEach(function (x) { x.classList.toggle('on', x === b); });
        $('#cashPane').classList.toggle('hidden', method !== 'cash');
        $('#walletPane').classList.toggle('hidden', method !== 'wallet');
        $('#creditPane').classList.toggle('hidden', method !== 'credit');
      });
    });
    $$('[data-amt]').forEach(function (b) {
      b.addEventListener('click', function () { $('#paidInput').value = b.dataset.amt; refreshCash(); });
    });
    $('#confirmPay').addEventListener('click', function () {
      var opts = { method: method, paid: t.subtotal, change: 0 };
      if (method === 'cash') {
        var paid = decimal($('#paidInput').value || 0) || 0;
        if (paid + 0.001 < t.subtotal) { toast('المبلغ المستلم أقل من الإجمالي'); return; }
        opts.paid = paid; opts.change = Math.round((paid - t.subtotal) * 100) / 100;
      }
      if (method === 'wallet') opts.note = ($('#walletType') || {}).value || '';
      if (method === 'credit') {
        var sel = $('#creditCustomer');
        if (!sel) { toast('ضيف عميل آجل الأول'); return; }
        opts.customerId = sel.value;
        var c=customers.find(function(x){return x.id===opts.customerId;});
        opts.customerName=c ? c.name : '';
        opts.customerPhone=c ? c.phone : '';
      }
      var button = $('#confirmPay');
      button.disabled = true;
      commitSale(opts).catch(function(e){ toast(e.message); }).finally(function(){ button.disabled = false; });
    });
    var nc = $('#newCustomerFromPay');
    if (nc) nc.addEventListener('click', function () { openCustomerSheet(null, true); });
  }

  var defaultCashiers=['كاشير ١','كاشير ٢','كاشير ٣'];
  function cashierNames() { return State.settings.cashierNames || defaultCashiers; }
  function activeCashier() { return State.shift ? State.shift.cashier : State.settings.cashierName; }
  function requireCashier() {
    if (!sharedMode() || activeCashier()) return true;
    closeSheet(); switchView('more'); $('#sharedCashier').focus(); toast('اختار اسم الكاشير من القائمة الأول');
    return false;
  }
  async function commitSale(opts) {
    if (!requireCashier()) return;
    var t = cartTotals();
    if (!t.qty) return;
    if (State.cart.some(function(l){var p=findProduct(l.productId);return !p || inCartBase(l.productId)>Number(p.stock)+1e-9;})) {
      toast('الكمية المتاحة اتغيرت. راجع السلة قبل حفظ الفاتورة.');
      return;
    }
    var now = Date.now();
    var shared = sharedMode();
    var nextNo=(State.settings.counter||1000)+1;
    var sale = {
      id: uid('sale'), no: shared ? Store.adapter.receiptNumber(now) : nextNo, ts: now,
      shiftId: State.shift ? State.shift.id : null, cashier: activeCashier(),
      items: State.cart.map(function (l) {
        return {
          productId: l.productId, name: l.name, qty: l.qty, price: l.price,
          unitName: l.unitName || 'قطعة', factor: l.factor || 1,
          offer: l.offer || null,
          buyPrice: l.buyPrice || 0, total: lineTotal(l)
        };
      }),
      subtotal: t.subtotal, discount: 0, total: t.subtotal,
      method: opts.method, paid: opts.paid, change: opts.change || 0,
      customerId: opts.customerId || null, customerName: opts.customerName || '', customerPhone: opts.customerPhone || '',
      note: opts.note || ''
    };
    await Store.commitMovement('sales',sale);
    if (shared) toast('الفاتورة محفوظة على الجهاز، وهتتزامن تلقائيًا');
    State.cart = [];
    await reload();
    closeSheet();
    renderAll();
    if (sale.method === 'cash' && sale.change > 0) showChangeScreen(sale);
    else showSaleDone(sale);
  }

  /* ---------- شاشة الباقي ---------- */
  var csTimer = null;
  function hideChangeScreen() {
    clearTimeout(csTimer);
    $('#change-screen').classList.remove('open');
  }
  function showChangeScreen(sale) {
    State.lastSale = sale;
    $('#csAmount').textContent = num(sale.change);
    $('#csSub').textContent = 'المدفوع ' + money(sale.paid) + ' · الفاتورة ' + money(sale.total) + ' · #' + sale.no;
    $('#change-screen').classList.add('open');
    clearTimeout(csTimer);
    csTimer = setTimeout(hideChangeScreen, 12000);
    $('#csDone').onclick = function (e) { e.stopPropagation(); hideChangeScreen(); switchView('sale'); $('#saleSearch').focus(); };
    $('#csPrint').onclick = function (e) { e.stopPropagation(); printReceipt(sale); };
    $('#csWa').onclick = function (e) { e.stopPropagation(); shareWhatsApp(sale); };
  }

  function showSaleDone(sale) {
    openSheet(
      '<div class="sheet-head"><h3>تم حفظ الفاتورة</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body" style="text-align:center">' +
      '<div style="width:62px;height:62px;border-radius:50%;background:var(--ok-l);display:grid;place-items:center;margin:0 auto">' +
      '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#15803d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></div>' +
      '<div class="big-num" style="margin-top:6px">' + money(sale.total) + '</div>' +
      '<p class="muted" style="margin:2px 0 14px">فاتورة رقم ' + esc(sale.no) + ' · ' + arTime(sale.ts) + '</p>' +
      (sale.change ? '<div class="card" style="margin-bottom:12px"><span class="k tiny muted">الباقي للعميل</span><div class="big-num">' + money(sale.change) + '</div></div>' : '') +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
      '<button class="btn soft" id="donePrint">طباعة</button>' +
      '<button class="btn soft" id="doneWa">واتساب</button>' +
      '<button class="btn soft" id="doneQr">QR</button>' +
      '<button class="btn" id="doneNew">فاتورة جديدة</button>' +
      '</div>' +
      '<button class="link" id="doneReturn" style="margin-top:14px">عمل مرتجع للفاتورة دي</button>' +
      '</div>'
    );
    $('#donePrint').addEventListener('click', function () { printReceipt(sale); });
    $('#doneWa').addEventListener('click', function () { shareWhatsApp(sale); });
    $('#doneQr').addEventListener('click', function () { showReceiptQR(sale); });
    $('#doneNew').addEventListener('click', function () { closeSheet(); $('#saleSearch').focus(); });
    $('#doneReturn').addEventListener('click', function () { openReturnSheet(sale); });
  }

  /* ================= STOCK ================= */
  var UNITS = ['قطعة', 'كجم', 'نصف كجم', 'ربع كجم', 'لتر', 'علبة', 'باكو', 'كرتونة', 'جرام', 'متر'];

  function productStatus(p) {
    var out = [];
    if (p.stock < 0) out.push('<span class="badge out">عجز مخزون</span>');
    else if (p.stock === 0) out.push('<span class="badge out">خلص</span>');
    else if (p.stock <= (p.minStock || 0)) out.push('<span class="badge low">قليل</span>');
    if (p.expiry) {
      var days = Math.ceil((new Date(p.expiry + 'T00:00:00').getTime() - startOfDay()) / 864e5);
      if (days < 0) out.push('<span class="badge exp">منتهي</span>');
      else if (days <= (State.settings.expiryDays || 30)) out.push('<span class="badge soon">ينتهي بعد ' + days + ' يوم</span>');
    }
    return out.join('');
  }
  function stockValue(p) { return Math.max(0,p.stock || 0) * (p.buyPrice || 0); }


  function renderStockSummary(list, q) {
    var buy = 0, sell = 0, qty = 0;
    list.forEach(function (p) {
      buy += stockValue(p);
      sell += (p.sellPrice || 0) * Math.max(0,p.stock || 0);
      qty += (p.stock || 0);
    });
    var names = { all: 'كل الأصناف', negative: 'عجز المخزون', low: 'قليل المخزون', out: 'اللي خلص', expiry: 'قرب ينتهي', dead: 'مش بيتحرك' };
    var scope = names[State.stockFilter] || 'كل الأصناف';
    var profit = sell - buy;
    $('#stockSummary').innerHTML =
      '<div class="grid">' +
      '<div><span class="k">إجمالي المخزون بسعر الشراء</span><b>' + money(buy) + '</b></div>' +
      '<div><span class="k">إجمالي المخزون بسعر البيع</span><b>' + money(sell) + '</b></div>' +
      '<div class="small"><span class="k">عدد الأصناف</span><b>' + list.length + '</b></div>' +
      '<div class="small"><span class="k">إجمالي الكميات</span><b>' + qty3(qty) + '</b></div>' +
      '</div>' +
      '<div class="scope"><span>الحساب على: ' + scope + (q ? ' · بحث «' + esc(q) + '»' : '') + '</span>' +
      '<span>لو اتباع كله: ' + money(profit) + '</span></div>';
  }

  function renderStock() {
    var chips = [['all', 'الكل'], ['negative','عجز المخزون'], ['low', 'قليل المخزون'], ['out', 'خلص'], ['expiry', 'قرب ينتهي'], ['dead', 'مش بيتحرك']];
    $('#stockChips').innerHTML = chips.map(function (c) {
      return '<button class="chip' + (State.stockFilter === c[0] ? ' on' : '') + '" data-filter="' + c[0] + '">' + c[1] + '</button>';
    }).join('');

    var q = ($('#stockSearch').value || '').trim().toLowerCase();
    var lastSale = {};
    State.sales.forEach(function (s) {
      (s.items || []).forEach(function (i) {
        if (!lastSale[i.productId] || s.ts > lastSale[i.productId]) lastSale[i.productId] = s.ts;
      });
    });
    var list = State.products.filter(function (p) {
      if (q && !((p.name || '').toLowerCase().indexOf(q) >= 0 ||
        (p.barcode || '').indexOf(q) >= 0 || (p.category || '').toLowerCase().indexOf(q) >= 0)) return false;
      if (State.stockFilter === 'negative') return p.stock < 0;
      if (State.stockFilter === 'low') return p.stock > 0 && p.stock <= (p.minStock || 0);
      if (State.stockFilter === 'out') return p.stock <= 0;
      if (State.stockFilter === 'expiry') {
        if (!p.expiry) return false;
        var d = Math.ceil((new Date(p.expiry + 'T00:00:00').getTime() - startOfDay()) / 864e5);
        return d <= (State.settings.expiryDays || 30);
      }
      if (State.stockFilter === 'dead') {
        var l = lastSale[p.id];
        return p.stock > 0 && (!l || l < Date.now() - 30 * 864e5);
      }
      return true;
    }).sort(function (a, b) {
      var ra = (a.stock <= 0 ? 0 : a.stock <= (a.minStock || 0) ? 1 : 2);
      var rb = (b.stock <= 0 ? 0 : b.stock <= (b.minStock || 0) ? 1 : 2);
      if (ra !== rb) return ra - rb;
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });

    renderStockSummary(list, q);

    if (!list.length) { $('#stockList').innerHTML = '<div class="empty">مفيش أصناف هنا</div>'; return; }
    $('#stockList').innerHTML = list.map(function (p) {
      return '<div class="row" data-product="' + esc(p.id) + '">' +
        '<div class="grow"><div class="n">' + esc(p.name) + productStatus(p) + '</div>' +
        '<div class="m">' + (p.category ? esc(p.category) + ' · ' : '') + 'شراء ' + num(p.buyPrice) + ' · بيع ' + num(p.sellPrice) +
        (p.barcode ? ' · ' + esc(p.barcode) : '') + '</div></div>' +
        '<div class="end"><b>' + qty3(p.stock) + ' ' + esc(p.unit || 'قطعة') + '</b>' +
        '<span class="m">' + money(stockValue(p)) + '</span></div>' +
        '</div>';
    }).join('');
  }

  function openProductSheet(product) {
    var p = product || { name: '', barcode: '', category: '', unit: 'قطعة', buyPrice: '', sellPrice: '', stock: 0, minStock: 5, expiry: '', note: '' };
    var cats = {};
    State.products.forEach(function (x) { if (x.category) cats[x.category] = 1; });
    openSheet(
      '<div class="sheet-head"><h3>' + (product ? 'تعديل صنف' : 'صنف جديد') + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="field"><label>اسم الصنف</label><input id="pName" value="' + esc(p.name) + '" placeholder="مثال: لبن جهينة ١ لتر" /></div>' +
      '<div class="field"><label>الباركود</label>' +
      '<div style="display:flex;gap:6px"><input id="pBarcode" value="' + esc(p.barcode) + '" inputmode="numeric" placeholder="امسحه أو اكتبه" style="flex:1" />' +
      '<button class="icon-btn" id="pScan" style="width:44px;height:44px">▣</button></div></div>' +
      '<div class="field2">' +
      '<div class="field"><label>القسم</label><input id="pCategory" list="catList" value="' + esc(p.category) + '" placeholder="ألبان، بقالة…" />' +
      '<datalist id="catList">' + Object.keys(cats).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label>الوحدة اللي بيتباع بيها</label><select id="pUnit">' +
      UNITS.map(function (u) { return '<option' + (p.unit === u ? ' selected' : '') + '>' + u + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="field2">' +
      '<div class="field"><label>سعر الشراء (للوحدة)</label><input id="pBuy" inputmode="decimal" value="' + esc(p.buyPrice) + '" /></div>' +
      '<div class="field"><label>سعر البيع (للوحدة)</label><input id="pSell" inputmode="decimal" value="' + esc(p.sellPrice) + '" /></div>' +
      '</div>' +
      '<div class="field2">' +
      '<div class="field"><label>المخزون الحالي</label><input id="pStock" inputmode="decimal" value="' + esc(p.stock) + '" /></div>' +
      '<div class="field"><label>حد التنبيه</label><input id="pMin" inputmode="decimal" value="' + esc(p.minStock) + '" /></div>' +
      '</div>' +
      '<div class="field"><label>وحدات إضافية (كرتونة / علبة …)</label>' +
      '<div id="pUnits"></div>' +
      '<button type="button" class="link" id="pAddUnit">+ ضيف وحدة</button></div>' +
      '<div class="field2">' +
      '<div class="field"><label>عرض: اشتري</label><input id="pOfferQty" inputmode="numeric" value="' + esc(p.offer && p.offer.qty ? p.offer.qty : '') + '" placeholder="مثال: 3" /></div>' +
      '<div class="field"><label>بـ (ج.م)</label><input id="pOfferPrice" inputmode="decimal" value="' + esc(p.offer && p.offer.price ? p.offer.price : '') + '" placeholder="مثال: 100" /></div>' +
      '</div>' +
      '<div class="field"><label>تاريخ الانتهاء (اختياري)</label><input id="pExpiry" type="date" value="' + esc(p.expiry || '') + '" /></div>' +
      '<div class="card" id="pProfit" style="background:var(--brand-l);border-color:#cdeae6"></div>' +
      '</div>' +
      '<div class="sheet-foot">' +
      (product ? '<button class="btn danger" id="pDelete">حذف</button>' : '') +
      '<button class="btn" id="pSave" style="flex:1">حفظ</button></div>'
    );
    function readUnits() {
      var out = [];
      $$('#pUnits [data-unit-row]').forEach(function (row) {
        var nm = row.querySelector('[data-u-name]').value.trim();
        var fac = decimal(row.querySelector('[data-u-factor]').value || 0) || 0;
        var pr = decimal(row.querySelector('[data-u-price]').value || 0) || 0;
        if (nm && fac > 1) out.push({ name: nm, factor: fac, price: pr });
      });
      return out;
    }
    function unitRow(u) {
      u = u || { name: '', factor: '', price: '' };
      var d = document.createElement('div');
      d.setAttribute('data-unit-row', '1');
      d.style.cssText = 'display:grid;grid-template-columns:1.2fr .8fr .8fr 28px;gap:6px;margin-bottom:6px';
      d.innerHTML = '<input data-u-name placeholder="كرتونة" value="' + esc(u.name) + '" />' +
        '<input data-u-factor inputmode="numeric" placeholder="12" value="' + esc(u.factor) + '" title="كام وحدة أساسية" />' +
        '<input data-u-price inputmode="decimal" placeholder="سعر" value="' + esc(u.price) + '" />' +
        '<button type="button" class="close" style="width:28px;height:44px">✕</button>';
      d.querySelector('button').addEventListener('click', function () { d.remove(); });
      return d;
    }
    function readForm() {
      var oq = decimal($('#pOfferQty').value || 0) || 0;
      var op = decimal($('#pOfferPrice').value || 0) || 0;
      return {
        name: $('#pName').value.trim(), barcode: $('#pBarcode').value.trim(),
        category: $('#pCategory').value.trim(), unit: $('#pUnit').value,
        buyPrice: decimal($('#pBuy').value || 0) || 0, sellPrice: decimal($('#pSell').value || 0) || 0,
        stock: decimal($('#pStock').value || 0) || 0, minStock: decimal($('#pMin').value || 0) || 0,
        units: readUnits(),
        offer: (oq > 1 && op > 0) ? { qty: oq, price: op } : null,
        expiry: $('#pExpiry').value || '', note: p.note || ''
      };
    }
    function refreshProfit() {
      var f = readForm(), margin = f.sellPrice - f.buyPrice;
      var pct = f.buyPrice > 0 ? Math.round((margin / f.buyPrice) * 100) : 0;
      $('#pProfit').innerHTML = '<span class="k tiny muted">المكسب في الوحدة</span>' +
        '<b style="font-size:17px">' + money(margin) + '</b>' +
        '<span class="tiny muted"> (' + pct + '%) · قيمة المخزون ' + money(f.stock * f.buyPrice) + '</span>';
    }
    (p.units || []).forEach(function (u) { $('#pUnits').appendChild(unitRow(u)); });
    $('#pAddUnit').addEventListener('click', function () { $('#pUnits').appendChild(unitRow(null)); });
    ['pBuy', 'pSell', 'pStock'].forEach(function (id) { $('#' + id).addEventListener('input', refreshProfit); });
    refreshProfit();
    $('#pScan').addEventListener('click', function () {
      startScan(function (code) { $('#pBarcode').value = code; toast('تم قراءة الباركود'); });
    });
    $('#pSave').addEventListener('click', async function () {
      var f = readForm();
      if (!f.name) { toast('اكتب اسم الصنف'); return; }
      if (f.sellPrice <= 0) { toast('اكتب سعر البيع'); return; }
      var oldStock = Number(p.stock) || 0;
      var delta = Math.round((f.stock - oldStock) * 1000) / 1000;
      var doc = Object.assign({}, p, f, {
        id: p.id || uid('p'), stock: oldStock,
        sort: p.sort || State.products.length, updatedAt: Date.now()
      });
      if (sharedMode()) {
        await Store.adapter.saveProduct(doc, product, delta);
      } else {
        await Store.put('products', doc);
        if (delta !== 0) await Store.adjustStock(doc.id, delta);
      }
      await reload(); renderAll(); closeSheet();
      toast(product ? 'تم تعديل الصنف' : 'تمت إضافة الصنف');
    });
    if (product) {
      $('#pDelete').addEventListener('click', function () {
        openConfirm('حذف الصنف؟', 'هيتشال من المخزون، والفواتير القديمة مش هتتأثر.', async function () {
          await Store.remove('products', product.id);
          await reload(); renderAll(); closeSheet(); toast('تم الحذف');
        });
      });
    }
  }

  function openProductDetail(id) {
    var p = findProduct(id);
    if (!p) return;
    var sold = 0, revenue = 0, lastTs = 0;
    State.sales.forEach(function (s) {
      (s.items || []).forEach(function (i) {
        if (i.productId === id) { sold += i.qty; revenue += i.total; if (s.ts > lastTs) lastTs = s.ts; }
      });
    });
    var margin = (p.sellPrice || 0) - (p.buyPrice || 0);
    openSheet(
      '<div class="sheet-head"><h3>' + esc(p.name) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="stats-line"><span>المخزون الحالي</span><b>' + qty3(p.stock) + ' ' + esc(p.unit) + '</b></div>' +
      '<div class="stats-line"><span>الوحدة</span><b>' + esc(p.unit) + '</b></div>' +
      (productUnits(p).length > 1 ? '<div class="stats-line"><span>وحدات تانية</span><b>' +
        productUnits(p).slice(1).map(function (u) { return esc(u.name) + ' (' + num(u.factor) + ') ' + num(u.price); }).join(' · ') + '</b></div>' : '') +
      (p.offer && p.offer.qty ? '<div class="stats-line"><span>عرض</span><b style="color:var(--ok)">' + p.offer.qty + ' بـ ' + money(p.offer.price) + '</b></div>' : '') +
      '<div class="stats-line"><span>سعر الشراء</span><b>' + money(p.buyPrice) + '</b></div>' +
      '<div class="stats-line"><span>سعر البيع</span><b>' + money(p.sellPrice) + '</b></div>' +
      '<div class="stats-line"><span>المكسب في الوحدة</span><b style="color:var(--ok)">' + money(margin) + '</b></div>' +
      '<div class="stats-line"><span>قيمة المخزون (شراء)</span><b>' + money(stockValue(p)) + '</b></div>' +
      '<div class="stats-line"><span>حد التنبيه</span><b>' + num(p.minStock) + ' ' + esc(p.unit) + '</b></div>' +
      '<div class="stats-line"><span>الباركود</span><b>' + esc(p.barcode || '—') + '</b></div>' +
      '<div class="stats-line"><span>القسم</span><b>' + esc(p.category || '—') + '</b></div>' +
      '<div class="stats-line"><span>تاريخ الانتهاء</span><b>' + (p.expiry ? esc(p.expiry) : '—') + '</b></div>' +
      '<div class="stats-line"><span>اتباع منه</span><b>' + num(sold) + ' ' + esc(p.unit) + '</b></div>' +
      '<div class="stats-line"><span>إيراد منه</span><b>' + money(revenue) + '</b></div>' +
      '<div class="stats-line"><span>آخر بيع</span><b>' + (lastTs ? arDate(lastTs) : 'لسه') + '</b></div>' +
      '</div>' +
      '<div class="card"><span class="k tiny muted">تعديل سريع للمخزون</span>' +
      '<div style="display:flex;gap:8px;margin-top:6px">' +
      '<button class="btn ghost" data-stock="-1" style="flex:1">− ١</button>' +
      '<button class="btn ghost" data-stock="1" style="flex:1">+ ١</button>' +
      '<button class="btn soft" id="stockIn" style="flex:1.4">توريد</button>' +
      '</div></div></div>' +
      '<div class="sheet-foot"><button class="btn ghost" id="pEdit" style="flex:1">تعديل البيانات</button>' +
      '<button class="btn" id="pAddToCart" style="flex:1">ضيفه للفاتورة</button></div>'
    );
    $$('[data-stock]').forEach(function (b) {
      b.addEventListener('click', async function () {
        await Store.adjustStock(p.id, Number(b.dataset.stock));
        await reload(); renderAll(); openProductDetail(p.id);
      });
    });
    $('#stockIn').addEventListener('click', function () {
      openSheet(
        '<div class="sheet-head"><h3>توريد مخزون</h3><button class="close" data-close="1">✕</button></div>' +
        '<div class="sheet-body"><div class="field"><label>الكمية الداخلة (' + esc(p.unit) + ')</label>' +
        '<input id="inQty" inputmode="decimal" placeholder="مثال: 24" /></div>' +
        '<div class="field"><label>سعر الشراء الجديد (اختياري)</label><input id="inPrice" inputmode="decimal" value="' + num(p.buyPrice) + '" /></div></div>' +
        '<div class="sheet-foot"><button class="btn wide" id="inSave">إضافة للمخزون</button></div>'
      );
      $('#inSave').addEventListener('click', async function () {
        var q = decimal($('#inQty').value || 0) || 0, pr = decimal($('#inPrice').value || 0) || 0;
        if (q <= 0) { toast('اكتب الكمية'); return; }
        await Store.adjustStock(p.id, q, pr > 0 ? pr : null);
        await reload(); renderAll(); closeSheet(); toast('تم التوريد');
      });
    });
    $('#pEdit').addEventListener('click', function () { openProductSheet(findProduct(p.id)); });
    $('#pAddToCart').addEventListener('click', function () { closeSheet(); addToCart(findProduct(p.id)); });
  }

  /* ================= STOCKTAKE ================= */
  function openStocktake() {
    var counts = {};
    function paint() {
      var q = ($('#stSearch') || {}).value || '';
      q = q.trim().toLowerCase();
      var list = State.products.filter(function (p) {
        return !q || (p.name || '').toLowerCase().indexOf(q) >= 0 || (p.barcode || '').indexOf(q) >= 0;
      }).sort(function (x, y) { return (x.name || '').localeCompare(y.name || '', 'ar'); });
      var changed = 0;
      $('#stList').innerHTML = list.map(function (p) {
        var c = counts[p.id];
        var diff = (c == null || c === '') ? null : round3(Number(c) - (Number(p.stock) || 0));
        if (diff != null && Math.abs(diff) > 1e-9) changed++;
        var badge = diff == null ? '<span class="muted tiny">—</span>'
          : (Math.abs(diff) < 1e-9 ? '<span class="badge ok">مطابق</span>'
            : '<span class="badge ' + (diff > 0 ? 'low' : 'out') + '">' + (diff > 0 ? '+' : '') + num(diff) + '</span>');
        return '<div class="row" style="padding:8px 10px">' +
          '<div class="grow"><div class="n" style="font-size:13px">' + esc(p.name) + '</div>' +
          '<div class="m">مسجل ' + qty3(p.stock) + ' ' + esc(p.unit || 'قطعة') + '</div></div>' +
          '<input data-count="' + esc(p.id) + '" inputmode="decimal" value="' + (c == null ? '' : c) + '" placeholder="—" ' +
          'style="width:74px;height:38px;border-radius:10px;border:1px solid var(--line);text-align:center" />' +
          '<div style="width:52px;text-align:center">' + badge + '</div></div>';
      }).join('') || '<div class="empty">مفيش أصناف</div>';
      $$('[data-count]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          counts[inp.dataset.count] = inp.value;
          var p = findProduct(inp.dataset.count);
          var v = inp.value === '' ? null : round3(Number(inp.value) - (Number(p.stock) || 0));
          var box = inp.parentNode.querySelector('.badge, .muted');
          if (box) {
            if (v == null) { box.outerHTML = '<span class="muted tiny">—</span>'; }
            else if (Math.abs(v) < 1e-9) { box.outerHTML = '<span class="badge ok">مطابق</span>'; }
            else { box.outerHTML = '<span class="badge ' + (v > 0 ? 'low' : 'out') + '">' + (v > 0 ? '+' : '') + num(v) + '</span>'; }
          }
          var n = 0;
          Object.keys(counts).forEach(function (k) {
            if (counts[k] !== '' && Math.abs(Number(counts[k]) - (Number((findProduct(k) || {}).stock) || 0)) > 1e-9) n++;
          });
          $('#stApply').textContent = n ? 'تطبيق الجرد (' + n + ')' : 'تطبيق الجرد';
        });
      });
      $('#stApply').textContent = changed ? 'تطبيق الجرد (' + changed + ')' : 'تطبيق الجرد';
    }

    openSheet(
      '<div class="sheet-head"><h3>جرد سريع</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="searchrow"><input id="stSearch" placeholder="امسح الباركود أو اكتب اسم الصنف…" /></div>' +
      '<p class="tiny muted" style="margin-top:0">اكتب الكمية اللي عدّيتها، والتطبيق يقولك الفرق ويظبط المخزون.</p>' +
      '<div id="stList"></div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="stApply">تطبيق الجرد</button></div>'
    );
    paint();
    $('#stSearch').addEventListener('input', paint);
    $('#stApply').addEventListener('click', async function () {
      var n = 0;
      for (var i = 0; i < State.products.length; i++) {
        var p = State.products[i];
        var c = counts[p.id];
        if (c === undefined || c === '') continue;
        var diff = round3(Number(c) - (Number(p.stock) || 0));
        if (Math.abs(diff) < 1e-9) continue;
        await Store.adjustStock(p.id, diff);
        n++;
      }
      await reload(); renderAll(); closeSheet();
      toast(n ? 'تم ظبط ' + n + ' صنف' : 'مفيش فروق');
    });
  }

  /* ================= QUICK TILES ================= */
  function openQuickTiles() {
    var ids = (State.settings.quickIds || []).slice();
    if (!ids.length) {
      ids = $$('#quickGrid [data-add]').map(function (b) { return b.dataset.add; });
    }
    function paint() {
      var chosen = ids.map(findProduct).filter(Boolean);
      var rest = State.products.filter(function (p) { return ids.indexOf(p.id) < 0; })
        .sort(function (x, y) { return (x.name || '').localeCompare(y.name || '', 'ar'); });
      $('#qtChosen').innerHTML = chosen.length ? chosen.map(function (p, i) {
        return '<div class="row" style="padding:8px 10px">' +
          '<div class="grow"><div class="n" style="font-size:13px">' + esc(p.name) + '</div>' +
          '<div class="m">' + money(p.sellPrice) + '</div></div>' +
          '<div style="display:flex;gap:4px">' +
          '<button data-up="' + esc(p.id) + '" style="width:32px;height:32px;border-radius:9px;background:#eef2f5">↑</button>' +
          '<button data-down="' + esc(p.id) + '" style="width:32px;height:32px;border-radius:9px;background:#eef2f5">↓</button>' +
          '<button data-remove="' + esc(p.id) + '" style="width:32px;height:32px;border-radius:9px;background:var(--danger-l);color:var(--danger)">✕</button>' +
          '</div></div>';
      }).join('') : '<div class="empty">مفيش أزرار مختارة</div>';
      $('#qtRest').innerHTML = rest.slice(0, 200).map(function (p) {
        return '<div class="row" data-addq="' + esc(p.id) + '" style="padding:8px 10px">' +
          '<div class="grow"><div class="n" style="font-size:13px">' + esc(p.name) + '</div>' +
          '<div class="m">' + money(p.sellPrice) + '</div></div><div class="end">+</div></div>';
      }).join('');
      $$('[data-addq]').forEach(function (el) {
        el.addEventListener('click', function () {
          if (ids.length >= 12) { toast('الحد ١٢ زرار'); return; }
          ids.push(el.dataset.addq); paint();
        });
      });
      $$('[data-remove]').forEach(function (b) {
        b.addEventListener('click', function () { ids = ids.filter(function (x) { return x !== b.dataset.remove; }); paint(); });
      });
      $$('[data-up]').forEach(function (b) {
        b.addEventListener('click', function () {
          var i = ids.indexOf(b.dataset.up);
          if (i > 0) { ids.splice(i - 1, 0, ids.splice(i, 1)[0]); paint(); }
        });
      });
      $$('[data-down]').forEach(function (b) {
        b.addEventListener('click', function () {
          var i = ids.indexOf(b.dataset.down);
          if (i >= 0 && i < ids.length - 1) { ids.splice(i + 1, 0, ids.splice(i, 1)[0]); paint(); }
        });
      });
    }
    openSheet(
      '<div class="sheet-head"><h3>أزرار البيع السريعة</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">اختار الأصناف اللي عايزها تظهر كبيرة في شاشة البيع، ورتّبها بالأسهم. الحد ١٢.</p>' +
      '<div class="section-head" style="margin-top:0"><span>المختار</span><span class="muted tiny">بالترتيب</span></div>' +
      '<div id="qtChosen"></div>' +
      '<div class="section-head"><span>باقي الأصناف</span></div>' +
      '<div id="qtRest"></div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="qtSave">حفظ</button></div>'
    );
    paint();
    $('#qtSave').addEventListener('click', async function () {
      await saveSettings({ quickIds: ids });
      renderAll(); closeSheet();
      toast('تم حفظ الأزرار');
    });
  }

  /* ================= DAY SUMMARY ================= */
  function openDaySummary() {
    var d = reportData('today');
    var top = d.byProduct.slice(0, 5);
    var low = State.products.filter(function (p) { return (Number(p.stock) || 0) <= (p.minStock || 0); });
    var exp = State.products.filter(function (p) {
      if (!p.expiry) return false;
      var days = Math.ceil((new Date(p.expiry + 'T00:00:00').getTime() - startOfDay()) / 864e5);
      return days <= (State.settings.expiryDays || 30);
    });
    var sh = State.shift ? shiftTotals(State.shift) : null;
    openSheet(
      '<div class="sheet-head"><h3>ملخص ' + arDate(Date.now()) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="cards2">' +
      '<div class="kpi"><span class="k">المبيعات</span><span class="v">' + money(d.net) + '</span><span class="tiny muted">' + d.count + ' فاتورة</span></div>' +
      '<div class="kpi good"><span class="k">المكسب التقريبي</span><span class="v">' + money(d.profit) + '</span><span class="tiny muted">بعد المرتجعات</span></div>' +
      '</div>' +
      '<div class="card" style="margin-top:10px">' +
      '<div class="stats-line"><span>كاش</span><b>' + money(d.cash) + '</b></div>' +
      '<div class="stats-line"><span>محفظة</span><b>' + money(d.wallet) + '</b></div>' +
      '<div class="stats-line"><span>آجل (اتسجل على العملاء)</span><b>' + money(d.credit) + '</b></div>' +
      '<div class="stats-line"><span>دفعات آجل اتحصلت</span><b>' + money(d.paymentsTotal) + '</b></div>' +
      '<div class="stats-line"><span>مرتجعات</span><b>' + money(d.returnsTotal) + '</b></div>' +
      '</div>' +
      '<div class="section-head"><span>أعلى ٥ أصناف</span></div>' +
      (top.length ? top.map(function (i) {
        return '<div class="stats-line"><span>' + esc(i.name) + '</span><b>' + num(i.qty) + ' · ' + money(i.revenue) + '</b></div>';
      }).join('') : '<div class="empty">مفيش مبيعات النهاردة</div>') +
      '<div class="section-head"><span>محتاج انتباهك</span></div>' +
      '<div class="card">' +
      '<div class="stats-line"><span>أصناف وصلت للحد الأدنى</span><b style="color:var(--warn)">' + low.length + '</b></div>' +
      '<div class="stats-line"><span>أصناف قرب تنتهي</span><b style="color:var(--danger)">' + exp.length + '</b></div>' +
      (sh ? '<div class="stats-line"><span>المفروض في الدرج</span><b>' + money(sh.expected) + '</b></div>' : '') +
      '</div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn ghost" data-close="1" style="flex:1">تمام</button></div>'
    );
  }

  /* ================= CREDIT ================= */
  function customerBalance(c) { return Math.round((c.balance || 0) * 100) / 100; }

  function renderCredit() {
    var total = 0;
    State.customers.forEach(function (c) { total += customerBalance(c); });
    $('#creditTotal').textContent = money(total);
    $('#creditCount').textContent = State.customers.length + ' عميل · ' +
      State.customers.filter(function (c) { return customerBalance(c) > 0; }).length + ' عليهم فلوس';
    var q = ($('#creditSearch').value || '').trim().toLowerCase();
    var list = State.customers.filter(function (c) {
      return !q || (c.name || '').toLowerCase().indexOf(q) >= 0 || (c.phone || '').indexOf(q) >= 0;
    }).sort(function (a, b) { return customerBalance(b) - customerBalance(a); });
    if (!list.length) {
      $('#creditList').innerHTML = '<div class="empty">مفيش عملاء لسه — اضغط «+ عميل» تحت</div>';
      return;
    }
    $('#creditList').innerHTML = list.map(function (c) {
      var bal = customerBalance(c);
      return '<div class="row" data-customer="' + esc(c.id) + '">' +
        '<div class="grow"><div class="n">' + esc(c.name) + '</div>' +
        '<div class="m">' + esc(c.phone || 'بدون رقم') + '</div></div>' +
        '<div class="end"><b style="color:' + (bal > 0 ? 'var(--danger)' : 'var(--ok)') + '">' + money(bal) + '</b>' +
        '<span class="m">' + (bal > 0 ? 'عليه' : 'مسدد') + '</span></div></div>';
    }).join('');
  }

  function openCustomerSheet(customer, thenPay) {
    var c = customer || { name: '', phone: '', balance: 0, note: '' };
    openSheet(
      '<div class="sheet-head"><h3>' + (customer ? 'تعديل عميل' : 'عميل آجل جديد') + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="field"><label>الاسم</label><input id="cName" value="' + esc(c.name) + '" placeholder="مثال: عم سيد" /></div>' +
      '<div class="field"><label>التليفون</label><input id="cPhone" inputmode="tel" value="' + esc(c.phone) + '" placeholder="01xxxxxxxxx" /></div>' +
      '<div class="field"><label>رصيد سابق عليه (لو فيه)</label><input id="cBal" inputmode="decimal" value="' + num(c.balance) + '" /></div>' +
      '<div class="field"><label>ملاحظات</label><input id="cNote" value="' + esc(c.note) + '" /></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="cSave">حفظ</button></div>'
    );
    $('#cSave').addEventListener('click', async function () {
      var name = $('#cName').value.trim();
      if (!name) { toast('اكتب اسم العميل'); return; }
      var doc = Object.assign({}, c, {
        id: c.id || uid('c'), name: name, phone: $('#cPhone').value.trim(),
        balance: decimal($('#cBal').value || 0) || 0, note: $('#cNote').value.trim(), updatedAt: Date.now()
      });
      if (sharedMode()) {
        doc._balanceBase = Number(c.balance)||0;
        doc._balanceTouched = !c.id || doc.balance !== doc._balanceBase;
        doc._editBase = c.id ? c : null;
      }
      await Store.put('customers', doc);
      await reload(); renderAll(); closeSheet();
      toast('تم الحفظ');
      if (thenPay) openPaySheet({ method: 'credit', customerId: doc.id });
    });
  }

  function openCustomerDetail(id) {
    var c = State.customers.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var lines = [];
    State.sales.forEach(function (s) {
      if (s.customerId === id) lines.push({ ts: s.ts, label: 'فاتورة آجل #' + s.no, amount: s.total });
    });
    State.returns.forEach(function(r){ if(r.refundMethod === 'credit' && r.customerId === id) lines.push({ts:r.ts,label:'مرتجع آجل #'+r.saleNo,amount:-r.total}); });
    State.payments.forEach(function (p) {
      if (p.customerId === id) lines.push({ ts: p.ts, label: 'دفعة (' + (p.method === 'wallet' ? 'محفظة' : 'كاش') + ')', amount: -p.amount });
    });
    lines.sort(function (a, b) { return b.ts - a.ts; });
    openSheet(
      '<div class="sheet-head"><h3>' + esc(c.name) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px;text-align:center">' +
      '<span class="k tiny muted">عليه دلوقتي</span><div class="big-num" style="color:var(--danger)">' + money(customerBalance(c)) + '</div>' +
      '<div class="tiny muted">' + esc(c.phone || 'بدون رقم') + '</div></div>' +
      '<div style="display:flex;gap:8px;margin-bottom:12px">' +
      '<button class="btn soft" id="cPay" style="flex:1">تسجيل دفعة</button>' +
      '<button class="btn ghost" id="cWa" style="flex:1">تذكير واتساب</button>' +
      '</div>' +
      '<div class="section-head" style="margin-top:0"><span>كشف الحساب</span></div>' +
      (lines.length ? lines.map(function (l) {
        return '<div class="row" style="padding:8px 10px"><div class="grow"><div class="n" style="font-size:13px">' + esc(l.label) + '</div>' +
          '<div class="m">' + arDate(l.ts) + ' · ' + arTime(l.ts) + '</div></div>' +
          '<div class="end"><b style="color:' + (l.amount > 0 ? 'var(--danger)' : 'var(--ok)') + '">' +
          (l.amount > 0 ? '+' : '') + money(l.amount) + '</b></div></div>';
      }).join('') : '<div class="empty">مفيش حركات لسه</div>') +
      '</div>' +
      '<div class="sheet-foot"><button class="btn ghost" id="cEdit" style="flex:1">تعديل</button>' +
      '<button class="btn" id="cNewSale" style="flex:1">فاتورة آجل</button></div>'
    );
    $('#cPay').addEventListener('click', function () { openPaymentInSheet(c); });
    $('#cEdit').addEventListener('click', function () { openCustomerSheet(c); });
    $('#cNewSale').addEventListener('click', function () {
      closeSheet(); switchView('sale'); toast('ضيف الأصناف وبعدين اختار «آجل» في الدفع');
    });
    $('#cWa').addEventListener('click', function () {
      var bal = customerBalance(c);
      var txt = 'السلام عليكم ' + c.name + '،\nحسابك عند ' + (State.settings.shopName || 'المحل') + ' عليه ' + money(bal) + '.\nشكرًا لتعاملك معانا 🌿';
      var phone = (c.phone || '').replace(/[^0-9]/g, '');
      if (phone && phone.indexOf('0') === 0) phone = '20' + phone.slice(1);
      window.open('https://wa.me/' + (phone || '') + '?text=' + encodeURIComponent(txt), '_blank', 'noopener,noreferrer');
    });
  }

  function openPaymentInSheet(c) {
    var bal = customerBalance(c);
    openSheet(
      '<div class="sheet-head"><h3>تسجيل دفعة — ' + esc(c.name) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px"><span class="k tiny muted">الرصيد الحالي</span><div class="big-num">' + money(bal) + '</div></div>' +
      '<div class="field"><label>المبلغ المدفوع</label><input id="payAmt" inputmode="decimal" value="' + num(bal) + '" /></div>' +
      '<div class="opt" id="payMethod"><button class="on" data-m="cash">كاش</button><button data-m="wallet">محفظة</button></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="paySave">تسجيل الدفعة</button></div>'
    );
    var method = 'cash';
    $$('#payMethod button').forEach(function (b) {
      b.addEventListener('click', function () {
        method = b.dataset.m;
        $$('#payMethod button').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
    });
    $('#paySave').addEventListener('click', async function () {
      if (!requireCashier()) return;
      var amt = round2(decimal($('#payAmt').value || 0) || 0);
      if (amt <= 0) { toast('اكتب المبلغ'); return; }
      var btn=$('#paySave');btn.disabled=true;
      try{
        await Store.commitMovement('payments',{
          id:uid('pay'),ts:Date.now(),customerId:c.id,customerName:c.name,
          amount:amt,method:method,shiftId:State.shift?State.shift.id:null,cashier:activeCashier()
        });
      }catch(e){btn.disabled=false;toast(e.message);return;}
      await reload(); renderAll();
      openCustomerDetail(c.id);
      toast('تم تسجيل الدفعة');
    });
  }

  /* ================= SHIFT ================= */
  function shiftTotals(shift,from,to) {
    var out = { cashSales: 0, walletSales: 0, creditSales: 0, returnsCash: 0, paymentsCash: 0, count: 0, total: 0 };
    if (!shift) return out;
    function within(ts){return from==null || (ts>=from&&ts<to);}
    State.sales.forEach(function (s) {
      if (s.shiftId !== shift.id || !within(s.ts)) return;
      out.count++; out.total += s.total;
      if (s.method === 'cash') out.cashSales += s.total;
      else if (s.method === 'wallet') out.walletSales += s.total;
      else out.creditSales += s.total;
    });
    State.returns.forEach(function (r) {
      if (r.shiftId === shift.id && within(r.ts) && r.refundMethod === 'cash') out.returnsCash += r.total;
    });
    State.payments.forEach(function (p) {
      if (p.shiftId === shift.id && within(p.ts) && p.method === 'cash') out.paymentsCash += p.amount;
    });
    out.expected = Math.round(((Number(shift.openingCash) || 0) + out.cashSales - out.returnsCash + out.paymentsCash) * 100) / 100;
    return out;
  }

  function dtLocal(ts) {
    var d = new Date(ts), p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function unassignedTotals(from, to) {
    var out = { count: 0, total: 0, cash: 0 };
    State.sales.forEach(function (s) {
      if (s.shiftId) return;
      if (from != null && (s.ts < from || s.ts >= to)) return;
      out.count++; out.total += s.total;
      if (s.method === 'cash') out.cash += s.total;
    });
    return out;
  }

  function openShiftSheet() {
    var nowVal = dtLocal(Date.now());
    var active = State.shift;
    openSheet(
      '<div class="sheet-head"><h3>فتح وردية</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      (active ? '<p class="tiny" style="margin-top:0;color:var(--warn)">فيه وردية مفتوحة (' + esc(active.cashier) + '). لو فتحت واحدة جديدة، القديمة هتتقفل عند نفس وقت البداية الجديد.</p>' : '') +
      '<div class="field"><label>اسم الكاشير</label><input id="shCashier" ' + (sharedMode() ? 'readonly ' : '') + 'value="' + esc(State.settings.cashierName) + '" /></div>' +
      '<div class="field"><label>وقت بداية الوردية</label><input id="shStart" type="datetime-local" value="' + nowVal + '" /></div>' +
      '<div class="quick-amt" style="margin-bottom:10px">' +
      '<button data-start="now">الآن</button>' +
      '<button data-start="-60">قبل ساعة</button>' +
      '<button data-start="day">بداية اليوم</button>' +
      '</div>' +
      '<div class="field"><label>النقدية في الدرج في البداية</label><input id="shOpening" inputmode="decimal" value="0" /></div>' +
      '<p class="tiny muted">الوردية اختيارية — البيع شغال حتى لو مفتحتش وردية، بس الفواتير وقتها بتتحسب «بدون وردية».</p>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="shOpen">ابدأ الوردية</button></div>'
    );
    $$('[data-start]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.dataset.start;
        var ts = Date.now();
        if (v === '-60') ts -= 3600e3;
        if (v === 'day') ts = startOfDay();
        $('#shStart').value = dtLocal(ts);
      });
    });
    $('#shOpen').addEventListener('click', async function () {
      if (!requireCashier()) return;
      var cashier = sharedMode() ? State.settings.cashierName : ($('#shCashier').value.trim() || State.settings.cashierName || 'كاشير');
      var startVal = $('#shStart').value;
      var startedAt = startVal ? new Date(startVal).getTime() : Date.now();
      if (!startedAt || isNaN(startedAt)) startedAt = Date.now();
      var opening=decimal($('#shOpening').value||'0');
      if(!Number.isFinite(opening)||opening<0){toast('اكتب نقدية بداية صحيحة');return;}
      if(startedAt>Date.now()+60000){toast('وقت البداية ما ينفعش يكون في المستقبل');return;}
      if (State.shift) {
        if(startedAt<State.shift.openedAt){toast('وقت الوردية الجديدة قبل الوردية الحالية');return;}
        var prev = Object.assign({},State.shift);
        prev.closedAt = startedAt;
        prev.countedCash = null;
        prev.expectedCash = shiftTotals(prev).expected;
        prev.autoClosed = true;
        await Store.put('shifts', prev);
      }
      await Store.put('shifts', {
        id: uid('shift'), deviceId: sharedMode() ? Store.adapter.deviceId : null, cashier: cashier, openedAt: startedAt, openingCash: opening,
        closedAt: null, countedCash: null, expectedCash: null, diff: null
      });
      await saveSettings({ cashierName: cashier });
      await reload(); renderAll(); closeSheet();
      toast('الوردية بدأت ' + arTime(startedAt));
    });
  }

  function closeShiftSheet() {
    var shift = State.shift;
    if (!shift) { openShiftSheet(); return; }
    var t = shiftTotals(shift);
    openSheet(
      '<div class="sheet-head"><h3>تقفيل الوردية</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="stats-line"><span>الكاشير</span><b>' + esc(shift.cashier) + '</b></div>' +
      '<div class="stats-line"><span>بدأت</span><b>' + arTime(shift.openedAt) + '</b></div>' +
      '<div class="stats-line"><span>نقدية البداية</span><b>' + money(shift.openingCash) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات كاش</span><b>' + money(t.cashSales) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات محفظة</span><b>' + money(t.walletSales) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات آجل</span><b>' + money(t.creditSales) + '</b></div>' +
      '<div class="stats-line"><span>مرتجعات كاش</span><b>−' + money(t.returnsCash) + '</b></div>' +
      '<div class="stats-line"><span>دفعات آجل (كاش)</span><b>+' + money(t.paymentsCash) + '</b></div>' +
      '<div class="stats-line"><span><b>المفروض في الدرج</b></span><b style="color:var(--brand)">' + money(t.expected) + '</b></div>' +
      '</div>' +
      '<div class="field"><label>وقت التقفيل</label><input id="shEnd" type="datetime-local" value="' + dtLocal(Date.now()) + '" /></div>' +
      '<div class="field"><label>النقدية اللي عدّيتها في الدرج</label><input id="shCounted" inputmode="decimal" placeholder="0" /></div>' +
      '<div class="card" id="shDiff" style="text-align:center"><span class="k tiny muted">الفرق</span><div class="big-num">—</div></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="shClose">تقفيل الوردية</button></div>'
    );
    function refresh() {
      var counted = decimal($('#shCounted').value || 0) || 0;
      var diff = Math.round((counted - t.expected) * 100) / 100;
      $('#shDiff').innerHTML = '<span class="k tiny muted">الفرق</span><div class="big-num" style="color:' +
        (Math.abs(diff) < 0.01 ? 'var(--ok)' : 'var(--danger)') + '">' + (diff > 0 ? '+' : '') + money(diff) + '</div>' +
        '<div class="tiny muted">' + (Math.abs(diff) < 0.01 ? 'مطابق' : diff < 0 ? 'عجز في الدرج' : 'زيادة في الدرج') + '</div>';
    }
    $('#shCounted').addEventListener('input', refresh);
    refresh();
    $('#shClose').addEventListener('click', async function () {
      var counted=decimal($('#shCounted').value);
      if(!Number.isFinite(counted)||counted<0){toast('اكتب المبلغ اللي عدّيته، حتى لو صفر');return;}
      var endVal = $('#shEnd').value;
      var endedAt = endVal ? new Date(endVal).getTime() : Date.now();
      if (!endedAt || isNaN(endedAt)) endedAt = Date.now();
      if(endedAt<shift.openedAt || endedAt>Date.now()+60000){toast('اختار وقت تقفيل بين بداية الوردية ودلوقتي');return;}
      await Store.put('shifts',Object.assign({},shift,{closedAt:endedAt,countedCash:counted,expectedCash:t.expected,diff:round2(counted-t.expected),totals:t}));
      await reload(); renderAll(); closeSheet();
      toast('تم تقفيل الوردية');
    });
  }

  function renderShiftCard() {
    var box = $('#shiftCard');
    if (!box) return;
    var s = State.shift;
    var pill = $('#shiftPill');
    if (pill) {
      pill.className = s ? 'shift-pill' : 'shift-pill off';
      pill.textContent = s ? ('وردية ' + esc(s.cashier) + ' · ' + arTime(s.openedAt)) : 'بدون وردية';
    }

    var todayShifts = State.shifts.filter(function (x) {
      return (Number(x.openedAt) || 0) >= startOfDay() || !x.closedAt;
    }).sort(function (x, y) { return (Number(y.openedAt) || 0) - (Number(x.openedAt) || 0); });
    var un = unassignedTotals(startOfDay(), startOfDay() + 864e5);

    var html = '';
    if (s) {
      var t = shiftTotals(s);
      html += '<span class="k tiny muted">الوردية المفتوحة</span>' +
        '<div class="big-num">' + money(t.total) + '</div>' +
        '<div class="tiny muted">' + esc(s.cashier) + ' · بدأت ' + arTime(s.openedAt) + ' · ' + t.count + ' فاتورة</div>' +
        '<div class="stats-line" style="margin-top:8px"><span>المفروض في الدرج</span><b style="color:var(--brand)">' + money(t.expected) + '</b></div>' +
        '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="btn" id="shiftCloseBtn" style="flex:1">تقفيل الوردية</button>' +
        '<button class="btn ghost" id="shiftNewBtn" style="flex:1">وردية جديدة</button></div>';
    } else {
      html += '<span class="k tiny muted">الوردية</span>' +
        '<div style="font-weight:800;font-size:16px;margin:2px 0 4px">مفيش وردية مفتوحة</div>' +
        '<p class="tiny muted" style="margin:0 0 10px">البيع شغال عادي. افتح وردية وقت ما تحب عشان تقفيل الصندوق يبقى مظبوط.</p>' +
        '<button class="btn wide" id="shiftOpenBtn">فتح وردية</button>';
    }

    if (todayShifts.length) {
      html += '<div class="section-head" style="margin:14px 0 6px"><span>ورديات النهاردة</span><span class="muted tiny">' + todayShifts.length + '</span></div>';
      html += todayShifts.map(function (x) {
        var tt = shiftTotals(x);
        var open = !x.closedAt;
        var diffTxt = open ? '<span class="badge ok">مفتوحة</span>'
          : (x.diff == null ? '<span class="badge gray">بدون عدّ</span>'
            : (Math.abs(x.diff) < 0.01 ? '<span class="badge ok">مطابق</span>'
              : '<span class="badge ' + (x.diff < 0 ? 'out' : 'low') + '">' + (x.diff > 0 ? '+' : '') + num(x.diff) + '</span>'));
        return '<div class="row" data-shift="' + esc(x.id) + '" style="padding:8px 10px">' +
          '<div class="grow"><div class="n" style="font-size:13px">' + esc(x.cashier) + ' ' + diffTxt + '</div>' +
          '<div class="m">' + arTime(x.openedAt) + ' → ' + (open ? 'الآن' : arTime(x.closedAt)) + ' · ' + tt.count + ' فاتورة' + (x.autoClosed ? ' · اتقفلت تلقائي' : '') + '</div></div>' +
          '<div class="end"><b>' + money(tt.total) + '</b><span class="m">' + money(tt.expected) + '</span></div></div>';
      }).join('');
    }
    if (un.count) {
      html += '<div class="stats-line" style="margin-top:6px"><span>فواتير بدون وردية النهاردة</span><b>' + un.count + ' · ' + money(un.total) + '</b></div>';
    }
    box.innerHTML = html;

    if ($('#shiftOpenBtn')) $('#shiftOpenBtn').addEventListener('click', openShiftSheet);
    if ($('#shiftCloseBtn')) $('#shiftCloseBtn').addEventListener('click', closeShiftSheet);
    if ($('#shiftNewBtn')) $('#shiftNewBtn').addEventListener('click', openShiftSheet);
    $$('[data-shift]').forEach(function (el) {
      el.addEventListener('click', function () { openShiftDetail(el.dataset.shift); });
    });
  }

  function openShiftDetail(id) {
    var x = State.shifts.filter(function (s) { return s.id === id; })[0];
    if (!x) return;
    var t = shiftTotals(x);
    var open = !x.closedAt;
    var canClose = open && (!sharedMode() || x.deviceId === Store.adapter.deviceId);
    openSheet(
      '<div class="sheet-head"><h3>وردية ' + esc(x.cashier) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card">' +
      '<div class="stats-line"><span>البداية</span><b>' + arDate(x.openedAt) + ' ' + arTime(x.openedAt) + '</b></div>' +
      '<div class="stats-line"><span>النهاية</span><b>' + (open ? 'مفتوحة' : arDate(x.closedAt) + ' ' + arTime(x.closedAt)) + '</b></div>' +
      '<div class="stats-line"><span>نقدية البداية</span><b>' + money(x.openingCash) + '</b></div>' +
      '<div class="stats-line"><span>فواتير</span><b>' + t.count + ' · ' + money(t.total) + '</b></div>' +
      '<div class="stats-line"><span>كاش</span><b>' + money(t.cashSales) + '</b></div>' +
      '<div class="stats-line"><span>محفظة</span><b>' + money(t.walletSales) + '</b></div>' +
      '<div class="stats-line"><span>آجل</span><b>' + money(t.creditSales) + '</b></div>' +
      '<div class="stats-line"><span>مرتجعات كاش</span><b>−' + money(t.returnsCash) + '</b></div>' +
      '<div class="stats-line"><span>المفروض في الدرج</span><b>' + money(t.expected) + '</b></div>' +
      (x.countedCash != null ? '<div class="stats-line"><span>المعدود</span><b>' + money(x.countedCash) + '</b></div>' : '') +
      (x.diff != null ? '<div class="stats-line"><span>الفرق</span><b style="color:' + (Math.abs(x.diff) < 0.01 ? 'var(--ok)' : 'var(--danger)') + '">' + (x.diff > 0 ? '+' : '') + money(x.diff) + '</b></div>' : '') +
      '</div></div>' +
      '<div class="sheet-foot">' + (canClose ? '<button class="btn wide" id="sdClose">تقفيل الوردية دي</button>' : '<button class="btn ghost wide" data-close="1">تمام</button>') + '</div>'
    );
    if (open && $('#sdClose')) $('#sdClose').addEventListener('click', function () {
      if (State.shift && State.shift.id === x.id) { closeSheet(); closeShiftSheet(); }
      else { State.shift = x; closeSheet(); closeShiftSheet(); }
    });
  }

  function renderShiftBreakdown(from, to) {
    var box = $('#shiftBreakdown');
    if (!box) return;
    var active=new Set(State.sales.filter(function(s){return s.ts>=from&&s.ts<to&&s.shiftId;}).map(function(s){return s.shiftId;}));
    var list = State.shifts.filter(function (s) {
      return active.has(s.id) || (s.openedAt>=from && s.openedAt<to);
    }).sort(function (a, b) { return (Number(b.openedAt) || 0) - (Number(a.openedAt) || 0); });
    var un = unassignedTotals(from, to);
    var totalSales = 0;
    var rows = list.map(function (x) {
      var t = shiftTotals(x,from,to);
      totalSales += t.total;
      return '<div class="row" data-shift="' + esc(x.id) + '" style="padding:8px 10px">' +
        '<div class="grow"><div class="n" style="font-size:13px">' + esc(x.cashier) + (x.closedAt ? '' : ' <span class="badge ok">مفتوحة</span>') + '</div>' +
        '<div class="m">' + arTime(x.openedAt) + ' → ' + (x.closedAt ? arTime(x.closedAt) : 'الآن') + ' · ' + t.count + ' فاتورة' +
        (x.diff != null ? ' · فرق ' + (x.diff > 0 ? '+' : '') + num(x.diff) : '') + '</div></div>' +
        '<div class="end"><b>' + money(t.total) + '</b><span class="m">كاش ' + money(t.cashSales) + '</span></div></div>';
    }).join('');
    if (un.count) {
      rows += '<div class="row" style="padding:8px 10px"><div class="grow"><div class="n" style="font-size:13px">بدون وردية</div>' +
        '<div class="m">' + un.count + ' فاتورة</div></div><div class="end"><b>' + money(un.total) + '</b>' +
        '<span class="m">كاش ' + money(un.cash) + '</span></div></div>';
    }
    box.innerHTML = (rows || '<div class="empty">مفيش ورديات في الفترة دي</div>') +
      '<div class="stats-line" style="margin-top:8px"><span><b>المبيعات قبل المرتجعات</b></span><b>' + money(totalSales + un.total) + '</b></div>';
    $$('#shiftBreakdown [data-shift]').forEach(function (el) {
      el.addEventListener('click', function () { openShiftDetail(el.dataset.shift); });
    });
  }

  /* ================= RETURNS ================= */
  function returnedQty(saleId, productId, idx) {
    var q = 0;
    State.returns.forEach(function (r) {
      if (r.saleId !== saleId) return;
      (r.items || []).forEach(function (i) {
        if (i.lineIndex != null ? i.lineIndex === idx : i.productId === productId) q += i.qty;
      });
    });
    return q;
  }

  function openReturnSheet(sale) {
    if (!sale) {
      var recent = State.sales.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 20);
      openSheet(
        '<div class="sheet-head"><h3>اختار الفاتورة</h3><button class="close" data-close="1">✕</button></div>' +
        '<div class="sheet-body">' +
        '<div class="field"><label>رقم الفاتورة</label><input id="retNo" inputmode="numeric" placeholder="مثال: 1005" /></div>' +
        '<button class="btn wide" id="retFind" style="margin-bottom:14px">بحث</button>' +
        '<div class="section-head" style="margin-top:0"><span>آخر الفواتير</span></div>' +
        recent.map(function (s) {
          return '<div class="row" data-return-sale="' + esc(s.id) + '"><div class="grow"><div class="n">#' + esc(s.no) + ' · ' + money(s.total) + '</div>' +
            '<div class="m">' + arDate(s.ts) + ' · ' + arTime(s.ts) + '</div></div><div class="end">›</div></div>';
        }).join('') +
        '</div>'
      );
      $('#retFind').addEventListener('click', function () {
        var no = Number(asciiDigits($('#retNo').value).trim());
        var found = State.sales.filter(function (s) { return s.no === no; })[0];
        if (!found) { toast('مفيش فاتورة بالرقم ده'); return; }
        openReturnSheet(found);
      });
      $$('[data-return-sale]').forEach(function (el) {
        el.addEventListener('click', function () {
          var s = State.sales.filter(function (x) { return x.id === el.dataset.returnSale; })[0];
          if (s) openReturnSheet(s);
        });
      });
      return;
    }

    var items = sale.items.map(function (i, idx) {
      var used = returnedQty(sale.id, i.productId, idx);
      return { productId:i.productId, name:i.name, price:i.price, factor:i.factor||1,
        lineIndex:idx, saleQty:i.qty, saleTotal:i.total == null ? round2(i.qty*i.price) : i.total,
        used:used, max:round3(i.qty-used), qty:0 };
    }).filter(function (i) { return i.max > 0; });
    if (!items.length) { toast('الفاتورة دي مرتجعة بالكامل'); return; }

    openSheet(
      '<div class="sheet-head"><h3>مرتجع فاتورة #' + esc(sale.no) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">الكمية المرتجعة بتترجع للمخزون. لو الصنف تالف، صحّح الكمية من شاشة المخزون بعد التسجيل. في الوضع المشترك، استنى التأكيد قبل رد الفلوس.</p>' +
      items.map(function (i, idx) {
        return '<div class="row"><div class="grow"><div class="n">' + esc(i.name) + '</div>' +
          '<div class="m">' + money(i.price) + ' · اتشرى ' + qty3(i.max) + '</div></div>' +
          '<div class="stepper"><button data-rq="' + idx + '" data-d="-1">−</button>' +
          '<input class="qty" id="rq' + idx + '" inputmode="decimal" value="0" aria-label="الكمية المرتجعة" style="width:70px" />' +
          '<button data-rq="' + idx + '" data-d="1">+</button></div></div>';
      }).join('') +
      '<div class="field" style="margin-top:10px"><label>سبب الإرجاع</label><select id="retReason">' +
      '<option>تالف / بايظ</option><option>تاريخ انتهاء قريب</option><option>خطأ في الصنف</option>' +
      '<option>العميل غيّر رأيه</option><option>خطأ في السعر</option><option>سبب تاني</option></select></div>' +
      '<div class="field"><label>طريقة رد الفلوس</label><select id="retRefund">' +
      (sale.method === 'credit' ? '' : '<option value="cash">كاش من الدرج</option><option value="wallet">محفظة</option>') +
      (sale.method === 'credit' ? '<option value="credit">خصم من الآجل</option>' : '') + '<option value="none">بدون رد فلوس (استبدال)</option>' +
      '</select></div>' +
      '<div class="card" style="text-align:center"><span class="k tiny muted">قيمة المرتجع</span>' +
      '<div class="big-num" id="retTotal">' + money(0) + '</div></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="retSave">تأكيد المرتجع</button></div>'
    );

    function lineRefund(i) {
      return round2(i.saleTotal * (i.used + i.qty) / i.saleQty) - round2(i.saleTotal * i.used / i.saleQty);
    }
    function total() { return round2(items.reduce(function(sum,i){ return sum + lineRefund(i); },0)); }
    function showTotal() { $('#retTotal').textContent = money($('#retRefund').value === 'none' ? 0 : total()); }
    $('#retRefund').addEventListener('change',showTotal);
    items.forEach(function(i,idx){
      var inp=$('#rq'+idx);
      inp.addEventListener('input',function(){ i.qty=round3(Math.min(i.max,Math.max(0,decimal(inp.value)||0))); showTotal(); });
      inp.addEventListener('blur',function(){ inp.value=i.qty; });
    });
    $$('[data-rq]').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = items[Number(b.dataset.rq)];
        var next = i.qty + Number(b.dataset.d);
        if (next < 0) next = 0;
        i.qty = round3(Math.min(i.max,next));
        $('#rq' + b.dataset.rq).value = i.qty;
        showTotal();
      });
    });
    $('#retSave').addEventListener('click', async function () {
      if (!requireCashier()) return;
      var t = total();
      if (!items.some(function(i){return i.qty>0;})) { toast('حدد كمية'); return; }
      var refund = $('#retRefund').value;
      var ret = {
        id: uid('ret'), ts: Date.now(), saleId: sale.id, saleNo: sale.no,
        shiftId: State.shift ? State.shift.id : null, cashier: activeCashier(),
        reason: $('#retReason').value, refundMethod: refund, total: refund === 'none' ? 0 : t, customerId: sale.customerId || null,
        items: items.filter(function (i) { return i.qty > 0; }).map(function (i) {
          return { productId:i.productId, name:i.name, qty:i.qty, price:i.price, factor:i.factor, lineIndex:i.lineIndex, total:round2(lineRefund(i)) };
        })
      };
      var btn = $('#retSave'), shared = sharedMode();
      btn.disabled = true;
      try {
        await Store.commitMovement('returns',ret);
      } catch(e) {
        btn.disabled = false;
        toast(e.message);
        if (shared) { await reload(); openReturnSheet(sale); }
        return;
      }
      await reload(); renderAll(); closeSheet();
      toast('تم تسجيل المرتجع');
    });
  }

  /* ================= REPORTS ================= */
  function rangeBounds(kind) {
    var now = new Date();
    var t0 = startOfDay(now.getTime());
    if (kind === 'yesterday') return { from: t0 - 864e5, to: t0, label: 'أمس' };
    if (kind === '7') return { from: t0 - 6 * 864e5, to: t0 + 864e5, label: 'آخر ٧ أيام' };
    if (kind === '30') return { from: t0 - 29 * 864e5, to: t0 + 864e5, label: 'آخر ٣٠ يوم' };
    if (kind === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: t0 + 864e5, label: 'الشهر ده' };
    if (kind === 'all') return { from: 0, to: Date.now() + 1, label: 'كل الفترات' };
    return { from: t0, to: t0 + 864e5, label: 'النهاردة' };
  }

  function reportData(kind) {
    var b = rangeBounds(kind);
    var sales = State.sales.filter(function (s) { return s.ts >= b.from && s.ts < b.to; });
    var returns = State.returns.filter(function (r) { return r.ts >= b.from && r.ts < b.to; });
    var payments = State.payments.filter(function (p) { return p.ts >= b.from && p.ts < b.to; });
    var gross = 0, cogs = 0, cash = 0, wallet = 0, credit = 0, itemsQty = 0;
    var byProduct = {};
    sales.forEach(function (s) {
      gross += s.total;
      if (s.method === 'cash') cash += s.total;
      else if (s.method === 'wallet') wallet += s.total;
      else credit += s.total;
      (s.items || []).forEach(function (i) {
        cogs += (i.buyPrice || 0) * i.qty;
        itemsQty += i.qty;
        if (!byProduct[i.productId]) byProduct[i.productId] = { name: i.name, qty: 0, revenue: 0, profit: 0 };
        byProduct[i.productId].qty += i.qty;
        byProduct[i.productId].revenue += i.total;
        byProduct[i.productId].profit += i.total - (i.buyPrice || 0) * i.qty;
      });
    });
    var returnsTotal = 0;
    var originals=new Map(State.sales.map(function(s){return [s.id,s];}));
    returns.forEach(function (r) {
      returnsTotal += r.total;
      (r.items || []).forEach(function (i) {
        var original=originals.get(r.saleId);
        var lines=(original&&original.items)||[];
        var line=i.lineIndex==null ? lines.find(function(l){ return l.productId===i.productId && l.price===i.price; }) : lines[i.lineIndex];
        if(!line) line=lines.find(function(l){return l.productId===i.productId;});
        var product=findProduct(i.productId);
        var cost=Number(line ? line.buyPrice : (product ? product.buyPrice*(i.factor||1) : 0))||0;
        cogs-=cost*i.qty;
        if(!byProduct[i.productId]) byProduct[i.productId]={name:i.name,qty:0,revenue:0,profit:0};
        var returnedRevenue=r.refundMethod==='none' ? 0 : (i.total==null ? round2(i.price*i.qty) : i.total);
        byProduct[i.productId].qty-=i.qty;
        byProduct[i.productId].revenue-=returnedRevenue;
        byProduct[i.productId].profit+=cost*i.qty-returnedRevenue;
      });
    });
    var net = gross - returnsTotal;
    var profit = net - cogs;
    return {
      from: b.from, to: b.to, label: b.label, sales: sales, returns: returns, payments: payments,
      gross: gross, returnsTotal: returnsTotal, net: net, cogs: cogs, profit: profit,
      cash: cash, wallet: wallet, credit: credit, itemsQty: itemsQty,
      count: sales.length, avg: sales.length ? net / sales.length : 0,
      byProduct: Object.keys(byProduct).map(function (k) {
        return Object.assign({ id: k }, byProduct[k]);
      }).sort(function (a, b) { return b.qty - a.qty; }),
      paymentsTotal: payments.reduce(function (a, p) { return a + p.amount; }, 0)
    };
  }

  function renderReports() {
    var kinds = [['today', 'النهاردة'], ['yesterday', 'أمس'], ['7', '٧ أيام'], ['30', '٣٠ يوم'], ['month', 'الشهر'], ['all', 'الكل']];
    $('#rangeChips').innerHTML = kinds.map(function (k) {
      return '<button class="chip' + (State.reportRange === k[0] ? ' on' : '') + '" data-range="' + k[0] + '">' + k[1] + '</button>';
    }).join('');

    var d = reportData(State.reportRange);
    $('#reportRangeLabel').textContent = d.label;

    $('#kpis').innerHTML =
      '<div class="kpi"><span class="k">المبيعات</span><span class="v">' + money(d.net) + '</span>' +
      '<span class="tiny muted">' + d.count + ' فاتورة</span></div>' +
      '<div class="kpi good"><span class="k">المكسب الصافي</span><span class="v">' + money(d.profit) + '</span>' +
      '<span class="tiny muted">' + (d.net > 0 ? Math.round((d.profit / d.net) * 100) : 0) + '% من البيع</span></div>' +
      '<div class="kpi"><span class="k">متوسط الفاتورة</span><span class="v">' + money(d.avg) + '</span>' +
      '<span class="tiny muted">' + qty3(d.itemsQty) + ' وحدة بيع</span></div>' +
      '<div class="kpi' + (d.returnsTotal > 0 ? ' bad' : '') + '"><span class="k">مرتجعات</span><span class="v">' + money(d.returnsTotal) + '</span>' +
      '<span class="tiny muted">' + d.returns.length + ' مرتجع</span></div>';

    $('#payBreak').innerHTML =
      '<div class="stats-line"><span>كاش</span><b>' + money(d.cash) + '</b></div>' +
      '<div class="stats-line"><span>محفظة</span><b>' + money(d.wallet) + '</b></div>' +
      '<div class="stats-line"><span>آجل (على العملاء)</span><b>' + money(d.credit) + '</b></div>' +
      '<div class="stats-line"><span>دفعات آجل اتحصلت</span><b style="color:var(--ok)">' + money(d.paymentsTotal) + '</b></div>' +
      '<div class="stats-line"><span>تكلفة البضاعة المتباعة</span><b>' + money(d.cogs) + '</b></div>';

    renderShiftBreakdown(d.from, d.to);
    var top = d.byProduct.slice(0, 10);
    $('#topItems').innerHTML = top.length ? top.map(function (i) {
      return '<div class="row" style="padding:8px 10px"><div class="grow"><div class="n" style="font-size:13px">' + esc(i.name) + '</div>' +
        '<div class="m">مكسب ' + money(i.profit) + '</div></div>' +
        '<div class="end"><b>' + num(i.qty) + '</b><span class="m">' + money(i.revenue) + '</span></div></div>';
    }).join('') : '<div class="empty">مفيش مبيعات في الفترة دي</div>';

    var soldIds = {};
    State.sales.forEach(function (s) { (s.items || []).forEach(function (i) { soldIds[i.productId] = true; }); });
    var dead = State.products.filter(function (p) { return p.stock > 0 && !soldIds[p.id]; });
    $('#deadItems').innerHTML = dead.length ?
      '<div class="card"><b>' + dead.length + ' صنف</b> <span class="muted tiny">مش اتباع ولا مرة · قيمة مخزون ' +
      money(dead.reduce(function (a, p) { return a + stockValue(p); }, 0)) + '</span>' +
      '<div class="tiny muted" style="margin-top:6px">' + dead.slice(0, 12).map(function (p) { return esc(p.name); }).join(' · ') +
      (dead.length > 12 ? ' …' : '') + '</div></div>'
      : '<div class="empty">كل الأصناف بتتحرك 👌</div>';

    var low = State.products.filter(function (p) { return p.stock <= (p.minStock || 0); });
    var expiring = State.products.filter(function (p) {
      if (!p.expiry) return false;
      var days = Math.ceil((new Date(p.expiry + 'T00:00:00').getTime() - startOfDay()) / 864e5);
      return days <= (State.settings.expiryDays || 30);
    });
    $('#alertsCount').textContent = low.length + ' قليل · ' + expiring.length + ' قرب ينتهي';
    $('#stockAlerts').innerHTML =
      (low.length ? '<div class="card" style="margin-bottom:8px"><b style="color:var(--warn)">مخزون قليل</b>' +
        low.slice(0, 10).map(function (p) {
          return '<div class="stats-line"><span>' + esc(p.name) + '</span><b>' + qty3(p.stock) + ' ' + esc(p.unit) + '</b></div>';
        }).join('') + '</div>' : '') +
      (expiring.length ? '<div class="card"><b style="color:var(--danger)">قرب ينتهي / منتهي</b>' +
        expiring.slice(0, 10).map(function (p) {
          return '<div class="stats-line"><span>' + esc(p.name) + '</span><b>' + esc(p.expiry) + '</b></div>';
        }).join('') + '</div>' : '') +
      (!low.length && !expiring.length ? '<div class="empty">مفيش تنبيهات</div>' : '');

    var recent = d.sales.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 12);
    $('#recentSales').innerHTML = recent.length ? recent.map(function (s) {
      var m = s.method === 'cash' ? 'كاش' : s.method === 'wallet' ? 'محفظة' : 'آجل';
      return '<div class="row" data-sale="' + esc(s.id) + '" style="padding:8px 10px"><div class="grow">' +
        '<div class="n" style="font-size:13px">#' + esc(s.no) + ' · ' + money(s.total) + ' <span class="badge gray">' + m + '</span></div>' +
        '<div class="m">' + arTime(s.ts) + ' · ' + (s.items || []).length + ' صنف' + (s.customerName ? ' · ' + esc(s.customerName) : '') + '</div>' +
        '</div><div class="end">›</div></div>';
    }).join('') : '<div class="empty">مفيش فواتير</div>';

    $('#returnsCount').textContent = d.returns.length + ' مرتجع';
    var rets = d.returns.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 8);
    $('#returnsList').innerHTML = rets.length ? rets.map(function (r) {
      return '<div class="row" style="padding:8px 10px"><div class="grow"><div class="n" style="font-size:13px">#' + esc(r.saleNo) + ' · ' + money(r.total) + '</div>' +
        '<div class="m">' + esc(r.reason) + ' · ' + arTime(r.ts) + '</div></div></div>';
    }).join('') : '<div class="empty">مفيش مرتجعات</div>';
  }

  function openSaleSheet(id) {
    var s = State.sales.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    var m = s.method === 'cash' ? 'كاش' : s.method === 'wallet' ? 'محفظة' : 'آجل';
    openSheet(
      '<div class="sheet-head"><h3>فاتورة #' + esc(s.no) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="stats-line"><span>التاريخ</span><b>' + arDate(s.ts) + ' · ' + arTime(s.ts) + '</b></div>' +
      '<div class="stats-line"><span>الكاشير</span><b>' + esc(s.cashier) + '</b></div>' +
      '<div class="stats-line"><span>الدفع</span><b>' + m + (s.customerName ? ' — ' + esc(s.customerName) : '') + '</b></div>' +
      '<div class="stats-line"><span>الإجمالي</span><b>' + money(s.total) + '</b></div>' +
      (s.change ? '<div class="stats-line"><span>الباقي</span><b>' + money(s.change) + '</b></div>' : '') +
      '</div>' +
      (s.items || []).map(function (i) {
        return '<div class="stats-line"><span>' + esc(i.name) + ' × ' + qty3(i.qty) + ' ' + esc(i.unitName || '') + '</span><b>' + money(i.total) + '</b></div>';
      }).join('') +
      '</div>' +
      '<div class="sheet-foot"><button class="btn ghost" id="sPrint" style="flex:1">طباعة</button>' +
      '<button class="btn ghost" id="sWa" style="flex:1">واتساب</button>' +
      '<button class="btn danger" id="sReturn" style="flex:1">مرتجع</button></div>'
    );
    $('#sPrint').addEventListener('click', function () { printReceipt(s); });
    $('#sWa').addEventListener('click', function () { shareWhatsApp(s); });
    $('#sReturn').addEventListener('click', function () { openReturnSheet(s); });
  }

  /* ================= RECEIPT ================= */
  function receiptLines(sale) {
    var L = [];
    L.push(State.settings.shopName || 'المحل');
    if (State.settings.phone) L.push('ت: ' + State.settings.phone);
    L.push('فاتورة رقم ' + sale.no);
    L.push(arDate(sale.ts) + ' ' + arTime(sale.ts));
    L.push('الكاشير: ' + sale.cashier);
    L.push('--------------------------------');
    (sale.items || []).forEach(function (i) {
      L.push(i.name);
      L.push('  ' + qty3(i.qty) + ' ' + (i.unitName || '') + ' × ' + num(i.price) + ' = ' + num(i.total));
    });
    L.push('--------------------------------');
    L.push('الإجمالي: ' + money(sale.total));
    var m = sale.method === 'cash' ? 'كاش' : sale.method === 'wallet' ? 'محفظة' : 'آجل';
    L.push('الدفع: ' + m + (sale.customerName ? ' — ' + sale.customerName : ''));
    if (sale.method === 'cash') {
      L.push('المستلم: ' + money(sale.paid));
      L.push('الباقي: ' + money(sale.change));
    }
    L.push('');
    L.push('شكرًا لزيارتكم 🌿');
    return L;
  }

  function receiptHTML(sale) {
    var rows = (sale.items || []).map(function (i) {
      return '<tr><td>' + esc(i.name) + '<br><span style="font-size:9px">' + qty3(i.qty) + ' ' + esc(i.unitName || '') + ' × ' + num(i.price) + '</span></td>' +
        '<td style="text-align:left">' + num(i.total) + '</td></tr>';
    }).join('');
    var m = sale.method === 'cash' ? 'كاش' : sale.method === 'wallet' ? 'محفظة' : 'آجل';
    return '<div class="receipt">' +
      '<h4>' + esc(State.settings.shopName || 'المحل') + '</h4>' +
      (State.settings.phone ? '<div class="c">ت: ' + esc(State.settings.phone) + '</div>' : '') +
      '<div class="c">فاتورة رقم ' + esc(sale.no) + '</div>' +
      '<div class="c">' + arDate(sale.ts) + ' ' + arTime(sale.ts) + '</div>' +
      '<div class="c">الكاشير: ' + esc(sale.cashier) + '</div>' +
      '<div class="hr"></div><table>' + rows + '</table><div class="hr"></div>' +
      '<table><tr class="tot"><td>الإجمالي</td><td style="text-align:left">' + num(sale.total) + ' ' + esc(State.settings.currency) + '</td></tr>' +
      '<tr><td>الدفع</td><td style="text-align:left">' + m + '</td></tr>' +
      (sale.method === 'cash' ? '<tr><td>المستلم</td><td style="text-align:left">' + num(sale.paid) + '</td></tr>' +
        '<tr><td>الباقي</td><td style="text-align:left">' + num(sale.change) + '</td></tr>' : '') +
      '</table><div class="hr"></div>' +
      '<div class="c">شكرًا لزيارتكم</div></div>';
  }

  function printReceipt(sale) {
    var area=$('#print-area');
    area.innerHTML=receiptHTML(sale);
    area.classList.add('measure-print');
    var height=area.firstElementChild.getBoundingClientRect().height;
    area.classList.remove('measure-print');
    $('#print-page-size').textContent='@page {size: 58mm '+Math.max(36,Math.ceil(height*25.4/96)+6)+'mm; margin: 2mm;}';
    setTimeout(function(){window.print();},120);
  }

  function shareWhatsApp(sale) {
    var txt = receiptLines(sale).join('\n');
    var phone = (sale.customerPhone || '').replace(/[^0-9]/g, '');
    if (phone && phone.indexOf('0') === 0) phone = '20' + phone.slice(1);
    var url = 'https://wa.me/' + (phone || '') + '?text=' + encodeURIComponent(txt);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function showReceiptQR(sale) {
    var txt = receiptLines(sale).join('\n');
    var svg = '';
    try {
      qrcode.stringToBytes=qrcode.stringToBytesFuncs['UTF-8'];
      var qr = qrcode(0, 'M');
      qr.addData(txt);
      qr.make();
      svg = qr.createSvgTag({ cellSize: 5, margin: 20 });
    } catch (e) {
      svg = '<p class="tiny muted">تعذر توليد QR</p>';
    }
    openSheet(
      '<div class="sheet-head"><h3>QR الفاتورة</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body"><div class="qrbox">' + svg + '</div>' +
      '<p class="tiny muted" style="text-align:center">العميل يمسح الكود يشوف تفاصيل الفاتورة على موبايله.</p></div>' +
      '<div class="sheet-foot"><button class="btn ghost" id="qrPrint" style="flex:1">طباعة</button>' +
      '<button class="btn wide" id="qrWa" style="flex:1">واتساب</button></div>'
    );
    $('#qrPrint').addEventListener('click', function () { printReceipt(sale); });
    $('#qrWa').addEventListener('click', function () { shareWhatsApp(sale); });
  }

  /* ================= SCANNER ================= */
  var scanStream=null, scanTimer=null, scanGeneration=0;
  function stopScan() {
    scanGeneration++;
    $('#scanner').classList.remove('open');
    clearTimeout(scanTimer); scanTimer=null;
    if(scanStream) scanStream.getTracks().forEach(function(t){t.stop();});
    scanStream=null;
    var video=$('#scanVideo'); video.pause(); video.srcObject=null;
  }
  async function startScan(onCode) {
    stopScan();
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){toast('الكاميرا غير متاحة. اكتب الباركود أو استخدم قارئ خارجي.');return;}
    var generation=scanGeneration, video=$('#scanVideo'), native=null, z=window.ZXing;
    var formats=['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code'];
    try {
      if(window.BarcodeDetector){
        if(typeof window.BarcodeDetector.getSupportedFormats==='function'){
          var supported=await window.BarcodeDetector.getSupportedFormats();
          formats=formats.filter(function(f){return supported.includes(f);});
        }
        if(formats.length) native=new window.BarcodeDetector({formats:formats});
      }
    }catch(e){}
    if(generation!==scanGeneration) return;
    if(!native&&!z){toast('المسح بالكاميرا مش متاح. اكتب الباركود أو استخدم قارئ خارجي.');return;}
    var canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
    var reader=z && new z.MultiFormatReader();
    if(reader) reader.setHints(new Map([[z.DecodeHintType.POSSIBLE_FORMATS,['EAN_13','EAN_8','UPC_A','UPC_E','CODE_128','CODE_39','ITF','QR_CODE'].map(function(f){return z.BarcodeFormat[f];})]]));
    try {
      var stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(generation!==scanGeneration){stream.getTracks().forEach(function(t){t.stop();});return;}
      scanStream=stream; video.srcObject=stream; $('#scanner').classList.add('open');
      await video.play();
    }catch(e){
      if(generation===scanGeneration){stopScan();toast('تعذر فتح الكاميرا. اسمح بالوصول من إعدادات المتصفح.');}
      return;
    }
    async function tick(){
      if(generation!==scanGeneration) return;
      var code='';
      if(video.videoWidth && video.videoHeight){
        if(native){
          try{var found=await native.detect(video);if(found[0]) code=found[0].rawValue;}catch(e){native=null;}
        }
        if(generation!==scanGeneration) return;
        if(!code && reader && ctx){
          var scale=Math.min(1,900/Math.max(video.videoWidth,video.videoHeight));
          var width=Math.round(video.videoWidth*scale),height=Math.round(video.videoHeight*scale);
          if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
          try{
            ctx.drawImage(video,0,0,width,height);
            var image=new z.BinaryBitmap(new z.HybridBinarizer(new z.HTMLCanvasElementLuminanceSource(canvas)));
            code=reader.decodeWithState(image).getText();
          }catch(e){}
        }
      }
      if(code){stopScan();onCode(code);return;}
      scanTimer=setTimeout(tick,180);
    }
    tick();
  }

  /* ================= SETTINGS / BACKUP ================= */
  /* ================= ONLINE ================= */
  function syncState() {
    var ad = Store.adapter;
    return (ad && ad.id === 'sync') ? ad.state : null;
  }

  function renderOnlineCard() {
    var box = $('#onlineCard');
    if (!box) return;
    var st = syncState();
    if (!st) {
      box.innerHTML = '<span class="k tiny muted">وضع التشغيل</span>' +
        '<div style="font-weight:800;font-size:15px;margin:2px 0 6px">على الجهاز</div>' +
        '<p class="tiny muted" style="margin:0">البيانات على الموبايل ده لوحده. عشان كاشيرين على جهازين يشوفوا نفس المخزون، لازم تسجيل دخول للمحل.</p>';
      return;
    }
    if (!st.signedIn) {
      box.innerHTML = '<span class="k tiny muted">وضع التشغيل</span>' +
        '<div style="font-weight:800;font-size:15px;margin:2px 0 6px;color:var(--danger)">مش داخل</div>' +
        '<p class="tiny muted" style="margin:0 0 10px">الوضع المحلي شغال لوحده من غير نت. للبيانات المشتركة، سجّل بحساب المحل. البيانات المحلية بتفضل منفصلة ومش بتترفع تلقائيًا.</p>' +
        '<button class="btn wide" id="signInBtn">تسجيل الدخول للمحل</button>';
      $('#signInBtn').addEventListener('click',function(){openSignInSheet(false);});
      return;
    }
    var user = Store.adapter.client.user();
    var pend = st.pending || 0;
    box.innerHTML = '<span class="k tiny muted">وضع التشغيل</span>' +
      '<div style="font-weight:800;font-size:15px;margin:2px 0 2px;color:' + (st.online ? 'var(--ok)' : 'var(--warn)') + '">' + (st.online ? 'المحل المشترك' : 'المحل المشترك · بدون نت') + '</div>' +
      '<div class="tiny muted" style="margin-bottom:8px">' + esc(user && user.email ? user.email : '') + '</div>' +
      '<div class="stats-line"><span>عمليات مستنية المزامنة</span><b style="color:' + (pend ? 'var(--warn)' : 'var(--ok)') + '">' + pend + '</b></div>' +
      '<div class="stats-line"><span>آخر مزامنة</span><b>' + (st.lastPull ? arTime(st.lastPull) : '—') + '</b></div>' +
      (st.error ? '<div class="stats-line"><span>آخر خطأ</span><b style="color:var(--danger);font-size:11px">' + esc(st.error).slice(0, 60) + '</b></div>' : '') +
      (st.issues.length ? '<div class="stats-line"><span>عمليات محتاجة مراجعة</span><b style="color:var(--danger)">' + st.issues.length + '</b></div>' +
        st.issues.slice(-3).map(function(x){return '<p class="tiny muted">'+esc(x.error)+'</p>';}).join('') +
        '<button class="btn soft wide" id="issueExportBtn">احفظ نسخة من العمليات للمراجعة</button>' : '') +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<button class="btn soft" id="syncNowBtn" style="flex:1">مزامنة الآن</button>' +
      '<button class="btn ghost" id="signOutBtn" style="flex:1">خروج</button></div>';
    var issueBtn = $('#issueExportBtn');
    if (issueBtn) issueBtn.addEventListener('click',function(){
      var link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(Store.adapter.issueBackup(),null,2)],{type:'application/json'}));
      link.download='dakkana-sync-review.json'; link.click(); setTimeout(function(){URL.revokeObjectURL(link.href);},1000);
    });
    $('#syncNowBtn').addEventListener('click', function () {
      toast('بجاري المزامنة…');
      Store.adapter.syncNow().then(function () { renderOnlineCard(); toast(syncState().issues.length ? 'في عمليات لسه محتاجة مراجعة' : 'تمت المزامنة'); })
        .catch(function (e) { toast(e.message || 'فشلت المزامنة'); renderOnlineCard(); });
    });
    $('#signOutBtn').addEventListener('click', function () {
      openConfirm('الرجوع للوضع المحلي؟', 'بيانات المحل المشتركة والحركات اللي مستنية هتفضل محفوظة لحسابك، لكن المزامنة هتقف لحد ما تدخل تاني. الوضع المحلي بياناته منفصلة.', function () {
        Store.adapter.signOut().then(async function () { State.cart = []; await reload(); renderAll(); });
      });
    });
  }

  function openSignInSheet(firstRun) {
    if (!syncState()) { toast('التطبيق مش متظبط على قاعدة أونلاين'); return; }
    openSheet(
      '<div class="sheet-head"><h3>الدخول للمحل</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">' + (firstRun
        ? 'التطبيق متظبط على قاعدة أونلاين. سجّل دخول مرة واحدة على الجهاز ده.'
        : 'اكتب إيميل وباسورد حساب المحل.') + '</p>' +
      '<div class="field"><label>الإيميل</label><input id="liEmail" type="email" autocomplete="username" inputmode="email" /></div>' +
      '<div class="field"><label>الباسورد</label><input id="liPass" type="password" autocomplete="current-password" /></div>' +
      '<div id="liErr" class="tiny" style="color:var(--danger);min-height:18px"></div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="liGo">دخول</button></div>'
    );
    $('#liGo').addEventListener('click', function () {
      var email = $('#liEmail').value.trim();
      var pass = $('#liPass').value;
      if (!email || !pass) { $('#liErr').textContent = 'اكتب الإيميل والباسورد'; return; }
      var btn = $('#liGo');
      btn.disabled = true; btn.textContent = 'بيدخل…';
      Store.adapter.signIn(email, pass).then(async function () {
        State.cart = [];
        await reload();
        closeSheet();
        renderAll();
        toast('تم الدخول — المزامنة شغالة');
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = 'دخول';
        $('#liErr').textContent = (e && e.message) ? e.message : 'الدخول فشل';
      });
    });
  }

  function renderSettings() {
    $('#setShop').value = State.settings.shopName || '';
    $('#setCashier').value = State.settings.cashierName || '';
    var shared=sharedMode();
    $('#localCashierField').classList.toggle('hidden',shared);
    $('#sharedCashierField').classList.toggle('hidden',!shared);
    $('#cashierListField').classList.toggle('hidden',!shared);
    var names=cashierNames().slice();
    if(State.settings.cashierName && !names.includes(State.settings.cashierName)) names.push(State.settings.cashierName);
    $('#sharedCashier').replaceChildren(new Option('اختار اسم الكاشير',''));
    names.forEach(function(name){$('#sharedCashier').add(new Option(name,name));});
    $('#sharedCashier').value=State.settings.cashierName||'';
    $('#sharedCashier').disabled=!!State.shift;
    $('#cashierList').value=cashierNames().join('، ');
    $('#setPhone').value = State.settings.phone || '';
    $('#setLow').value = State.settings.lowStock;
    $('#setExp').value = State.settings.expiryDays;
    $('#storageMode').textContent = sharedMode() ? 'المحل المشترك' : 'الجهاز (بدون نت)';
    if ($('#adapterMode')) $('#adapterMode').textContent = sharedMode() ? 'مخزون ومبيعات مشتركة' : 'بيانات الجهاز ده فقط';
    $('#backupNote').textContent = sharedMode() ? 'التصدير يشمل البيانات المشتركة المتاحة على الجهاز. الاستيراد والمسح للوضع المحلي فقط.' : 'البيانات في الوضع المحلي على الجهاز ده لوحده. صدّر نسخة احتياطية بصورة منتظمة.';
    $('#resetBtn').disabled = sharedMode();
    $('#importBtn').disabled = sharedMode();
    $('#statProducts').textContent = State.products.length;
    $('#statSales').textContent = State.sales.length;
    renderOnlineCard();
  }

  function exportBackup() {
    Store.snapshot().then(function (snap) {
      var blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'cashier-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('تم تصدير النسخة');
    });
  }

  function validateBackup(snap) {
    if(!snap || typeof snap!=='object' || !Array.isArray(snap.products) || !Array.isArray(snap.sales)) throw new Error('ملف غير صالح');
    var clean=POSStore.emptyDb();
    function isDoc(d){return d && typeof d==='object' && typeof d.id==='string' && /^[\w-]{1,100}$/.test(d.id);}
    POSStore.COLLECTIONS.forEach(function(c){
      if(snap[c]==null && c!=='products' && c!=='sales') return;
      if(!Array.isArray(snap[c]) || !snap[c].every(isDoc) || new Set(snap[c].map(function(d){return d.id;})).size!==snap[c].length) throw new Error('ملف غير صالح');
      clean[c]=snap[c];
    });
    clean.products.forEach(function(p){if(typeof p.name!=='string' || !Number.isFinite(p.stock) || !Number.isFinite(p.buyPrice) || !Number.isFinite(p.sellPrice) || (p.units!=null && !Array.isArray(p.units))) throw new Error('أصناف غير صالحة');});
    ['sales','returns'].forEach(function(c){clean[c].forEach(function(s){
      if(!Array.isArray(s.items)||!Number.isFinite(s.total)||!Number.isFinite(s.ts)||!s.items.every(function(i){return i && typeof i.productId==='string' && Number.isFinite(i.qty);})) throw new Error('فواتير غير صالحة');
    });});
    var settings=snap.meta&&snap.meta.settings;
    if(settings&&typeof settings==='object'&&!Array.isArray(settings)) {
      Object.keys(settings).forEach(function(k){if(['shopName','cashierName','phone','currency'].includes(k)&&typeof settings[k]!=='string')delete settings[k];});
      if(settings.quickIds!=null && !Array.isArray(settings.quickIds)) delete settings.quickIds;
      if(settings.cashierNames!=null && (!Array.isArray(settings.cashierNames)||!settings.cashierNames.every(function(v){return typeof v==='string';}))) delete settings.cashierNames;
    }else settings={};
    var high=clean.sales.reduce(function(n,s){return Number.isSafeInteger(s.no)&&s.no<1000000000?Math.max(n,s.no):n;},1000);
    clean.meta.settings=Object.assign({},settings,{seeded:true,counter:Math.max(high,Number(settings.counter)||0)});
    return clean;
  }

  function importBackup(file) {
    if(file.size>10*1024*1024){toast('النسخة أكبر من الحد المتاح للاستيراد على الجهاز');return;}
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var snap = JSON.parse(reader.result);
        snap=validateBackup(snap);
        openConfirm('استيراد النسخة؟', 'البيانات الحالية هتتستبدل بالنسخة اللي في الملف.', async function () {
          await Store.restore(snap);
          State.cart=[];
          await reload(); renderAll(); toast('تم الاستيراد');
        });
      } catch (e) { toast('الملف مش نسخة صالحة'); }
    };
    reader.onerror=function(){toast('تعذر قراءة ملف النسخة');};
    reader.readAsText(file);
  }

  function openConfirm(title, text, onYes) {
    openSheet(
      '<div class="sheet-head"><h3>' + esc(title) + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body"><p>' + esc(text) + '</p></div>' +
      '<div class="sheet-foot"><button class="btn ghost" data-close="1" style="flex:1">إلغاء</button>' +
      '<button class="btn danger" id="confirmYes" style="flex:1">تأكيد</button></div>'
    );
    $('#confirmYes').addEventListener('click', function () { closeSheet(); onYes(); });
  }

  /* ================= SHELL ================= */
  function switchView(name) {
    State.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); });
    $('#checkoutBar').classList.toggle('hidden', name !== 'sale');
    var fab = $('#fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'fab'; fab.className = 'fab hidden';
      document.body.appendChild(fab);
    }
    if (name === 'stock') { fab.textContent = '+ صنف جديد'; fab.classList.remove('hidden'); }
    else if (name === 'credit') { fab.textContent = '+ عميل جديد'; fab.classList.remove('hidden'); }
    else fab.classList.add('hidden');
    if (name === 'stock') renderStock();
    if (name === 'credit') renderCredit();
    if (name === 'reports') renderReports();
    if (name === 'more') { renderShiftCard(); renderSettings(); }
  }

  function paintSyncAlert() {
    var cacheState = syncState();
    var negative=sharedMode() ? State.products.filter(function(p){return p.stock<0;}).length : 0;
    var warnings=[];
    if(sharedMode()) {
      if(cacheState.issues.length) warnings.push('عمليات محتاجة مراجعة من «المزيد»');
      if(negative) warnings.push('عجز مخزون في ' + negative + ' صنف');
      if(cacheState.pending) warnings.push(cacheState.pending + ' عملية مستنية المزامنة');
      else if(!cacheState.online) warnings.push('مفيش نت. الفواتير بتتحفظ على الجهاز.');
    }
    $('#syncAlert').textContent=warnings.join(' · ');
    $('#syncAlert').classList.toggle('hidden', !$('#syncAlert').textContent);
  }

  function renderAll() {
    $('#shopName').textContent = State.settings.shopName || 'المحل';
    paintSyncAlert();
    $('#cashierLine').textContent = (State.shift ? State.shift.cashier : State.settings.cashierName || 'كاشير') +
      (State.shift ? ' · وردية مفتوحة' : ' · بدون وردية');
    renderQuick(); renderCart();
    renderShiftCard(); renderStock(); renderCredit(); renderReports(); renderSettings();
  }

  function bindEvents() {
    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchView(t.dataset.view); });
    });
    $('#shiftPill').addEventListener('click', function () {
      if (State.shift) closeShiftSheet(); else openShiftSheet();
    });
    $('#saleSearch').addEventListener('input', function (e) { renderSaleResults(e.target.value); });
    $('#saleSearch').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var v = asciiDigits(e.target.value).trim();
      if (!v) return;
      var byCode = byBarcode(v);
      if (byCode) { addToCart(byCode); return; }
      var first = $('#saleResults .r');
      if (first) { addToCart(findProduct(first.dataset.add)); return; }
      if (/^\d{6,}$/.test(v)) { toast('مفيش صنف بالباركود ده'); }
    });
    $('#quickMore').addEventListener('click', function () { switchView('stock'); });
    $('#quickCustomize').addEventListener('click', openQuickTiles);
    $('#stocktakeBtn').addEventListener('click', openStocktake);
    $('#daySummaryBtn').addEventListener('click', openDaySummary);
    $('#scanBtn').addEventListener('click', function () {
      startScan(function (code) {
        var p = byBarcode(code);
        if (p) addToCart(p);
        else { $('#saleSearch').value = code; renderSaleResults(code); toast('الباركود مش متسجل — ضيفه من المخزون'); }
      });
    });
    $('#scanClose').addEventListener('click', stopScan);
    window.addEventListener('pagehide',stopScan);
    $('#payBtn').addEventListener('click', openPaySheet);

    document.addEventListener('click', function (e) {
      var add = e.target.closest('[data-add]');
      if (add) { addToCart(findProduct(add.dataset.add)); return; }
      var q = e.target.closest('[data-qty]');
      if (q) { changeQty(Number(q.dataset.qty), Number(q.dataset.d)); return; }
      var editQty = e.target.closest('[data-editqty]');
      if (editQty) {
        var ln=State.cart[Number(editQty.dataset.editqty)];
        var pr=ln && findProduct(ln.productId);
        if(ln && pr && isWeightUnit(ln.unitName)) {
          var u=productUnits(pr).find(function(x){return x.name===ln.unitName;});
          if(u) { openWeightSheet(pr,u,ln); return; }
        }
        return;
      }
      var del = e.target.closest('[data-del]');
      if (del) {
        State.cart.splice(Number(del.dataset.del),1);
        renderCart(); return;
      }
      var filt = e.target.closest('[data-filter]');
      if (filt) { State.stockFilter = filt.dataset.filter; renderStock(); return; }
      var prod = e.target.closest('[data-product]');
      if (prod) { openProductDetail(prod.dataset.product); return; }
      var cust = e.target.closest('[data-customer]');
      if (cust) { openCustomerDetail(cust.dataset.customer); return; }
      var range = e.target.closest('[data-range]');
      if (range) { State.reportRange = range.dataset.range; renderReports(); return; }
      var sale = e.target.closest('[data-sale]');
      if (sale) { openSaleSheet(sale.dataset.sale); return; }
      if (e.target.closest('#fab')) {
        if (State.view === 'stock') openProductSheet(null);
        else if (State.view === 'credit') openCustomerSheet(null);
      }
    });

    $('#stockSearch').addEventListener('input', renderStock);
    $('#creditSearch').addEventListener('input', renderCredit);
    $('#sharedCashier').addEventListener('change',async function(e){
      await saveSettings({cashierName:e.target.value});
      await reload(); renderAll();
    });
    $('#saveSettings').addEventListener('click', async function () {
      var chosen=sharedMode() ? $('#sharedCashier').value : ($('#setCashier').value.trim()||'كاشير');
      var names=Array.from(new Set($('#cashierList').value.split(/[,،]/).map(function(v){return v.trim();}).filter(Boolean))).slice(0,20);
      if(sharedMode() && !names.length) { toast('اكتب اسم كاشير واحد على الأقل'); return; }
      if(sharedMode() && !State.shift && chosen && !names.includes(chosen)) { toast('احفظ القائمة واختار اسم جديد للكاشير'); chosen=''; }
      var patch={
        shopName: $('#setShop').value.trim() || 'المحل',
        cashierName: chosen,
        phone: $('#setPhone').value.trim(),
        lowStock: decimal($('#setLow').value || 5) || 5,
        expiryDays: decimal($('#setExp').value || 30) || 30
      };
      if (sharedMode()) patch.cashierNames=names;
      await saveSettings(patch);
      if (!sharedMode() && State.shift) { State.shift.cashier = State.settings.cashierName; await Store.put('shifts', State.shift); }
      await reload(); renderAll();
      toast('تم حفظ الإعدادات');
    });
    $('#exportBtn').addEventListener('click', exportBackup);
    $('#importBtn').addEventListener('click', function () { $('#importFile').click(); });
    $('#importFile').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) importBackup(e.target.files[0]);
      e.target.value = '';
    });
    $('#resetBtn').addEventListener('click', function () {
      openConfirm('مسح كل البيانات؟', 'هتمسح الأصناف والفواتير والعملاء والورديات من الجهاز ده. اعمل نسخة احتياطية الأول لو محتاجها.', async function () {
        await Store.restore(POSStore.emptyDb());
        await reload(); await saveSettings({ seeded: false }); await seedIfEmpty();
        await reload(); renderAll(); switchView('sale');
        toast('تم المسح — بدأنا من جديد');
      });
    });
  }

  async function boot() {
    try {
      var cfg = window.POS_CONFIG || {};
      if (cfg.supabaseUrl && cfg.supabaseAnonKey && POSStore.SupabaseClient && POSStore.SyncAdapter) {
        var client = new POSStore.SupabaseClient({ url: cfg.supabaseUrl, key: cfg.supabaseAnonKey });
        var adapter = new POSStore.SyncAdapter(new POSStore.LocalAdapter(), client);
        await Store.use(adapter);
        adapter.onChange = async function (dataChanged) {
          if (!window.POSApp) return;
          if (dataChanged) {
            await reload();
            var fields = ['setShop','setCashier','sharedCashier','cashierList','setPhone','setLow','setExp'];
            var editing = fields.includes(document.activeElement && document.activeElement.id);
            var draft = editing ? fields.map(function(id){return $('#'+id).value;}) : null;
            renderAll();
            if (draft) fields.forEach(function(id,i){$('#'+id).value=draft[i];});
          } else { renderOnlineCard(); paintSyncAlert(); }
        };
      } else {
        await Store.use(new POSStore.LocalAdapter());
      }
      await reload();
      if (!sharedMode()) await seedIfEmpty();
      await reload();
      bindEvents();
      renderAll();
      switchView('sale');
      window.POSApp = { State: State, receiptHTML: receiptHTML, printReceipt: printReceipt, Store: Store, refresh: renderAll };
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      }
    } catch (e) {
      console.error(e);
      document.body.insertAdjacentHTML('afterbegin',
        '<div style="padding:16px;background:#fdeaea;color:#b91c1c;font-family:sans-serif">حصل خطأ في التشغيل: ' + esc(e.message) + '</div>');
    }
  }

  window.addEventListener('unhandledrejection',function(e){ if(e.reason && e.reason.message) toast(e.reason.message); });
  window.addEventListener('online', function () { toast('رجع النت'); });
  window.addEventListener('offline', function () { toast('مفيش نت — التطبيق شغال عادي'); });
  document.addEventListener('DOMContentLoaded', boot);
})();
