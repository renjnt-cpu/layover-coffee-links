/* LAYOVER OS - app shell: navigation, global filters, event delegation, actions. */
(function (root) {
  'use strict';
  var U = root.LOS.U, S = root.LOS.Store, E = root.LOS.E, UI = root.LOS.UI, V = root.LOS.V, D = root.LOS.Demo, esc = U.esc;
  var st = function () { return S.state; }, can = function (p) { return S.can(p); };
  var NAV = [['dashboard', '▦', 'Dashboard'], ['sales', '₱', 'Sales'], ['costing', '☰', 'Products & Costing'], ['materials', '⬡', 'Raw Materials'], ['inventory', '▤', 'Inventory'], ['purchases', '⇩', 'Purchases'], ['expenses', '−', 'Expenses & OPEX'], ['cashflow', '⇄', 'Cash Flow & EOD'], ['budget', '◎', 'Budget'], ['pnl', '≡', 'Profit & Loss'], ['reports', '⎙', 'Reports'], ['alerts', '!', 'Alerts'], ['settings', '⚙', 'Settings']];
  var TABKEY = { sales: 'sales', inventory: 'inv', purchases: 'pur', expenses: 'exp', cashflow: 'cf', reports: 'report', settings: 'set' };
  var A = { mod: 'dashboard' };
  // which shared filters each module shows (date + branch always)
  var FILT = { dashboard: [], sales: ['product', 'category', 'staff', 'payment', 'orderType', 'status', 'search'], costing: ['category', 'search'], materials: ['search'], inventory: ['search'], purchases: ['supplier', 'payStatus', 'search'], expenses: ['expCat', 'supplier', 'status', 'payStatus', 'search'], cashflow: [], budget: [], pnl: [], reports: [], alerts: [], settings: [] };
  var STATUS = { sales: ['completed', 'void', 'refunded'], expenses: ['pending', 'approved', 'rejected'] };

  function filtersHtml() {
    var s = st(), F = UI.F, mod = A.mod, ex = FILT[mod] || [];
    var h = '<div class="filters ' + (A.fcol ? 'collapsed' : '') + '" role="search"><button class="btn sec sm menu-btn" data-act="toggleF">Filters ▾</button><span class="mut menu-btn" style="font-size:12px">' + esc(UI.rangeLabel()) + ' · ' + esc(F.branch === 'all' ? 'All branches' : E.branchName(s, F.branch)) + '</span>';
    h += '<label class="fx">Period<select data-f="preset">' + U.PRESETS.map(function (p) { return '<option value="' + p[0] + '"' + (F.preset === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>';
    h += '<label class="fx">From<input type="date" data-f="from" value="' + (F.from || '') + '"></label><label class="fx">To<input type="date" data-f="to" value="' + (F.to || '') + '"></label>';
    h += '<label class="fx">Branch<select data-f="branch">' + UI.opts(s.branches, F.branch, 'All branches') + '</select></label>';
    var sel = function (k, label, opts) { return '<label class="fx">' + label + '<select data-f="' + k + '">' + opts + '</select></label>'; };
    if (ex.indexOf('product') >= 0) h += sel('product', 'Product', UI.opts(s.products, F.product, 'All products'));
    if (ex.indexOf('category') >= 0) h += sel('category', 'Category', UI.opts(s.categories, F.category, 'All categories'));
    if (ex.indexOf('staff') >= 0) h += sel('staff', 'Staff', UI.opts(s.users, F.staff, 'All staff'));
    if (ex.indexOf('payment') >= 0) h += sel('payment', 'Payment', UI.opts(s.payMethods, F.payment, 'All methods'));
    if (ex.indexOf('orderType') >= 0) h += sel('orderType', 'Order type', '<option value="all">All types</option>' + s.orderTypes.map(function (t) { return '<option' + (F.orderType === t ? ' selected' : '') + '>' + t + '</option>'; }).join(''));
    if (ex.indexOf('expCat') >= 0) h += sel('expCat', 'Expense category', UI.opts(s.expCategories, F.expCat, 'All categories'));
    if (ex.indexOf('supplier') >= 0) h += sel('supplier', 'Supplier', UI.opts(s.suppliers, F.supplier, 'All suppliers'));
    if (ex.indexOf('status') >= 0) h += sel('status', 'Status', '<option value="all">All</option>' + (STATUS[mod] || []).map(function (t) { return '<option value="' + t + '"' + (F.status === t ? ' selected' : '') + '>' + t + '</option>'; }).join(''));
    if (ex.indexOf('payStatus') >= 0) h += sel('payStatus', 'Payment status', '<option value="all">All</option><option value="paid"' + (F.payStatus === 'paid' ? ' selected' : '') + '>paid</option><option value="unpaid"' + (F.payStatus === 'unpaid' ? ' selected' : '') + '>unpaid</option>');
    if (ex.indexOf('search') >= 0) h += '<label class="fx">Search<input type="search" data-f="search" value="' + esc(F.search) + '" placeholder="Search..."></label>';
    h += '<button class="btn sec sm fx" data-act="clearF">Clear filters</button></div>';
    return h;
  }
  function sanitizeFilters() {
    var F = UI.F, s = st(), ex = FILT[A.mod] || [];
    if (F.status !== 'all' && !(STATUS[A.mod] || []).includes(F.status)) F.status = 'all';
    var chk = function (k, list) { if (F[k] !== 'all' && !list.some(function (x) { return x.id === F[k]; })) F[k] = 'all'; };
    chk('branch', s.branches); chk('product', s.products); chk('category', s.categories); chk('staff', s.users); chk('payment', s.payMethods); chk('expCat', s.expCategories); chk('supplier', s.suppliers);
  }
  function navHtml() {
    var n = E.alerts(st(), UI.todayFn()).length;
    return '<h1>LAYOVER<small>Coffee OS &middot; ' + esc(st().settings.business) + '</small></h1><div class="nav">' + NAV.map(function (x) { return '<button class="' + (x[0] === A.mod ? 'on' : '') + '" data-act="goto" data-mod="' + x[0] + '"><span class="ic">' + x[1] + '</span>' + x[2] + (x[0] === 'alerts' && n ? ' <span class="chip bad">' + n + '</span>' : '') + '</button>'; }).join('') + '</div>';
  }
  function topHtml(title) {
    var s = st();
    return '<button class="btn sec sm menu-btn" data-act="menu" aria-label="Menu">☰</button><h2>' + esc(title) + '</h2><span class="sp"></span><span class="mut dt" style="font-size:12px">' + U.niceDate(UI.todayFn()) + ' &middot; ' + U.TZ + '</span>' + (S.remote ? '<span class="mut" id="sync" role="status" style="font-size:12px">' + esc(S.remote.status) + '</span><a class="btn sec sm" href="../">Club</a><button class="btn sec sm" data-act="signOut">Sign out</button>' : '<label class="fld" style="flex-direction:row;align-items:center;gap:6px">Role<select data-act="role" style="min-height:34px">' + s.users.map(function (u) { return '<option value="' + u.id + '"' + (u.id === s.user.id ? ' selected' : '') + '>' + esc(u.name) + ' (' + S.ROLES[u.role] + ')</option>'; }).join('') + '</select></label>');
  }

  function render(keepScroll) {
    var y = window.scrollY, s = st(); sanitizeFilters();
    if (!UI.F.from && UI.F.preset !== 'all') UI.applyPreset(UI.F.preset);
    UI.exp = []; var view; var t0 = performance.now();
    try { view = (V[A.mod] || V.dashboard)(); } catch (e) { console.error(e); view = { html: '<div class="err">Something went wrong showing this page: ' + esc(e.message) + '</div>', title: 'Error' }; }
    if (!view.keepTitle) UI.cur = { title: view.title };
    document.getElementById('side').innerHTML = navHtml();
    document.getElementById('top').innerHTML = topHtml((NAV.find(function (n) { return n[0] === A.mod; }) || [])[2] || '');
    document.getElementById('filters').innerHTML = filtersHtml();
    document.getElementById('content').innerHTML = (s.sampleData ? '' : '') + view.html;
    var ban = document.getElementById('banner'); var msgs = [];
    if (s.sampleData) msgs.push('SAMPLE DATA is loaded - all figures are fictional. <button class="btn sm sec" data-act="clearDemo">Clear sample data</button>');
    if (S.saveError) msgs.push(S.remote ? esc(S.saveError) + (S.remote.blocked ? ' <button class="btn sm" data-act="reload">Reload</button>' : '') : /sandbox|insecure|denied/i.test(S.saveError) ? 'Preview only: anything you enter here will not be saved. Open the file in Chrome or on a computer to keep your entries.' : 'Could not save to this browser (' + esc(S.saveError) + '). Download a backup now.');
    ban.innerHTML = msgs.length ? '<div class="banner">' + msgs.join(' &nbsp; ') + '</div>' : '';
    document.title = (NAV.find(function (n) { return n[0] === A.mod; }) || [])[2] + ' - ' + s.settings.business + ' OS';
    if (keepScroll) window.scrollTo(0, y);
    A.lastMs = performance.now() - t0;
  }
  function go(mod, fl) {
    A.mod = mod; if (location.hash !== '#/' + mod) { history.replaceState(null, '', '#/' + mod); }
    if (fl) Object.keys(fl).forEach(function (k) { if (k === 'tab') UI.tab[TABKEY[mod]] = fl[k]; else if (k === 'dim') UI.tab.dim = fl[k]; else if (k === 'report') UI.tab.report = fl[k]; else if (k in UI.F) UI.F[k] = fl[k]; });
    document.getElementById('side').classList.remove('open'); render(); window.scrollTo(0, 0);
  }
  A.go = go; A.render = render; root.LOS.App = A;

  // ---------- actions
  function byId(list, id) { return list.find(function (x) { return x.id === id; }); }
  var ACT = {
    signOut: function () { S.remote.signOut(); }, reload: function () { location.reload(); },
    goto: function (el) { go(el.dataset.mod); }, menu: function () { document.getElementById('side').classList.toggle('open'); }, toggleF: function () { A.fcol = !A.fcol; render(true); },
    drill: function (el, ev) { ev.preventDefault(); var fl = {}; try { fl = JSON.parse(el.dataset.fl || '{}'); } catch (e) { } go(el.dataset.mod, fl); },
    sort: function (el) { var id = el.dataset.t, k = +el.dataset.k, c = UI.sort[id]; UI.sort[id] = c && c.k === k ? { k: k, dir: c.dir === 'asc' ? 'desc' : 'asc' } : { k: k, dir: 'asc' }; render(true); },
    expand: function (el) { UI.expanded[el.dataset.key] = !UI.expanded[el.dataset.key]; render(true); },
    more: function (el) { UI.limit[el.dataset.t] = (UI.limit[el.dataset.t] || 100) + 200; render(true); },
    tab: function (el) { UI.tab[el.dataset.t] = el.dataset.v; render(); },
    clearF: function () { var keep = { preset: UI.F.preset, from: UI.F.from, to: UI.F.to }; Object.keys(UI.F).forEach(function (k) { UI.F[k] = k === 'search' ? '' : 'all'; }); Object.assign(UI.F, keep); render(true); },
    closeModal: function () { UI.closeModal(); },
    exp: function (el) { if (el.dataset.w === 'csv') UI.exportCSV(); else if (el.dataset.w === 'xlsx') UI.exportXLSX(); else window.print(); },
    quick: function () { V.quickEntry(); }, importPos: function () { root.LOS.Imp.open(); }, impSave: function () { root.LOS.Imp.save(); }, feeRates: function () { UI.openForm('Delivery app fee rates', [{ k: 'grab', label: 'GrabFood fee %', type: 'number' }, { k: 'foodpanda', label: 'Foodpanda fee %', type: 'number' }], { grab: (byId(st().payMethods, 'grab') || {}).feePct || 0, foodpanda: (byId(st().payMethods, 'foodpanda') || {}).feePct || 0 }, function (v) { if ([v.grab, v.foodpanda].some(function (x) { return !(+x >= 0 && +x <= 100); })) return 'Use a number from 0 to 100.'; var r = S.commit({ perm: 'settings.edit', module: 'settings', action: 'fee rates changed', entity: 'delivery apps', neu: v }, function (x) { byId(x.payMethods, 'grab').feePct = +v.grab; byId(x.payMethods, 'foodpanda').feePct = +v.foodpanda; }); return r.ok ? null : r.error; }); },
    newOrder: function () { UI.editOrderId = null; V.orderForm(); }, editOrder: function (el) { UI.editOrderId = el.dataset.id; V.orderForm(el.dataset.id); },
    voidOrder: function (el) { var o = byId(st().orders, el.dataset.id); UI.confirm('Void order ' + o.no + '? It will be removed from sales, cost and stock usage.', function (reason) { var r = S.commit({ perm: 'sales.void', module: 'sales', action: 'voided', entity: 'order ' + o.no, entityId: o.id, branchId: o.branchId, date: o.date, reason: reason, old: o.status, neu: 'void' }, function (x) { byId(x.orders, o.id).status = 'void'; }); UI.toast(r.ok ? 'Order voided' : r.error, !r.ok); }, { reason: true, danger: true, yes: 'Void order', title: 'Void order' }); },
    refundOrder: function (el) { var o = byId(st().orders, el.dataset.id); UI.confirm('Refund order ' + o.no + ' (' + U.money(E.orderNet(o)) + ')? Cash goes out today; the sale is removed from sales totals.', function (reason) { var r = S.commit({ perm: 'sales.void', module: 'sales', action: 'refunded', entity: 'order ' + o.no, entityId: o.id, branchId: o.branchId, date: o.date, reason: reason, old: o.status, neu: 'refunded' }, function (x) { var q = byId(x.orders, o.id); q.status = 'refunded'; q.refundDate = UI.todayFn(); }); UI.toast(r.ok ? 'Order refunded' : r.error, !r.ok); }, { reason: true, danger: true, yes: 'Refund', title: 'Refund order' }); },
    oAddLine: function () { V.orderAddLine(); }, oDelLine: function (el) { var c = document.getElementById('olines'); if (c.children.length > 1) el.closest('.oline').remove(); V.orderRecalc(); },
    oAddPay: function () { document.getElementById('opays').insertAdjacentHTML('beforeend', V.payRowHtml()); V.orderRecalc(); }, oDelPay: function (el) { el.closest('.opay').remove(); V.orderRecalc(); },
    oPayFull: function () { var d = V.orderRead(), net = U.r2(U.sum(d.lines, function (l) { return l.qty * (l.price || 0) - l.disc; })), box = document.getElementById('opays'); if (!box.children.length) box.insertAdjacentHTML('beforeend', V.payRowHtml()); var rows = box.querySelectorAll('.opay'), others = 0; for (var i = 1; i < rows.length; i++) others += parseFloat(rows[i].querySelector('[name=pa]').value) || 0; rows[0].querySelector('[name=pa]').value = U.r2(Math.max(0, net - others)); V.orderRecalc(); },
    newMaterial: function () { V.materialForm(); }, editMaterial: function (el) { V.materialForm(el.dataset.id); }, matCost: function (el) { V.matCostForm(el.dataset.id); }, matHist: function (el) { V.matHist(el.dataset.id); },
    newProduct: function () { V.productForm(); }, editProduct: function (el) { V.productForm(el.dataset.id); }, editCosting: function (el) { V.costingEditor(el.dataset.id); }, costHist: function (el) { V.costHist(el.dataset.id); },
    cAddLine: function () { document.getElementById('clines').insertAdjacentHTML('beforeend', V.costLineHtml()); V.costRecalc(); }, cDelLine: function (el) { el.closest('.cline').remove(); V.costRecalc(); },
    newStockEvt: function (el) { V.stockForm(el.dataset.t); }, newWaste: function () { V.stockForm('waste'); }, newCount: function () { V.stockForm('count'); },
    newSupplier: function () { V.supplierForm(); }, editSupplier: function (el) { V.supplierForm(el.dataset.id); }, newPurchase: function () { V.purchaseForm(); },
    pAddLine: function () { document.getElementById('plines').insertAdjacentHTML('beforeend', V.purRowHtml()); V.purchaseRecalc(); }, pDelLine: function (el) { var b = document.getElementById('plines'); if (b.children.length > 1) el.closest('.pline').remove(); V.purchaseRecalc(); },
    payPurchase: function (el) { var p = byId(st().purchases, el.dataset.id); UI.openForm('Mark purchase paid', [{ k: 'date', label: 'Paid on', type: 'date', req: true, def: UI.todayFn(), max: UI.todayFn() }, { k: 'acct', label: 'Paid from', type: 'select', opts: st().accounts.map(function (a) { return { v: a.id, l: a.name }; }) }], {}, function (v) { var r = S.commit({ perm: 'expense.pay', module: 'purchases', action: 'paid', entity: 'purchase ' + (p.ref || p.id), entityId: p.id, branchId: p.branchId }, function (x) { var q = byId(x.purchases, p.id); q.payStatus = 'paid'; q.paidDate = v.date; q.account = v.acct; }); return r.ok ? null : r.error; }); },
    newExpense: function () { V.expenseForm(); }, editExpense: function (el) { V.expenseForm(el.dataset.id); },
    approveExp: function (el) { var e = byId(st().expenses, el.dataset.id); var r = S.commit({ perm: 'expense.approve', module: 'expenses', action: 'approved', entity: 'expense ' + U.money(e.amount), entityId: e.id, old: e.approval, neu: 'approved' }, function (x) { var q = byId(x.expenses, e.id); q.approval = 'approved'; q.approvedBy = x.user.name; }); UI.toast(r.ok ? 'Approved' : r.error, !r.ok); },
    rejectExp: function (el) { var e = byId(st().expenses, el.dataset.id); UI.confirm('Reject this expense (' + U.money(e.amount) + ')?', function (reason) { var r = S.commit({ perm: 'expense.approve', module: 'expenses', action: 'rejected', entity: 'expense ' + U.money(e.amount), entityId: e.id, reason: reason }, function (x) { var q = byId(x.expenses, e.id); q.approval = 'rejected'; q.rejectReason = reason; }); UI.toast(r.ok ? 'Rejected' : r.error, !r.ok); }, { reason: true, yes: 'Reject', danger: true }); },
    payExp: function (el) { var e = byId(st().expenses, el.dataset.id); UI.openForm('Mark expense paid', [{ k: 'date', label: 'Paid on', type: 'date', req: true, def: UI.todayFn(), max: UI.todayFn() }, { k: 'acct', label: 'Paid from', type: 'select', opts: st().accounts.map(function (a) { return { v: a.id, l: a.name }; }), def: 'cash' }], {}, function (v) { var r = S.commit({ perm: 'expense.pay', module: 'expenses', action: 'paid', entity: 'expense ' + U.money(e.amount), entityId: e.id }, function (x) { var q = byId(x.expenses, e.id); q.payStatus = 'paid'; q.paidDate = v.date; q.account = v.acct; }); return r.ok ? null : r.error; }); },
    newRecurring: function () { V.recurringForm(); },
    genRecurring: function () { var due = E.dueRecurring(st(), UI.todayFn()); var r = S.commit({ perm: 'expense.create', module: 'recurring', action: 'generated', entity: due.length + ' expenses' }, function (x) { due.forEach(function (d) { var t = d.rec; x.expenses.push({ id: U.uid('e'), date: d.date, branchId: t.branchId, categoryId: t.categoryId, amount: t.amount, desc: t.desc, costType: t.costType, nature: 'opex', approval: 'pending', payStatus: 'unpaid', recurringId: t.id, occurrence: d.date }); }); }); UI.toast(r.ok ? due.length + ' expense(s) created for approval' : r.error, !r.ok); },
    toggleRec: function (el) { S.commit({ perm: 'expense.edit', module: 'recurring', action: 'toggled', entity: 'recurring', entityId: el.dataset.id }, function (x) { var q = byId(x.recurring, el.dataset.id); q.active = !q.active; }); },
    delRec: function (el) { UI.confirm('Delete this recurring template? Expenses already generated stay.', function () { S.commit({ perm: 'expense.edit', module: 'recurring', action: 'deleted', entity: 'recurring', entityId: el.dataset.id }, function (x) { x.recurring = x.recurring.filter(function (q) { return q.id !== el.dataset.id; }); }); }, { danger: true, yes: 'Delete' }); },
    newCash: function () { V.cashForm(); }, setOpening: function () { V.openingForm(); }, newBudget: function () { V.budgetForm(); },
    closeEod: function (el) { V.eodForm(el.dataset.b, el.dataset.d); },
    reopenEod: function (el) { UI.confirm('Reopen this day for edits?', function (reason) { var r = S.commit({ perm: 'eod.reopen', module: 'eod', action: 'reopened', entity: 'EOD', entityId: el.dataset.id, reason: reason, reopen: true }, function (x) { byId(x.eod, el.dataset.id).status = 'reopened'; }); UI.toast(r.ok ? 'Day reopened' : r.error, !r.ok); }, { reason: true, yes: 'Reopen' }); },
    dismissAlert: function (el) { S.commit({ module: 'alerts', action: 'dismissed', entity: 'alert' }, function (x) { var a = byId(x.priceAlerts, el.dataset.id); if (a) a.dismissed = true; }); },
    newBranch: function () { UI.openForm('Add branch', [{ k: 'name', label: 'Branch name', req: true }], {}, function (v) { if (st().branches.some(function (b) { return b.name.toLowerCase() === v.name.toLowerCase(); })) return 'Branch exists.'; var r = S.commit({ perm: 'settings.edit', module: 'settings', action: 'branch added', entity: v.name }, function (x) { x.branches.push({ id: U.uid('br'), name: v.name, active: true }); }); return r.ok ? null : r.error; }); },
    editBranch: function (el) { var b = byId(st().branches, el.dataset.id); UI.openForm('Edit branch', [{ k: 'name', label: 'Name', req: true }, { k: 'active', label: 'Active', type: 'checkbox' }], b, function (v) { var r = S.commit({ perm: 'settings.edit', module: 'settings', action: 'branch edited', entity: v.name }, function (x) { Object.assign(byId(x.branches, b.id), v); }); return r.ok ? null : r.error; }); },
    addList: function (el) { var l = el.dataset.l; var f = [{ k: 'name', label: 'Name', req: true }]; if (l === 'expCategories') f.push({ k: 'type', label: 'Behavior', type: 'select', opts: [{ v: 'variable', l: 'Variable' }, { v: 'fixed', l: 'Fixed' }] }); UI.openForm('Add', f, {}, function (v) { var r = S.commit({ perm: 'settings.edit', module: 'settings', action: 'list item added', entity: v.name }, function (x) { x[l].push({ id: U.uid('c'), name: v.name, type: v.type }); }); return r.ok ? null : r.error; }); },
    newUser: function () { UI.openForm('Add user', [{ k: 'name', label: 'Name', req: true }, { k: 'role', label: 'Role', type: 'select', opts: Object.keys(S.ROLES).map(function (r) { return { v: r, l: S.ROLES[r] }; }) }], {}, function (v) { var r = S.commit({ perm: 'users.edit', module: 'settings', action: 'user added', entity: v.name }, function (x) { x.users.push({ id: U.uid('u'), name: v.name, role: v.role }); }); return r.ok ? null : r.error; }); },
    editUser: function (el) { var u = byId(st().users, el.dataset.id); UI.openForm('Edit user', [{ k: 'name', label: 'Name', req: true }, { k: 'role', label: 'Role', type: 'select', opts: Object.keys(S.ROLES).map(function (r) { return { v: r, l: S.ROLES[r] }; }) }], u, function (v) { var r = S.commit({ perm: 'users.edit', module: 'settings', action: 'user edited', entity: v.name }, function (x) { Object.assign(byId(x.users, u.id), v); }); return r.ok ? null : r.error; }); },
    backup: function () { U.download('layover-os-backup-' + UI.todayFn() + '.json', JSON.stringify(st()), 'application/json'); },
    loadDemo: function () { UI.confirm('Load fictional sample data? This REPLACES everything currently stored in this browser. Download a backup first if you have real records.', function () { var n = S.defaults(); D.load(n, UI.todayFn(), 45); S.replace(n); UI.applyPreset('this_month'); render(); }, { yes: 'Load sample data', title: 'Load sample data' }); },
    clearDemo: function () { UI.confirm('Remove the sample data and start fresh with an empty system?', function () { S.reset(); render(); }, { yes: 'Clear', danger: true }); },
    resetAll: function () { UI.confirm('Erase ALL data in this browser? This cannot be undone.', function () { S.reset(); render(); }, { danger: true, yes: 'Erase everything', title: 'Erase everything' }); },
    dim: function (el) { UI.tab.dim = el.value; render(true); }, report: function (el) { UI.tab.report = el.value; render(); },
    role: function (el) { var u = byId(st().users, el.value); if (u) { st().user = { id: u.id, name: u.name, role: u.role }; S.save(); render(true); } }
  };

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]'); if (!el) return; var a = el.dataset.act; if (el.tagName === 'SELECT' || el.tagName === 'OPTION') return;
    if (S.remote && ['loadDemo', 'clearDemo', 'resetAll'].indexOf(a) >= 0) return; // never replace the live records with samples
    if (a === 'drill' || el.tagName === 'A') ev.preventDefault(); if (ACT[a]) ACT[a](el, ev);
  });
  ['pointerover', 'pointerdown'].forEach(function (n) { document.addEventListener(n, function (ev) { var b = ev.target.closest && ev.target.closest('.bars .b'); if (b) b.closest('.bars').nextElementSibling.textContent = b.dataset.tip; }); });
  var searchT;
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.dataset.act === 'dim' || el.dataset.act === 'report' || el.dataset.act === 'role') { ACT[el.dataset.act](el); return; }
    if (el.id === 'restoreFile') { var r = new FileReader(); r.onload = function () { try { var o = JSON.parse(r.result); if (!o.orders || !o.settings) throw new Error('Not a LAYOVER OS backup'); if (S.remote && o.sampleData) throw new Error('This backup holds sample data.'); if (S.remote) o.user = st().user; UI.confirm('Restore this backup? It REPLACES current data.', function () { S.replace(o); render(); }, { yes: 'Restore', danger: true }); } catch (e) { UI.toast('Invalid backup: ' + e.message, true); } }; r.readAsText(el.files[0]); return; }
    var k = el.dataset.f; if (k) {
      if (k === 'search') return; UI.F[k] = el.value || (k === 'from' || k === 'to' ? null : 'all');
      if (k === 'preset') UI.applyPreset(el.value); if (k === 'from' || k === 'to') { UI.F.preset = 'custom'; if (UI.F.from && UI.F.to && UI.F.from > UI.F.to) { UI.F.to = UI.F.from; } }
      render(true); return;
    }
    if (el.closest('#oform') && el.name === 'prod') { var opt = el.selectedOptions[0], row = el.closest('.oline'); if (opt && opt.dataset.price) row.querySelector('[name=price]').value = opt.dataset.price; V.orderRecalc(); }
    if (el.closest('#oform') && el.name === 'branch') { var f = document.getElementById('oform'); if (!UI.editOrderId) f.no.value = E.nextOrderNo(st(), f.branch.value, f.date.value); }
    if (el.closest('#oform') && el.name === 'date' && !UI.editOrderId) { var f2 = document.getElementById('oform'); f2.no.value = E.nextOrderNo(st(), f2.branch.value, f2.date.value); }
    if (el.closest('#pform') && el.name === 'mat') { var m = st().materials.find(function (q) { return q.name.toLowerCase() === el.value.trim().toLowerCase(); }); if (m) { var pc = el.closest('.pline').querySelector('[name=pc]'); if (pc.value === '') pc.value = m.packCost; } V.purchaseRecalc(); }
  });
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.dataset.f === 'search') { clearTimeout(searchT); searchT = setTimeout(function () { UI.F.search = el.value; var pos = el.selectionStart; render(true); var n = document.querySelector('[data-f=search]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 250); return; }
    if (el.closest('#oform')) V.orderRecalc(); if (el.closest('#cform')) V.costRecalc(); if (el.closest('#pform')) V.purchaseRecalc();
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target; ev.preventDefault();
    if (f.id === 'oform') V.orderSave(UI.editOrderId); else if (f.id === 'cform') V.costSave(); else if (f.id === 'pform') V.purchaseSave(); else if (f.id === 'mform') UI.formHandler && UI.formHandler();
    else if (f.id === 'setform') {
      var fd = f.elements, nv = { business: fd.business.value.trim() || 'Layover Coffee' };
      var r = S.commit({ perm: 'settings.edit', module: 'settings', action: 'updated', entity: 'settings' }, function (x) { var q = x.settings; q.business = nv.business; q.sharedRule = fd.sharedRule.value; q.defaultWaste = +fd.defaultWaste.value || 0; q.targets.foodCostMax = +fd.foodCostMax.value || 35; q.autoApproveBelow = +fd.autoApprove.value || 0; ['wasteMaxPct', 'costRisePct', 'budgetWarnPct', 'cashVar', 'expenseMult'].forEach(function (k) { q.thresholds[k] = +fd[k].value || 0; }); q.eodRequired = fd.eodRequired.checked; });
      UI.toast(r.ok ? 'Settings saved' : r.error, !r.ok);
    }
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && document.getElementById('modalBg')) UI.closeModal(); });
  window.addEventListener('hashchange', function () { var m = location.hash.replace('#/', ''); if (NAV.some(function (n) { return n[0] === m; }) && m !== A.mod) go(m); });
  S.on(function () { render(true); });

  A.boot = function () {
    var q = new URLSearchParams(location.search); if (q.get('today')) UI.today = q.get('today');
    A.fcol = window.innerWidth <= 820; S.onSaveState = function () { render(true); };
    if (S.remote) { A.start(); return Promise.resolve(); }
    return S.boot().then(function () { A.start(); });
  };
  // Open on this month, or on the last month that has sales when this month has none yet.
  A.openPeriod = function () {
    UI.applyPreset('this_month'); var last = E.lastSale(st());
    if (last && last < UI.F.from) { UI.F.preset = 'custom'; UI.F.from = U.monthStart(last); UI.F.to = U.monthEnd(last); }
  };
  A.start = function () {
    A.openPeriod();
    var m = location.hash.replace('#/', ''); if (NAV.some(function (n) { return n[0] === m; })) A.mod = m;
    document.body.insertAdjacentHTML('beforeend', '<button class="btn fab no-print" data-act="quick" aria-label="Quick entry">+ Quick entry</button>');
    render();
  };
})(typeof window !== 'undefined' ? window : globalThis);
