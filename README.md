# كاشير البقالة

تطبيق كاشير لمحل بقالة، شغال من المتصفح على أي موبايل أو تابلت — من غير تنزيل ومن غير نت.

## المميزات

- **بيع سريع**: بحث بالاسم أو الباركود، مسح بالكاميرا، أزرار للأصناف اللي بتتباع كل يوم.
- **مخزون بتفاصيل**: اسم الصنف، القسم، الوحدة (قطعة/كجم/لتر/علبة/كرتونة…)، سعر الشراء، سعر البيع، الكمية، حد التنبيه، تاريخ الانتهاء.
- **خصم تلقائي من المخزون** مع كل فاتورة + تنبيهات للمخزون القليل والانتهاء.
- **المكسب الحقيقي**: كل صنف شايل سعر شراء وسعر بيع، فالتقارير بتطلع المكسب الصافي مش المبيعات بس.
- **الآجل**: حساب لكل عميل، رصيد، كشف حساب، تسجيل دفعات، وتذكير واتساب.
- **ورديات وتقفيل صندوق**: نقدية البداية، المتوقع في الدرج، الفرق (عجز/زيادة).
- **مرتجعات** بسبب واضح وطريقة رد فلوس (كاش/محفظة/خصم آجل)، وبترجّع الكمية للمخزون.
- **طباعة إيصال 58 مم** + مشاركة الفاتورة واتساب + QR.
- **تقارير**: مبيعات، مكسب، طرق دفع (كاش/محفظة/آجل)، أعلى الأصناف، أصناف مش بتتحرك.
- **أوفلاين بالكامل** (service worker) + تصدير واستيراد نسخة احتياطية JSON.

## التشغيل

الموقع ثابت (static) — مفيش build. الملفات:

```
index.html              الواجهة
app.js                  منطق التطبيق
store.js                طبقة البيانات (storage adapter)
qrcode.js               توليد QR (مكتبة qrcode-generator — MIT)
sw.js                   service worker (أوفلاين)
manifest.webmanifest    بيانات التطبيق (PWA)
```

افتح `index.html` من أي سيرفر ثابت (GitHub Pages مثلًا).

## البيانات

كل البيانات في `localStorage` على الجهاز (`pos.db.v1`). النسخ الاحتياطي بيصدّر نفس الشكل.

### تشغيل أكتر من كاشير على أكتر من جهاز

`store.js` فيه واجهة واحدة (`LocalAdapter` و`SupabaseAdapter` بنفس الميثودز). عشان تشتغل أونلاين:

1. اعمل حساب مجاني على supabase.com.
2. في SQL Editor شغّل الجداول:

```sql
create table products  (id text primary key, name text, barcode text, category text, unit text,
  "buyPrice" numeric, "sellPrice" numeric, stock numeric, "minStock" numeric, expiry text,
  note text, sort int, "createdAt" bigint, "updatedAt" bigint);
create table sales     (id text primary key, no int, ts bigint, "shiftId" text, cashier text,
  items jsonb, subtotal numeric, discount numeric, total numeric, method text, paid numeric,
  change numeric, "customerId" text, "customerName" text, note text);
create table returns   (id text primary key, ts bigint, "saleId" text, "saleNo" int, "shiftId" text,
  cashier text, reason text, "refundMethod" text, total numeric, items jsonb);
create table customers (id text primary key, name text, phone text, balance numeric, note text, "updatedAt" bigint);
create table payments  (id text primary key, ts bigint, "customerId" text, "customerName" text,
  amount numeric, method text, "shiftId" text, cashier text);
create table shifts    (id text primary key, cashier text, "openedAt" bigint, "openingCash" numeric,
  "closedAt" bigint, "countedCash" numeric, "expectedCash" numeric, diff numeric, totals jsonb);
create table settings  (id text primary key, data jsonb);
```

3. في `app.js` عند `boot()` بدّل:

```js
await Store.use(new POSStore.LocalAdapter());
```

بـ:

```js
await Store.use(new POSStore.SupabaseAdapter({ url: 'https://xxxx.supabase.co', key: 'anon-key' }));
```

بس كده — نفس الواجهة ونفس الشاشات، وأكتر من كاشير بيشوفوا نفس البيانات.
