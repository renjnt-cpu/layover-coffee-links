/* LAYOVER OS - views part 1: dashboard, sales (tracker/summary/payments/daily), order entry, quick entry. */
(function (root) {
  'use strict';
  var U = root.LOS.U, S = root.LOS.Store, E = root.LOS.E, UI = root.LOS.UI, esc = U.esc;
  var V = root.LOS.V = root.LOS.V || {};
  function st() { return S.state; }
  function can(p) { return S.can(p); }
  function branches() { return st().branches.filter(function (b) { return b.active; }); }

  // ================= DASHBOARD =================
  V.dashboard = function () {
    var s = st(), f = UI.filt(), today = UI.todayFn(), p = E.pnl(s, f), cmp = E.compareKPIs(s, f, today), prev = cmp ? cmp.prev : null, cur = cmp ? cmp.cur : p;
    var h = UI.printHead('Executive Dashboard'), rd = E.readiness(s, f), last = E.lastSale(s), rows = E.lineRows(s, f);
    if (!s.orders.length && !s.expenses.length) h += '<div class="card"><h3>Welcome to Layover Coffee OS</h3><p>Nothing has been encoded yet. Start in this order so every number connects:</p><ol><li><b>Materials</b> - add ingredients with the pack cost you actually pay.</li><li><b>Products &amp; Costing</b> - add each menu item and build its recipe cost.</li><li><b>Sales</b> - import your POS file or encode each order.</li><li><b>Expenses / Purchases / Cash</b> - encode as they happen, then close each day (EOD).</li></ol><div class="row"><button class="btn" data-act="importPos">Import POS sales</button><button class="btn sec" data-act="goto" data-mod="materials">Add materials</button>' + (S.remote ? '' : '<button class="btn sec" data-act="loadDemo">Try with sample data</button>') + '</div></div>';
    if (last && U.diffDays(last, today) > 2) h += '<div class="note"><b>Sales are loaded up to ' + U.niceDate(last) + '.</b> Newer days are missing, not zero. <button class="btn sm no-print" data-act="importPos">Import newer POS sales</button></div>';
    var cashEnd = f.to && f.to < today ? f.to : today, cashPos = E.cashPosition(s, cashEnd, f.branch), cashTot = U.sum(Object.keys(cashPos), function (k) { return cashPos[k]; }), rec = E.receivables(s, cashEnd, f.branch);
    var hasCash = E.cashItems(s, { branch: f.branch, to: cashEnd }).length > 0 || E.openingBalance(s, f.branch) !== 0;
    var hasPrev = prev && prev.orders > 0, d = function (a, b, inv) { return !prev ? '<span class="mut">pick a date range to compare</span>' : !hasPrev ? '<span class="mut">no earlier sales to compare</span>' : UI.delta(a, b, inv) + ' <span class="mut">vs prior</span>'; };
    if (cmp && cmp.period.partial) h += '<div class="info">Comparing the first ' + cmp.period.days + ' day(s) of this period with the same number of days before it, so a partial period is never compared with a full one.</div>';
    var wait = function (t) { return '<span class="wait">' + t + '</span>'; }, gpSub = rd.costedNet ? 'Costed items only: ' + U.moneyShort(rd.costedGp) + ' on ' + U.moneyShort(rd.costedNet) + ' of sales (' + U.fmtPct(rd.costedGp / rd.costedNet * 100, 0) + ')' : 'Add recipes to see this';
    var days = E.groupSales(rows, function (r) { return r.date; }), nDays = days.length, mix = E.groupSales(rows, function (r) { return r.orderType; }), appNet = U.sum(mix.filter(function (m) { return m.key === 'GrabFood' || m.key === 'Foodpanda'; }), function (m) { return m.net; });
    h += '<div class="grid gk">' +
      UI.kpi('Net sales', U.money(p.net), d(cur.net, prev && prev.net), 'drill', 'data-mod="sales" data-fl="{}"') +
      UI.kpi('Average per day', U.money(nDays ? p.net / nDays : 0), nDays + ' day(s) with sales', 'drill', 'data-mod="sales" data-fl=\'{"tab":"summary","dim":"day"}\'') +
      UI.kpi('Orders', U.num(p.orders), d(cur.orders, prev && prev.orders), 'drill', 'data-mod="sales" data-fl="{}"') +
      UI.kpi('Average order', U.money(p.avgTicket), U.num(p.orders ? p.items / p.orders : 0, 1) + ' items &middot; ' + d(cur.avgTicket, prev && prev.avgTicket), 'drill', 'data-mod="sales" data-fl="{}"') +
      UI.kpi('Delivery app fees (estimate)', p.platformFees ? U.money(p.platformFees) : '–', appNet ? 'on ' + U.moneyShort(appNet) + ' of Grab / Foodpanda sales' : 'No app sales in range', 'drill', 'data-mod="pnl" data-fl="{}"') +
      UI.kpi('Gross profit', rd.cogsReady ? U.money(p.grossProfit) : wait(U.fmtPct(rd.costedPct, 0) + ' of sales costed'), rd.cogsReady ? U.fmtPct(p.grossPct) + ' margin &middot; ' + d(cur.grossProfit, prev && prev.grossProfit) : gpSub, 'drill', 'data-mod="costing" data-fl="{}"') +
      UI.kpi('Operating expenses', rd.hasOpex || !p.net ? U.money(p.opex) : wait('None recorded'), rd.hasOpex ? d(cur.opex, prev && prev.opex, true) : 'Record rent, salaries and bills', 'drill', 'data-mod="expenses" data-fl="{}"') +
      UI.kpi('Net profit', rd.profitReady ? '<span class="' + (p.netProfit < 0 ? 'dn' : '') + '">' + U.money(p.netProfit) + '</span>' : wait('Not ready'), rd.profitReady ? U.fmtPct(p.netPct) + ' margin &middot; ' + d(cur.netProfit, prev && prev.netProfit) : 'Needs ' + [rd.cogsReady ? '' : 'recipe costs', rd.hasOpex ? '' : 'expenses'].filter(Boolean).join(' and '), 'drill', 'data-mod="pnl" data-fl="{}"') +
      UI.kpi('Cash on hand (all accounts)', hasCash ? U.money(cashTot) : wait('Not set up'), hasCash ? 'Cash ' + U.money(cashPos.cash || 0) + ' &middot; GCash ' + U.money(cashPos.gcash || 0) + ' &middot; Bank ' + U.money(cashPos.bank || 0) : 'Enter opening balances to start', 'drill', 'data-mod="cashflow" data-fl="{}"') +
      (rec ? UI.kpi('Platform sales awaiting payout', U.money(rec), 'Grab / Foodpanda not yet settled', 'drill', 'data-mod="cashflow" data-fl="{}"') : '') +
      (E.pendingApprovals(s).length ? UI.kpi('Pending approvals', U.num(E.pendingApprovals(s).length), 'Expenses waiting for a decision', 'drill', 'data-mod="expenses" data-fl=\'{"status":"pending"}\'') : '') + '</div>';

    // what is left for ingredients and profit, from recorded sales, app fee rates and the planned monthly budget
    var rm = !rd.profitReady && E.room(s, f);
    if (rm) h += '<div class="card" style="margin-top:14px"><h3>How much can ingredients cost? <small>estimate, ' + U.niceDate(rm.from) + ' to ' + U.niceDate(rm.to) + '</small></h3><div class="steps"><div><span>Net sales</span><b>' + U.money(rm.net) + '</b></div><div><span>Less app fees (estimate)</span><b>-' + U.money(rm.fees) + '</b></div><div><span>Less planned expenses</span><b>-' + U.money(rm.opex) + '</b></div><div class="tot"><span>Left for ingredients and profit</span><b class="' + (rm.left < 0 ? 'dn' : '') + '">' + U.money(rm.left) + '</b></div></div><p>' + (rm.left > 0 ? 'You break even when ingredients cost <b>' + rm.pct.toFixed(1) + '% of sales</b>. Every point below that is profit, about ' + U.money(rm.net / 100) + ' per point.' : 'Fees and planned expenses alone are higher than sales in this period.') + '</p><p class="mut">Planned expenses come from the Budget page, not from receipts, and include your supplies budget for cleaning and packaging. Record actual expenses to replace this estimate.</p></div>';

    // trend
    var span = f.from && f.to ? U.diffDays(f.from, f.to) + 1 : 999, grain = span > 92 ? 'month' : span > 31 ? 'week' : 'day';
    var ser = E.series(s, f, grain, last && last < today ? last : today).slice(-60), best = ser.slice().sort(function (a, b) { return b.net - a.net; })[0];
    var lab = function (k) { return grain === 'month' ? U.monthLabel(k) : (grain === 'week' ? 'Week of ' : '') + U.shortDate(k); };
    h += '<div class="grid g2" style="margin-top:14px"><div class="card"><h3>Net sales trend <small>by ' + grain + (ser.some(function (x) { return !x.complete; }) ? ' &middot; hatched = incomplete' : '') + '</small></h3>' + (!ser.length ? '<p class="mut">No sales in range.</p>' : ser.length <= 12 ? UI.hbars(ser.map(function (x) { return { label: lab(x.key), value: x.net, note: x.complete ? '' : 'partial' }; }), { share: false }) : UI.bars(ser.map(function (x) { return { label: lab(x.key), value: x.net, part: !x.complete }; }), { label: 'Net sales trend' }) + '<p class="mut" style="margin:8px 0 0">Best ' + grain + ': <b>' + lab(best.key) + '</b>, ' + U.money(best.net) + '. Touch or hover a bar for its value.</p>') + '</div>';
    h += '<div class="card"><h3>Where sales come from <small>by channel</small></h3>' + (mix.length ? UI.hbars(mix.map(function (m) { return { label: m.label, value: m.net, html: UI.drill(esc(m.label), 'sales', { orderType: m.key, tab: 'tracker' }) }; })) : '<p class="mut">No sales in range.</p>') + (appNet ? '<p class="mut" style="margin:8px 0 0">Average order: ' + mix.slice(0, 4).map(function (m) { return esc(m.label) + ' ' + U.money(m.avgTicket); }).join(' &middot; ') + '</p>' : '') + '</div></div>';

    var pp = E.productPerformance(s, f), tp = pp.slice(0, 10), shareTop = U.sum(tp, function (x) { return x.share; });
    h += '<div class="grid g2"><div class="card"><h3>Top products <small>by net sales' + (tp.length ? ' &middot; these ' + tp.length + ' are ' + shareTop.toFixed(0) + '% of sales' : '') + '</small></h3>' + (tp.length ? UI.hbars(tp.map(function (x) { return { label: x.label, value: x.net, html: UI.drill(esc(x.label), 'sales', { product: x.key, tab: 'tracker' }), note: U.num(x.qty) + ' sold' }; }), { share: false }) : '<p class="mut">No product sales in range.</p>') + '</div>';
    var cats = E.groupSales(rows, function (r) { return r.categoryId; }, function (k) { return E.nameOf(s.categories, k); });
    h += '<div class="card"><h3>Sales by category</h3>' + (cats.length ? UI.hbars(cats.map(function (c) { return { label: c.label, value: c.net }; })) : '<p class="mut">No sales in range.</p>') + '</div></div>';

    // when customers buy
    var hr = E.groupSales(rows, function (r) { return r.hour; }), hm = {}; hr.forEach(function (x) { hm[x.key] = x; });
    var hours = []; for (var i = 5; i < 29; i++) if (hm[i % 24]) hours.push(hm[i % 24]);
    var ampm = function (k) { k = +k; return (k % 12 || 12) + (k < 12 ? ' AM' : ' PM'); }, dow = {}; days.forEach(function (x) { var k = U.dowMon(x.key), o = dow[k] = dow[k] || { n: 0, net: 0 }; o.n++; o.net += x.net; });
    if (rows.length) h += '<div class="grid g2"><div class="card"><h3>Sales by hour <small>opening to closing</small></h3>' + UI.hbars(hours.map(function (x) { return { label: ampm(x.key), value: x.net }; })) + '</div><div class="card"><h3>Average sales by weekday <small>per day open</small></h3>' + UI.hbars(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(function (n, k) { return { label: n, value: dow[k] ? dow[k].net / dow[k].n : 0 }; }), { share: false }) + '<p class="mut" style="margin:8px 0 0">By calendar date, so sales after midnight count on the next day.</p></div></div>';

    // branch comparison (same date range)
    var bb = E.pnlByBranch(s, f), ids = Object.keys(bb), na = function (get, ready) { return function (r) { return !r.p.orders && !r.p.opex ? '<span class="mut">–</span>' : ready(r) ? U.money(get(r)) : '<span class="mut">not ready</span>'; }; };
    var br = ids.map(function (b) { return { id: b, name: E.branchName(s, b), p: bb[b], rd: E.readiness(s, Object.assign({}, f, { branch: b })) }; });
    h += '<div class="card"><h3>Branch comparison <small>same date range &middot; shared costs allocated by "' + (s.settings.sharedRule === 'sales' ? 'share of sales' : 'equal split') + '"</small></h3>' + UI.table('branchcmp', [
      { h: 'Branch', v: function (r) { return r.name; }, f: function (r) { return UI.drill(esc(r.name), 'sales', { branch: r.id }); } },
      { h: 'Net sales', t: 'money', sum: true, v: function (r) { return r.p.net; }, f: function (r) { return r.p.orders ? U.money(r.p.net) : '<span class="mut">no sales loaded</span>'; } }, { h: 'Orders', t: 'num', sum: true, v: function (r) { return r.p.orders; } }, { h: 'Avg ticket', t: 'money', v: function (r) { return r.p.avgTicket; } },
      { h: 'App fees (est.)', t: 'money', sum: true, v: function (r) { return r.p.platformFees; } }, { h: 'Sales costed', t: 'pct', v: function (r) { return r.rd.costedPct; } }, { h: 'Gross profit', t: 'money', sum: rd.cogsReady, v: function (r) { return r.rd.cogsReady ? r.p.grossProfit : 'Not ready'; }, f: na(function (r) { return r.p.grossProfit; }, function (r) { return r.rd.cogsReady; }) },
      { h: 'OPEX', t: 'money', sum: true, v: function (r) { return r.p.opex; } }, { h: 'Net profit', t: 'money', sum: rd.profitReady, v: function (r) { return r.rd.profitReady ? r.p.netProfit : 'Not ready'; }, f: na(function (r) { return r.p.netProfit; }, function (r) { return r.rd.profitReady; }) }
    ], br, { title: 'Branch comparison', key: function (r) { return r.id; } }) + '</div>';

    // daily performance
    var dd = UI.F.to && UI.F.to <= today ? UI.F.to : today; h += V.dailyCard(last && dd > last ? last : dd);

    // alerts + decision support
    var al = E.alerts(s, today);
    h += '<div class="grid g2"><div class="card"><h3>Alerts &amp; actions <small>' + al.length + ' open</small></h3>' + (al.slice(0, 8).map(function (a) { return '<button class="alert ' + a.sev + '" data-act="drill" data-mod="' + a.go + '" data-fl=\'' + esc(JSON.stringify(a.filters || {})) + '\'><div><b>' + esc(a.type) + ': ' + esc(a.title) + '</b><small>' + esc(a.detail) + '</small></div></button>'; }).join('') || '<p class="mut">Nothing needs attention. </p>') + (al.length > 8 ? '<button class="btn sec sm" data-act="goto" data-mod="alerts">See all ' + al.length + ' alerts</button>' : '') + '</div>';
    h += '<div class="card"><h3>What the numbers say <small>computed from your records</small></h3>' + V.insights(f, p) + '</div></div>';
    h += V.activityCard();
    return { html: h, title: 'Executive Dashboard' };
  };

  V.insights = function (f, p) {
    var s = st(), out = [], pp = E.productPerformance(s, f);
    if (!pp.length) return '<p class="mut">Encode sales to see insights.</p>';
    var rd = E.readiness(s, f), cp = pp.filter(function (x) { return x.costed; }), byGp = cp.slice().sort(function (a, b) { return b.gp - a.gp; })[0], byQ = pp.slice().sort(function (a, b) { return b.qty - a.qty; })[0], lowM = cp.filter(function (x) { return x.net > 0; }).sort(function (a, b) { return a.gpPct - b.gpPct; })[0];
    if (byGp) out.push('Most gross profit' + (rd.cogsReady ? '' : ' among costed items') + ': <b>' + esc(byGp.label) + '</b> (' + U.money(byGp.gp) + ').'); out.push('Best seller by units: <b>' + esc(byQ.label) + '</b> (' + byQ.qty + ').');
    if (lowM && lowM.gpPct != null) out.push('Lowest gross margin: <b>' + esc(lowM.label) + '</b> at ' + lowM.gpPct.toFixed(1) + '%.');
    var hrs = E.groupSales(E.lineRows(s, f), function (r) { return r.hour; }, function (k) { return (k % 12 || 12) + (k < 12 ? ' AM' : ' PM'); }); if (hrs.length) out.push('Busiest hour: <b>' + hrs[0].label + '</b> (' + U.money(hrs[0].net) + ').');
    var bs = E.groupSales(E.lineRows(s, f), function (r) { return r.branchId; }, function (k) { return E.branchName(s, k); }); if (bs.length > 1) out.push('Top branch: <b>' + esc(bs[0].label) + '</b> with ' + U.pct(bs[0].net, p.net, 0) + ' of sales.');
    if (p.net && rd.profitReady) out.push('For every ₱100 of sales: ₱' + (p.cogs / p.net * 100).toFixed(0) + ' goes to ingredients &amp; losses, ₱' + (p.opex / p.net * 100).toFixed(0) + ' to operating costs, leaving ₱' + (p.netProfit / p.net * 100).toFixed(0) + '.');
    var nc = p.totals.noCostLines; if (nc) out.push('<span class="dn">' + nc + ' sold line(s) have no costing, so COGS is understated.</span>');
    return '<ul style="margin:0;padding-left:18px">' + out.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>';
  };

  V.dailyCard = function (date) {
    var s = st(), br = UI.F.branch, day = function (d) { return E.pnl(s, { from: d, to: d, branch: br }); }, c = day(date), y = day(U.addDays(date, -1)), w = day(U.addDays(date, -7));
    var pm = U.addMonths(date, -1), pmF = U.monthStart(pm), pmT = U.monthEnd(pm), pmP = E.pnl(s, { from: pmF, to: pmT, branch: br }), pmDays = U.daysInMonth(pm), pmAvg = pmP.net / pmDays;
    var bud = E.budgetVsActual(s, date.slice(0, 7), br), target = bud.salesTarget ? bud.salesTarget / U.daysInMonth(date) : null;
    var row = function (label, v, cmp) { return '<tr class="trow"><td data-l="Compare">' + label + '</td><td class="n" data-l="Net sales">' + U.money(v) + '</td><td class="n" data-l="Change">' + (cmp == null ? '<span class="mut">n/a</span>' : UI.delta(c.net, cmp)) + '</td></tr>'; };
    return '<div class="card"><h3>Daily performance <small>' + U.niceDate(date) + ' (' + U.weekdayName(date) + ')' + (UI.F.branch === 'all' ? '' : ' &middot; ' + esc(E.branchName(s, UI.F.branch))) + '</small></h3><div class="grid g4" style="margin-bottom:10px"><div><div class="mut">Net sales</div><b>' + U.money(c.net) + '</b></div><div><div class="mut">Orders</div><b>' + c.orders + '</b></div><div><div class="mut">Items sold</div><b>' + U.num(c.items) + '</b></div><div><div class="mut">Avg ticket</div><b>' + U.money(c.avgTicket) + '</b></div></div><div class="tw"><table class="tbl"><thead><tr><th>Compared with</th><th class="n">Net sales</th><th class="n">This day vs it</th></tr></thead><tbody>' +
      row('Previous day (' + U.shortDate(U.addDays(date, -1)) + ')', y.net, y.net || null) + row('Same day last week (' + U.shortDate(U.addDays(date, -7)) + ')', w.net, w.net || null) + row('Previous month daily average', pmAvg, pmAvg || null) + row(target == null ? 'Daily sales target (no budget set)' : 'Daily sales target', target || 0, target || null) + '</tbody></table></div></div>';
  };

  V.activityCard = function () {
    var a = st().audit.slice(-8).reverse(); if (!a.length) return '';
    return '<div class="card"><h3>Recent activity</h3>' + a.map(function (x) { return '<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:4px 0"><span><b>' + esc(x.user) + '</b> ' + esc(x.action) + ' ' + esc(x.entity) + (x.reason ? ' <span class="mut">(' + esc(x.reason) + ')</span>' : '') + '</span><span class="mut">' + esc(x.ts.slice(0, 16).replace('T', ' ')) + ' UTC</span></div>'; }).join('') + '</div>';
  };

  // ================= SALES =================
  function ordersFromRows(rows) {
    var m = {}, list = [];
    rows.forEach(function (r) { var o = m[r.orderId]; if (!o) { o = m[r.orderId] = { id: r.orderId, no: r.no, date: r.date, time: r.time, branchId: r.branchId, staffId: r.staffId, orderType: r.orderType, status: r.status, payments: r.payments, lines: [], net: 0, gross: 0, disc: 0, cogs: 0, qty: 0 }; list.push(o); } o.lines.push(r); o.net += r.net; o.gross += r.gross; o.disc += r.disc; o.cogs += r.cogs; o.qty += r.qty; });
    list.forEach(function (o) { o.net = U.r2(o.net); o.cogs = U.r2(o.cogs); });
    return list;
  }
  V.sales = function () {
    var tab = UI.tab.sales || 'tracker', s = st(), f = UI.filt(), h = UI.printHead('Sales ' + tab);
    h += UI.tabs('sales', [['tracker', 'Sales tracker'], ['summary', 'Sales summary'], ['payments', 'Payments'], ['daily', 'Daily performance']], tab);
    var rows = E.lineRows(s, f), t = E.salesTotals(rows);
    h += '<div class="grid gk" style="margin-bottom:12px">' + UI.kpi('Net sales', U.money(t.net), 'Gross ' + U.money(t.gross) + ' &middot; discounts ' + U.money(t.disc)) + UI.kpi('Orders', U.num(t.orders), 'Avg ticket ' + U.money(t.avgTicket)) + UI.kpi('COGS', U.money(t.cogs), t.costedNet >= t.net * 0.98 ? 'GP ' + U.money(t.gp) + ' (' + U.fmtPct(t.gpPct) + ')' : 'Only ' + U.pct(t.costedNet, t.net, 0) + ' of sales costed') + UI.kpi('Voided', U.num(t.voidCount), U.money(t.voidAmt) + ' excluded from sales') + UI.kpi('Refunded', U.num(t.refundCount), U.money(t.refundAmt) + ' excluded from sales') + '</div>';
    if (tab === 'tracker') {
      var orders = ordersFromRows(rows);
      h += '<div class="row no-print" style="margin-bottom:10px">' + (can('sales.create') ? '<button class="btn" data-act="newOrder">+ New sale</button><button class="btn sec" data-act="importPos">Import POS file</button>' : '') + '</div>' + UI.exportBar();
      h += UI.table('orders', [
        { h: 'Order no.', v: function (o) { return o.no; } }, { h: 'Date', v: function (o) { return o.date + ' ' + o.time; }, f: function (o) { return U.shortDate(o.date) + ' ' + esc(o.time); } },
        { h: 'Branch', v: function (o) { return E.branchName(s, o.branchId); } }, { h: 'Type', v: function (o) { return o.orderType; } }, { h: 'Staff', v: function (o) { return E.nameOf(s.users, o.staffId); } },
        { h: 'Items', t: 'num', sum: true, v: function (o) { return o.status === 'completed' ? o.qty : 0; } },
        { h: 'Net total', t: 'money', sum: true, v: function (o) { return o.status === 'completed' ? o.net : 0; }, f: function (o) { return o.status === 'completed' ? U.money(o.net) : '<span class="mut">' + U.money(o.net) + '</span>'; } },
        { h: 'Payment', v: function (o) { return o.payments.map(function (p) { return E.nameOf(s.payMethods, p.method); }).join(' + '); }, f: function (o) { return esc(o.payments.map(function (p) { return E.nameOf(s.payMethods, p.method) + (o.payments.length > 1 ? ' ' + U.money(p.amount) : ''); }).join(' + ')); } },
        { h: 'Status', v: function (o) { return o.status; }, f: function (o) { return '<span class="chip ' + (o.status === 'completed' ? 'ok' : 'bad') + '">' + o.status + '</span>'; } }
      ], orders, { title: 'Sales tracker', key: function (o) { return o.id; }, defSort: { k: 1, dir: 'desc' }, limit: 100,
        expand: function (o) { return '<table class="tbl"><thead><tr><th>Product</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Discount</th><th class="n">Net</th><th class="n">Cost</th></tr></thead><tbody>' + o.lines.map(function (l) { return '<tr class="trow"><td data-l="Product">' + esc(l.name) + (l.noCost ? ' <span class="chip warn">no costing</span>' : '') + '</td><td class="n" data-l="Qty">' + l.qty + '</td><td class="n" data-l="Price">' + U.money(l.price) + '</td><td class="n" data-l="Discount">' + U.money(l.disc) + '</td><td class="n" data-l="Net">' + U.money(l.net) + '</td><td class="n" data-l="Cost">' + U.money(l.cogs) + '</td></tr>'; }).join('') + '</tbody></table>'; },
        actions: function (o) { var b = ''; if (can('sales.edit') && o.status !== 'void') b += '<button class="btn sec sm" data-act="editOrder" data-id="' + o.id + '">Edit</button> '; if (can('sales.void') && o.status === 'completed') b += '<button class="btn sec sm" data-act="voidOrder" data-id="' + o.id + '">Void</button> <button class="btn sec sm" data-act="refundOrder" data-id="' + o.id + '">Refund</button>'; return b; } });
      h += '<p class="mut">Order totals reflect the active filters. Void and refunded orders are listed but never counted in sales or cost.</p>';
    } else if (tab === 'summary') {
      var dim = UI.F.dim || UI.tab.dim || 'branch', dims = { branch: ['Branch', function (r) { return r.branchId; }, function (k) { return E.branchName(s, k); }], day: ['Day', function (r) { return r.date; }, function (k) { return U.niceDate(k) + ' ' + U.weekdayName(k); }], week: ['Week (Mon)', function (r) { return U.startOfWeek(r.date); }, function (k) { return 'Week of ' + U.niceDate(k); }], month: ['Month', function (r) { return U.monthKey(r.date); }, function (k) { return U.monthLabel(k); }], product: ['Product', function (r) { return r.productId; }, function (k) { return E.nameOf(s.products, k); }], category: ['Category', function (r) { return r.categoryId; }, function (k) { return E.nameOf(s.categories, k); }], staff: ['Staff', function (r) { return r.staffId; }, function (k) { return E.nameOf(s.users, k); }], hour: ['Hour', function (r) { return String(r.hour).padStart(2, '0'); }, function (k) { return k + ':00'; }], orderType: ['Order type', function (r) { return r.orderType; }, function (k) { return k; }] };
      h += '<div class="row no-print" style="margin-bottom:10px"><label class="fld">Group by<select data-act="dim">' + Object.keys(dims).map(function (k) { return '<option value="' + k + '"' + (k === dim ? ' selected' : '') + '>' + dims[k][0] + '</option>'; }).join('') + '</select></label></div>' + UI.exportBar();
      var g = E.groupSales(rows, dims[dim][1], dims[dim][2]), tt = t;
      h += UI.table('sumtbl', [
        { h: dims[dim][0], v: function (r) { return (dim === 'day' || dim === 'week' || dim === 'month' || dim === 'hour') ? r.key : r.label; }, f: function (r) { var fl = {}; if (dim === 'branch') fl.branch = r.key; if (dim === 'product') fl.product = r.key; if (dim === 'category') fl.category = r.key; if (dim === 'staff') fl.staff = r.key; if (dim === 'orderType') fl.orderType = r.key; return Object.keys(fl).length ? UI.drill(esc(r.label), 'sales', Object.assign({ tab: 'tracker' }, fl)) : esc(r.label); } },
        { h: 'Orders', t: 'num', v: function (r) { return r.orderCount; }, sum: dim === 'branch' || dim === 'day' || dim === 'week' || dim === 'month' || dim === 'staff' || dim === 'orderType' || dim === 'hour', sumFn: function () { return tt.orders; } }, { h: 'Items', t: 'num', sum: true, v: function (r) { return r.qty; } },
        { h: 'Gross', t: 'money', sum: true, v: function (r) { return r.gross; } }, { h: 'Discounts', t: 'money', sum: true, v: function (r) { return r.disc; } }, { h: 'Net sales', t: 'money', sum: true, v: function (r) { return r.net; } },
        { h: 'COGS', t: 'money', sum: true, v: function (r) { return r.cogs; } }, { h: 'Gross profit', t: 'money', sum: true, v: function (r) { return r.costedNet >= r.net * 0.98 ? r.gp : 'Not ready'; } }, { h: 'GP %', t: 'pct', v: function (r) { return r.net && r.costedNet >= r.net * 0.98 ? r.gp / r.net * 100 : null; } }, { h: 'Avg ticket', t: 'money', v: function (r) { return r.avgTicket; } }
      ], g, { title: 'Sales by ' + dims[dim][0], defSort: (dim === 'day' || dim === 'week' || dim === 'month' || dim === 'hour') ? { k: 0, dir: 'asc' } : { k: 5, dir: 'desc' }, key: function (r) { return r.key; } });
      h += '<p class="mut">Orders column total counts each order once even when an order has several products. Every grouping adds back to Net sales ' + U.money(t.net) + '.</p>';
    } else if (tab === 'payments') {
      var pays = E.groupPayments(s, f); h += UI.exportBar() + UI.table('pays', [{ h: 'Payment method', v: function (r) { return r.label; } }, { h: 'Payments', t: 'num', sum: true, v: function (r) { return r.count; } }, { h: 'Amount', t: 'money', sum: true, v: function (r) { return r.amount; } }, { h: 'Share', t: 'pct', v: function (r) { return t.net ? r.amount / t.net * 100 : null; } }, { h: 'Settles', v: function (r) { var m = s.payMethods.find(function (x) { return x.id === r.key; }); return m && m.delayed ? 'Later (platform payout)' : 'Immediately'; } }], pays, { title: 'Payments by method' });
      h += '<p class="mut">Split payments are counted once per method by the amount paid with it, so nothing is double counted. Platform sales (Grab/Foodpanda) become cash only when a payout is recorded in Cash Flow.</p>';
    } else if (tab === 'daily') h += V.dailyCard(UI.F.to && UI.F.to <= UI.todayFn() ? UI.F.to : UI.todayFn());
    return { html: h, title: 'Sales ' + tab };
  };

  // ---- order form
  function lineRowHtml(l) {
    var s = st(); l = l || {};
    return '<div class="row oline" style="margin-bottom:6px;align-items:flex-end"><label class="fld" style="flex:2;min-width:150px">Product<select name="prod"><option value="">Select product</option>' + s.products.filter(function (p) { return p.active !== false || p.id === l.productId; }).map(function (p) { return '<option value="' + p.id + '" data-price="' + p.price + '"' + (p.id === l.productId ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label><label class="fld" style="width:70px">Qty<input name="qty" type="number" min="1" step="1" value="' + (l.qty || 1) + '" inputmode="numeric"></label><label class="fld" style="width:100px">Price<input name="price" type="number" min="0" step="any" value="' + (l.price != null ? l.price : '') + '" inputmode="decimal"></label><label class="fld" style="width:90px">Discount ₱<input name="disc" type="number" min="0" step="any" value="' + (l.disc || 0) + '" inputmode="decimal"></label><button type="button" class="x" data-act="oDelLine" aria-label="Remove line">✕</button></div>';
  }
  function payRowHtml(p) {
    var s = st(); p = p || {};
    return '<div class="row opay" style="margin-bottom:6px;align-items:flex-end"><label class="fld" style="flex:1;min-width:130px">Method<select name="pm">' + s.payMethods.map(function (m) { return '<option value="' + m.id + '"' + (m.id === p.method ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></label><label class="fld" style="width:130px">Amount<input name="pa" type="number" min="0" step="any" value="' + (p.amount != null ? p.amount : '') + '" inputmode="decimal"></label><button type="button" class="x" data-act="oDelPay" aria-label="Remove payment">✕</button></div>';
  }
  V.lineRowHtml = lineRowHtml; V.payRowHtml = payRowHtml;
  V.orderForm = function (id) {
    var s = st(), o = id ? s.orders.find(function (x) { return x.id === id; }) : null, today = UI.todayFn();
    var br = o ? o.branchId : (UI.F.branch !== 'all' ? UI.F.branch : branches()[0].id), date = o ? o.date : today;
    if (!s.products.length) return UI.toast('Add products first (Products & Costing).', true);
    var html = '<h3>' + (o ? 'Edit sale ' + esc(o.no) : 'New sale') + '</h3><form id="oform" novalidate><div id="ferr"></div><div class="fg"><label class="fld">Branch<select name="branch">' + branches().map(function (b) { return '<option value="' + b.id + '"' + (b.id === br ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</select></label><label class="fld">Order no.<input name="no" value="' + esc(o ? o.no : E.nextOrderNo(s, br, date)) + '"></label><label class="fld">Date<input type="date" name="date" value="' + date + '" max="' + today + '"></label><label class="fld">Time<input type="time" name="time" value="' + esc(o ? o.time : U.nowTime()) + '"></label><label class="fld">Order type<select name="type">' + s.orderTypes.map(function (t) { return '<option' + (o && o.orderType === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></label><label class="fld">Staff<select name="staff">' + s.users.map(function (u) { return '<option value="' + u.id + '"' + ((o ? o.staffId : s.user.id) === u.id ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select></label></div><h4 style="margin:14px 0 6px">Items</h4><div id="olines">' + (o ? o.lines.map(lineRowHtml).join('') : lineRowHtml()) + '</div><button type="button" class="btn sec sm" data-act="oAddLine">+ Add item</button><h4 style="margin:14px 0 6px">Payment <small class="mut">(split payments allowed)</small></h4><div id="opays">' + (o ? o.payments.map(payRowHtml).join('') : '') + '</div><div class="row"><button type="button" class="btn sec sm" data-act="oAddPay">+ Add payment</button><button type="button" class="btn sec sm" data-act="oPayFull">Pay full amount</button></div><div class="info" id="otot" style="margin-top:12px"></div>' + (o ? '<label class="fld">Reason for edit (required if the day is closed)<input name="reason"></label>' : '') + '<div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn sec" data-act="closeModal">Cancel</button><button class="btn" type="submit" id="osave">' + (o ? 'Save changes' : 'Save sale') + '</button></div></form>';
    UI.modal(html, { wide: true }); V.orderRecalc();
    if (!o) { V.orderAddLine(true); }
  };
  V.orderAddLine = function (replace) { var c = document.getElementById('olines'); if (replace) c.innerHTML = ''; c.insertAdjacentHTML('beforeend', lineRowHtml()); V.orderRecalc(); };
  V.orderRead = function () {
    var f = document.getElementById('oform'), lines = [], pays = [];
    f.querySelectorAll('.oline').forEach(function (r) { var pid = r.querySelector('[name=prod]').value; if (!pid) return; lines.push({ productId: pid, qty: parseFloat(r.querySelector('[name=qty]').value) || 0, price: parseFloat(r.querySelector('[name=price]').value), disc: parseFloat(r.querySelector('[name=disc]').value) || 0 }); });
    f.querySelectorAll('.opay').forEach(function (r) { pays.push({ method: r.querySelector('[name=pm]').value, amount: parseFloat(r.querySelector('[name=pa]').value) || 0 }); });
    return { lines: lines, payments: pays, branch: f.branch.value, no: f.no.value.trim(), date: f.date.value, time: f.time.value, type: f.type.value, staff: f.staff.value, reason: f.reason ? f.reason.value.trim() : '' };
  };
  V.orderRecalc = function () {
    var el = document.getElementById('otot'); if (!el) return; var d = V.orderRead(), net = U.r2(U.sum(d.lines, function (l) { return l.qty * (l.price || 0) - l.disc; })), paid = U.r2(U.sum(d.payments, function (p) { return p.amount; }));
    el.innerHTML = '<b>Total ' + U.money(net) + '</b> &middot; Paid ' + U.money(paid) + ' &middot; ' + (U.near(net, paid, 0.005) && net > 0 ? '<span class="up">Balanced</span>' : '<span class="dn">' + (paid < net ? 'Remaining ' + U.money(net - paid) : 'Over by ' + U.money(paid - net)) + '</span>');
  };
  V.orderSave = function (id) {
    var s = st(), d = V.orderRead(), today = UI.todayFn(), old = id ? s.orders.find(function (x) { return x.id === id; }) : null;
    var o = { id: id || U.uid('o'), no: d.no, date: d.date, time: d.time, branchId: d.branch, staffId: d.staff, orderType: d.type, status: old ? old.status : 'completed', refundDate: old && old.refundDate, note: old && old.note, payments: d.payments.filter(function (p) { return p.amount > 0; }), lines: [] };
    try {
      o.lines = d.lines.map(function (l, i) {
        if (!(l.price >= 0)) throw new Error('Line ' + (i + 1) + ': price is invalid.');
        var ol = old && old.lines[i]; if (ol && ol.productId === l.productId && old.date === o.date) { var k = Object.assign({}, ol); k.qty = l.qty; k.price = l.price; k.disc = l.disc; return k; }
        return E.buildLine(s, l.productId, l.qty, l.price, l.disc, o.date);
      });
    } catch (e) { document.getElementById('ferr').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; return; }
    var errs = E.validateOrder(s, o, today, id); if (errs.length) { document.getElementById('ferr').innerHTML = '<div class="err" role="alert">' + errs.map(esc).join('<br>') + '</div>'; return; }
    var r = S.commit({ perm: id ? 'sales.edit' : 'sales.create', module: 'sales', action: id ? 'edited' : 'created', entity: 'order ' + o.no, entityId: o.id, branchId: o.branchId, date: o.date, reason: d.reason, old: old ? U.clone(old) : null, neu: o }, function (x) { if (id) x.orders[x.orders.findIndex(function (q) { return q.id === id; })] = o; else x.orders.push(o); });
    if (!r.ok) { document.getElementById('ferr').innerHTML = '<div class="err" role="alert">' + esc(r.error) + '</div>'; return; }
    UI.closeModal(); UI.toast('Sale saved: ' + o.no + ' ' + U.money(E.orderNet(o)));
  };

  // ================= QUICK ENTRY =================
  V.quickEntry = function () {
    var items = [['newOrder', 'Sale', 'sales.create'], ['newExpense', 'Expense', 'expense.create'], ['newPurchase', 'Purchase (stock in from supplier)', 'purchase.create'], ['newWaste', 'Waste / spoilage', 'inventory.write'], ['newCount', 'Stock count', 'inventory.write'], ['newCash', 'Cash entry / transfer / platform payout', 'cash.write']];
    UI.modal('<h3>Quick entry</h3><p class="mut">Every entry is validated, linked to a branch and date, and written to the audit trail. Totals everywhere update automatically.</p><div class="grid">' + items.map(function (i) { return '<button class="btn ' + (can(i[2]) ? '' : 'sec') + '" ' + (can(i[2]) ? '' : 'disabled') + ' data-act="' + i[0] + '" style="text-align:left">' + i[1] + '</button>'; }).join('') + '</div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sec" data-act="closeModal">Close</button></div>');
  };
})(typeof window !== 'undefined' ? window : globalThis);
