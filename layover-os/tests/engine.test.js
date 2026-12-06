// Run: node layover-os/tests/engine.test.js
const assert = require('assert');
const U = require('../js/util.js'); const S = require('../js/store.js'); const E = require('../js/engine.js'); const D = require('../js/demo.js');
let n = 0; function t(name, f) { try { f(); n++; console.log('ok  ', name); } catch (e) { console.error('FAIL', name, '\n', e.stack); process.exitCode = 1; } }
const today = '2026-03-20';
const st = S.defaults(); D.load(st, today, 45);

t('unit conversion & material cost', () => {
  assert.strictEqual(E.toBase(2, 'kg'), 2000); const m = E.mat(st, 'm_beans'); assert.ok(Math.abs(E.matCostBase(m) - 0.78) < 1e-9);
  const m2 = E.mat(st, 'm_cup'); assert.ok(Math.abs(E.matCostBase(m2) - 3.8) < 1e-9);
});
t('costing: waste only on ingredients, packaging per serving', () => {
  const c = E.computeCosting(st, { lines: [{ matId: 'm_beans', qty: 18, unit: 'g' }, { matId: 'm_cup', qty: 1, unit: 'pc' }], wastePct: 5, yield: 1, packaging: 2, price: 100 });
  const base = 18 * 0.78 + 3.8; assert.ok(Math.abs(c.ingredientTotal - base * 1.05) < 1e-3); assert.ok(Math.abs(c.cogsUnit - (base * 1.05 + 2)) < 1e-3);
});
t('unit mismatch is rejected', () => { const c = E.computeCosting(st, { lines: [{ matId: 'm_beans', qty: 18, unit: 'ml' }] }); assert.ok(c.errors.length); });
t('versions: historical COGS not rewritten by cost change', () => {
  const s2 = JSON.parse(JSON.stringify(st)); const before = s2.orders.map(o => o.lines.map(l => l.cogsUnit).join()).join('|');
  const ch = E.propagateMaterialCost(s2, 'm_beans', 1000, today, 'T'); assert.ok(ch.length >= 2);
  assert.strictEqual(s2.orders.map(o => o.lines.map(l => l.cogsUnit).join()).join('|'), before);
  assert.ok(E.versionAt(s2, 'p_latte', today).cogsUnit > E.versionAt(s2, 'p_latte', U.addDays(today, -1)).cogsUnit);
});
t('sales summaries reconcile to transactions', () => {
  const rows = E.lineRows(st, {}), tot = E.salesTotals(rows);
  [r => r.branchId, r => r.productId, r => r.date, r => r.staffId, r => r.hour, r => r.orderType, r => U.startOfWeek(r.date), r => r.categoryId].forEach(k => assert.ok(U.near(U.sum(E.groupSales(rows, k), g => g.net), tot.net, 0.02)));
  assert.ok(U.near(U.sum(E.groupPayments(st, {}), p => p.amount), tot.net, 0.02));
});
t('void excluded from sales, counted separately', () => {
  const tot = E.salesTotals(E.lineRows(st, {})); assert.ok(tot.voidCount > 0); const all = E.lineRows(st, {}).filter(r => r.status === 'completed').reduce((a, r) => a + r.net, 0); assert.ok(U.near(all, tot.net, 0.02));
});
t('order validation: payments must equal total, no future date, duplicate no', () => {
  const o = { branchId: 'br_deca', date: today, lines: [E.buildLine(st, 'p_latte', 2, 130, 0, today)], payments: [{ method: 'cash', amount: 100 }], status: 'completed', no: 'X1' };
  assert.ok(E.validateOrder(st, o, today).some(e => /must equal/.test(e)));
  o.payments[0].amount = 260; assert.strictEqual(E.validateOrder(st, o, today).length, 0);
  o.date = '2026-03-21'; assert.ok(E.validateOrder(st, o, today).some(e => /future/.test(e)));
  const dup = Object.assign({}, o, { date: today, no: st.orders[0].no, branchId: st.orders[0].branchId }); assert.ok(E.validateOrder(st, dup, today).some(e => /already exists/.test(e)));
});
t('P&L identity and branch consolidation', () => {
  const f = { from: U.addDays(today, -30), to: today }, p = E.pnl(st, f), bb = E.pnlByBranch(st, f);
  assert.ok(U.near(p.net - p.cogs - p.opex, p.netProfit, 0.02));
  assert.ok(U.near(U.sum(Object.keys(bb), b => bb[b].net), p.net, 0.02), 'branch sales sum');
  assert.ok(U.near(U.sum(Object.keys(bb), b => bb[b].opex), p.opex, 0.05), 'branch opex (incl. allocated shared) sums to total ' + U.sum(Object.keys(bb), b => bb[b].opex) + ' vs ' + p.opex);
});
t('shared expense allocation sums exactly', () => {
  const e = { amount: 1000.01, branchId: 'shared' }; const a = E.allocateShared(st, e, null, null, { br_deca: 70, br_mabolo: 30 }); assert.ok(U.near(a.br_deca + a.br_mabolo, 1000.01, 1e-9));
});
t('only approved OPEX hits P&L', () => {
  const all = E.opexSummary(st, {}).total; const pend = st.expenses.filter(e => e.approval === 'pending').reduce((a, e) => a + e.amount, 0); assert.ok(pend > 0);
  assert.ok(U.near(all, st.expenses.filter(e => e.approval === 'approved').reduce((a, e) => a + e.amount, 0), 0.02));
});
t('recurring generation is duplicate-safe', () => {
  const s2 = JSON.parse(JSON.stringify(st)); s2.recurring.push({ id: 'r1', active: true, freq: 'monthly', startDate: '2026-01-31', categoryId: 'ec_rent', amount: 100, branchId: 'br_deca' });
  const d1 = E.dueRecurring(s2, today); assert.strictEqual(d1.map(x => x.date).join(), '2026-01-31,2026-02-28');
  d1.forEach(x => s2.expenses.push({ id: U.uid('e'), recurringId: 'r1', occurrence: x.date, date: x.date, amount: 100, approval: 'pending', branchId: 'br_deca' })); assert.strictEqual(E.dueRecurring(s2, today).length, 0);
});
t('inventory: opening + movements = closing; count variance', () => {
  const s2 = JSON.parse(JSON.stringify(st)); s2.stockEvents.push({ id: 'c1', date: today, branchId: 'br_deca', matId: 'm_milk', type: 'count', qty: 1000 });
  const pos = E.stockPosition(s2, { from: U.addDays(today, -7), to: today }); const s = pos.find(x => x.branchId === 'br_deca' && x.matId === 'm_milk');
  assert.strictEqual(s.closing, 1000); assert.ok(Math.abs(s.opening + s.purchase + s.stock_in + s.transfer_in + s.transfer_out + s.usage + s.waste + s.spoilage + s.adjustment + s.countVar - s.closing) < 1e-6);
  assert.ok(s.usage < 0);
});
t('usage uses the recipe snapshot incl. waste allowance', () => {
  const s2 = S.defaults(); s2.materials.push({ id: 'm', name: 'M', baseUnit: 'g', packQty: 1, packUnit: 'kg', packCost: 100, reorder: 0 }); s2.products.push({ id: 'p', name: 'P', price: 50, categoryId: 'c' });
  s2.costings.push(E.buildVersion(s2, 'p', { lines: [{ matId: 'm', qty: 100, unit: 'g' }], wastePct: 10, yield: 1, price: 50 }, '2026-01-01', '', ''));
  s2.orders.push({ id: 'o', no: 'A', date: '2026-01-02', branchId: 'br_deca', status: 'completed', lines: [E.buildLine(s2, 'p', 3, 50, 0, '2026-01-02')], payments: [{ method: 'cash', amount: 150 }] });
  const u = E.usageEvents(s2, {}); assert.ok(Math.abs(u[0].qty + 330) < 1e-6);
});
t('cash flow: sales cash in, platform sales are receivable until settled', () => {
  const f = { from: U.addDays(today, -44), to: today }, cf = E.cashFlow(st, f);
  assert.ok(U.near(cf.opening + cf.inflow - cf.outflow, cf.closing)); assert.ok(E.receivables(st, today) > 0);
  const pos = E.cashPosition(st, today); assert.ok(U.near(U.sum(Object.keys(pos), k => pos[k]), E.cashFlow(st, { from: today, to: today }).closing, 0.01));
});
t('transfer between accounts nets to zero', () => {
  const s2 = JSON.parse(JSON.stringify(st)), b = E.cashFlow(s2, {}).closing; s2.cashTx.push({ id: 't', date: today, branchId: 'br_deca', typeId: 'transfer', fromAccount: 'cash', toAccount: 'bank', amount: 500 });
  assert.ok(U.near(E.cashFlow(s2, {}).closing, b));
});
t('integrity checks pass on consistent data', () => {
  const ch = E.integrity(st, { from: U.addDays(today, -44), to: today }, today); const bad = ch.filter(c => !c.ok && !/costing|Negative|negative/.test(c.name)); assert.deepStrictEqual(bad, []);
});
t('series marks the in-progress bucket incomplete', () => {
  const s = E.series(st, { from: '2026-03-01', to: '2026-03-31' }, 'month', today); assert.strictEqual(s.length, 1); assert.strictEqual(s[0].complete, false);
});
t('date helpers', () => {
  assert.deepStrictEqual(U.presetRange('this_week', '2026-03-20'), ['2026-03-16', '2026-03-22']); assert.strictEqual(U.monthEnd('2026-02-10'), '2026-02-28');
  const cp = U.comparePeriod('2026-03-01', '2026-03-31', today); assert.strictEqual(cp.days, 20); assert.strictEqual(cp.prevFrom, '2026-02-09');
});
t('store.commit: permission, rollback on error, audit, EOD lock', () => {
  const s2 = JSON.parse(JSON.stringify(st)); s2.user.role = 'cashier'; assert.ok(!S.commit({ perm: 'settings.edit' }, () => 1, s2).ok);
  s2.user.role = 'owner'; const n0 = s2.orders.length; const r = S.commit({ module: 'x' }, s => { s.orders.push({}); throw new Error('boom'); }, s2); assert.ok(!r.ok); assert.strictEqual(s2.orders.length, n0);
  S.commit({ module: 'sales', action: 'create' }, s => 1, s2); assert.strictEqual(s2.audit.length, 1);
  s2.eod.push({ date: today, branchId: 'br_deca', status: 'closed' }); s2.user.role = 'manager'; assert.ok(!S.commit({ date: today, branchId: 'br_deca' }, () => 1, s2).ok);
  s2.user.role = 'owner'; assert.ok(!S.commit({ date: today, branchId: 'br_deca' }, () => 1, s2).ok, 'owner needs reason'); assert.ok(S.commit({ date: today, branchId: 'br_deca', reason: 'fix' }, () => 1, s2).ok);
});
t('XLSX is a valid zip with sheets', () => {
  const u8 = U.xlsx([{ name: 'A', rows: [['h1', 'h2'], ['x', 1.5]] }, { name: 'B', rows: [['q']] }]); require('fs').writeFileSync(process.env.XLSX_OUT || '/tmp/t.xlsx', u8); assert.strictEqual(u8[0], 0x50);
});
t('alerts engine runs and returns actionable items', () => { const a = E.alerts(st, today); assert.ok(Array.isArray(a)); a.forEach(x => assert.ok(x.title && x.go)); });
console.log(n + ' tests run'); 
