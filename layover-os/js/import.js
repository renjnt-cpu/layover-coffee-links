/* LAYOVER OS - import: POS sales files (.csv/.xlsx) and the embedded starting data.
   Customer names, room numbers and notes are used only to detect the sales channel; they are never stored. */
(function (root) {
  'use strict';
  var U = root.LOS.U || require('./util.js'), S = root.LOS.Store || require('./store.js'), E = root.LOS.E || require('./engine.js'), I = {};
  root.LOS.Imp = I;
  var MAX = 30000;

  // ---------- reading files (nothing leaves the device)
  I.csv = function (t) {
    t = t.replace(/^\uFEFF/, ''); var l1 = t.split('\n')[0], sep = l1.split('\t').length > l1.split(',').length ? '\t' : l1.split(';').length > l1.split(',').length ? ';' : ',', out = [[]], cell = '', q = false;
    for (var i = 0; i < t.length; i++) { var x = t[i];
      if (q) { if (x === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += x; }
      else if (x === '"' && cell === '') q = true; else if (x === sep) { out[out.length - 1].push(cell); cell = ''; } else if (x === '\n') { out[out.length - 1].push(cell.replace(/\r$/, '')); cell = ''; out.push([]); } else cell += x; }
    out[out.length - 1].push(cell); return out;
  };
  async function xlsx(buf) {
    var v = new DataView(buf), b = new Uint8Array(buf), files = {}, e = buf.byteLength - 22, total = 0; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not a valid .xlsx file.');
    var p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true);
    for (var i = 0; i < n; i++) { var nl = v.getUint16(p + 28, true); files[new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl))] = { m: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), big: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) }; p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
    var get = async function (name) { var f = files[name]; if (!f) return null; total += f.big; if (total > 8e7) throw new Error('This file is too large.'); var s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.subarray(s, s + f.size);
      return new DOMParser().parseFromString(f.m === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(), 'application/xml'); };
    var els = function (x, t) { return Array.from(x.getElementsByTagNameNS('*', t)); }, txt = function (x) { return els(x, 't').map(function (t) { return t.textContent; }).join(''); };
    var wb = await get('xl/workbook.xml'), rel = await get('xl/_rels/workbook.xml.rels'); if (!wb || !rel) throw new Error('This is not a valid .xlsx file.');
    var ss = await get('xl/sharedStrings.xml'), strings = ss ? els(ss, 'si').map(txt) : [], sh = els(wb, 'sheet')[0], rid = sh.getAttribute('r:id'), target = els(rel, 'Relationship').find(function (r) { return r.getAttribute('Id') === rid; }).getAttribute('Target');
    var doc = await get(target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target);
    return els(doc, 'row').map(function (r) { var out = []; els(r, 'c').forEach(function (c) { var ref = (c.getAttribute('r') || '').replace(/\d/g, ''), at = ref ? ref.split('').reduce(function (a, x) { return a * 26 + x.charCodeAt(0) - 64; }, 0) - 1 : out.length, val = els(c, 'v')[0], t = c.getAttribute('t'); out[at] = t === 's' ? strings[+(val && val.textContent)] : t === 'inlineStr' ? txt(c) : val ? val.textContent : ''; }); return Array.from(out, function (x) { return x == null ? '' : x; }); });
  }
  I.read = async function (file) {
    if (/\.csv$/i.test(file.name)) return I.csv(await file.text()); if (/\.xlsx$/i.test(file.name)) return xlsx(await file.arrayBuffer());
    throw new Error('Choose a .csv or .xlsx file from your POS.');
  };

  // ---------- understanding the rows
  var COLS = { no: ['inv', 'invoice', 'orderid', 'orderno', 'ordernumber', 'receiptno', 'code'], product: ['product', 'productname', 'item', 'itemname'], qty: ['qty', 'quantity'], total: ['totalproductprice', 'total', 'linetotal', 'netsales', 'amount'], price: ['price', 'unitprice'], when: ['datetime', 'date', 'createdat', 'orderdate'], time: ['time'], method: ['sellingmethod', 'channel', 'source', 'ordertype'], note: ['note', 'notes'], cust: ['customername', 'customer'] };
  var norm = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var num = function (s) { s = String(s == null ? '' : s).replace(/[₱,\s]/g, ''); return s === '' ? NaN : +s; };
  I.channel = function (method, cust, note) {
    var t = [method, cust, note].join(' ').toLowerCase();
    if (/food\s*panda|\bfp\b/.test(t)) return 'Foodpanda'; if (/grab|\bgf\s*-/.test(t)) return 'GrabFood';
    if (/room|bldg|\bunit\b|\bb\d{1,2}\s*-/.test(t)) return 'Room delivery'; return norm(t) && !/^\s*none\s*$/.test(t) ? 'Walk-in' : 'Not specified';
  };
  I.guessCat = function (n) {
    n = n.toLowerCase();
    if (/^add |^extra |syrup|sauce|cold ?foam|^breve|boba pearl|espresso shot|lettuce/.test(n)) return 'cat_addon';
    if (/combo|silog|burger|sandwich|fries|corn$|clubhouse|champorado/.test(n)) return 'cat_food';
    if (/halo|mais con|sticky rice|pudding|buko pandan|coffee jelly/.test(n)) return 'cat_dessert';
    if (/ice ?cream|cookies and cream|mango graham/.test(n)) return 'cat_ice';
    if (/brownie|brookie|cookie|tart|crinkle|pie|donut|dunot/.test(n)) return 'cat_bake';
    if (/matcha|hojicha/.test(n)) return 'cat_matcha';
    if (/milk ?tea|milo|cloud|chocolate$|choco ?mallow|black tea|oatside|water|lemon/.test(n)) return 'cat_noncoffee';
    if (/latte|coffee|americano|mocha|sea ?salt|macchiato|cap+uc+ino|caramel|barista|toffee|brulee|hazelnut/.test(n)) return 'cat_coffee';
    return 'cat_other';
  };
  I.CATS = [['cat_coffee', 'Coffee'], ['cat_matcha', 'Matcha'], ['cat_noncoffee', 'Non-coffee drinks'], ['cat_dessert', 'Desserts'], ['cat_ice', 'Ice cream'], ['cat_bake', 'Baked goods'], ['cat_food', 'Meals & snacks'], ['cat_addon', 'Add-ons'], ['cat_other', 'Other']];

  // rows -> {orders:[{no,date,time,ch,lines:[{name,qty,total}]}], errors:[], dayFirst}
  I.parse = function (rows) {
    var hi = rows.findIndex(function (r) { var n = r.map(norm); return n.some(function (x) { return COLS.product.indexOf(x) >= 0; }) && n.some(function (x) { return COLS.when.indexOf(x) >= 0; }); });
    if (hi < 0) throw new Error('The file needs at least these columns: INV, PRODUCT, QTY, PRICE (or TOTAL) and DATETIME.');
    var head = rows[hi].map(norm), at = {}; Object.keys(COLS).forEach(function (k) { for (var i = 0; i < COLS[k].length && at[k] == null; i++) { var x = head.indexOf(COLS[k][i]); if (x >= 0) at[k] = x; } });
    ['no', 'product', 'qty', 'when'].forEach(function (k) { if (at[k] == null) throw new Error('Missing column: ' + { no: 'INV (order number)', product: 'PRODUCT', qty: 'QTY', when: 'DATETIME' }[k] + '.'); });
    if (at.total == null && at.price == null) throw new Error('Missing column: TOTAL PRODUCT PRICE or PRICE.');
    var data = rows.slice(hi + 1).map(function (r, i) { return { r: r, n: hi + i + 2 }; }).filter(function (x) { return x.r.some(function (c) { return String(c).trim() !== ''; }); });
    if (data.length > MAX) throw new Error('This file has more than ' + MAX + ' rows. Export one month at a time.');
    // 01/05 can mean two dates: look through the whole file for a day above 12 to decide which part is the day
    var a12 = false, b12 = false; data.forEach(function (x) { var m = String(x.r[at.when]).match(/^(\d{1,2})[\/-](\d{1,2})[\/-]\d{4}/); if (m) { if (+m[1] > 12) a12 = true; if (+m[2] > 12) b12 = true; } });
    var errors = [], by = {}, list = [], dayFirst = !b12 || a12; if (a12 && b12) errors.push('Dates in this file mix day/month and month/day.');
    var when = function (s, t) {
      s = String(s).trim(); var d, h, x;
      if (/^\d{5}(\.\d+)?$/.test(s)) { x = new Date(Math.round((+s - 25569) * 86400) * 1000).toISOString(); d = x.slice(0, 10); h = x.slice(11, 16); }
      else if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) d = x[1] + '-' + U.pad(+x[2]) + '-' + U.pad(+x[3]);
      else if ((x = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/))) d = x[3] + '-' + U.pad(dayFirst ? +x[2] : +x[1]) + '-' + U.pad(dayFirst ? +x[1] : +x[2]);
      var chk = d && new Date(d + 'T00:00:00Z'); if (!d || isNaN(chk) || chk.toISOString().slice(0, 10) !== d) return null;
      var hm = (String(t || '') + ' ' + s).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i); if (hm) { var H = +hm[1]; if (hm[3]) H = H % 12 + (/p/i.test(hm[3]) ? 12 : 0); h = U.pad(H) + ':' + hm[2]; }
      return { d: d, t: h || '' };
    };
    data.forEach(function (x) {
      var r = x.r, no = String(r[at.no] == null ? '' : r[at.no]).trim().replace(/\.0$/, ''), name = String(r[at.product] || '').trim().replace(/\s+/g, ' ');
      if (!no && !name) return; if (/^(grand )?total$/i.test(no) || /^(grand )?total$/i.test(name)) return;
      var w = when(r[at.when], at.time != null ? r[at.time] : ''), q = num(r[at.qty]), tot = at.total != null ? num(r[at.total]) : NaN; if (isNaN(tot) && at.price != null) tot = num(r[at.price]) * q;
      var e = !no ? 'no order number' : !name ? 'no product name' : !w ? 'date not understood ("' + r[at.when] + '")' : !(q > 0) ? 'quantity must be more than 0' : !(tot >= 0) ? 'price is missing or negative' : ''; if (e) { errors.push('Row ' + x.n + ': ' + e + '.'); return; }
      var o = by[no]; if (!o) { o = by[no] = { no: no, date: w.d, time: w.t, ch: I.channel(at.method != null ? r[at.method] : '', at.cust != null ? r[at.cust] : '', at.note != null ? r[at.note] : ''), lines: [] }; list.push(o); }
      if (o.date !== w.d) { errors.push('Row ' + x.n + ': order ' + no + ' appears on two dates.'); return; }
      o.lines.push({ name: name, qty: q, total: U.r2(tot) });
    });
    return { orders: list, errors: errors };
  };

  // ---------- writing into the system
  var ALIAS = { 'mais con yellow': 'Mais Con Yelo', 'overload cheesey corn': 'Overload Cheesy Corn', 'match banana pudding': 'Matcha Banana Pudding', 'brownie also mode': 'Brownie Ala Mode', 'tofee nut latte': 'Toffee Nut Latte', 'chessy egg burger': 'Cheesy Egg Burger', 'ube icecream': 'Ube Ice Cream', 'dunot glaiz': 'Donut Glazed', 'dunot with toppings': 'Donut With Toppings', 'cappucino': 'Cappuccino' };
  I.clean = function (n) { return ALIAS[n.toLowerCase()] || n; };
  function addCats(st) { I.CATS.forEach(function (c) { if (!st.categories.some(function (x) { return x.id === c[0]; })) st.categories.push({ id: c[0], name: c[1] }); }); }
  I.toState = function (st, orders, branchId, isPos) {
    var by = {}, fresh = 0, tag = branchId.replace('br_', ''); st.products.forEach(function (p) { by[p.name.toLowerCase()] = p; }); addCats(st);
    var ver = {}, prodVer = function (p, d) { var k = p.id + d; return k in ver ? ver[k] : (ver[k] = E.versionAt(st, p.id, d)); };
    orders.forEach(function (o) {
      var lines = o.lines.map(function (l) {
        var nm = I.clean(l.name), p = by[nm.toLowerCase()]; if (!p) { p = { id: U.uid('p'), name: nm, categoryId: I.guessCat(nm), price: U.r2(l.total / l.qty), active: true, opexMethod: { type: 'none', value: 0 } }; st.products.push(p); by[nm.toLowerCase()] = p; fresh++; }
        var v = prodVer(p, o.date); return { productId: p.id, name: p.name, categoryId: p.categoryId, qty: l.qty, price: U.r4(l.total / l.qty), disc: 0, cogsUnit: v ? v.cogsUnit : 0, versionId: v ? v.id : null };
      });
      var x = { id: 'pos_' + tag + '_' + o.no, no: o.no, date: o.date, time: o.time, branchId: branchId, staffId: '', orderType: o.ch, status: 'completed', imported: isPos, lines: lines, payments: [] }, net = E.orderNet(x);
      if (net > 0) x.payments = [{ method: o.ch === 'GrabFood' ? 'grab' : o.ch === 'Foodpanda' ? 'foodpanda' : 'unrec', amount: net }];
      st.orders.push(x);
    });
    return fresh;
  };
  I.fromSeed = function (d) {
    var st = S.defaults(); st.categories = []; addCats(st); Object.assign(st.settings, d.settings || {});
    st.payMethods.forEach(function (m) { if (d.fees && d.fees[m.id] != null) m.feePct = d.fees[m.id]; });
    d.materials.forEach(function (m, i) { st.materials.push({ id: 'm' + i, name: m[0], category: m[1], baseUnit: E.baseOf(m[3]), packQty: m[2], packUnit: m[3], packCost: m[4], reorder: 0, active: true, costHistory: [{ date: d.from, packCost: m[4] }] }); });
    var mid = {}; st.materials.forEach(function (m) { mid[m.name] = m.id; });
    d.products.forEach(function (p, i) {
      var q = { id: 'p' + i, name: p[0], categoryId: I.guessCat(p[0]), price: p[1], active: true, opexMethod: { type: 'none', value: 0 } }; st.products.push(q);
      if (p[2]) st.costings.push(E.buildVersion(st, q.id, { lines: p[2].map(function (l) { return { matId: mid[l[0]], qty: l[1], unit: l[2] }; }), wastePct: 0, yield: 1, packaging: 0, labor: 0, other: 0, price: p[1], opex: { type: 'none', value: 0 } }, d.from, d.costNote, 'Owner'));
    });
    I.toState(st, d.orders.map(function (o) { return { no: o[0], date: o[1], time: o[2], ch: d.channels[o[3]], lines: o[4].map(function (l) { return { name: d.products[l[0]][0], qty: l[1], total: l[2] }; }) }; }), d.branch, true);
    d.budgets.forEach(function (b, i) { st.budgets.push({ id: 'b' + i, month: b.month, branchId: d.branch, salesTarget: 0, cats: b.cats }); });
    st.rev = 1; st.audit.push({ id: 'a1', ts: d.made, user: 'Owner', role: 'owner', module: 'import', action: 'loaded', entity: d.orders.length + ' POS orders', entityId: '', branchId: d.branch, reason: '', old: null, neu: null });
    return st;
  };

  // ---------- screen
  I.open = function () {
    var UI = root.LOS.UI, esc = U.esc; if (!S.can('sales.edit')) { UI.toast('Only the Owner or a Manager can import sales.', true); return; }
    I.cur = null;
    UI.modal('<h3>Import POS sales</h3><p class="mut">Choose the sales file from your POS (.csv or .xlsx). It needs INV, PRODUCT, QTY, PRICE and DATETIME. Customer names and room numbers are not saved.</p><div class="fg"><label class="fld">Branch<select id="impBranch">' + S.state.branches.filter(function (b) { return b.active; }).map(function (b) { return '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>'; }).join('') + '</select></label><label class="fld">Sales file<input type="file" id="impFile" accept=".csv,.xlsx"></label></div><div id="impOut" role="status"></div><div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" id="impGo" data-act="impSave" disabled>Import</button></div>');
    var show = async function () {
      var f = document.getElementById('impFile').files[0], out = document.getElementById('impOut'), go = document.getElementById('impGo'), br = document.getElementById('impBranch').value; I.cur = null; go.disabled = true; if (!f) return; out.innerHTML = '<p class="mut">Reading...</p>';
      try {
        var r = I.parse(await I.read(f)), have = {}; S.state.orders.forEach(function (o) { if (o.branchId === br) have[o.no] = 1; });
        var today = UI.todayFn(), fut = r.orders.filter(function (o) { return o.date > today; }).length; if (fut) r.errors.push(fut + ' order(s) are dated in the future. Check the date format.');
        var neu = r.orders.filter(function (o) { return !have[o.no]; }), ds = neu.map(function (o) { return o.date; }).sort(), tot = U.sum(neu, function (o) { return U.sum(o.lines, function (l) { return l.total; }); });
        var known = {}; S.state.products.forEach(function (p) { known[p.name.toLowerCase()] = 1; }); var np = {}; neu.forEach(function (o) { o.lines.forEach(function (l) { var n = I.clean(l.name); if (!known[n.toLowerCase()]) np[n.toLowerCase()] = n; }); }); np = Object.values(np);
        if (r.errors.length) { out.innerHTML = '<div class="err"><b>Nothing was imported. ' + r.errors.length + ' problem(s) to fix:</b><br>' + r.errors.slice(0, 8).map(esc).join('<br>') + '</div>'; return; }
        if (!neu.length) { out.innerHTML = '<div class="info">All ' + r.orders.length + ' orders in this file are already loaded for this branch.</div>'; return; }
        out.innerHTML = '<div class="info"><b>' + U.num(neu.length) + ' new orders, ' + U.money(tot) + '</b><br>' + U.niceDate(ds[0]) + ' to ' + U.niceDate(ds[ds.length - 1]) + '<br>' + (r.orders.length - neu.length ? U.num(r.orders.length - neu.length) + ' already loaded, will be skipped<br>' : '') + (np.length ? np.length + ' new product(s): ' + esc(np.slice(0, 8).join(', ')) + (np.length > 8 ? '...' : '') : 'All products are known') + '</div><p class="mut">Check the total against your POS before importing.</p>';
        I.cur = { orders: neu, branch: br, file: f.name, total: tot }; go.disabled = false;
      } catch (e) { out.innerHTML = '<div class="err">' + esc(e.message || String(e)) + '</div>'; }
    };
    document.getElementById('impFile').onchange = show; document.getElementById('impBranch').onchange = show;
  };
  I.save = function () {
    var c = I.cur, UI = root.LOS.UI; if (!c) return; I.cur = null;
    var lock = c.orders.find(function (o) { return S.isLocked(o.date, c.branch); }); if (lock) { UI.toast(U.niceDate(lock.date) + ' is already closed for this branch. Reopen it first.', true); return; }
    var r = S.commit({ perm: 'sales.edit', module: 'import', action: 'imported', entity: c.orders.length + ' POS orders', branchId: c.branch, neu: { file: c.file, total: U.r2(c.total) } }, function (st) { I.toState(st, c.orders, c.branch, true); });
    if (!r.ok) { UI.toast(r.error, true); return; }
    UI.closeModal(); root.LOS.App.openPeriod(); root.LOS.App.render(); UI.toast(c.orders.length + ' orders imported');
  };
  if (typeof module !== 'undefined') module.exports = I;
})(typeof window !== 'undefined' ? window : globalThis);
