/* LAYOVER OS - SAMPLE DATA generator. Clearly fictional, for trying the system out only.
   The app shows a banner while sample data is loaded, and "Clear sample data" resets everything. */
(function (root) {
  'use strict';
  var U = root.LOS.U || require('./util.js'), S = root.LOS.Store, E = root.LOS.E;
  var D = {};
  D.load = function (st, today, days) {
    days = days || 45;
    var rnd = U.lcg(20260101), pick = function (a) { return a[Math.floor(rnd() * a.length)]; };
    var d = S.defaults(); Object.keys(d).forEach(function (k) { st[k] = d[k]; });
    st.user = { id: 'u_owner', name: 'Owner', role: 'owner' }; st.sampleData = true;
    var from = U.addDays(today, -days);
    function M(id, name, cat, base, packQty, packUnit, packCost, reorder) { st.materials.push({ id: id, name: name, category: cat, baseUnit: base, packQty: packQty, packUnit: packUnit, packCost: packCost, reorder: reorder, active: true, costHistory: [{ date: from, packCost: packCost }] }); }
    M('m_beans', 'Espresso beans', 'Coffee & Tea', 'g', 1, 'kg', 780, 2000); M('m_milk', 'Fresh milk', 'Dairy', 'ml', 1, 'L', 95, 8000); M('m_choc', 'Chocolate sauce', 'Syrups & Sauces', 'ml', 1, 'L', 420, 1000);
    M('m_cup', '12oz cup + lid', 'Packaging', 'pc', 50, 'pc', 190, 100); M('m_flour', 'All-purpose flour', 'Bakery & Dry', 'g', 1, 'kg', 55, 2000); M('m_butter', 'Butter', 'Dairy', 'g', 225, 'g', 135, 450);
    M('m_sugar', 'Sugar', 'Bakery & Dry', 'g', 1, 'kg', 72, 2000); M('m_lemon', 'Lemon powder mix', 'Powders', 'g', 1, 'kg', 380, 500);
    st.suppliers.push({ id: 's_a', name: 'Sample Supplier A' }, { id: 's_b', name: 'Sample Supplier B' });
    var prods = [
      ['p_latte', 'Iced Latte', 'cat_coffee', 130, [['m_beans', 18, 'g'], ['m_milk', 150, 'ml'], ['m_cup', 1, 'pc']]],
      ['p_mocha', 'Mocha', 'cat_coffee', 150, [['m_beans', 18, 'g'], ['m_milk', 140, 'ml'], ['m_choc', 30, 'ml'], ['m_cup', 1, 'pc']]],
      ['p_lemon', 'Lemonade Refresher', 'cat_refresher', 99, [['m_lemon', 35, 'g'], ['m_sugar', 15, 'g'], ['m_cup', 1, 'pc']]],
      ['p_brookie', 'Brookie', 'cat_dessert', 110, [['m_flour', 40, 'g'], ['m_butter', 30, 'g'], ['m_sugar', 25, 'g'], ['m_choc', 10, 'ml']]]
    ];
    prods.forEach(function (p) {
      st.products.push({ id: p[0], name: p[1], categoryId: p[2], price: p[3], active: true, opexMethod: { type: 'pct', value: 10 } });
      var v = E.buildVersion(st, p[0], { lines: p[4].map(function (l) { return { matId: l[0], qty: l[1], unit: l[2] }; }), wastePct: 5, yield: 1, packaging: 0, labor: 0, other: 0, price: p[3], opex: { type: 'pct', value: 10 } }, from, 'Sample costing', 'Owner');
      st.costings.push(v);
    });
    st.settings.openingDate = from; st.settings.opening = { br_deca: { cash: 5000, gcash: 2000, bank: 250000 }, br_mabolo: { cash: 4000, gcash: 1500, bank: 200000 } };
    // opening stock + weekly purchases
    st.branches.forEach(function (b) { st.materials.forEach(function (m) { st.stockEvents.push({ id: U.uid('se'), date: from, branchId: b.id, matId: m.id, type: 'opening', qty: E.packBase(m) * (m.baseUnit === 'pc' ? 4 : 6) }); }); });
    var all = U.eachDay(from, today);
    all.forEach(function (day, di) {
      var dow = U.dowMon(day);
      if (dow === 0) st.branches.forEach(function (b) { var items = st.materials.map(function (m) { return { matId: m.id, packs: m.baseUnit === 'pc' ? 3 : 4, packCost: m.packCost }; }); st.purchases.push({ id: U.uid('pu'), date: day, branchId: b.id, supplierId: pick(['s_a', 's_b']), ref: 'PO-' + day.slice(5) + '-' + b.id.slice(3, 5), items: items, payStatus: 'paid', paidDate: day, account: 'cash' }); });
      if (day === today && false) return;
      st.branches.forEach(function (b, bi) {
        var n = Math.round((dow >= 4 ? 34 : 24) * (bi ? 0.8 : 1) + rnd() * 8);
        if (day === today) n = Math.round(n * 0.4);
        for (var i = 0; i < n; i++) {
          var lines = [], k = 1 + (rnd() < 0.3 ? 1 : 0);
          for (var j = 0; j < k; j++) { var p = pick(st.products); lines.push(E.buildLine(st, p.id, 1 + (rnd() < 0.15 ? 1 : 0), p.price, rnd() < 0.05 ? 10 : 0, day)); }
          var o = { id: U.uid('o'), date: day, time: String(8 + Math.floor(rnd() * 13)).padStart(2, '0') + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0'), branchId: b.id, staffId: 'u_cash', orderType: pick(['Dine-in', 'Dine-in', 'Takeout', 'Delivery']), status: rnd() < 0.015 ? 'void' : 'completed', lines: lines, payments: [] };
          var net = E.orderNet(o), r = rnd();
          if (o.orderType === 'Delivery') o.payments = [{ method: pick(['grab', 'foodpanda']), amount: net }];
          else if (r < 0.45) o.payments = [{ method: 'cash', amount: net }]; else if (r < 0.85) o.payments = [{ method: 'gcash', amount: net }];
          else { var h = U.r2(net / 2); o.payments = [{ method: 'cash', amount: h }, { method: 'gcash', amount: U.r2(net - h) }]; }
          o.no = E.nextOrderNo(st, b.id, day); st.orders.push(o);
        }
      });
      if (dow === 6) st.cashTx.push({ id: U.uid('c'), date: day, branchId: 'br_deca', typeId: 'settlement', account: 'bank', amount: 9000, desc: 'Weekly platform payout (sample)' });
    });
    var mo = [today.slice(0, 7), U.monthKey(U.addMonths(today, -1))];
    mo.forEach(function (m) {
      var d1 = m + '-01'; if (d1 < from.slice(0, 7) + '-01') return;
      var day = d1 < from ? from : d1; if (day > today) return;
      function X(cat, branch, amt, type, desc) { st.expenses.push({ id: U.uid('e'), date: day, branchId: branch, categoryId: cat, desc: desc, amount: amt, costType: type, nature: 'opex', approval: 'approved', payStatus: 'paid', paidDate: day, account: 'bank', supplierId: '' }); }
      X('ec_rent', 'br_deca', 22000, 'fixed', 'Rent'); X('ec_rent', 'br_mabolo', 18000, 'fixed', 'Rent'); X('ec_salary', 'br_deca', 38000, 'fixed', 'Payroll'); X('ec_salary', 'br_mabolo', 30000, 'fixed', 'Payroll');
      X('ec_util', 'br_deca', 6500, 'variable', 'Electricity'); X('ec_mkt', 'shared', 5000, 'variable', 'Social media ads');
    });
    st.expenses.push({ id: U.uid('e'), date: today, branchId: 'br_mabolo', categoryId: 'ec_supplies', desc: 'Cleaning supplies', amount: 850, costType: 'variable', nature: 'opex', approval: 'pending', payStatus: 'unpaid', supplierId: '' });
    st.budgets.push({ id: U.uid('b'), month: today.slice(0, 7), branchId: 'all', salesTarget: 450000, cats: { ec_rent: 40000, ec_salary: 68000, ec_util: 8000, ec_mkt: 5000 } });
    st.rev = 1; return st;
  };
  root.LOS.Demo = D;
  if (typeof module !== 'undefined') module.exports = D;
})(typeof window !== 'undefined' ? window : globalThis);
