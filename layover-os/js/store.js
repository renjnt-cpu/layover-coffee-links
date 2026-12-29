/* LAYOVER OS - store: state, persistence, permissions, day locks, audit trail.
   NOTE: everything here runs in the browser. Permissions are a UI guard, not backend authorization. */
(function (root) {
  'use strict';
  var U = root.LOS.U || require('./util.js');
  var S = {};
  var KEY = 'layoverOS_v1';

  S.ROLES = {
    owner: 'Owner', manager: 'Manager', accountant: 'Accountant', cashier: 'Cashier / Staff', viewer: 'Viewer'
  };
  // permission -> roles allowed
  S.PERMS = {
    'sales.create': ['owner', 'manager', 'cashier'], 'sales.edit': ['owner', 'manager'], 'sales.void': ['owner', 'manager'],
    'expense.create': ['owner', 'manager', 'accountant', 'cashier'], 'expense.edit': ['owner', 'manager', 'accountant'],
    'expense.approve': ['owner', 'manager'], 'expense.pay': ['owner', 'accountant'],
    'purchase.create': ['owner', 'manager', 'accountant'], 'inventory.write': ['owner', 'manager', 'cashier'],
    'costing.edit': ['owner', 'manager'], 'material.edit': ['owner', 'manager'], 'product.edit': ['owner', 'manager'],
    'budget.edit': ['owner', 'manager'], 'cash.write': ['owner', 'accountant', 'manager'], 'eod.close': ['owner', 'manager', 'cashier'],
    'eod.reopen': ['owner'], 'settings.edit': ['owner'], 'users.edit': ['owner'], 'reports.view': ['owner', 'manager', 'accountant', 'viewer'],
    'finance.view': ['owner', 'manager', 'accountant', 'viewer'], 'costs.view': ['owner', 'manager', 'accountant', 'viewer'],
    'audit.view': ['owner', 'accountant'], 'data.reset': ['owner']
  };

  S.defaults = function () {
    var br = [{ id: 'br_deca', name: 'Layover Hernan Cortes', active: true }, { id: 'br_pelaez', name: 'Layover Pelaez', active: true }];
    return {
      v: 1, rev: 0,
      settings: {
        business: 'Layover Coffee', currency: 'PHP', tz: U.TZ,
        sharedRule: 'sales', // how shared expenses are split across branches: sales | equal
        openingDate: null, opening: {}, // opening[branchId][account] = amount
        defaultWaste: 5, targets: { foodCostMax: 35, marginMin: 55 },
        thresholds: { wasteMaxPct: 5, costRisePct: 5, budgetWarnPct: 90, cashVar: 50, expenseMult: 3, refundRatePct: 5, voidRatePct: 5 },
        autoApproveBelow: 0, requireApprovalAbove: 0, eodRequired: true, openHour: 8, closeHour: 22
      },
      user: { id: 'u_owner', name: 'Owner', role: 'owner' },
      users: [{ id: 'u_owner', name: 'Owner', role: 'owner' }, { id: 'u_mgr', name: 'Manager', role: 'manager' }, { id: 'u_cash', name: 'Cashier', role: 'cashier' }, { id: 'u_acct', name: 'Accountant', role: 'accountant' }],
      branches: br,
      categories: [{ id: 'cat_coffee', name: 'Coffee' }, { id: 'cat_noncoffee', name: 'Non-Coffee' }, { id: 'cat_refresher', name: 'Refreshers' }, { id: 'cat_dessert', name: 'Desserts' }, { id: 'cat_food', name: 'Food' }],
      matCategories: ['Coffee & Tea', 'Dairy', 'Syrups & Sauces', 'Powders', 'Produce', 'Bakery & Dry', 'Meat & Protein', 'Packaging', 'Other'],
      payMethods: [
        { id: 'cash', name: 'Cash', account: 'cash', delayed: false }, { id: 'gcash', name: 'GCash', account: 'gcash', delayed: false },
        { id: 'card', name: 'Card', account: 'bank', delayed: false }, { id: 'bank', name: 'Bank Transfer', account: 'bank', delayed: false },
        { id: 'grab', name: 'GrabFood', account: 'bank', delayed: true, feePct: 0 }, { id: 'foodpanda', name: 'Foodpanda', account: 'bank', delayed: true, feePct: 0 },
        { id: 'unrec', name: 'Not recorded', account: null, delayed: false }
      ],
      accounts: [{ id: 'cash', name: 'Cash on hand' }, { id: 'gcash', name: 'GCash' }, { id: 'bank', name: 'Bank' }],
      orderTypes: ['Dine-in', 'Takeout', 'Delivery', 'Walk-in', 'Room delivery', 'GrabFood', 'Foodpanda', 'Not specified'],
      expCategories: [
        { id: 'ec_rent', name: 'Rent', type: 'fixed' }, { id: 'ec_util', name: 'Utilities', type: 'variable' },
        { id: 'ec_salary', name: 'Salaries & Wages', type: 'fixed' }, { id: 'ec_supplies', name: 'Store Supplies', type: 'variable' },
        { id: 'ec_mkt', name: 'Marketing', type: 'variable' }, { id: 'ec_maint', name: 'Repairs & Maintenance', type: 'variable' },
        { id: 'ec_delivery', name: 'Delivery Platform Fees', type: 'variable' }, { id: 'ec_fees', name: 'Bank / Payment Fees', type: 'variable' },
        { id: 'ec_perm', name: 'Permits & Licences', type: 'fixed' }, { id: 'ec_other', name: 'Other', type: 'variable' }
      ],
      cashTypes: [
        { id: 'owner_in', name: 'Owner contribution', dir: 'in', activity: 'financing' }, { id: 'loan_in', name: 'Loan proceeds', dir: 'in', activity: 'financing' },
        { id: 'settlement', name: 'Delivery platform settlement', dir: 'in', activity: 'operating' }, { id: 'other_in', name: 'Other cash in', dir: 'in', activity: 'operating' },
        { id: 'owner_out', name: 'Owner withdrawal', dir: 'out', activity: 'financing' }, { id: 'loan_out', name: 'Loan repayment', dir: 'out', activity: 'financing' },
        { id: 'equipment', name: 'Equipment purchase', dir: 'out', activity: 'investing' }, { id: 'other_out', name: 'Other cash out', dir: 'out', activity: 'operating' },
        { id: 'transfer', name: 'Transfer between accounts', dir: 'transfer', activity: 'transfer' }
      ],
      suppliers: [], materials: [], products: [], costings: [], orders: [], expenses: [], recurring: [], purchases: [],
      stockEvents: [], budgets: [], cashTx: [], eod: [], priceAlerts: [], audit: [], seq: {}
    };
  };

  S.state = S.defaults();
  S.listeners = [];

  // Months of real orders do not fit in localStorage (about 5 MB), so IndexedDB is used first and localStorage is the fallback.
  function idb(mode, fn) {
    return new Promise(function (res, rej) {
      var q = root.indexedDB.open('layoverOS', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('kv'); }; q.onerror = function () { rej(q.error); };
      q.onsuccess = function () { var db = q.result, tx = db.transaction('kv', mode), r = fn(tx.objectStore('kv')); tx.oncomplete = function () { db.close(); res(r.result); }; tx.onerror = tx.onabort = function () { db.close(); rej(tx.error); }; };
    });
  }
  // Reads saved data. With nothing saved, starts from the data embedded in the file (LOS_SEED), if there is any.
  S.boot = function () {
    var viaIdb = root.indexedDB ? idb('readonly', function (s) { return s.get(KEY); }).catch(function () { return null; }) : Promise.resolve(null);
    return viaIdb.then(function (raw) {
      if (!raw) try { raw = root.localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
      S.load(raw);
      if (!raw && root.LOS_SEED && root.LOS.Imp) { S.state = root.LOS.Imp.fromSeed(root.LOS_SEED); S.save(); }
    });
  };
  S.load = function (raw) {
    try {
      if (raw) { var o = typeof raw === 'string' ? JSON.parse(raw) : raw; var d = S.defaults(); S.state = Object.assign(d, o); S.state.settings = Object.assign(d.settings, o.settings || {}); S.state.settings.thresholds = Object.assign(d.settings.thresholds, (o.settings || {}).thresholds || {}); }
    } catch (e) { S.loadError = String(e); }
    return S.state;
  };
  S.save = function () {
    if (S.remote) { S.remote.save(); return; } // online version: the database is the only copy
    var raw = JSON.stringify(S.state), was = S.saveError;
    var done = function (err) { S.saveError = err ? String(err.message || err) : null; if (S.saveError !== was && S.onSaveState) S.onSaveState(); };
    var local = function () { try { root.localStorage.setItem(KEY, raw); done(null); } catch (e) { done(e); } };
    // writes are queued so an older save can never land after a newer one
    if (root.indexedDB) S.saving = (S.saving || Promise.resolve()).then(function () { return idb('readwrite', function (s) { return s.put(raw, KEY); }); }).then(function () { done(null); }, local); else local();
  };
  S.reset = function () { S.state = S.defaults(); S.save(); S.emit(); };
  S.replace = function (st) { S.state = Object.assign(S.defaults(), st); S.save(); S.emit(); };
  S.on = function (f) { S.listeners.push(f); };
  S.emit = function () { S.listeners.forEach(function (f) { try { f(); } catch (e) { console.error(e); } }); };

  S.can = function (perm, st) {
    st = st || S.state; var r = (S.PERMS[perm] || []);
    return r.indexOf(st.user.role) >= 0;
  };
  S.nextSeq = function (key, st) { st = st || S.state; st.seq[key] = (st.seq[key] || 0) + 1; return st.seq[key]; };

  // A date+branch is locked once its end-of-day close exists (and has not been reopened).
  S.isLocked = function (date, branchId, st) {
    st = st || S.state;
    return st.eod.some(function (e) { return e.date === date && e.branchId === branchId && e.status === 'closed'; });
  };

  /* commit(meta, mutator): the single write path. meta = {perm, module, action, entity, entityId, branchId, date, reason, old, neu}
     Returns {ok, error}. Mutator receives the live state and may throw an Error to abort (state is restored). */
  S.commit = function (meta, mutator, st) {
    st = st || S.state;
    if (meta.perm && !S.can(meta.perm, st)) return { ok: false, error: 'Your role (' + S.ROLES[st.user.role] + ') cannot do this.' };
    if (meta.date && meta.branchId && meta.branchId !== 'shared' && S.isLocked(meta.date, meta.branchId, st) && !(meta.reopen && S.can('eod.reopen', st))) {
      if (!(st.user.role === 'owner' && meta.reason)) return { ok: false, error: 'This branch/day is closed (EOD). Only the Owner can edit it, and a reason is required.' };
    }
    if (S.remote && S.remote.blocked) return { ok: false, error: S.remote.blocked };
    var snap = JSON.stringify(st);
    try { var out = mutator(st); }
    catch (e) { var restored = JSON.parse(snap); Object.keys(st).forEach(function (k) { delete st[k]; }); Object.assign(st, restored); return { ok: false, error: e.message || String(e) }; }
    st.rev++;
    st.audit.push({
      id: 'a' + st.rev, ts: new Date().toISOString(), user: st.user.name, role: st.user.role, module: meta.module || '', action: meta.action || '',
      entity: meta.entity || '', entityId: meta.entityId || '', branchId: meta.branchId || '', reason: meta.reason || '',
      old: meta.old == null ? null : meta.old, neu: meta.neu == null ? null : meta.neu
    });
    if (st.audit.length > 5000) st.audit.splice(0, st.audit.length - 5000);
    if (st === S.state) { S.save(); S.emit(); }
    return { ok: true, out: out };
  };

  root.LOS.Store = S;
  if (typeof module !== 'undefined') module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
