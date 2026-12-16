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
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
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
      shopName: 'بقالة', cashierName: 'كاشير ١', currency: 'ج.م', phone: '',
      lowStock: 5, expiryDays: 30, seeded: false, counter: 1000
    }, meta.settings || {});
    State.meta = meta;
    State.shift = State.shifts.filter(function (s) { return !s.closedAt; })[0] || null;
  }

  async function saveMeta(patch) {
    State.meta = Object.assign({}, State.meta, patch);
    await Store.setMeta(patch);
  }
  async function saveSettings(patch) {
    State.settings = Object.assign({}, State.settings, patch);
    await saveMeta({ settings: State.settings });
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
  function cartTotals() {
    var sub = 0, qty = 0;
    State.cart.forEach(function (l) { sub += l.price * l.qty; qty += l.qty; });
    return { subtotal: Math.round(sub * 100) / 100, qty: qty };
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
  function addToCart(product, qty) {
    if (!product) return;
    var line = null;
    for (var i = 0; i < State.cart.length; i++) if (State.cart[i].productId === product.id) line = State.cart[i];
    var inCart = line ? line.qty : 0;
    if (product.stock <= inCart) {
      toast('الكمية المتاحة في المخزون: ' + num(product.stock));
      return;
    }
    if (line) line.qty += (qty || 1);
    else State.cart.push({
      productId: product.id, name: product.name, price: product.sellPrice,
      buyPrice: product.buyPrice, unit: product.unit, qty: qty || 1
    });
    vibrate(10);
    renderCart();
    var s = $('#saleSearch'); if (s) s.value = '';
    renderSaleResults('');
  }
  function changeQty(productId, delta) {
    for (var i = 0; i < State.cart.length; i++) {
      var l = State.cart[i];
      if (l.productId === productId) {
        var p = findProduct(productId);
        var next = l.qty + delta;
        if (next <= 0) { State.cart.splice(i, 1); }
        else if (p && next > p.stock) { toast('المتاح في المخزون: ' + num(p.stock)); }
        else l.qty = next;
        break;
      }
    }
    renderCart();
  }

  function renderCart() {
    var box = $('#cartList'), t = cartTotals();
    if (!State.cart.length) {
      box.innerHTML = '<div class="cart-empty">الفاتورة فاضية — امسح باركود أو دوس على صنف من فوق</div>';
    } else {
      box.innerHTML = State.cart.map(function (l) {
        return '<div class="line">' +
          '<div class="l-main"><div class="l-name">' + esc(l.name) + '</div>' +
          '<div class="l-meta">' + num(l.price) + ' × ' + num(l.qty) + (l.unit && l.unit !== 'قطعة' ? ' ' + esc(l.unit) : '') + '</div></div>' +
          '<div class="l-total mono">' + money(l.price * l.qty) + '</div>' +
          '<div class="stepper">' +
          '<button data-qty="' + l.productId + '" data-d="-1">−</button>' +
          '<span class="qty">' + num(l.qty) + '</span>' +
          '<button data-qty="' + l.productId + '" data-d="1">+</button>' +
          '</div>' +
          '<button class="del" data-del="' + l.productId + '">حذف</button>' +
          '</div>';
      }).join('');
    }
    $('#cartTotal').textContent = money(t.subtotal);
    $('#cartItems').textContent = t.qty ? t.qty + ' قطعة · ' + State.cart.length + ' صنف' : 'الفاتورة فاضية';
    $('#cartCount').textContent = State.cart.length ? State.cart.length + ' صنف' : 'فاضية';
    $('#payBtn').disabled = !State.cart.length;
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
      return '<div class="r" data-add="' + p.id + '">' +
        '<div><div class="n" style="font-weight:700">' + esc(p.name) + '</div>' +
        '<div class="m tiny muted">' + esc(p.barcode || 'بدون باركود') + ' · متاح ' + num(p.stock) + '</div></div>' +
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
    var list = State.products.slice().sort(function (a, b) {
      var qa = qty[a.id] || 0, qb = qty[b.id] || 0;
      if (qb !== qa) return qb - qa;
      return (a.sort || 0) - (b.sort || 0);
    }).slice(0, 12);
    $('#quickGrid').innerHTML = list.map(function (p) {
      return '<button class="tile" data-add="' + p.id + '">' +
        '<span class="t-name">' + esc(p.name) + '</span>' +
        '<span class="t-price">' + money(p.sellPrice) + '</span>' +
        '<span class="t-stock">' + (p.stock > 0 ? 'متاح ' + num(p.stock) : 'خلص') + '</span>' +
        '</button>';
    }).join('');
  }

  /* ---------------- checkout ---------------- */
  function openPaySheet() {
    if (!State.shift) { openShiftSheet(); return; }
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
          return '<option value="' + c.id + '">' + esc(c.name) + (c.balance ? ' — عليه ' + money(c.balance) : '') + '</option>';
        }).join('') + '</select></div>' +
        '<button class="link" id="newCustomerFromPay">+ عميل جديد</button>'
        : '<p class="tiny muted">مفيش عملاء آجل لسه. ضيف عميل الأول.</p>' +
          '<button class="btn soft wide" id="newCustomerFromPay">إضافة عميل آجل</button>') +
      '</div>' +
      '</div>' +
      '<div class="sheet-foot"><button class="btn wide" id="confirmPay">تأكيد البيع</button></div>'
    );

    var method = 'cash';
    function refreshCash() {
      var paid = parseFloat(($('#paidInput') || {}).value || 0) || 0;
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
        var paid = parseFloat($('#paidInput').value || 0) || 0;
        if (paid + 0.001 < t.subtotal) { toast('المبلغ المستلم أقل من الإجمالي'); return; }
        opts.paid = paid; opts.change = Math.round((paid - t.subtotal) * 100) / 100;
      }
      if (method === 'wallet') opts.note = ($('#walletType') || {}).value || '';
      if (method === 'credit') {
        var sel = $('#creditCustomer');
        if (!sel) { toast('ضيف عميل آجل الأول'); return; }
        opts.customerId = sel.value;
        opts.customerName = sel.options[sel.selectedIndex].textContent.split(' — ')[0];
      }
      commitSale(opts);
    });
    var nc = $('#newCustomerFromPay');
    if (nc) nc.addEventListener('click', function () { openCustomerSheet(null, true); });
  }

  async function commitSale(opts) {
    var t = cartTotals();
    if (!t.qty) return;
    if (!State.shift) { toast('افتح وردية الأول'); return; }
    State.settings.counter = (State.settings.counter || 1000) + 1;
    var sale = {
      id: uid('sale'), no: State.settings.counter, ts: Date.now(),
      shiftId: State.shift.id, cashier: State.settings.cashierName,
      items: State.cart.map(function (l) {
        return {
          productId: l.productId, name: l.name, qty: l.qty, price: l.price,
          buyPrice: l.buyPrice || 0, total: Math.round(l.price * l.qty * 100) / 100
        };
      }),
      subtotal: t.subtotal, discount: 0, total: t.subtotal,
      method: opts.method, paid: opts.paid, change: opts.change || 0,
      customerId: opts.customerId || null, customerName: opts.customerName || '',
      note: opts.note || ''
    };
    var changed = [];
    for (var i = 0; i < sale.items.length; i++) {
      var p = findProduct(sale.items[i].productId);
      if (!p) continue;
      p.stock = Math.round((p.stock - sale.items[i].qty) * 1000) / 1000;
      changed.push(p);
    }
    await Store.putMany('products', changed);
    await Store.put('sales', sale);
    if (opts.method === 'credit' && opts.customerId) {
      var c = State.customers.filter(function (x) { return x.id === opts.customerId; })[0];
      if (c) { c.balance = Math.round(((c.balance || 0) + sale.total) * 100) / 100; await Store.put('customers', c); }
    }
    await saveMeta({ settings: State.settings });
    State.cart = [];
    await reload();
    closeSheet();
    renderAll();
    showSaleDone(sale);
  }

  function showSaleDone(sale) {
    openSheet(
      '<div class="sheet-head"><h3>تم حفظ الفاتورة</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body" style="text-align:center">' +
      '<div style="width:62px;height:62px;border-radius:50%;background:var(--ok-l);display:grid;place-items:center;margin:0 auto">' +
      '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#15803d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></div>' +
      '<div class="big-num" style="margin-top:6px">' + money(sale.total) + '</div>' +
      '<p class="muted" style="margin:2px 0 14px">فاتورة رقم ' + sale.no + ' · ' + arTime(sale.ts) + '</p>' +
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
    if (p.stock <= 0) out.push('<span class="badge out">خلص</span>');
    else if (p.stock <= (p.minStock || 0)) out.push('<span class="badge low">قليل</span>');
    if (p.expiry) {
      var days = Math.ceil((new Date(p.expiry + 'T00:00:00').getTime() - startOfDay()) / 864e5);
      if (days < 0) out.push('<span class="badge exp">منتهي</span>');
      else if (days <= (State.settings.expiryDays || 30)) out.push('<span class="badge soon">ينتهي بعد ' + days + ' يوم</span>');
    }
    return out.join('');
  }
  function stockValue(p) { return (p.stock || 0) * (p.buyPrice || 0); }


  function renderStockSummary(list, q) {
    var buy = 0, sell = 0, qty = 0;
    list.forEach(function (p) {
      buy += (p.buyPrice || 0) * (p.stock || 0);
      sell += (p.sellPrice || 0) * (p.stock || 0);
      qty += (p.stock || 0);
    });
    var names = { all: 'كل الأصناف', low: 'قليل المخزون', out: 'اللي خلص', expiry: 'قرب ينتهي', dead: 'مش بيتحرك' };
    var scope = names[State.stockFilter] || 'كل الأصناف';
    var profit = sell - buy;
    $('#stockSummary').innerHTML =
      '<div class="grid">' +
      '<div><span class="k">إجمالي المخزون بسعر الشراء</span><b>' + money(buy) + '</b></div>' +
      '<div><span class="k">إجمالي المخزون بسعر البيع</span><b>' + money(sell) + '</b></div>' +
      '<div class="small"><span class="k">عدد الأصناف</span><b>' + list.length + '</b></div>' +
      '<div class="small"><span class="k">إجمالي الكميات</span><b>' + num(qty) + '</b></div>' +
      '</div>' +
      '<div class="scope"><span>الحساب على: ' + scope + (q ? ' · بحث «' + esc(q) + '»' : '') + '</span>' +
      '<span>لو اتباع كله: ' + money(profit) + '</span></div>';
  }

  function renderStock() {
    var chips = [['all', 'الكل'], ['low', 'قليل المخزون'], ['out', 'خلص'], ['expiry', 'قرب ينتهي'], ['dead', 'مش بيتحرك']];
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
      return '<div class="row" data-product="' + p.id + '">' +
        '<div class="grow"><div class="n">' + esc(p.name) + productStatus(p) + '</div>' +
        '<div class="m">' + (p.category ? esc(p.category) + ' · ' : '') + 'شراء ' + num(p.buyPrice) + ' · بيع ' + num(p.sellPrice) +
        (p.barcode ? ' · ' + esc(p.barcode) : '') + '</div></div>' +
        '<div class="end"><b>' + num(p.stock) + ' ' + esc(p.unit || 'قطعة') + '</b>' +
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
      '<div class="field"><label>تاريخ الانتهاء (اختياري)</label><input id="pExpiry" type="date" value="' + esc(p.expiry || '') + '" /></div>' +
      '<div class="card" id="pProfit" style="background:var(--brand-l);border-color:#cdeae6"></div>' +
      '</div>' +
      '<div class="sheet-foot">' +
      (product ? '<button class="btn danger" id="pDelete">حذف</button>' : '') +
      '<button class="btn" id="pSave" style="flex:1">حفظ</button></div>'
    );
    function readForm() {
      return {
        name: $('#pName').value.trim(), barcode: $('#pBarcode').value.trim(),
        category: $('#pCategory').value.trim(), unit: $('#pUnit').value,
        buyPrice: parseFloat($('#pBuy').value || 0) || 0, sellPrice: parseFloat($('#pSell').value || 0) || 0,
        stock: parseFloat($('#pStock').value || 0) || 0, minStock: parseFloat($('#pMin').value || 0) || 0,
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
    ['pBuy', 'pSell', 'pStock'].forEach(function (id) { $('#' + id).addEventListener('input', refreshProfit); });
    refreshProfit();
    $('#pScan').addEventListener('click', function () {
      startScan(function (code) { $('#pBarcode').value = code; toast('تم قراءة الباركود'); });
    });
    $('#pSave').addEventListener('click', async function () {
      var f = readForm();
      if (!f.name) { toast('اكتب اسم الصنف'); return; }
      if (f.sellPrice <= 0) { toast('اكتب سعر البيع'); return; }
      var doc = Object.assign({}, p, f, { id: p.id || uid('p'), sort: p.sort || State.products.length, updatedAt: Date.now() });
      await Store.put('products', doc);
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
      '<div class="stats-line"><span>المخزون الحالي</span><b>' + num(p.stock) + ' ' + esc(p.unit) + '</b></div>' +
      '<div class="stats-line"><span>الوحدة</span><b>' + esc(p.unit) + '</b></div>' +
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
        p.stock = Math.round((p.stock + Number(b.dataset.stock)) * 1000) / 1000;
        await Store.put('products', p); await reload(); renderAll(); openProductDetail(p.id);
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
        var q = parseFloat($('#inQty').value || 0) || 0, pr = parseFloat($('#inPrice').value || 0) || 0;
        if (q <= 0) { toast('اكتب الكمية'); return; }
        p.stock = Math.round((p.stock + q) * 1000) / 1000;
        if (pr > 0) p.buyPrice = pr;
        await Store.put('products', p); await reload(); renderAll(); closeSheet(); toast('تم التوريد');
      });
    });
    $('#pEdit').addEventListener('click', function () { openProductSheet(findProduct(p.id)); });
    $('#pAddToCart').addEventListener('click', function () { closeSheet(); addToCart(findProduct(p.id)); });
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
      return '<div class="row" data-customer="' + c.id + '">' +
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
        balance: parseFloat($('#cBal').value || 0) || 0, note: $('#cNote').value.trim(), updatedAt: Date.now()
      });
      await Store.put('customers', doc);
      await reload(); renderAll(); closeSheet();
      toast('تم الحفظ');
      if (thenPay) openPaySheet();
    });
  }

  function openCustomerDetail(id) {
    var c = State.customers.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var lines = [];
    State.sales.forEach(function (s) {
      if (s.customerId === id) lines.push({ ts: s.ts, label: 'فاتورة آجل #' + s.no, amount: s.total });
    });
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
      window.open('https://wa.me/' + (phone || '') + '?text=' + encodeURIComponent(txt), '_blank');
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
      var amt = parseFloat($('#payAmt').value || 0) || 0;
      if (amt <= 0) { toast('اكتب المبلغ'); return; }
      if (!State.shift) { toast('افتح وردية الأول'); return; }
      await Store.put('payments', {
        id: uid('pay'), ts: Date.now(), customerId: c.id, customerName: c.name,
        amount: amt, method: method, shiftId: State.shift.id, cashier: State.settings.cashierName
      });
      c.balance = Math.round((customerBalance(c) - amt) * 100) / 100;
      await Store.put('customers', c);
      await reload(); renderAll(); closeSheet();
      toast('تم تسجيل الدفعة');
    });
  }

  /* ================= SHIFT ================= */
  function shiftTotals(shift) {
    var out = { cashSales: 0, walletSales: 0, creditSales: 0, returnsCash: 0, paymentsCash: 0, count: 0, total: 0 };
    if (!shift) return out;
    State.sales.forEach(function (s) {
      if (s.shiftId !== shift.id) return;
      out.count++; out.total += s.total;
      if (s.method === 'cash') out.cashSales += s.total;
      else if (s.method === 'wallet') out.walletSales += s.total;
      else out.creditSales += s.total;
    });
    State.returns.forEach(function (r) {
      if (r.shiftId === shift.id && r.refundMethod === 'cash') out.returnsCash += r.total;
    });
    State.payments.forEach(function (p) {
      if (p.shiftId === shift.id && p.method === 'cash') out.paymentsCash += p.amount;
    });
    out.expected = Math.round((shift.openingCash + out.cashSales - out.returnsCash + out.paymentsCash) * 100) / 100;
    return out;
  }

  function openShiftSheet() {
    if (State.shift) { closeShiftSheet(); return; }
    openSheet(
      '<div class="sheet-head"><h3>فتح وردية</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="field"><label>اسم الكاشير</label><input id="shCashier" value="' + esc(State.settings.cashierName) + '" /></div>' +
      '<div class="field"><label>النقدية في الدرج دلوقتي (بداية الوردية)</label><input id="shOpening" inputmode="decimal" value="0" /></div>' +
      '<p class="tiny muted">الوردية هي اللي بتخليك تعرف آخر اليوم الفرق بين النقدية اللي في الدرج والمفروض تكون.</p>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="shOpen">ابدأ الوردية</button></div>'
    );
    $('#shOpen').addEventListener('click', async function () {
      var cashier = $('#shCashier').value.trim() || 'كاشير';
      var opening = parseFloat($('#shOpening').value || 0) || 0;
      await Store.put('shifts', {
        id: uid('shift'), cashier: cashier, openedAt: Date.now(), openingCash: opening,
        closedAt: null, countedCash: null, expectedCash: null, diff: null
      });
      await saveSettings({ cashierName: cashier });
      await reload(); renderAll(); closeSheet();
      toast('الوردية بدأت — بالتوفيق');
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
      '<div class="stats-line"><span>بدأت</span><b>' + arTime(shift.openedAt) + '</b></div>' +
      '<div class="stats-line"><span>نقدية البداية</span><b>' + money(shift.openingCash) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات كاش</span><b>' + money(t.cashSales) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات محفظة</span><b>' + money(t.walletSales) + '</b></div>' +
      '<div class="stats-line"><span>مبيعات آجل</span><b>' + money(t.creditSales) + '</b></div>' +
      '<div class="stats-line"><span>مرتجعات كاش</span><b>−' + money(t.returnsCash) + '</b></div>' +
      '<div class="stats-line"><span>دفعات آجل (كاش)</span><b>+' + money(t.paymentsCash) + '</b></div>' +
      '<div class="stats-line"><span><b>المفروض في الدرج</b></span><b style="color:var(--brand)">' + money(t.expected) + '</b></div>' +
      '</div>' +
      '<div class="field"><label>النقدية اللي عدّيتها في الدرج</label><input id="shCounted" inputmode="decimal" placeholder="0" /></div>' +
      '<div class="card" id="shDiff" style="text-align:center"><span class="k tiny muted">الفرق</span><div class="big-num">—</div></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="shClose">تقفيل الوردية</button></div>'
    );
    function refresh() {
      var counted = parseFloat($('#shCounted').value || 0) || 0;
      var diff = Math.round((counted - t.expected) * 100) / 100;
      $('#shDiff').innerHTML = '<span class="k tiny muted">الفرق</span><div class="big-num" style="color:' +
        (Math.abs(diff) < 0.01 ? 'var(--ok)' : 'var(--danger)') + '">' + (diff > 0 ? '+' : '') + money(diff) + '</div>' +
        '<div class="tiny muted">' + (Math.abs(diff) < 0.01 ? 'مطابق' : diff < 0 ? 'عجز في الدرج' : 'زيادة في الدرج') + '</div>';
    }
    $('#shCounted').addEventListener('input', refresh);
    refresh();
    $('#shClose').addEventListener('click', async function () {
      var counted = parseFloat($('#shCounted').value || 0) || 0;
      shift.closedAt = Date.now();
      shift.countedCash = counted;
      shift.expectedCash = t.expected;
      shift.diff = Math.round((counted - t.expected) * 100) / 100;
      shift.totals = t;
      await Store.put('shifts', shift);
      await reload(); renderAll(); closeSheet();
      toast('تم تقفيل الوردية');
    });
  }

  function renderShiftCard() {
    var box = $('#shiftCard');
    var s = State.shift;
    var pill = $('#shiftPill');
    if (!s) {
      pill.className = 'shift-pill off';
      pill.textContent = 'مفيش وردية — افتح';
      var last = State.shifts.filter(function (x) { return x.closedAt; }).sort(function (a, b) { return b.closedAt - a.closedAt; })[0];
      box.innerHTML = '<span class="k tiny muted">الوردية</span><div class="big-num" style="color:var(--danger)">مقفولة</div>' +
        '<p class="tiny muted">لازم تفتح وردية قبل ما تبيع، عشان تقفيل الصندوق في آخر اليوم يبقى مظبوط.</p>' +
        '<button class="btn wide" id="shiftOpenBtn">فتح وردية</button>' +
        (last ? '<div class="stats-line" style="margin-top:10px"><span>آخر وردية (' + last.cashier + ')</span><b>' +
          (last.diff === 0 ? 'مطابق' : (last.diff > 0 ? 'زيادة ' : 'عجز ') + money(Math.abs(last.diff))) + '</b></div>' : '');
      $('#shiftOpenBtn').addEventListener('click', openShiftSheet);
      return;
    }
    var t = shiftTotals(s);
    pill.className = 'shift-pill';
    pill.textContent = 'الوردية مفتوحة · ' + arTime(s.openedAt);
    box.innerHTML = '<span class="k tiny muted">الوردية الحالية — ' + esc(s.cashier) + '</span>' +
      '<div class="big-num">' + money(t.total) + '</div>' +
      '<div class="tiny muted">' + t.count + ' فاتورة · بدأت ' + arTime(s.openedAt) + '</div>' +
      '<div class="stats-line" style="margin-top:8px"><span>نقدية البداية</span><b>' + money(s.openingCash) + '</b></div>' +
      '<div class="stats-line"><span>كاش</span><b>' + money(t.cashSales) + '</b></div>' +
      '<div class="stats-line"><span>محفظة</span><b>' + money(t.walletSales) + '</b></div>' +
      '<div class="stats-line"><span>آجل</span><b>' + money(t.creditSales) + '</b></div>' +
      '<div class="stats-line"><span>المفروض في الدرج</span><b style="color:var(--brand)">' + money(t.expected) + '</b></div>' +
      '<button class="btn wide" id="shiftCloseBtn" style="margin-top:10px">تقفيل الوردية</button>';
    $('#shiftCloseBtn').addEventListener('click', closeShiftSheet);
  }

  /* ================= RETURNS ================= */
  function returnedQty(saleId, productId) {
    var q = 0;
    State.returns.forEach(function (r) {
      if (r.saleId !== saleId) return;
      (r.items || []).forEach(function (i) { if (i.productId === productId) q += i.qty; });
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
          return '<div class="row" data-return-sale="' + s.id + '"><div class="grow"><div class="n">#' + s.no + ' · ' + money(s.total) + '</div>' +
            '<div class="m">' + arDate(s.ts) + ' · ' + arTime(s.ts) + '</div></div><div class="end">›</div></div>';
        }).join('') +
        '</div>'
      );
      $('#retFind').addEventListener('click', function () {
        var no = parseInt($('#retNo').value, 10);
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

    var items = sale.items.map(function (i) {
      var avail = i.qty - returnedQty(sale.id, i.productId);
      return { productId: i.productId, name: i.name, price: i.price, max: avail, qty: 0 };
    }).filter(function (i) { return i.max > 0; });
    if (!items.length) { toast('الفاتورة دي مرتجعة بالكامل'); return; }

    openSheet(
      '<div class="sheet-head"><h3>مرتجع فاتورة #' + sale.no + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<p class="tiny muted" style="margin-top:0">حدد الكميات الراجعة:</p>' +
      items.map(function (i, idx) {
        return '<div class="row"><div class="grow"><div class="n">' + esc(i.name) + '</div>' +
          '<div class="m">' + money(i.price) + ' · اتشرى ' + num(i.max) + '</div></div>' +
          '<div class="stepper"><button data-rq="' + idx + '" data-d="-1">−</button>' +
          '<span class="qty" id="rq' + idx + '">0</span>' +
          '<button data-rq="' + idx + '" data-d="1">+</button></div></div>';
      }).join('') +
      '<div class="field" style="margin-top:10px"><label>سبب الإرجاع</label><select id="retReason">' +
      '<option>تالف / بايظ</option><option>تاريخ انتهاء قريب</option><option>خطأ في الصنف</option>' +
      '<option>العميل غيّر رأيه</option><option>خطأ في السعر</option><option>سبب تاني</option></select></div>' +
      '<div class="field"><label>طريقة رد الفلوس</label><select id="retRefund">' +
      '<option value="cash">كاش من الدرج</option><option value="wallet">محفظة</option>' +
      '<option value="credit">خصم من الآجل (لو الفاتورة آجل)</option><option value="none">بدون رد فلوس (استبدال)</option>' +
      '</select></div>' +
      '<div class="card" style="text-align:center"><span class="k tiny muted">قيمة المرتجع</span>' +
      '<div class="big-num" id="retTotal">' + money(0) + '</div></div>' +
      '</div><div class="sheet-foot"><button class="btn wide" id="retSave">تأكيد المرتجع</button></div>'
    );

    function total() {
      var t = 0;
      items.forEach(function (i) { t += i.qty * i.price; });
      return Math.round(t * 100) / 100;
    }
    $$('[data-rq]').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = items[Number(b.dataset.rq)];
        var next = i.qty + Number(b.dataset.d);
        if (next < 0) next = 0;
        if (next > i.max) { toast('أقصى كمية ' + num(i.max)); return; }
        i.qty = next;
        $('#rq' + b.dataset.rq).textContent = num(next);
        $('#retTotal').textContent = money(total());
      });
    });
    $('#retSave').addEventListener('click', async function () {
      var t = total();
      if (t <= 0) { toast('حدد كمية'); return; }
      if (!State.shift) { toast('افتح وردية الأول'); return; }
      var refund = $('#retRefund').value;
      var ret = {
        id: uid('ret'), ts: Date.now(), saleId: sale.id, saleNo: sale.no,
        shiftId: State.shift.id, cashier: State.settings.cashierName,
        reason: $('#retReason').value, refundMethod: refund, total: t,
        items: items.filter(function (i) { return i.qty > 0; }).map(function (i) {
          return { productId: i.productId, name: i.name, qty: i.qty, price: i.price };
        })
      };
      var changed = [];
      ret.items.forEach(function (i) {
        var p = findProduct(i.productId);
        if (p) { p.stock = Math.round((p.stock + i.qty) * 1000) / 1000; changed.push(p); }
      });
      if (changed.length) await Store.putMany('products', changed);
      await Store.put('returns', ret);
      if (refund === 'credit' && sale.customerId) {
        var c = State.customers.filter(function (x) { return x.id === sale.customerId; })[0];
        if (c) { c.balance = Math.round((customerBalance(c) - t) * 100) / 100; await Store.put('customers', c); }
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
    returns.forEach(function (r) {
      returnsTotal += r.total;
      (r.items || []).forEach(function (i) {
        var p = findProduct(i.productId);
        if (p) cogs -= (p.buyPrice || 0) * i.qty;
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
      '<span class="tiny muted">' + num(d.itemsQty) + ' قطعة اتباعت</span></div>' +
      '<div class="kpi' + (d.returnsTotal > 0 ? ' bad' : '') + '"><span class="k">مرتجعات</span><span class="v">' + money(d.returnsTotal) + '</span>' +
      '<span class="tiny muted">' + d.returns.length + ' مرتجع</span></div>';

    $('#payBreak').innerHTML =
      '<div class="stats-line"><span>كاش</span><b>' + money(d.cash) + '</b></div>' +
      '<div class="stats-line"><span>محفظة</span><b>' + money(d.wallet) + '</b></div>' +
      '<div class="stats-line"><span>آجل (على العملاء)</span><b>' + money(d.credit) + '</b></div>' +
      '<div class="stats-line"><span>دفعات آجل اتحصلت</span><b style="color:var(--ok)">' + money(d.paymentsTotal) + '</b></div>' +
      '<div class="stats-line"><span>تكلفة البضاعة المتباعة</span><b>' + money(d.cogs) + '</b></div>';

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
          return '<div class="stats-line"><span>' + esc(p.name) + '</span><b>' + num(p.stock) + ' ' + esc(p.unit) + '</b></div>';
        }).join('') + '</div>' : '') +
      (expiring.length ? '<div class="card"><b style="color:var(--danger)">قرب ينتهي / منتهي</b>' +
        expiring.slice(0, 10).map(function (p) {
          return '<div class="stats-line"><span>' + esc(p.name) + '</span><b>' + esc(p.expiry) + '</b></div>';
        }).join('') + '</div>' : '') +
      (!low.length && !expiring.length ? '<div class="empty">مفيش تنبيهات</div>' : '');

    var recent = State.sales.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 12);
    $('#recentSales').innerHTML = recent.length ? recent.map(function (s) {
      var m = s.method === 'cash' ? 'كاش' : s.method === 'wallet' ? 'محفظة' : 'آجل';
      return '<div class="row" data-sale="' + s.id + '" style="padding:8px 10px"><div class="grow">' +
        '<div class="n" style="font-size:13px">#' + s.no + ' · ' + money(s.total) + ' <span class="badge gray">' + m + '</span></div>' +
        '<div class="m">' + arTime(s.ts) + ' · ' + (s.items || []).length + ' صنف' + (s.customerName ? ' · ' + esc(s.customerName) : '') + '</div>' +
        '</div><div class="end">›</div></div>';
    }).join('') : '<div class="empty">مفيش فواتير</div>';

    $('#returnsCount').textContent = State.returns.length + ' مرتجع';
    var rets = State.returns.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 8);
    $('#returnsList').innerHTML = rets.length ? rets.map(function (r) {
      return '<div class="row" style="padding:8px 10px"><div class="grow"><div class="n" style="font-size:13px">#' + r.saleNo + ' · ' + money(r.total) + '</div>' +
        '<div class="m">' + esc(r.reason) + ' · ' + arTime(r.ts) + '</div></div></div>';
    }).join('') : '<div class="empty">مفيش مرتجعات</div>';
  }

  function openSaleSheet(id) {
    var s = State.sales.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    var m = s.method === 'cash' ? 'كاش' : s.method === 'wallet' ? 'محفظة' : 'آجل';
    openSheet(
      '<div class="sheet-head"><h3>فاتورة #' + s.no + '</h3><button class="close" data-close="1">✕</button></div>' +
      '<div class="sheet-body">' +
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="stats-line"><span>التاريخ</span><b>' + arDate(s.ts) + ' · ' + arTime(s.ts) + '</b></div>' +
      '<div class="stats-line"><span>الكاشير</span><b>' + esc(s.cashier) + '</b></div>' +
      '<div class="stats-line"><span>الدفع</span><b>' + m + (s.customerName ? ' — ' + esc(s.customerName) : '') + '</b></div>' +
      '<div class="stats-line"><span>الإجمالي</span><b>' + money(s.total) + '</b></div>' +
      (s.change ? '<div class="stats-line"><span>الباقي</span><b>' + money(s.change) + '</b></div>' : '') +
      '</div>' +
      (s.items || []).map(function (i) {
        return '<div class="stats-line"><span>' + esc(i.name) + ' × ' + num(i.qty) + '</span><b>' + money(i.total) + '</b></div>';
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
      L.push('  ' + num(i.qty) + ' × ' + num(i.price) + ' = ' + num(i.total));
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
      return '<tr><td>' + esc(i.name) + '<br><span style="font-size:9px">' + num(i.qty) + ' × ' + num(i.price) + '</span></td>' +
        '<td style="text-align:left">' + num(i.total) + '</td></tr>';
    }).join('');
    var m = sale.method === 'cash' ? 'كاش' : sale.method === 'wallet' ? 'محفظة' : 'آجل';
    return '<div class="receipt">' +
      '<h4>' + esc(State.settings.shopName || 'المحل') + '</h4>' +
      (State.settings.phone ? '<div class="c">ت: ' + esc(State.settings.phone) + '</div>' : '') +
      '<div class="c">فاتورة رقم ' + sale.no + '</div>' +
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
    $('#print-area').innerHTML = receiptHTML(sale);
    setTimeout(function () { window.print(); }, 120);
  }

  function shareWhatsApp(sale) {
    var txt = receiptLines(sale).join('\n');
    var phone = (sale.customerPhone || '').replace(/[^0-9]/g, '');
    if (phone && phone.indexOf('0') === 0) phone = '20' + phone.slice(1);
    var url = 'https://wa.me/' + (phone || '') + '?text=' + encodeURIComponent(txt);
    window.open(url, '_blank');
  }

  function showReceiptQR(sale) {
    var txt = receiptLines(sale).join('\n');
    var svg = '';
    try {
      var qr = qrcode(0, 'M');
      qr.addData(txt);
      qr.make();
      svg = qr.createSvgTag({ cellSize: 5, margin: 2 });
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
  var scanStream = null, scanRaf = null;

  function stopScan() {
    $('#scanner').classList.remove('open');
    if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = null; }
    if (scanStream) { scanStream.getTracks().forEach(function (t) { t.stop(); }); scanStream = null; }
  }

  function startScan(onCode) {
    if (!('BarcodeDetector' in window)) {
      toast('المتصفح ده مش بيدعم المسح بالكاميرا — استخدم قارئ باركود أو اكتب الرقم');
      return;
    }
    var detector = new window.BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']
    });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
      scanStream = stream;
      var video = $('#scanVideo');
      video.srcObject = stream;
      video.play();
      $('#scanner').classList.add('open');
      var done = false;
      function tick() {
        if (done) return;
        detector.detect(video).then(function (codes) {
          if (codes && codes.length) {
            done = true;
            var code = codes[0].rawValue;
            stopScan();
            onCode(code);
            return;
          }
          scanRaf = requestAnimationFrame(tick);
        }).catch(function () { scanRaf = requestAnimationFrame(tick); });
      }
      scanRaf = requestAnimationFrame(tick);
    }).catch(function () {
      toast('مش قادر أفتح الكاميرا — اسمح بالوصول للكاميرا من إعدادات المتصفح');
    });
  }

  /* ================= SETTINGS / BACKUP ================= */
  function renderSettings() {
    $('#setShop').value = State.settings.shopName || '';
    $('#setCashier').value = State.settings.cashierName || '';
    $('#setPhone').value = State.settings.phone || '';
    $('#setLow').value = State.settings.lowStock;
    $('#setExp').value = State.settings.expiryDays;
    $('#storageMode').textContent = Store.mode() === 'supabase' ? 'قاعدة أونلاين (Supabase)' : 'الجهاز (بدون نت)';
    if ($('#adapterMode')) $('#adapterMode').textContent = Store.mode() === 'supabase' ? 'Supabase (أونلاين)' : 'محلية (localStorage)';
    $('#statProducts').textContent = State.products.length;
    $('#statSales').textContent = State.sales.length;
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

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var snap = JSON.parse(reader.result);
        if (!snap.products && !snap.sales) throw new Error('ملف غير صالح');
        openConfirm('استيراد النسخة؟', 'البيانات الحالية هتتستبدل بالنسخة اللي في الملف.', async function () {
          await Store.restore(snap);
          await reload(); renderAll(); toast('تم الاستيراد');
        });
      } catch (e) { toast('الملف مش نسخة صالحة'); }
    };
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

  function renderAll() {
    $('#shopName').textContent = State.settings.shopName || 'المحل';
    $('#cashierLine').textContent = (State.shift ? State.shift.cashier : State.settings.cashierName || 'كاشير') +
      (State.shift ? ' · وردية مفتوحة' : ' · مفيش وردية');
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
      var v = e.target.value.trim();
      if (!v) return;
      var byCode = byBarcode(v);
      if (byCode) { addToCart(byCode); return; }
      var first = $('#saleResults .r');
      if (first) { addToCart(findProduct(first.dataset.add)); return; }
      if (/^\d{6,}$/.test(v)) { toast('مفيش صنف بالباركود ده'); }
    });
    $('#quickMore').addEventListener('click', function () { switchView('stock'); });
    $('#scanBtn').addEventListener('click', function () {
      startScan(function (code) {
        var p = byBarcode(code);
        if (p) { addToCart(p); toast('تمت إضافة ' + p.name); }
        else { $('#saleSearch').value = code; renderSaleResults(code); toast('الباركود مش متسجل — ضيفه من المخزون'); }
      });
    });
    $('#scanClose').addEventListener('click', stopScan);
    $('#payBtn').addEventListener('click', openPaySheet);

    document.addEventListener('click', function (e) {
      var add = e.target.closest('[data-add]');
      if (add) { addToCart(findProduct(add.dataset.add)); return; }
      var q = e.target.closest('[data-qty]');
      if (q) { changeQty(q.dataset.qty, Number(q.dataset.d)); return; }
      var del = e.target.closest('[data-del]');
      if (del) {
        State.cart = State.cart.filter(function (l) { return l.productId !== del.dataset.del; });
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
    $('#saveSettings').addEventListener('click', async function () {
      await saveSettings({
        shopName: $('#setShop').value.trim() || 'المحل',
        cashierName: $('#setCashier').value.trim() || 'كاشير',
        phone: $('#setPhone').value.trim(),
        lowStock: parseFloat($('#setLow').value || 5) || 5,
        expiryDays: parseFloat($('#setExp').value || 30) || 30
      });
      if (State.shift) { State.shift.cashier = State.settings.cashierName; await Store.put('shifts', State.shift); }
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
      await Store.use(new POSStore.LocalAdapter());
      await reload();
      await seedIfEmpty();
      await reload();
      bindEvents();
      renderAll();
      switchView('sale');
      if (!State.shift) {
        setTimeout(function () {
          if (!State.shift) openShiftSheet();
        }, 600);
      }
      window.POSApp = { State: State, receiptHTML: receiptHTML, printReceipt: printReceipt, Store: Store };
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      }
    } catch (e) {
      console.error(e);
      document.body.insertAdjacentHTML('afterbegin',
        '<div style="padding:16px;background:#fdeaea;color:#b91c1c;font-family:sans-serif">حصل خطأ في التشغيل: ' + esc(e.message) + '</div>');
    }
  }

  window.addEventListener('online', function () { toast('رجع النت'); });
  window.addEventListener('offline', function () { toast('مفيش نت — التطبيق شغال عادي'); });
  document.addEventListener('DOMContentLoaded', boot);
})();
