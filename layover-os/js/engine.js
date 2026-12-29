/* LAYOVER OS - engine: pure functions over state. Transactions + costing records are the only source of truth.
   Every summary, report and KPI is derived here; nothing stores a manual summary value. */
(function (root) {
  'use strict';
  var U = root.LOS.U || require('./util.js');
  var E = {};

  // ================= Units & material cost =================
  var FACT = { g: ['mass', 1], kg: ['mass', 1000], oz: ['mass', 28.3495], ml: ['vol', 1], L: ['vol', 1000], tbsp: ['vol', 15], tsp: ['vol', 5], cup: ['vol', 240], pc: ['count', 1], dozen: ['count', 12] };
  var BASE = { mass: 'g', vol: 'ml', count: 'pc' };
  E.UNITS = Object.keys(FACT);
  E.unitsFor = function (base) { return E.UNITS.filter(function (u) { return BASE[FACT[u][0]] === base; }); };
  E.baseOf = function (u) { return FACT[u] ? BASE[FACT[u][0]] : null; };
  E.toBase = function (qty, unit) { return FACT[unit] ? qty * FACT[unit][1] : NaN; };
  E.packBase = function (m) { return m.packQty * (FACT[m.packUnit] ? FACT[m.packUnit][1] : 1); };           // base units per pack
  E.matCostBase = function (m) { var pb = E.packBase(m); return pb > 0 ? m.packCost / pb : 0; };            // cost per g / ml / pc
  E.matCostLabel = function (m) { var c = E.matCostBase(m); return m.baseUnit === 'pc' ? c : c; };
  E.mat = function (st, id) { return st.materials.find(function (m) { return m.id === id; }); };
  E.prod = function (st, id) { return st.products.find(function (p) { return p.id === id; }); };
  E.branchName = function (st, id) { if (id === 'shared') return 'Shared (all branches)'; var b = st.branches.find(function (x) { return x.id === id; }); return b ? b.name : id || '-'; };
  E.nameOf = function (list, id) { var x = list.find(function (y) { return y.id === id; }); return x ? x.name : (id || '-'); };
  E.catOf = function (st, p) { return p ? p.categoryId : null; };

  // ================= Costing =================
  // input: {lines:[{matId,qty,unit,unitCost?}], wastePct, yield, packaging, labor, other, price, opex:{type,value}}
  // Direct costs (packaging/labor/other) are per serving. Ingredient waste is applied to ingredient cost only.
  E.computeCosting = function (st, inp, opts) {
    opts = opts || {};
    var lines = [], errors = [], base = 0;
    (inp.lines || []).forEach(function (l) {
      var m = E.mat(st, l.matId), r = { matId: l.matId, qty: +l.qty || 0, unit: l.unit, name: m ? m.name : '(missing material)', baseQty: 0, unitCost: 0, cost: 0, error: null };
      if (!m) r.error = 'Material not found';
      else if (E.baseOf(l.unit) !== m.baseUnit) r.error = 'Unit ' + l.unit + ' does not match ' + m.name + ' (' + m.baseUnit + ')';
      else {
        r.baseQty = E.toBase(r.qty, l.unit);
        r.unitCost = l.unitCost != null && opts.useSnapshot ? l.unitCost : E.matCostBase(m);
        r.cost = U.r4(r.baseQty * r.unitCost);
      }
      if (r.error) errors.push(r.error);
      base += r.cost; lines.push(r);
    });
    var wastePct = inp.wastePct == null ? st.settings.defaultWaste : +inp.wastePct;
    var yieldN = Math.max(+inp.yield || 1, 1e-9);
    var wasteAmt = base * wastePct / 100, ingTotal = base + wasteAmt;
    var packaging = +inp.packaging || 0, labor = +inp.labor || 0, other = +inp.other || 0, price = +inp.price || 0;
    var cogsUnit = U.r4(ingTotal / yieldN + packaging);
    var opex = 0, ox = inp.opex || { type: 'none', value: 0 };
    if (ox.type === 'pct') opex = price * (+ox.value || 0) / 100; else if (ox.type === 'fixed') opex = +ox.value || 0; else if (ox.type === 'auto') opex = opts.autoOpex || 0;
    var direct = labor + other, full = cogsUnit + direct + opex;
    return {
      lines: lines, errors: errors, ingredientBase: U.r4(base), wastePct: wastePct, wasteAmt: U.r4(wasteAmt), ingredientTotal: U.r4(ingTotal), yield: yieldN,
      ingredientPerServing: U.r4(ingTotal / yieldN), packaging: packaging, labor: labor, other: other, directCost: U.r4(direct), opexAlloc: U.r4(opex), opexType: ox.type,
      cogsUnit: cogsUnit, fullCost: U.r4(full), price: price,
      grossProfit: U.r4(price - cogsUnit), grossMarginPct: price ? (price - cogsUnit) / price * 100 : null, foodCostPct: price ? cogsUnit / price * 100 : null,
      contribution: U.r4(price - cogsUnit - direct), netProfit: U.r4(price - full), netMarginPct: price ? (price - full) / price * 100 : null,
      suggested: function (pct) { return cogsUnit / (pct / 100); }
    };
  };

  E.versionsOf = function (st, pid) { return st.costings.filter(function (c) { return c.productId === pid; }).sort(function (a, b) { return a.effectiveFrom === b.effectiveFrom ? a.ver - b.ver : (a.effectiveFrom < b.effectiveFrom ? -1 : 1); }); };
  E.versionAt = function (st, pid, date) {
    var vs = E.versionsOf(st, pid), hit = null;
    for (var i = 0; i < vs.length; i++) if (vs[i].effectiveFrom <= date) hit = vs[i];
    return hit;
  };
  E.versionById = function (st, id) { return st.costings.find(function (c) { return c.id === id; }); };
  E.latestVersion = function (st, pid) { var vs = E.versionsOf(st, pid); return vs[vs.length - 1] || null; };

  // Builds an immutable costing version (snapshots the unit costs). Caller pushes it inside Store.commit.
  E.buildVersion = function (st, pid, inp, effectiveFrom, reason, userName) {
    var c = E.computeCosting(st, inp);
    if (c.errors.length) throw new Error(c.errors[0]);
    if (!c.lines.length) throw new Error('Add at least one ingredient.');
    var prev = st.costings.filter(function (x) { return x.productId === pid; });
    var ver = prev.reduce(function (a, v) { return Math.max(a, v.ver); }, 0) + 1;
    return {
      id: U.uid('cv'), productId: pid, ver: ver, effectiveFrom: effectiveFrom, createdAt: new Date().toISOString(), createdBy: userName || '', reason: reason || '',
      lines: c.lines.map(function (l) { return { matId: l.matId, qty: l.qty, unit: l.unit, unitCost: l.unitCost, baseQty: l.baseQty }; }),
      wastePct: c.wastePct, yield: c.yield, packaging: c.packaging, labor: c.labor, other: c.other,
      opex: inp.opex || { type: 'none', value: 0 }, price: +inp.price || 0,
      ingredientTotal: c.ingredientTotal, cogsUnit: c.cogsUnit, directCost: c.directCost
    };
  };

  // Material price change -> new versions for every product that uses it. Old versions & sold lines are untouched.
  E.propagateMaterialCost = function (st, matId, newPackCost, effectiveDate, userName) {
    var m = E.mat(st, matId); if (!m) throw new Error('Material not found');
    var oldCost = m.packCost;
    m.packCost = +newPackCost; m.costHistory = m.costHistory || []; m.costHistory.push({ date: effectiveDate, packCost: +newPackCost });
    var changed = [];
    st.products.forEach(function (p) {
      var cur = E.versionAt(st, p.id, effectiveDate) || E.latestVersion(st, p.id);
      if (!cur || !cur.lines.some(function (l) { return l.matId === matId; })) return;
      var inp = { lines: cur.lines.map(function (l) { return { matId: l.matId, qty: l.qty, unit: l.unit }; }), wastePct: cur.wastePct, yield: cur.yield, packaging: cur.packaging, labor: cur.labor, other: cur.other, price: p.price, opex: cur.opex };
      var v = E.buildVersion(st, p.id, inp, effectiveDate, 'Auto: ' + m.name + ' cost ' + U.money(oldCost) + ' -> ' + U.money(newPackCost), userName);
      st.costings.push(v);
      changed.push({ productId: p.id, name: p.name, oldCogs: cur.cogsUnit, newCogs: v.cogsUnit, price: p.price });
    });
    return changed;
  };

  // ================= Orders & lines =================
  E.buildLine = function (st, productId, qty, price, disc, date) {
    var p = E.prod(st, productId); if (!p) throw new Error('Unknown product');
    var v = E.versionAt(st, productId, date);
    return { productId: productId, name: p.name, categoryId: p.categoryId, qty: +qty, price: +price, disc: +disc || 0, cogsUnit: v ? v.cogsUnit : 0, versionId: v ? v.id : null };
  };
  E.orderNet = function (o) { return U.r2(U.sum(o.lines, function (l) { return l.qty * l.price - (l.disc || 0); })); };
  E.orderGross = function (o) { return U.r2(U.sum(o.lines, function (l) { return l.qty * l.price; })); };
  E.orderPaid = function (o) { return U.r2(U.sum(o.payments || [], function (p) { return +p.amount || 0; })); };

  E.validateOrder = function (st, o, today, editingId) {
    var errs = [];
    if (!o.branchId) errs.push('Choose a branch.');
    if (!o.date) errs.push('Date is required.'); else if (today && o.date > today) errs.push('Date cannot be in the future.');
    if (!o.lines || !o.lines.length) errs.push('Add at least one product.');
    (o.lines || []).forEach(function (l, i) {
      if (!(l.qty > 0)) errs.push('Line ' + (i + 1) + ': quantity must be more than 0.');
      if (!(l.price >= 0) || l.price !== l.price) errs.push('Line ' + (i + 1) + ': price is invalid.');
      if (l.disc < 0 || l.disc > l.qty * l.price + 1e-9) errs.push('Line ' + (i + 1) + ': discount is invalid.');
    });
    if (o.status !== 'void') {
      var net = E.orderNet(o), paid = E.orderPaid(o);
      if (!(o.payments && o.payments.length)) errs.push('Add a payment.');
      else if (!U.near(net, paid, 0.005)) errs.push('Payments (' + U.money(paid) + ') must equal the order total (' + U.money(net) + ').');
      (o.payments || []).forEach(function (p) { if (!(p.amount > 0)) errs.push('Payment amounts must be more than 0.'); if (!st.payMethods.some(function (m) { return m.id === p.method; })) errs.push('Unknown payment method.'); });
    }
    if (o.no && st.orders.some(function (x) { return x.no === o.no && x.branchId === o.branchId && x.id !== editingId; })) errs.push('Order no. ' + o.no + ' already exists for this branch.');
    return errs;
  };
  E.nextOrderNo = function (st, branchId, date) {
    var prefix = (branchId || 'X').replace('br_', '').slice(0, 3).toUpperCase() + '-' + date.replace(/-/g, '').slice(2) + '-';
    var n = st.orders.filter(function (o) { return o.no && o.no.indexOf(prefix) === 0; }).length + 1;
    var no; do { no = prefix + String(n++).padStart(3, '0'); } while (st.orders.some(function (o) { return o.no === no; }));
    return no;
  };

  // Flat line rows. f = {from,to,branch,product,category,staff,payment,orderType,status,search}
  E.lineRows = function (st, f) {
    f = f || {};
    var q = (f.search || '').toLowerCase(), rows = [], fees = {}; st.payMethods.forEach(function (m) { if (m.feePct) fees[m.id] = +m.feePct; });
    st.orders.forEach(function (o) {
      if (f.from && o.date < f.from) return; if (f.to && o.date > f.to) return;
      if (f.branch && f.branch !== 'all' && o.branchId !== f.branch) return;
      if (f.staff && f.staff !== 'all' && o.staffId !== f.staff) return;
      if (f.orderType && f.orderType !== 'all' && o.orderType !== f.orderType) return;
      if (f.status && f.status !== 'all' && o.status !== f.status) return;
      if (f.payment && f.payment !== 'all' && !(o.payments || []).some(function (p) { return p.method === f.payment; })) return;
      // estimated delivery-app commission: rate per payment method, spread over the order's lines by value
      var paid = 0, feeAmt = 0; (o.payments || []).forEach(function (p) { paid += +p.amount; feeAmt += p.amount * (fees[p.method] || 0) / 100; }); var feeRate = paid > 0 ? feeAmt / paid : 0;
      o.lines.forEach(function (l, i) {
        if (f.product && f.product !== 'all' && l.productId !== f.product) return;
        if (f.category && f.category !== 'all' && l.categoryId !== f.category) return;
        if (q) { var hay = (o.no + ' ' + l.name + ' ' + (E.nameOf(st.users, o.staffId)) + ' ' + (o.note || '')).toLowerCase(); if (hay.indexOf(q) < 0) return; }
        var gross = U.r2(l.qty * l.price), net = U.r2(gross - (l.disc || 0));
        rows.push({ orderId: o.id, no: o.no, idx: i, date: o.date, time: o.time || '', hour: U.hourOf(o.time), branchId: o.branchId, staffId: o.staffId, orderType: o.orderType, status: o.status,
          productId: l.productId, name: l.name, categoryId: l.categoryId, qty: l.qty, price: l.price, gross: gross, disc: U.r2(l.disc || 0), net: net,
          cogs: U.r2(l.qty * (l.cogsUnit || 0)), noCost: !l.versionId, fee: net * feeRate, payments: o.payments || [] });
      });
    });
    return rows;
  };
  E.salesTotals = function (rows) {
    var t = { gross: 0, disc: 0, net: 0, cogs: 0, items: 0, orders: 0, voidCount: 0, voidAmt: 0, refundCount: 0, refundAmt: 0, noCostLines: 0, costedNet: 0 }, seen = {}, vs = {}, rs = {};
    rows.forEach(function (r) {
      if (r.status === 'completed') {
        t.gross += r.gross; t.disc += r.disc; t.net += r.net; t.cogs += r.cogs; t.items += r.qty; seen[r.orderId] = 1; if (r.noCost) t.noCostLines++; else t.costedNet += r.net;
      } else if (r.status === 'void') { vs[r.orderId] = 1; t.voidAmt += r.net; }
      else if (r.status === 'refunded') { rs[r.orderId] = 1; t.refundAmt += r.net; }
    });
    t.orders = Object.keys(seen).length; t.voidCount = Object.keys(vs).length; t.refundCount = Object.keys(rs).length;
    ['gross', 'disc', 'net', 'cogs', 'costedNet', 'voidAmt', 'refundAmt'].forEach(function (k) { t[k] = U.r2(t[k]); });
    t.gp = U.r2(t.net - t.cogs); t.avgTicket = t.orders ? U.r2(t.net / t.orders) : 0; t.gpPct = t.net ? t.gp / t.net * 100 : null;
    return t;
  };
  // group completed rows by key; every group sums back to salesTotals(rows)
  E.groupSales = function (rows, keyFn, labelFn) {
    var m = {};
    rows.forEach(function (r) {
      if (r.status !== 'completed') return;
      var k = keyFn(r), g = m[k] || (m[k] = { key: k, label: labelFn ? labelFn(k) : k, net: 0, gross: 0, disc: 0, cogs: 0, qty: 0, costedNet: 0, orders: {} });
      g.net += r.net; g.gross += r.gross; g.disc += r.disc; g.cogs += r.cogs; g.qty += r.qty; if (!r.noCost) g.costedNet += r.net; g.orders[r.orderId] = 1;
    });
    return Object.keys(m).map(function (k) {
      var g = m[k]; g.orderCount = Object.keys(g.orders).length; delete g.orders;
      g.net = U.r2(g.net); g.gross = U.r2(g.gross); g.disc = U.r2(g.disc); g.cogs = U.r2(g.cogs); g.gp = U.r2(g.net - g.cogs);
      g.avgTicket = g.orderCount ? U.r2(g.net / g.orderCount) : 0; return g;
    }).sort(function (a, b) { return b.net - a.net; });
  };
  // Payment grouping is by payment amounts (split-safe). When not filtered by payment, sums to net sales.
  E.groupPayments = function (st, f) {
    var m = {}, g = Object.assign({}, f, { payment: null });
    var seen = {}, byId = {}; st.orders.forEach(function (o) { byId[o.id] = o; });
    E.lineRows(st, g).forEach(function (r) {
      if (r.status !== 'completed' || seen[r.orderId]) return; seen[r.orderId] = 1;
      var o = byId[r.orderId];
      (o.payments || []).forEach(function (p) { if (f && f.payment && f.payment !== 'all' && p.method !== f.payment) return; var x = m[p.method] || (m[p.method] = { key: p.method, amount: 0, count: 0 }); x.amount += +p.amount; x.count++; });
    });
    return Object.keys(m).map(function (k) { m[k].amount = U.r2(m[k].amount); m[k].label = E.nameOf(st.payMethods, k); return m[k]; }).sort(function (a, b) { return b.amount - a.amount; });
  };

  // ================= Expenses & OPEX =================
  E.expenseIsOpex = function (e) { return (e.nature || 'opex') === 'opex'; };
  E.selectExpenses = function (st, f) {
    f = f || {}; var q = (f.search || '').toLowerCase();
    return st.expenses.filter(function (e) {
      if (f.from && e.date < f.from) return false; if (f.to && e.date > f.to) return false;
      if (f.branch && f.branch !== 'all' && e.branchId !== f.branch && !(e.branchId === 'shared' && f.includeShared)) return false;
      if (f.expCat && f.expCat !== 'all' && e.categoryId !== f.expCat) return false;
      if (f.supplier && f.supplier !== 'all' && e.supplierId !== f.supplier) return false;
      if (f.status && f.status !== 'all' && e.approval !== f.status) return false;
      if (f.payStatus && f.payStatus !== 'all' && e.payStatus !== f.payStatus) return false;
      if (f.costType && f.costType !== 'all' && e.costType !== f.costType) return false;
      if (q && ((e.desc || '') + ' ' + E.nameOf(st.expCategories, e.categoryId) + ' ' + E.nameOf(st.suppliers, e.supplierId)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  };
  E.activeBranchIds = function (st) { return st.branches.filter(function (b) { return b.active; }).map(function (b) { return b.id; }); };
  // Shared expense split rule (per expense override or system rule). Shares computed over [from,to].
  E.allocateShared = function (st, e, from, to, salesBy) {
    var ids = E.activeBranchIds(st), out = {}, rule = (e.alloc && e.alloc.rule) || st.settings.sharedRule;
    var pcts = {};
    if (rule === 'custom' && e.alloc && e.alloc.pcts) pcts = e.alloc.pcts;
    else if (rule === 'sales') { var tot = U.sum(ids, function (b) { return salesBy[b] || 0; }); ids.forEach(function (b) { pcts[b] = tot > 0 ? (salesBy[b] || 0) / tot * 100 : 100 / ids.length; }); }
    else ids.forEach(function (b) { pcts[b] = 100 / ids.length; });
    var acc = 0, last = ids[ids.length - 1];
    ids.forEach(function (b) { if (b === last) out[b] = U.r2(e.amount - acc); else { out[b] = U.r2(e.amount * (pcts[b] || 0) / 100); acc += out[b]; } });
    return out;
  };
  // returns [{exp, shares:{branchId:amount}}] for approved OPEX only (P&L basis)
  E.opexRows = function (st, f) {
    f = f || {};
    var from = f.from, to = f.to;
    var salesBy = {}; E.lineRows(st, { from: from, to: to }).forEach(function (r) { if (r.status === 'completed') salesBy[r.branchId] = (salesBy[r.branchId] || 0) + r.net; });
    var list = E.selectExpenses(st, Object.assign({}, f, { branch: 'all', status: 'approved' })).filter(E.expenseIsOpex);
    var rows = [];
    list.forEach(function (e) {
      var shares = {};
      if (e.branchId === 'shared') shares = E.allocateShared(st, e, from, to, salesBy); else shares[e.branchId] = e.amount;
      if (f.branch && f.branch !== 'all') { var a = shares[f.branch] || 0; if (!a) return; shares = {}; shares[f.branch] = a; }
      rows.push({ exp: e, shares: shares, amount: U.r2(U.sum(Object.keys(shares), function (k) { return shares[k]; })) });
    });
    return rows;
  };
  E.opexSummary = function (st, f) {
    var rows = E.opexRows(st, f), byCat = {}, byBranch = {}, total = 0, fixed = 0, variable = 0, shared = 0;
    rows.forEach(function (r) {
      total += r.amount; var c = r.exp.categoryId; byCat[c] = (byCat[c] || 0) + r.amount;
      if (r.exp.costType === 'fixed') fixed += r.amount; else variable += r.amount;
      if (r.exp.branchId === 'shared') shared += r.amount;
      Object.keys(r.shares).forEach(function (b) { byBranch[b] = (byBranch[b] || 0) + r.shares[b]; });
    });
    var cats = Object.keys(byCat).map(function (k) { return { id: k, name: E.nameOf(st.expCategories, k), amount: U.r2(byCat[k]) }; }).sort(function (a, b) { return b.amount - a.amount; });
    return { total: U.r2(total), fixed: U.r2(fixed), variable: U.r2(variable), shared: U.r2(shared), byCat: cats, byBranch: byBranch, rows: rows };
  };
  E.pendingApprovals = function (st) { return st.expenses.filter(function (e) { return e.approval === 'pending'; }); };

  // recurring expenses: occurrences due up to `today` not yet generated (duplicate-safe by recurringId+occurrence)
  E.dueRecurring = function (st, today) {
    var out = [];
    st.recurring.forEach(function (r) {
      if (!r.active) return;
      var d = r.startDate, guard = 0;
      while (d <= today && guard++ < 800) {
        if ((!r.endDate || d <= r.endDate) && !st.expenses.some(function (e) { return e.recurringId === r.id && e.occurrence === d; }) && (!r.lastGenerated || d > r.lastGenerated || true)) out.push({ rec: r, date: d });
        d = r.freq === 'weekly' ? U.addDays(d, 7) : monthlyNext(r.startDate, d);
      }
    });
    return out;
  };
  function monthlyNext(start, cur) { var day = +start.slice(8, 10), nm = U.addMonths(cur, 1), dim = U.daysInMonth(nm); return nm.slice(0, 8) + String(Math.min(day, dim)).padStart(2, '0'); }

  // ================= Inventory =================
  // theoretical usage per (date,branch,material) from completed sales x recipe snapshot (incl. recipe waste allowance)
  E.usageEvents = function (st, f) {
    f = f || {}; var ev = [], start = {};
    // imported POS history only uses up stock from the day stock tracking began in that branch
    st.stockEvents.concat(st.purchases).forEach(function (x) { if (!start[x.branchId] || x.date < start[x.branchId]) start[x.branchId] = x.date; });
    st.orders.forEach(function (o) {
      if (o.imported && !(start[o.branchId] && o.date >= start[o.branchId])) return;
      if (o.status === 'void') return; // refunded food was still made
      if (f.branch && f.branch !== 'all' && o.branchId !== f.branch) return; if (f.to && o.date > f.to) return;
      o.lines.forEach(function (l) {
        var v = l.versionId ? E.versionById(st, l.versionId) : null; if (!v) return;
        v.lines.forEach(function (rl) { ev.push({ date: o.date, branchId: o.branchId, matId: rl.matId, type: 'usage', qty: -(rl.baseQty * (1 + v.wastePct / 100) / v.yield) * l.qty, ref: o.no }); });
      });
    });
    return ev;
  };
  E.ledgerEvents = function (st, f) {
    f = f || {}; var ev = [];
    st.stockEvents.forEach(function (e) {
      if (f.branch && f.branch !== 'all' && e.branchId !== f.branch) return; if (f.to && e.date > f.to) return;
      var q = e.qty;
      if (e.type === 'waste' || e.type === 'spoilage' || e.type === 'transfer_out') q = -Math.abs(q);
      else if (e.type === 'stock_in' || e.type === 'opening' || e.type === 'transfer_in') q = Math.abs(q);
      ev.push({ date: e.date, branchId: e.branchId, matId: e.matId, type: e.type, qty: q, id: e.id, note: e.note, reason: e.reason });
    });
    st.purchases.forEach(function (p) {
      if (f.branch && f.branch !== 'all' && p.branchId !== f.branch) return; if (f.to && p.date > f.to) return;
      p.items.forEach(function (it) { var m = E.mat(st, it.matId); if (m) ev.push({ date: p.date, branchId: p.branchId, matId: it.matId, type: 'purchase', qty: it.packs * E.packBase(m), ref: p.ref || p.id }); });
    });
    E.usageEvents(st, f).forEach(function (e) { ev.push(e); });
    var order = { opening: 0, purchase: 1, stock_in: 1, transfer_in: 1, usage: 2, transfer_out: 2, waste: 2, spoilage: 2, adjustment: 2, count: 9 };
    ev.sort(function (a, b) { return a.date === b.date ? (order[a.type] || 2) - (order[b.type] || 2) : (a.date < b.date ? -1 : 1); });
    return ev;
  };
  // Per branch+material position over [from,to]. opening = balance before from. closing identity holds by construction.
  E.stockPosition = function (st, f) {
    f = f || {}; var from = f.from || '0000-01-01', to = f.to || '9999-12-31';
    var evs = E.ledgerEvents(st, { branch: f.branch, to: to }), res = {};
    function slot(b, m) { var k = b + '|' + m; return res[k] || (res[k] = { branchId: b, matId: m, opening: 0, purchase: 0, stock_in: 0, transfer_in: 0, transfer_out: 0, usage: 0, waste: 0, spoilage: 0, adjustment: 0, countVar: 0, closing: 0, bal: 0, counted: false, lastCount: null }); }
    evs.forEach(function (e) {
      var s = slot(e.branchId, e.matId), inPeriod = e.date >= from;
      if (inPeriod && !s.started) { s.opening = s.bal; s.started = true; }
      if (e.type === 'count') { var d = e.qty - s.bal; if (inPeriod) s.countVar += d; s.bal = e.qty; s.lastCount = e.date; s.counted = true; return; }
      s.bal += e.qty;
      if (inPeriod) { var k = e.type === 'opening' ? 'stock_in' : e.type; s[k] = (s[k] || 0) + e.qty; }
    });
    return Object.keys(res).map(function (k) {
      var s = res[k]; s.closing = s.bal;
            if (!s.started) s.opening = s.bal; s.mat = E.mat(st, s.matId); s.avgCost = s.mat ? E.matCostBase(s.mat) : 0;
      s.value = U.r2(s.closing * s.avgCost); s.theoretical = s.closing - s.countVar;
      return s;
    }).filter(function (s) { return s.mat; });
  };
  E.lossValue = function (st, f) { // waste + spoilage + negative count variance valued at current material cost
    var pos = E.stockPosition(st, f), t = { waste: 0, spoilage: 0, countLoss: 0 };
    pos.forEach(function (s) { t.waste += -s.waste * s.avgCost; t.spoilage += -s.spoilage * s.avgCost; if (s.countVar < 0) t.countLoss += -s.countVar * s.avgCost; });
    t.total = U.r2(t.waste + t.spoilage + t.countLoss); t.waste = U.r2(t.waste); t.spoilage = U.r2(t.spoilage); t.countLoss = U.r2(t.countLoss); return t;
  };
  E.lowStock = function (st, to) {
    var pos = E.stockPosition(st, { to: to }), out = [];
    var agg = {}; pos.forEach(function (s) { var a = agg[s.matId] || (agg[s.matId] = { mat: s.mat, closing: 0, branches: [] }); a.closing += s.closing; a.branches.push(s); });
    pos.forEach(function (s) { if (s.mat.reorder > 0 && s.closing <= s.mat.reorder) out.push({ branchId: s.branchId, mat: s.mat, closing: s.closing, out: s.closing <= 0 }); });
    return out;
  };

  // ================= Purchases =================
  E.purchaseTotal = function (p) { return U.r2(U.sum(p.items, function (i) { return i.packs * i.packCost; })); };
  E.selectPurchases = function (st, f) {
    f = f || {};
    return st.purchases.filter(function (p) {
      if (f.from && p.date < f.from) return false; if (f.to && p.date > f.to) return false;
      if (f.branch && f.branch !== 'all' && p.branchId !== f.branch) return false;
      if (f.supplier && f.supplier !== 'all' && p.supplierId !== f.supplier) return false;
      if (f.payStatus && f.payStatus !== 'all' && p.payStatus !== f.payStatus) return false;
      if (f.search) { var q = f.search.toLowerCase(); if (((p.ref || '') + E.nameOf(st.suppliers, p.supplierId) + p.items.map(function (i) { return (E.mat(st, i.matId) || {}).name; }).join(' ')).toLowerCase().indexOf(q) < 0) return false; }
      return true;
    });
  };

  // ================= Cash =================
  E.cashItems = function (st, f) {
    f = f || {}; var items = [], pm = {}; st.payMethods.forEach(function (p) { pm[p.id] = p; });
    function push(i) {
      if (f.to && i.date > f.to) return; if (f.branch && f.branch !== 'all' && i.branchId !== f.branch) return; if (f.account && f.account !== 'all' && i.account !== f.account) return;
      items.push(i);
    }
    st.orders.forEach(function (o) {
      if (o.status === 'void') return;
      (o.payments || []).forEach(function (p) {
        var m = pm[p.method]; if (!m || m.delayed || !m.account || o.imported) return; // imported POS history has no cash record
        push({ date: o.date, branchId: o.branchId, account: m.account, dir: 'in', amount: +p.amount, activity: 'operating', cat: 'Sales (' + m.name + ')', desc: 'Order ' + o.no, ref: o.id, refType: 'order' });
        if (o.status === 'refunded') push({ date: o.refundDate || o.date, branchId: o.branchId, account: m.account, dir: 'out', amount: +p.amount, activity: 'operating', cat: 'Refund', desc: 'Refund ' + o.no, ref: o.id, refType: 'refund' });
      });
    });
    st.expenses.forEach(function (e) {
      if (e.payStatus !== 'paid' || e.approval !== 'approved') return;
      push({ date: e.paidDate || e.date, branchId: e.branchId === 'shared' ? 'shared' : e.branchId, account: e.account || 'cash', dir: 'out', amount: e.amount, activity: E.expenseIsOpex(e) ? 'operating' : 'investing', cat: E.nameOf(st.expCategories, e.categoryId), desc: e.desc || '', ref: e.id, refType: 'expense' });
    });
    st.purchases.forEach(function (p) {
      if (p.payStatus !== 'paid') return;
      push({ date: p.paidDate || p.date, branchId: p.branchId, account: p.account || 'cash', dir: 'out', amount: E.purchaseTotal(p), activity: 'operating', cat: 'Inventory purchases', desc: (p.ref || 'Purchase') + ' - ' + E.nameOf(st.suppliers, p.supplierId), ref: p.id, refType: 'purchase' });
    });
    st.cashTx.forEach(function (c) {
      var t = st.cashTypes.find(function (x) { return x.id === c.typeId; }) || { dir: c.dir, activity: 'operating', name: c.typeId };
      if (t.dir === 'transfer') {
        push({ date: c.date, branchId: c.branchId, account: c.fromAccount, dir: 'out', amount: c.amount, activity: 'transfer', cat: t.name, desc: c.desc || '', ref: c.id, refType: 'cash' });
        push({ date: c.date, branchId: c.branchId, account: c.toAccount, dir: 'in', amount: c.amount, activity: 'transfer', cat: t.name, desc: c.desc || '', ref: c.id, refType: 'cash' });
      } else push({ date: c.date, branchId: c.branchId, account: c.account, dir: t.dir, amount: c.amount, activity: t.activity, cat: t.name, desc: c.desc || '', ref: c.id, refType: 'cash' });
    });
    return items;
  };
  E.openingBalance = function (st, branch, account) {
    var t = 0, o = st.settings.opening || {};
    Object.keys(o).forEach(function (b) { if (branch && branch !== 'all' && b !== branch) return; Object.keys(o[b] || {}).forEach(function (a) { if (account && account !== 'all' && a !== account) return; t += +o[b][a] || 0; }); });
    return t;
  };
  E.cashFlow = function (st, f) {
    f = f || {}; var from = f.from || '0000-01-01', to = f.to || '9999-12-31', od = st.settings.openingDate;
    var items = E.cashItems(st, { branch: f.branch, account: f.account, to: to }).filter(function (i) { return !od || i.date >= od; });
    var before = 0, inf = 0, out = 0, act = { operating: { in: 0, out: 0 }, investing: { in: 0, out: 0 }, financing: { in: 0, out: 0 } }, inRows = [], outRows = [];
    items.forEach(function (i) {
      var s = i.dir === 'in' ? i.amount : -i.amount;
      if (i.date < from) { before += s; return; }
      if (i.dir === 'in') { inf += i.amount; inRows.push(i); } else { out += i.amount; outRows.push(i); }
      if (act[i.activity]) act[i.activity][i.dir] += i.amount;
    });
    var opening = E.openingBalance(st, f.branch, f.account) + before;
    return { opening: U.r2(opening), inflow: U.r2(inf), outflow: U.r2(out), net: U.r2(inf - out), closing: U.r2(opening + inf - out), activity: act, inRows: inRows, outRows: outRows };
  };
  E.cashPosition = function (st, to, branch) {
    var res = {}; st.accounts.forEach(function (a) { res[a.id] = E.cashFlow(st, { from: to, to: to, branch: branch, account: a.id }).closing; });
    return res;
  };
  E.receivables = function (st, to, branch) { // delayed-settlement platform sales not yet settled
    var pm = {}; st.payMethods.forEach(function (p) { pm[p.id] = p; }); var t = 0;
    st.orders.forEach(function (o) { if (o.status !== 'completed' || o.imported || o.date > to) return; if (branch && branch !== 'all' && o.branchId !== branch) return; (o.payments || []).forEach(function (p) { if (pm[p.method] && pm[p.method].delayed) t += +p.amount; }); });
    st.cashTx.forEach(function (c) { if (c.typeId === 'settlement' && c.date <= to && (!branch || branch === 'all' || c.branchId === branch)) t -= c.amount; });
    return U.r2(Math.max(0, t));
  };

  // EOD expected cash for a branch/day
  E.eodExpected = function (st, branchId, date, floatAmt) {
    var items = E.cashItems(st, { branch: branchId, account: 'cash', to: date }).filter(function (i) { return i.date === date; });
    var inn = U.sum(items.filter(function (i) { return i.dir === 'in'; }), function (i) { return i.amount; }), out = U.sum(items.filter(function (i) { return i.dir === 'out'; }), function (i) { return i.amount; });
    return { cashIn: U.r2(inn), cashOut: U.r2(out), expected: U.r2((+floatAmt || 0) + inn - out) };
  };
  E.missingEod = function (st, today) {
    var out = [], first = null;
    st.orders.forEach(function (o) { if (!first || o.date < first) first = o.date; });
    if (!first) return out;
    var from = U.addDays(today, -14) > first ? U.addDays(today, -14) : first;
    E.activeBranchIds(st).forEach(function (b) {
      U.eachDay(from, U.addDays(today, -1)).forEach(function (d) {
        if (st.orders.some(function (o) { return !o.imported && o.branchId === b && o.date === d && o.status !== 'void'; }) && !st.eod.some(function (e) { return e.branchId === b && e.date === d && e.status === 'closed'; })) out.push({ branchId: b, date: d });
      });
    });
    return out;
  };

  // ================= Budget =================
  E.budgetVsActual = function (st, month, branch) {
    var from = month + '-01', to = U.monthEnd(from), bs = st.budgets.filter(function (b) { return b.month === month && (branch === 'all' || !branch ? true : (b.branchId === branch || b.branchId === 'all')); });
    var tgt = 0, catB = {};
    bs.forEach(function (b) { if (branch && branch !== 'all' && b.branchId === 'all') return; tgt += +b.salesTarget || 0; Object.keys(b.cats || {}).forEach(function (c) { catB[c] = (catB[c] || 0) + (+b.cats[c] || 0); }); });
    var tot = E.salesTotals(E.lineRows(st, { from: from, to: to, branch: branch })), ox = E.opexSummary(st, { from: from, to: to, branch: branch });
    var actCat = {}; ox.byCat.forEach(function (c) { actCat[c.id] = c.amount; });
    var ids = Object.keys(Object.assign({}, catB, actCat));
    var cats = ids.map(function (id) { var b = catB[id] || 0, a = actCat[id] || 0; return { id: id, name: E.nameOf(st.expCategories, id), budget: U.r2(b), actual: a, variance: U.r2(b - a), usedPct: b ? a / b * 100 : null }; }).sort(function (a, b) { return b.actual - a.actual; });
    var budTotal = U.sum(cats, function (c) { return c.budget; });
    return { month: month, salesTarget: U.r2(tgt), sales: tot.net, salesPct: tgt ? tot.net / tgt * 100 : null, expBudget: U.r2(budTotal), expActual: ox.total, expPct: budTotal ? ox.total / budTotal * 100 : null, cats: cats, hasBudget: bs.length > 0 };
  };

  // ================= P&L =================
  E.pnl = function (st, f) {
    var rows = E.lineRows(st, f), t = E.salesTotals(rows), ox = E.opexSummary(st, f), loss = E.lossValue(st, { from: f.from, to: f.to, branch: f.branch });
    var cogsTotal = U.r2(t.cogs + loss.total), gp = U.r2(t.net - cogsTotal), fee = E.platformFees(st, rows), net = U.r2(gp - fee - ox.total);
    return { gross: t.gross, discounts: t.disc, net: t.net, refunds: t.refundAmt, cogsRecipe: t.cogs, losses: loss, cogs: cogsTotal, grossProfit: gp, grossPct: t.net ? gp / t.net * 100 : null,
      platformFees: fee, opex: ox.total, opexByCat: ox.byCat, netProfit: net, netPct: t.net ? net / t.net * 100 : null, orders: t.orders, items: t.items, avgTicket: t.avgTicket, totals: t };
  };
  // Estimated Grab/Foodpanda commission. Once a real "Delivery Platform Fees" expense is approved for a month, that month's estimate is dropped so nothing is counted twice.
  E.platformFees = function (st, rows) {
    var actual = {}; st.expenses.forEach(function (e) { if (e.categoryId === 'ec_delivery' && e.approval === 'approved') actual[e.date.slice(0, 7)] = 1; });
    return U.r2(U.sum(rows, function (r) { return r.status === 'completed' && !actual[r.date.slice(0, 7)] ? r.fee : 0; }));
  };
  // What is still missing before profit can be trusted. Nothing is guessed: the dashboard shows these gaps instead of a flattering profit.
  E.readiness = function (st, f) {
    var t = E.salesTotals(E.lineRows(st, f)), r = { costedPct: t.net ? t.costedNet / t.net * 100 : 0, costedNet: t.costedNet, costedCogs: t.cogs, costedGp: U.r2(t.costedNet - t.cogs), hasOpex: E.opexSummary(st, f).total > 0 };
    r.cogsReady = !t.net || r.costedPct >= 98; r.profitReady = r.cogsReady && (r.hasOpex || !t.net); return r;
  };
  E.lastSale = function (st) { return st.orders.reduce(function (a, o) { return o.status === 'completed' && o.date > a ? o.date : a; }, ''); };
  // Sales less estimated app fees less PLANNED OPEX (monthly budget, by day) = what is left to pay for ingredients and profit.
  E.room = function (st, f) {
    var last = E.lastSale(st), rows = E.lineRows(st, f), t = E.salesTotals(rows); if (!last || !t.net) return null;
    var from = f.from || rows.reduce(function (a, r) { return r.date < a ? r.date : a; }, rows[0].date), to = f.to && f.to < last ? f.to : last, plan = 0, miss = 0;
    U.eachDay(from, to).forEach(function (d) { var b = st.budgets.filter(function (x) { return x.month === d.slice(0, 7) && (!f.branch || f.branch === 'all' || x.branchId === f.branch); }); if (!b.length) { miss++; return; } plan += U.sum(b, function (x) { return U.sum(Object.keys(x.cats || {}), function (c) { return +x.cats[c] || 0; }); }) / U.daysInMonth(d); });
    if (miss || !plan) return null;
    var fee = E.platformFees(st, rows), left = U.r2(t.net - fee - plan); return { net: t.net, fees: fee, opex: U.r2(plan), left: left, pct: left / t.net * 100, from: from, to: to };
  };
  E.pnlByBranch = function (st, f) {
    var res = {}; E.activeBranchIds(st).forEach(function (b) { res[b] = E.pnl(st, Object.assign({}, f, { branch: b })); });
    return res;
  };
  // Time series of the same metric by day/week/month. Only buckets fully inside [from,to] and not in the future are 'complete'.
  E.series = function (st, f, grain, today) {
    var rows = E.lineRows(st, f), m = {};
    function key(d) { return grain === 'month' ? U.monthKey(d) : grain === 'week' ? U.startOfWeek(d) : d; }
    rows.forEach(function (r) { if (r.status !== 'completed') return; var k = key(r.date), g = m[k] || (m[k] = { key: k, net: 0, cogs: 0, orders: {} }); g.net += r.net; g.cogs += r.cogs; g.orders[r.orderId] = 1; });
    var from = f.from || (rows.length ? rows.reduce(function (a, r) { return r.date < a ? r.date : a; }, rows[0].date) : null), to = f.to || today;
    if (!from) return [];
    var end = to > today ? today : to, keys = {}; U.eachDay(from, end).forEach(function (d) { keys[key(d)] = 1; });
    return Object.keys(keys).sort().map(function (k) {
      var g = m[k] || { net: 0, cogs: 0, orders: {} }, lastDay = grain === 'month' ? U.monthEnd(k + '-01') : grain === 'week' ? U.addDays(k, 6) : k;
      return { key: k, net: U.r2(g.net), cogs: U.r2(g.cogs), gp: U.r2(g.net - g.cogs), orders: Object.keys(g.orders).length, complete: lastDay <= today && (!f.to || lastDay <= f.to) && (grain === 'day' || key(from) !== k || from <= (grain === 'month' ? k + '-01' : k)) };
    });
  };

  // ================= Product performance =================
  E.productPerformance = function (st, f) {
    var rows = E.lineRows(st, f), g = E.groupSales(rows, function (r) { return r.productId; }, function (k) { return (E.prod(st, k) || {}).name || k; });
    var tot = U.sum(g, function (x) { return x.net; }), totQ = U.sum(g, function (x) { return x.qty; });
    var costed = g.filter(function (x) { return x.costedNet >= x.net * 0.98 && x.cogs > 0; }), cQ = U.sum(costed, function (x) { return x.qty; });
    var avgQ = g.length ? totQ / g.length : 0, avgGpU = cQ ? U.sum(costed, function (x) { return x.gp; }) / cQ : 0;
    g.forEach(function (x) {
      x.share = tot ? x.net / tot * 100 : 0; x.costed = costed.indexOf(x) >= 0; x.gpPct = x.net && x.costed ? x.gp / x.net * 100 : null; x.gpUnit = x.qty ? x.gp / x.qty : 0;
      var pop = x.qty >= avgQ * 0.7, prof = x.gpUnit >= avgGpU; // menu-engineering quadrants
      x.class = !x.costed ? 'Needs costing' : pop && prof ? 'Star' : pop ? 'Plowhorse' : prof ? 'Puzzle' : 'Dog';
    });
    return g;
  };
  // Simple, explicit allocation basis for 'auto' OPEX per unit: period approved OPEX / units sold
  E.autoOpexPerUnit = function (st, f) { var t = E.salesTotals(E.lineRows(st, f)); return t.items ? E.opexSummary(st, f).total / t.items : 0; };

  // ================= Alerts =================
  E.alerts = function (st, today) {
    var a = [], th = st.settings.thresholds, mon = U.monthStart(today), mEnd = U.monthEnd(today);
    E.lowStock(st, today).forEach(function (s) { a.push({ id: 'ls' + s.branchId + s.mat.id, sev: s.out ? 'high' : 'med', type: s.out ? 'Out of stock' : 'Low stock', title: s.mat.name + ' @ ' + E.branchName(st, s.branchId), detail: 'On hand ' + U.num(s.closing, 0) + ' ' + s.mat.baseUnit + ' (reorder at ' + U.num(s.mat.reorder, 0) + ')', go: 'inventory', filters: { branch: s.branchId } }); });
    var pos = E.stockPosition(st, { from: mon, to: today });
    pos.forEach(function (s) { if (s.closing < -1e-6) a.push({ id: 'neg' + s.branchId + s.matId, sev: 'med', type: 'Negative stock', title: s.mat.name + ' @ ' + E.branchName(st, s.branchId), detail: 'Recorded usage exceeds stock: record purchases / counts.', go: 'inventory', filters: { branch: s.branchId } }); });
    var cogsM = E.salesTotals(E.lineRows(st, { from: mon, to: mEnd })).cogs, loss = E.lossValue(st, { from: mon, to: today });
    if (cogsM > 0 && (loss.waste + loss.spoilage) / cogsM * 100 > th.wasteMaxPct) a.push({ id: 'waste', sev: 'high', type: 'High waste', title: 'Waste is ' + U.pct(loss.waste + loss.spoilage, cogsM) + ' of COGS this month', detail: 'Limit is ' + th.wasteMaxPct + '%.', go: 'inventory', filters: { tab: 'waste' } });
    st.priceAlerts.filter(function (p) { return !p.dismissed; }).forEach(function (p) { a.push({ id: p.id, sev: 'med', type: 'Ingredient cost up', title: p.name + ' ' + p.pct.toFixed(1) + '% ' + (p.pct > 0 ? 'higher' : 'lower'), detail: 'Latest purchase ' + U.money(p.newCost) + ' vs costing ' + U.money(p.oldCost) + ' per pack.', go: 'materials', filters: {}, dismissId: p.id }); });
    var last = E.lastSale(st); if (last && U.diffDays(last, today) > 2) a.push({ id: 'stale', sev: 'high', type: 'Sales not up to date', title: 'Last sale on record is ' + U.niceDate(last), detail: U.diffDays(last, today) + ' days are missing. Import the newer POS files.', go: 'sales', filters: {} });
    var hasV = {}; st.costings.forEach(function (c) { hasV[c.productId] = 1; });
    var noCost = st.products.filter(function (p) { return p.active !== false && !hasV[p.id]; }), many = noCost.length > 5;
    if (many) { var top = E.productPerformance(st, {}).filter(function (x) { return !hasV[x.key]; }).slice(0, 5).map(function (x) { return x.label; }); a.push({ id: 'nocost', sev: 'high', type: 'No costing', title: noCost.length + ' products have no recipe cost', detail: top.length ? 'Start with your biggest sellers: ' + top.join(', ') + '.' : 'Add recipes so profit can be computed.', go: 'costing', filters: {} }); }
    st.products.filter(function (p) { return p.active !== false; }).forEach(function (p) {
      var v = hasV[p.id] ? E.latestVersion(st, p.id) : null; if (!v) { if (!many) a.push({ id: 'nocost' + p.id, sev: 'low', type: 'No costing', title: p.name + ' has no costing', detail: 'Sales of this product record zero cost until costed.', go: 'costing', filters: { product: p.id } }); return; }
      var fc = p.price ? v.cogsUnit / p.price * 100 : 0;
      if (p.price && (fc > st.settings.targets.foodCostMax)) a.push({ id: 'margin' + p.id, sev: fc > st.settings.targets.foodCostMax + 10 ? 'high' : 'med', type: 'Low margin', title: p.name + ': food cost ' + fc.toFixed(1) + '%', detail: 'Target is ' + st.settings.targets.foodCostMax + '% or lower. Review price or recipe.', go: 'costing', filters: { product: p.id } });
    });
    var bva = E.budgetVsActual(st, today.slice(0, 7), 'all');
    if (bva.hasBudget) bva.cats.forEach(function (c) { if (c.budget && c.usedPct >= 100) a.push({ id: 'bud' + c.id, sev: 'high', type: 'Budget overrun', title: c.name + ' is ' + c.usedPct.toFixed(0) + '% of budget', detail: U.money(c.actual) + ' of ' + U.money(c.budget), go: 'budget', filters: {} }); else if (c.budget && c.usedPct >= th.budgetWarnPct) a.push({ id: 'budw' + c.id, sev: 'med', type: 'Budget warning', title: c.name + ' at ' + c.usedPct.toFixed(0) + '% of budget', detail: U.money(c.actual) + ' of ' + U.money(c.budget), go: 'budget', filters: {} }); });
    E.pendingApprovals(st).forEach(function (e) { a.push({ id: 'pa' + e.id, sev: 'low', type: 'Pending approval', title: (e.desc || E.nameOf(st.expCategories, e.categoryId)) + ' ' + U.money(e.amount), detail: 'Submitted ' + U.niceDate(e.date), go: 'expenses', filters: { status: 'pending' } }); });
    var cf = E.cashFlow(st, { from: mon, to: today });
    if (cf.net < 0 && (cf.inflow > 0 || cf.outflow > 0)) a.push({ id: 'negcf', sev: 'high', type: 'Negative cash flow', title: 'Net cash flow ' + U.money(cf.net) + ' this month', detail: 'Cash out exceeds cash in.', go: 'cashflow', filters: {} });
    st.eod.forEach(function (e) { if (e.status === 'closed' && Math.abs(e.variance) > th.cashVar && e.date >= U.addDays(today, -7)) a.push({ id: 'cv' + e.id, sev: 'high', type: 'Cash variance', title: E.branchName(st, e.branchId) + ' ' + U.niceDate(e.date) + ': ' + U.money(e.variance), detail: 'Counted vs expected cash.', go: 'cashflow', filters: { tab: 'eod' } }); });
    var med = {}, byCat = U.groupBy(st.expenses.filter(function (e) { return e.approval !== 'rejected' && E.expenseIsOpex(e); }), function (e) { return e.categoryId; });
    Object.keys(byCat).forEach(function (c) { var m = U.median(byCat[c].map(function (e) { return e.amount; })); med[c] = m; if (byCat[c].length >= 5) byCat[c].forEach(function (e) { if (e.date >= U.addDays(today, -7) && e.amount > m * th.expenseMult && e.amount > 500) a.push({ id: 'ux' + e.id, sev: 'med', type: 'Unusual expense', title: U.money(e.amount) + ' ' + E.nameOf(st.expCategories, c), detail: 'Typical is about ' + U.money(m) + '.', go: 'expenses', filters: { expCat: c } }); }); });
    var t7 = E.salesTotals(E.lineRows(st, { from: U.addDays(today, -29), to: today })), allOrders = t7.orders + t7.voidCount + t7.refundCount;
    if (allOrders >= 20 && (t7.refundCount + t7.voidCount) / allOrders * 100 > th.refundRatePct) a.push({ id: 'rv', sev: 'med', type: 'Unusual refunds/voids', title: (t7.refundCount + t7.voidCount) + ' refunds/voids in 30 days (' + U.pct(t7.refundCount + t7.voidCount, allOrders) + ')', detail: 'Limit is ' + th.refundRatePct + '%.', go: 'sales', filters: { status: 'void' } });
    E.missingEod(st, today).slice(0, 6).forEach(function (m) { if (st.settings.eodRequired) a.push({ id: 'eod' + m.branchId + m.date, sev: 'med', type: 'Missing EOD', title: E.branchName(st, m.branchId) + ' ' + U.niceDate(m.date) + ' not closed', detail: 'Close the day to lock the records.', go: 'cashflow', filters: { tab: 'eod', branch: m.branchId } }); });
    var order = { high: 0, med: 1, low: 2 }; a.sort(function (x, y) { return order[x.sev] - order[y.sev]; });
    return a;
  };

  // ================= Integrity =================
  E.integrity = function (st, f, today) {
    f = f || {}; var checks = [], rows = E.lineRows(st, f), t = E.salesTotals(rows);
    function add(name, ok, detail) { checks.push({ name: name, ok: ok, detail: detail }); }
    var bad = st.orders.filter(function (o) { return o.status !== 'void' && !U.near(E.orderNet(o), E.orderPaid(o), 0.01); });
    add('Every order: payments = order total', bad.length === 0, bad.length ? bad.length + ' order(s) do not balance: ' + bad.slice(0, 3).map(function (o) { return o.no; }).join(', ') : 'OK');
    var gs = [function (r) { return r.branchId; }, function (r) { return r.productId; }, function (r) { return r.date; }, function (r) { return r.staffId; }].map(function (k) { return U.r2(U.sum(E.groupSales(rows, k), function (g) { return g.net; })); });
    add('Summaries (branch/product/day/staff) = transaction total', gs.every(function (x) { return U.near(x, t.net, 0.02); }), 'Transactions ' + U.money(t.net));
    var pays = E.groupPayments(st, Object.assign({}, f, { payment: null })), ps = U.sum(pays, function (p) { return p.amount; });
    add('Payment methods total = net sales', U.near(ps, E.salesTotals(E.lineRows(st, Object.assign({}, f, { payment: null }))).net, 0.02), 'Payments ' + U.money(ps));
    var p = E.pnl(st, f); add('P&L: Sales - COGS - app fees - OPEX = Net profit', U.near(p.net - p.cogs - p.platformFees - p.opex, p.netProfit, 0.02), U.money(p.netProfit));
    var cf = E.cashFlow(st, f); add('Cash: opening + in - out = closing', U.near(cf.opening + cf.inflow - cf.outflow, cf.closing, 0.01), U.money(cf.closing));
    var pos = E.stockPosition(st, f), badS = pos.filter(function (s) { return !U.near(s.opening + s.purchase + s.stock_in + s.transfer_in + s.transfer_out + s.usage + s.waste + s.spoilage + s.adjustment + s.countVar, s.closing, 1e-6); });
    add('Inventory: opening + movements = closing', badS.length === 0, badS.length ? badS.length + ' mismatches' : 'OK');
    var miss = st.orders.filter(function (o) { return o.lines.some(function (l) { return l.versionId && !E.versionById(st, l.versionId); }); });
    add('Every sold line links to a costing version', miss.length === 0, miss.length ? miss.length + ' orders' : 'OK');
    var nc = rows.filter(function (r) { return r.status === 'completed' && r.noCost; }).length;
    add('Sold products have costing (COGS complete)', nc === 0, nc ? nc + ' sold line(s) have no costing - COGS understated' : 'OK');
    var dup = {}; st.orders.forEach(function (o) { var k = o.branchId + '|' + o.no; dup[k] = (dup[k] || 0) + 1; });
    add('No duplicate order numbers', Object.keys(dup).every(function (k) { return dup[k] === 1; }), 'OK');
    var neg = pos.filter(function (s) { return s.closing < -1e-6; }).length; add('No negative stock', neg === 0, neg ? neg + ' item(s) negative' : 'OK');
    var unb = st.expenses.filter(function (e) { return e.branchId !== 'shared' && !st.branches.some(function (b) { return b.id === e.branchId; }); }).length; add('Every expense has a valid branch', unb === 0, unb ? unb + ' invalid' : 'OK');
    return checks;
  };

  // ================= Comparisons =================
  E.compareKPIs = function (st, f, today) {
    var cp = U.comparePeriod(f.from, f.to, today); if (!cp) return null;
    var cur = E.pnl(st, Object.assign({}, f, { from: cp.from, to: cp.to })), prev = E.pnl(st, Object.assign({}, f, { from: cp.prevFrom, to: cp.prevTo }));
    return { period: cp, cur: cur, prev: prev };
  };

  root.LOS.E = E;
  if (typeof module !== 'undefined') module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);
