/* LAYOVER OS - views part 2: products & costing, materials, inventory, purchases & suppliers. */
(function (root) {
  'use strict';
  var U = root.LOS.U, S = root.LOS.Store, E = root.LOS.E, UI = root.LOS.UI, esc = U.esc, V = root.LOS.V;
  function st() { return S.state; }
  function can(p) { return S.can(p); }
  function brOpts(sel, all) { var s = st(); return (all ? [{ v: 'all', l: 'All branches' }] : []).concat(s.branches.filter(function (b) { return b.active; }).map(function (b) { return { v: b.id, l: b.name }; })); }
  function matByName(n) { n = String(n || '').trim().toLowerCase(); return st().materials.find(function (m) { return m.name.toLowerCase() === n; }); }
  function matList() { return '<datalist id="matlist">' + st().materials.filter(function (m) { return m.active !== false; }).map(function (m) { return '<option value="' + esc(m.name) + '">'; }).join('') + '</datalist>'; }

  // ================= MATERIALS =================
  V.materials = function () {
    var s = st(), h = UI.printHead('Raw materials'), q = UI.F.search.toLowerCase();
    var used = {}; s.products.forEach(function (p) { var v = E.latestVersion(s, p.id); if (v) v.lines.forEach(function (l) { (used[l.matId] = used[l.matId] || {})[p.id] = 1; }); });
    var onHand = {}; E.stockPosition(s, { to: UI.todayFn() }).forEach(function (x) { onHand[x.matId] = (onHand[x.matId] || 0) + x.closing; });
    var rows = s.materials.filter(function (m) { return !q || m.name.toLowerCase().indexOf(q) >= 0 || (m.category || '').toLowerCase().indexOf(q) >= 0; });
    h += '<div class="row no-print" style="margin-bottom:10px">' + (can('material.edit') ? '<button class="btn" data-act="newMaterial">+ Add material</button>' : '') + '</div>' + UI.exportBar();
    h += UI.table('mats', [
      { h: 'Material', v: function (m) { return m.name; } }, { h: 'Category', v: function (m) { return m.category || ''; } },
      { h: 'Pack bought', v: function (m) { return m.packQty + ' ' + m.packUnit; } }, { h: 'Pack cost', t: 'money', v: function (m) { return m.packCost; } },
      { h: 'Cost / base unit', v: function (m) { return E.matCostBase(m); }, f: function (m) { var c = E.matCostBase(m); return '₱' + c.toFixed(4) + ' / ' + m.baseUnit + (m.baseUnit !== 'pc' ? ' <span class="mut">(₱' + (c * 100).toFixed(2) + ' / 100' + m.baseUnit + ')</span>' : ''); } },
      { h: 'Cost / serving ref.', v: function (m) { return m.baseUnit === 'pc' ? E.matCostBase(m) : E.matCostBase(m) * 10; }, f: function (m) { return m.baseUnit === 'pc' ? 'per pc' : '10' + m.baseUnit + ' = ₱' + (E.matCostBase(m) * 10).toFixed(2); } },
      { h: 'Used in', t: 'num', v: function (m) { return Object.keys(used[m.id] || {}).length; } },
      { h: 'On hand (all)', v: function (m) { return onHand[m.id] || 0; }, f: function (m) { var v = onHand[m.id] || 0; return U.num(v, 0) + ' ' + m.baseUnit; } },
      { h: 'Reorder at', v: function (m) { return m.reorder || 0; }, f: function (m) { return m.reorder ? U.num(m.reorder, 0) + ' ' + m.baseUnit : '-'; } }
    ], rows, { title: 'Raw materials', key: function (m) { return m.id; }, actions: function (m) { return can('material.edit') ? '<button class="btn sec sm" data-act="editMaterial" data-id="' + m.id + '">Edit</button> <button class="btn sec sm" data-act="matCost" data-id="' + m.id + '">Change cost</button> <button class="btn sec sm" data-act="matHist" data-id="' + m.id + '">History</button>' : ''; } });
    if (!rows.length) h += UI.empty('No materials yet. Add the ingredients and packaging you buy, with the pack size and what you pay for it.', 'Add material', 'newMaterial');
    return { html: h, title: 'Raw materials' };
  };
  function matFields(m) {
    var s = st(); return [{ k: 'name', label: 'Material name', req: true, full: true }, { k: 'category', label: 'Category', type: 'select', opts: s.matCategories.map(function (c) { return { v: c, l: c }; }) },
      { k: 'baseUnit', label: 'Measured in', type: 'select', req: true, opts: [{ v: 'g', l: 'Weight (grams)' }, { v: 'ml', l: 'Volume (ml)' }, { v: 'pc', l: 'Pieces' }] },
      { k: 'packQty', label: 'Pack size (how much per pack)', type: 'number', req: true, min: 0.0001 }, { k: 'packUnit', label: 'Pack unit', type: 'select', opts: E.UNITS.map(function (u) { return { v: u, l: u }; }) },
      { k: 'packCost', label: 'Cost per pack (₱)', type: 'number', req: true, min: 0 }, { k: 'reorder', label: 'Reorder level (in base unit)', type: 'number', min: 0 }];
  }
  V.materialForm = function (id) {
    var s = st(), m = id ? E.mat(s, id) : null;
    UI.openForm(m ? 'Edit material' : 'Add material', matFields(m), m || { baseUnit: 'g', packUnit: 'kg', packQty: 1, reorder: 0 }, function (v) {
      if (E.baseOf(v.packUnit) !== v.baseUnit) return 'Pack unit ' + v.packUnit + ' does not match "' + v.baseUnit + '" measurement.';
      if (!m && matByName(v.name)) return 'A material named "' + v.name + '" already exists.'; if (m && v.name.toLowerCase() !== m.name.toLowerCase() && matByName(v.name)) return 'Another material uses that name.';
      if (m && v.packCost !== m.packCost) return 'Use "Change cost" to change the price so costings are versioned correctly.';
      var r = S.commit({ perm: 'material.edit', module: 'materials', action: m ? 'edited' : 'created', entity: 'material ' + v.name, entityId: m ? m.id : '', old: m && U.clone(m) }, function (x) {
        if (m) Object.assign(E.mat(x, m.id), { name: v.name, category: v.category, baseUnit: v.baseUnit, packQty: v.packQty, packUnit: v.packUnit, reorder: v.reorder || 0 });
        else x.materials.push({ id: U.uid('m'), name: v.name, category: v.category, baseUnit: v.baseUnit, packQty: v.packQty, packUnit: v.packUnit, packCost: v.packCost, reorder: v.reorder || 0, active: true, costHistory: [{ date: UI.todayFn(), packCost: v.packCost }] });
      }); return r.ok ? null : r.error;
    });
    if (m) { var pc = document.getElementById('f_packCost'); if (pc) pc.readOnly = true; }
  };
  V.matCostForm = function (id) {
    var s = st(), m = E.mat(s, id);
    UI.openForm('Change cost: ' + m.name, [{ k: 'cost', label: 'New cost per pack (₱)', type: 'number', req: true, min: 0, def: m.packCost }, { k: 'date', label: 'Effective from', type: 'date', req: true, def: UI.todayFn(), max: UI.todayFn() }], {}, function (v) {
      var clone = U.clone(s), ch; try { ch = E.propagateMaterialCost(clone, id, v.cost, v.date, s.user.name); } catch (e) { return e.message; }
      setTimeout(function () {
        UI.confirm((ch.length ? 'This creates a new costing version (effective ' + v.date + ') for: ' + ch.map(function (c) { return c.name + ' ' + U.money(c.oldCogs) + ' -> ' + U.money(c.newCogs); }).join('; ') : 'No products use this material yet.') + ' Past sales keep their original cost.', function () {
          var r = S.commit({ perm: 'material.edit', module: 'materials', action: 'cost changed', entity: 'material ' + m.name, entityId: id, old: m.packCost, neu: v.cost }, function (x) { E.propagateMaterialCost(x, id, v.cost, v.date, x.user.name); x.priceAlerts = x.priceAlerts.filter(function (a) { return a.matId !== id; }); });
          UI.toast(r.ok ? 'Cost updated' : r.error, !r.ok);
        }, { title: 'Apply cost change?', yes: 'Apply' });
      }, 0); return null;
    });
  };
  V.matHist = function (id) {
    var m = E.mat(st(), id); UI.modal('<h3>Cost history: ' + esc(m.name) + '</h3><table class="tbl"><thead><tr><th>Effective</th><th class="n">Pack cost</th><th class="n">Per ' + m.baseUnit + '</th></tr></thead><tbody>' + (m.costHistory || []).slice().reverse().map(function (h) { return '<tr class="trow"><td data-l="Effective">' + U.niceDate(h.date) + '</td><td class="n" data-l="Pack cost">' + U.money(h.packCost) + '</td><td class="n" data-l="Per unit">₱' + (h.packCost / E.packBase(m)).toFixed(4) + '</td></tr>'; }).join('') + '</tbody></table><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn sec" data-act="closeModal">Close</button></div>');
  };

  // ================= PRODUCTS & COSTING =================
  V.costing = function () {
    var s = st(), h = UI.printHead('Product costing'), today = UI.todayFn(), q = UI.F.search.toLowerCase();
    var auto = E.autoOpexPerUnit(s, { from: U.addDays(today, -29), to: today });
    var rows = s.products.filter(function (p) { return (!q || p.name.toLowerCase().indexOf(q) >= 0) && (UI.F.category === 'all' || p.categoryId === UI.F.category); }).map(function (p) {
      var v = E.latestVersion(s, p.id), c = v ? E.computeCosting(s, { lines: v.lines, wastePct: v.wastePct, yield: v.yield, packaging: v.packaging, labor: v.labor, other: v.other, price: p.price, opex: v.opex }, { useSnapshot: false, autoOpex: auto }) : null;
      return { p: p, v: v, c: c };
    });
    h += '<div class="row no-print" style="margin-bottom:10px">' + (can('product.edit') ? '<button class="btn" data-act="newProduct">+ Add product</button>' : '') + '</div>' + UI.exportBar();
    h += '<div class="info">COGS = ingredients + wastage + packaging, from <b>current</b> material prices. Operating costs are allocated only in <b>Full cost</b>, never mixed into ingredient cost. Past sales keep the cost that applied when they were sold.</div>';
    h += UI.table('costtbl', [
      { h: 'Product', v: function (r) { return r.p.name; }, f: function (r) { return esc(r.p.name) + (r.p.active === false ? ' <span class="chip">inactive</span>' : ''); } }, { h: 'Category', v: function (r) { return E.nameOf(s.categories, r.p.categoryId); } },
      { h: 'Price', t: 'money', v: function (r) { return r.p.price; } },
      { h: 'COGS / unit', t: 'money', v: function (r) { return r.c ? r.c.cogsUnit : null; }, f: function (r) { return r.c ? U.money(r.c.cogsUnit) : '<span class="chip warn">not costed</span>'; } },
      { h: 'Food cost %', t: 'pct', v: function (r) { return r.c ? r.c.foodCostPct : null; }, f: function (r) { if (!r.c) return ''; var bad = r.c.foodCostPct > s.settings.targets.foodCostMax; return '<span class="' + (bad ? 'dn' : 'up') + '">' + U.fmtPct(r.c.foodCostPct) + '</span>'; } },
      { h: 'Gross profit / unit', t: 'money', v: function (r) { return r.c ? r.c.grossProfit : null; } }, { h: 'Full cost', t: 'money', v: function (r) { return r.c ? r.c.fullCost : null; } },
      { h: 'Net profit / unit', t: 'money', v: function (r) { return r.c ? r.c.netProfit : null; } }, { h: 'Net margin', t: 'pct', v: function (r) { return r.c ? r.c.netMarginPct : null; } },
      { h: 'Version', v: function (r) { return r.v ? r.v.ver : 0; }, f: function (r) { return r.v ? 'v' + r.v.ver + ' <span class="mut">(' + U.shortDate(r.v.effectiveFrom) + ')</span>' : '-'; } }
    ], rows, { title: 'Product costing', key: function (r) { return r.p.id; }, actions: function (r) { return (can('costing.edit') ? '<button class="btn sm" data-act="editCosting" data-id="' + r.p.id + '">' + (r.v ? 'Costing' : 'Build costing') + '</button> ' : '') + (can('product.edit') ? '<button class="btn sec sm" data-act="editProduct" data-id="' + r.p.id + '">Edit</button> ' : '') + (r.v ? '<button class="btn sec sm" data-act="costHist" data-id="' + r.p.id + '">History</button>' : ''); },
      expand: function (r) { return r.c ? '<table class="tbl"><thead><tr><th>Ingredient</th><th class="n">Qty</th><th class="n">Unit cost</th><th class="n">Cost</th></tr></thead><tbody>' + r.c.lines.map(function (l) { return '<tr class="trow"><td data-l="Ingredient">' + esc(l.name) + '</td><td class="n" data-l="Qty">' + l.qty + ' ' + l.unit + '</td><td class="n" data-l="Unit cost">₱' + l.unitCost.toFixed(4) + '</td><td class="n" data-l="Cost">' + U.money(l.cost) + '</td></tr>'; }).join('') + '<tr class="trow"><td colspan="3">Wastage ' + r.c.wastePct + '%</td><td class="n">' + U.money(r.c.wasteAmt) + '</td></tr></tbody></table>' : 'No costing yet.'; } });
    return { html: h, title: 'Product costing' };
  };
  V.productForm = function (id) {
    var s = st(), p = id ? E.prod(s, id) : null;
    UI.openForm(p ? 'Edit product' : 'Add product', [{ k: 'name', label: 'Product name', req: true, full: true }, { k: 'categoryId', label: 'Category', type: 'select', req: true, opts: s.categories.map(function (c) { return { v: c.id, l: c.name }; }) }, { k: 'price', label: 'Selling price (₱)', type: 'number', req: true, min: 0 }, { k: 'active', label: 'Active (available for sale)', type: 'checkbox' }], p ? Object.assign({}, p, { active: p.active !== false }) : { active: true }, function (v) {
      if (s.products.some(function (x) { return x.name.toLowerCase() === v.name.toLowerCase() && (!p || x.id !== p.id); })) return 'A product with this name already exists.';
      var r = S.commit({ perm: 'product.edit', module: 'products', action: p ? 'edited' : 'created', entity: 'product ' + v.name, entityId: p ? p.id : '', old: p && U.clone(p) }, function (x) { if (p) Object.assign(E.prod(x, p.id), { name: v.name, categoryId: v.categoryId, price: v.price, active: v.active }); else x.products.push({ id: U.uid('p'), name: v.name, categoryId: v.categoryId, price: v.price, active: true, opexMethod: { type: 'none', value: 0 } }); });
      return r.ok ? null : r.error;
    });
  };

  // ---- costing editor
  function costLineHtml(l) {
    var m = l && l.matId ? E.mat(st(), l.matId) : null, units = m ? E.unitsFor(m.baseUnit) : E.UNITS;
    return '<tr class="trow cline"><td data-l="Material"><input name="mat" list="matlist" placeholder="Type to search materials" value="' + esc(m ? m.name : '') + '" autocomplete="off" style="width:100%;min-width:160px"></td><td data-l="Qty"><input name="qty" type="number" min="0" step="any" value="' + (l && l.qty != null ? l.qty : '') + '" inputmode="decimal" style="width:90px"></td><td data-l="Unit"><select name="unit">' + units.map(function (u) { return '<option' + (l && l.unit === u ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></td><td class="n cc" data-l="Cost"></td><td><button type="button" class="x" data-act="cDelLine" aria-label="Remove ingredient">✕</button></td></tr>';
  }
  V.costLineHtml = costLineHtml;
  V.costingEditor = function (pid) {
    var s = st(), p = E.prod(s, pid), v = E.latestVersion(s, pid);
    var o = v ? v : { lines: [], wastePct: s.settings.defaultWaste, yield: 1, packaging: 0, labor: 0, other: 0, opex: { type: 'none', value: 0 } };
    var h = '<h3>Costing: ' + esc(p.name) + (v ? ' <small class="mut">(editing creates version ' + (v.ver + 1) + ')</small>' : '') + '</h3>' + matList() + '<form id="cform" novalidate data-pid="' + pid + '"><div id="ferr"></div><div class="grid g2"><div><div class="tw"><table class="tbl"><thead><tr><th>Material (from your list)</th><th>Qty</th><th>Unit</th><th class="n">Cost</th><th></th></tr></thead><tbody id="clines">' + o.lines.map(costLineHtml).join('') + '</tbody></table></div><button type="button" class="btn sec sm" data-act="cAddLine" style="margin-top:8px">+ Add ingredient</button>' + (s.materials.length ? '' : '<div class="note">No materials yet. Add them under Materials first.</div>') + '</div><div><div class="fg"><label class="fld">Servings this recipe makes (yield)<input name="yield" type="number" min="0.01" step="any" value="' + o.yield + '"></label><label class="fld">Wastage % (ingredients)<input name="waste" type="number" min="0" max="100" step="any" value="' + o.wastePct + '"></label><label class="fld">Packaging per serving ₱<input name="pack" type="number" min="0" step="any" value="' + o.packaging + '"></label><label class="fld">Direct labor per serving ₱<input name="labor" type="number" min="0" step="any" value="' + o.labor + '"></label><label class="fld">Other direct cost per serving ₱<input name="other" type="number" min="0" step="any" value="' + o.other + '"></label><label class="fld">Selling price ₱<input name="price" type="number" min="0" step="any" value="' + p.price + '"></label><label class="fld">OPEX allocation method<select name="oxt">' + [['none', 'None'], ['pct', '% of selling price'], ['fixed', 'Fixed ₱ per serving'], ['auto', 'Auto: last 30 days OPEX / units sold']].map(function (x) { return '<option value="' + x[0] + '"' + (o.opex.type === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label><label class="fld">Allocation value<input name="oxv" type="number" min="0" step="any" value="' + (o.opex.value || 0) + '"></label><label class="fld">Effective from<input name="eff" type="date" value="' + UI.todayFn() + '"></label><label class="fld">Reason for change<input name="reason" placeholder="e.g. new recipe, supplier change"></label></div></div></div><div id="csum" class="card" style="margin-top:12px"></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn sec" data-act="closeModal">Cancel</button><button class="btn" type="submit">Save as new version</button></div></form>';
    UI.modal(h, { wide: true, noFocus: true }); V.costRecalc();
  };
  V.costRead = function () {
    var f = document.getElementById('cform'), lines = [], err = [];
    f.querySelectorAll('.cline').forEach(function (r) { var name = r.querySelector('[name=mat]').value.trim(); if (!name) return; var m = matByName(name); if (!m) { err.push('"' + name + '" is not in your Materials list.'); return; } lines.push({ matId: m.id, qty: parseFloat(r.querySelector('[name=qty]').value) || 0, unit: r.querySelector('[name=unit]').value }); });
    return { inp: { lines: lines, yield: parseFloat(f.yield.value) || 1, wastePct: parseFloat(f.waste.value) || 0, packaging: parseFloat(f.pack.value) || 0, labor: parseFloat(f.labor.value) || 0, other: parseFloat(f.other.value) || 0, price: parseFloat(f.price.value) || 0, opex: { type: f.oxt.value, value: parseFloat(f.oxv.value) || 0 } }, errors: err, eff: f.eff.value, reason: f.reason.value.trim() };
  };
  V.costRecalc = function () {
    var f = document.getElementById('cform'); if (!f) return; var s = st(), d = V.costRead(), today = UI.todayFn();
    var c = E.computeCosting(s, d.inp, { autoOpex: E.autoOpexPerUnit(s, { from: U.addDays(today, -29), to: today }) });
    f.querySelectorAll('.cline').forEach(function (r, i) { var name = r.querySelector('[name=mat]').value.trim(), m = matByName(name), sel = r.querySelector('[name=unit]'); if (m) { var want = E.unitsFor(m.baseUnit); if (want.indexOf(sel.value) < 0) { sel.innerHTML = want.map(function (u) { return '<option>' + u + '</option>'; }).join(''); } } var cost = 0; if (m) { var q = parseFloat(r.querySelector('[name=qty]').value) || 0; cost = q * E.toBase(1, sel.value) * E.matCostBase(m); } r.querySelector('.cc').textContent = m ? U.money(cost) : ''; });
    var tg = s.settings.targets.foodCostMax;
    document.getElementById('csum').innerHTML = (d.errors.length ? '<div class="err">' + d.errors.map(esc).join('<br>') + '</div>' : '') + '<div class="grid g4"><div><div class="mut">Ingredients</div><b>' + U.money(c.ingredientBase) + '</b></div><div><div class="mut">+ Wastage ' + c.wastePct + '%</div><b>' + U.money(c.wasteAmt) + '</b></div><div><div class="mut">COGS per serving</div><b>' + U.money(c.cogsUnit) + '</b></div><div><div class="mut">Food cost %</div><b class="' + (c.foodCostPct > tg ? 'dn' : 'up') + '">' + U.fmtPct(c.foodCostPct) + '</b></div><div><div class="mut">Gross profit / serving</div><b>' + U.money(c.grossProfit) + ' (' + U.fmtPct(c.grossMarginPct) + ')</b></div><div><div class="mut">Direct labor + other</div><b>' + U.money(c.directCost) + '</b></div><div><div class="mut">OPEX allocation (' + c.opexType + ')</div><b>' + U.money(c.opexAlloc) + '</b></div><div><div class="mut">Full cost</div><b>' + U.money(c.fullCost) + '</b></div><div><div class="mut">Net profit / serving</div><b class="' + (c.netProfit < 0 ? 'dn' : 'up') + '">' + U.money(c.netProfit) + ' (' + U.fmtPct(c.netMarginPct) + ')</b></div><div><div class="mut">Price for ' + tg + '% food cost</div><b>' + U.money(c.suggested(tg)) + '</b></div><div><div class="mut">Price for 15% net margin</div><b>' + (function () { var den = 1 - 0.15 - (c.opexType === 'pct' ? (d.inp.opex.value || 0) / 100 : 0); return den > 0 ? U.money((c.cogsUnit + c.directCost + (c.opexType === 'pct' ? 0 : c.opexAlloc)) / den) : 'n/a'; })() + '</b></div></div><div class="mut" style="margin-top:6px">Suggestions only: the system never changes your price by itself.</div>';
  };
  V.costSave = function () {
    var s = st(), f = document.getElementById('cform'), pid = f.dataset.pid, d = V.costRead(), p = E.prod(s, pid);
    if (d.errors.length) { document.getElementById('ferr').innerHTML = '<div class="err">' + d.errors.map(esc).join('<br>') + '</div>'; return; }
    if (!d.eff) { document.getElementById('ferr').innerHTML = '<div class="err">Effective date is required.</div>'; return; }
    var r = S.commit({ perm: 'costing.edit', module: 'costing', action: 'new version', entity: 'costing ' + p.name, entityId: pid, reason: d.reason, neu: { price: d.inp.price } }, function (x) {
      var v = E.buildVersion(x, pid, d.inp, d.eff, d.reason, x.user.name);
      if (d.inp.opex.type === 'auto') v.opex = { type: 'auto', value: 0 }; x.costings.push(v); E.prod(x, pid).price = d.inp.price; E.prod(x, pid).opexMethod = d.inp.opex;
    });
    if (!r.ok) { document.getElementById('ferr').innerHTML = '<div class="err">' + esc(r.error) + '</div>'; return; } UI.closeModal(); UI.toast('Costing saved as a new version');
  };
  V.costHist = function (pid) {
    var s = st(), p = E.prod(s, pid), vs = E.versionsOf(s, pid).slice().reverse();
    UI.modal('<h3>Costing history: ' + esc(p.name) + '</h3><div class="tw"><table class="tbl"><thead><tr><th>Ver.</th><th>Effective</th><th class="n">COGS</th><th class="n">Price</th><th class="n">Food cost</th><th>Reason</th><th>By</th></tr></thead><tbody>' + vs.map(function (v) { return '<tr class="trow"><td data-l="Version">v' + v.ver + '</td><td data-l="Effective">' + U.niceDate(v.effectiveFrom) + '</td><td class="n" data-l="COGS">' + U.money(v.cogsUnit) + '</td><td class="n" data-l="Price">' + U.money(v.price) + '</td><td class="n" data-l="Food cost">' + U.fmtPct(v.price ? v.cogsUnit / v.price * 100 : null) + '</td><td data-l="Reason">' + esc(v.reason) + '</td><td data-l="By">' + esc(v.createdBy) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="mut">Versions are permanent. Sales already recorded keep the version that applied on their sale date.</p><div class="row" style="justify-content:flex-end"><button class="btn sec" data-act="closeModal">Close</button></div>', { wide: true });
  };

  // ================= INVENTORY =================
  V.inventory = function () {
    var s = st(), tab = UI.tab.inv || 'stock', today = UI.todayFn(), f = { from: UI.F.from, to: UI.F.to && UI.F.to < today ? UI.F.to : today, branch: UI.F.branch };
    var h = UI.printHead('Inventory ' + tab) + UI.tabs('inv', [['stock', 'Stock position'], ['moves', 'Movements'], ['waste', 'Waste & losses'], ['counts', 'Counts & variance']], tab);
    h += '<div class="row no-print" style="margin-bottom:10px">' + (can('inventory.write') ? '<button class="btn sm" data-act="newStockEvt" data-t="stock_in">+ Stock in</button><button class="btn sec sm" data-act="newStockEvt" data-t="transfer">Transfer</button><button class="btn sec sm" data-act="newStockEvt" data-t="waste">Waste</button><button class="btn sec sm" data-act="newStockEvt" data-t="adjustment">Adjustment</button><button class="btn sec sm" data-act="newStockEvt" data-t="count">Stock count</button><button class="btn sec sm" data-act="newStockEvt" data-t="opening">Opening stock</button>' : '') + '</div>';
    var pos = E.stockPosition(s, f), q = UI.F.search.toLowerCase(); pos = pos.filter(function (x) { return !q || x.mat.name.toLowerCase().indexOf(q) >= 0; });
    var nm = function (x) { return x.mat.baseUnit; };
    if (tab === 'stock') {
      h += UI.exportBar() + UI.table('stock', [
        { h: 'Material', v: function (x) { return x.mat.name; } }, { h: 'Branch', v: function (x) { return E.branchName(s, x.branchId); } },
        { h: 'Opening', t: 'num2', v: function (x) { return x.opening; } }, { h: 'Purchases + stock in', t: 'num2', v: function (x) { return x.purchase + x.stock_in; } }, { h: 'Transfers (net)', t: 'num2', v: function (x) { return x.transfer_in + x.transfer_out; } },
        { h: 'Usage (recipes)', t: 'num2', v: function (x) { return x.usage; } }, { h: 'Waste + spoilage', t: 'num2', v: function (x) { return x.waste + x.spoilage; } }, { h: 'Adjust.', t: 'num2', v: function (x) { return x.adjustment; } }, { h: 'Count var.', t: 'num2', v: function (x) { return x.countVar; } },
        { h: 'Closing', t: 'num2', v: function (x) { return x.closing; } }, { h: 'Unit', v: nm }, { h: 'Value', t: 'money', sum: true, v: function (x) { return x.value; } },
        { h: 'Status', v: function (x) { return x.closing <= 0 ? 'Out' : (x.mat.reorder && x.closing <= x.mat.reorder ? 'Low' : 'OK'); }, f: function (x) { var t = x.closing <= 0 ? ['bad', 'Out'] : (x.mat.reorder && x.closing <= x.mat.reorder ? ['warn', 'Low'] : ['ok', 'OK']); return '<span class="chip ' + t[0] + '">' + t[1] + '</span>'; } }
      ], pos, { title: 'Stock position', key: function (x) { return x.branchId + x.matId; } });
      h += '<p class="mut">Usage is calculated from sales x recipe (including recipe wastage). Opening + movements = closing for every row. Units are g / ml / pc.</p>';
    } else if (tab === 'moves') {
      var ev = E.ledgerEvents(s, { branch: f.branch, to: f.to }).filter(function (e) { return (!f.from || e.date >= f.from) && e.type !== 'usage'; }); var qm = q;
      var rows = ev.filter(function (e) { var m = E.mat(s, e.matId); return m && (!qm || m.name.toLowerCase().indexOf(qm) >= 0); });
      h += UI.exportBar() + UI.table('moves', [{ h: 'Date', v: function (e) { return e.date; }, f: function (e) { return U.niceDate(e.date); } }, { h: 'Material', v: function (e) { return E.nameOf(s.materials, e.matId); } }, { h: 'Branch', v: function (e) { return E.branchName(s, e.branchId); } }, { h: 'Type', v: function (e) { return e.type; } }, { h: 'Qty', t: 'num2', v: function (e) { return e.qty; } }, { h: 'Note', v: function (e) { return e.note || e.reason || e.ref || ''; } }], rows, { title: 'Stock movements', defSort: { k: 0, dir: 'desc' } });
      h += '<p class="mut">Daily recipe usage is derived from sales and shown in Stock position, not listed line by line.</p>';
    } else if (tab === 'waste') {
      var lv = E.lossValue(s, f), wrows = s.stockEvents.filter(function (e) { return (e.type === 'waste' || e.type === 'spoilage') && (!f.from || e.date >= f.from) && e.date <= f.to && (f.branch === 'all' || e.branchId === f.branch); });
      h += '<div class="grid gk"><div class="kpi"><div class="l">Waste</div><div class="v">' + U.money(lv.waste) + '</div></div><div class="kpi"><div class="l">Spoilage</div><div class="v">' + U.money(lv.spoilage) + '</div></div><div class="kpi"><div class="l">Count shortages</div><div class="v">' + U.money(lv.countLoss) + '</div></div><div class="kpi"><div class="l">Total losses</div><div class="v">' + U.money(lv.total) + '</div></div></div><div style="height:10px"></div>' + UI.exportBar() + UI.table('waste', [{ h: 'Date', v: function (e) { return e.date; }, f: function (e) { return U.niceDate(e.date); } }, { h: 'Material', v: function (e) { return E.nameOf(s.materials, e.matId); } }, { h: 'Branch', v: function (e) { return E.branchName(s, e.branchId); } }, { h: 'Type', v: function (e) { return e.type; } }, { h: 'Qty', t: 'num2', v: function (e) { return Math.abs(e.qty); } }, { h: 'Value', t: 'money', sum: true, v: function (e) { var m = E.mat(s, e.matId); return Math.abs(e.qty) * (m ? E.matCostBase(m) : 0); } }, { h: 'Reason', v: function (e) { return e.reason || ''; } }, { h: 'By', v: function (e) { return e.by || ''; } }], wrows, { title: 'Waste log', defSort: { k: 0, dir: 'desc' } });
    } else {
      var crow = pos.filter(function (x) { return x.counted; });
      h += UI.exportBar() + UI.table('cnt', [{ h: 'Material', v: function (x) { return x.mat.name; } }, { h: 'Branch', v: function (x) { return E.branchName(s, x.branchId); } }, { h: 'Last count', v: function (x) { return x.lastCount; } }, { h: 'Theoretical (system)', t: 'num2', v: function (x) { return x.theoretical; } }, { h: 'Actual (counted)', t: 'num2', v: function (x) { return x.closing; } }, { h: 'Variance (period)', t: 'num2', v: function (x) { return x.countVar; } }, { h: 'Value', t: 'money', sum: true, v: function (x) { return x.countVar * x.avgCost; } }], crow, { title: 'Counts and variance' });
      h += '<p class="mut">Variance = counted - what the system expected from opening stock, purchases, usage and waste. Negative means stock is missing.</p>';
    }
    return { html: h, title: 'Inventory ' + tab };
  };
  V.stockForm = function (type) {
    var s = st(), mats = s.materials; if (!mats.length) return UI.toast('Add materials first.', true);
    var titles = { stock_in: 'Stock in', transfer: 'Transfer between branches', waste: 'Record waste / spoilage', adjustment: 'Stock adjustment', count: 'Stock count', opening: 'Opening stock' }, br = UI.F.branch !== 'all' ? UI.F.branch : s.branches[0].id;
    var fields = [{ k: 'date', label: 'Date', type: 'date', req: true, def: UI.todayFn(), max: UI.todayFn() }, { k: 'branch', label: type === 'transfer' ? 'From branch' : 'Branch', type: 'select', req: true, opts: brOpts(), def: br }];
    if (type === 'transfer') fields.push({ k: 'to', label: 'To branch', type: 'select', req: true, opts: brOpts() });
    fields.push({ k: 'mat', label: 'Material', type: 'select', req: true, opts: mats.map(function (m) { return { v: m.id, l: m.name + ' (' + m.baseUnit + ')' }; }) });
    fields.push({ k: 'qty', label: type === 'adjustment' ? 'Quantity (+ add / - remove), in base unit' : type === 'count' ? 'Counted quantity (base unit g / ml / pc)' : 'Quantity (base unit g / ml / pc)', type: 'number', req: true });
    if (type === 'waste') fields.push({ k: 'kind', label: 'Type', type: 'select', opts: [{ v: 'waste', l: 'Waste (prep / drop / error)' }, { v: 'spoilage', l: 'Spoilage (expired)' }] });
    if (type === 'waste' || type === 'adjustment') fields.push({ k: 'reason', label: 'Reason', req: true, full: true, ph: 'e.g. spilled, expired, recount' });
    fields.push({ k: 'note', label: 'Note', full: true });
    UI.openForm(titles[type], fields, {}, function (v) {
      if (type !== 'adjustment' && !(v.qty > 0) && !(type === 'count' && v.qty === 0)) return 'Quantity must be more than 0.';
      if (type === 'transfer' && v.to === v.branch) return 'Choose two different branches.';
      var r = S.commit({ perm: 'inventory.write', module: 'inventory', action: type, entity: 'stock ' + E.nameOf(s.materials, v.mat), branchId: v.branch, date: v.date, neu: v }, function (x) {
        var base = { id: U.uid('se'), date: v.date, branchId: v.branch, matId: v.mat, note: v.note, reason: v.reason, by: x.user.name };
        if (type === 'transfer') { x.stockEvents.push(Object.assign({}, base, { type: 'transfer_out', qty: v.qty })); x.stockEvents.push(Object.assign({}, base, { id: U.uid('se'), branchId: v.to, type: 'transfer_in', qty: v.qty })); }
        else x.stockEvents.push(Object.assign(base, { type: type === 'waste' ? v.kind : type, qty: v.qty }));
      }); return r.ok ? null : r.error;
    }, { note: type === 'count' ? 'Enter what you physically counted. The system compares it with what it expected.' : '' });
  };

  // ================= PURCHASES & SUPPLIERS =================
  V.purchases = function () {
    var s = st(), tab = UI.tab.pur || 'list', f = UI.filt(), h = UI.printHead('Purchases') + UI.tabs('pur', [['list', 'Purchases'], ['suppliers', 'Suppliers']], tab);
    if (tab === 'suppliers') {
      var all = E.selectPurchases(s, { from: f.from, to: f.to, branch: f.branch });
      h += '<div class="row no-print" style="margin-bottom:10px">' + (can('purchase.create') ? '<button class="btn" data-act="newSupplier">+ Add supplier</button>' : '') + '</div>' + UI.exportBar() + UI.table('sups', [{ h: 'Supplier', v: function (x) { return x.name; } }, { h: 'Contact', v: function (x) { return x.contact || ''; } }, { h: 'Terms', v: function (x) { return x.terms || ''; } }, { h: 'Purchases', t: 'money', sum: true, v: function (x) { return U.sum(all.filter(function (p) { return p.supplierId === x.id; }), E.purchaseTotal); } }, { h: 'Unpaid', t: 'money', sum: true, v: function (x) { return U.sum(all.filter(function (p) { return p.supplierId === x.id && p.payStatus !== 'paid'; }), E.purchaseTotal); } }], s.suppliers, { title: 'Suppliers', actions: function (x) { return can('purchase.create') ? '<button class="btn sec sm" data-act="editSupplier" data-id="' + x.id + '">Edit</button> ' + UI.drill('Purchases', 'purchases', { supplier: x.id, tab: 'list' }) : ''; } });
      return { html: h, title: 'Suppliers' };
    }
    var rows = E.selectPurchases(s, f);
    h += '<div class="row no-print" style="margin-bottom:10px">' + (can('purchase.create') ? '<button class="btn" data-act="newPurchase">+ New purchase</button>' : '') + '</div>' + UI.exportBar();
    h += UI.table('purs', [{ h: 'Date', v: function (p) { return p.date; }, f: function (p) { return U.niceDate(p.date); } }, { h: 'Ref', v: function (p) { return p.ref || ''; } }, { h: 'Supplier', v: function (p) { return E.nameOf(s.suppliers, p.supplierId); } }, { h: 'Branch', v: function (p) { return E.branchName(s, p.branchId); } }, { h: 'Items', t: 'num', v: function (p) { return p.items.length; } }, { h: 'Total', t: 'money', sum: true, v: E.purchaseTotal }, { h: 'Payment', v: function (p) { return p.payStatus; }, f: function (p) { return '<span class="chip ' + (p.payStatus === 'paid' ? 'ok' : 'warn') + '">' + p.payStatus + '</span>'; } }], rows, { title: 'Purchases', key: function (p) { return p.id; }, defSort: { k: 0, dir: 'desc' }, expand: function (p) { return '<table class="tbl"><thead><tr><th>Material</th><th class="n">Packs</th><th class="n">Pack cost</th><th class="n">Total</th></tr></thead><tbody>' + p.items.map(function (i) { return '<tr class="trow"><td data-l="Material">' + esc(E.nameOf(s.materials, i.matId)) + '</td><td class="n" data-l="Packs">' + i.packs + '</td><td class="n" data-l="Pack cost">' + U.money(i.packCost) + '</td><td class="n" data-l="Total">' + U.money(i.packs * i.packCost) + '</td></tr>'; }).join('') + '</tbody></table>'; }, actions: function (p) { return p.payStatus !== 'paid' && can('expense.pay') ? '<button class="btn sec sm" data-act="payPurchase" data-id="' + p.id + '">Mark paid</button>' : ''; } });
    return { html: h, title: 'Purchases' };
  };
  V.supplierForm = function (id) {
    var s = st(), x = id ? s.suppliers.find(function (y) { return y.id === id; }) : null;
    UI.openForm(x ? 'Edit supplier' : 'Add supplier', [{ k: 'name', label: 'Supplier name', req: true, full: true }, { k: 'contact', label: 'Contact' }, { k: 'terms', label: 'Payment terms', ph: 'e.g. COD, 7 days' }], x || {}, function (v) {
      if (s.suppliers.some(function (y) { return y.name.toLowerCase() === v.name.toLowerCase() && (!x || y.id !== x.id); })) return 'Supplier already exists.';
      var r = S.commit({ perm: 'purchase.create', module: 'suppliers', action: x ? 'edited' : 'created', entity: 'supplier ' + v.name }, function (st2) { if (x) Object.assign(st2.suppliers.find(function (y) { return y.id === id; }), v); else st2.suppliers.push(Object.assign({ id: U.uid('s') }, v)); }); return r.ok ? null : r.error;
    });
  };
  function purRowHtml(it) {
    var m = it && it.matId ? E.mat(st(), it.matId) : null;
    return '<tr class="trow pline"><td data-l="Material"><input name="mat" list="matlist" value="' + esc(m ? m.name : '') + '" placeholder="Search material" autocomplete="off" style="width:100%;min-width:150px"></td><td data-l="Packs"><input name="packs" type="number" min="0" step="any" value="' + (it ? it.packs : 1) + '" style="width:80px"></td><td data-l="Pack cost"><input name="pc" type="number" min="0" step="any" value="' + (it ? it.packCost : '') + '" style="width:100px"></td><td class="n pt" data-l="Total"></td><td><button type="button" class="x" data-act="pDelLine" aria-label="Remove">✕</button></td></tr>';
  }
  V.purRowHtml = purRowHtml;
  V.purchaseForm = function () {
    var s = st(); if (!s.materials.length) return UI.toast('Add materials first.', true);
    var h = '<h3>New purchase</h3>' + matList() + '<form id="pform" novalidate><div id="ferr"></div><div class="fg"><label class="fld">Supplier<select name="sup"><option value="">- none -</option>' + s.suppliers.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('') + '</select></label><label class="fld">Receiving branch<select name="branch">' + brOpts().map(function (o) { return '<option value="' + o.v + '"' + (o.v === UI.F.branch ? ' selected' : '') + '>' + esc(o.l) + '</option>'; }).join('') + '</select></label><label class="fld">Date<input type="date" name="date" value="' + UI.todayFn() + '" max="' + UI.todayFn() + '"></label><label class="fld">Invoice / ref<input name="ref"></label><label class="fld">Payment<select name="pay"><option value="paid">Paid now</option><option value="unpaid">Unpaid (on credit)</option></select></label><label class="fld">Paid from<select name="acct">' + s.accounts.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + '</option>'; }).join('') + '</select></label></div><div class="tw" style="margin-top:10px"><table class="tbl"><thead><tr><th>Material</th><th>Packs</th><th>Cost / pack</th><th class="n">Total</th><th></th></tr></thead><tbody id="plines">' + purRowHtml() + '</tbody></table></div><button type="button" class="btn sec sm" data-act="pAddLine" style="margin-top:8px">+ Add item</button><label class="fld" style="margin-top:10px"><span><input type="checkbox" name="upd"> Update material cost to these prices (creates new costing versions)</span></label><div class="info" id="ptot"></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn sec" data-act="closeModal">Cancel</button><button class="btn" type="submit">Save purchase</button></div></form>';
    UI.modal(h, { wide: true, noFocus: true });
  };
  V.purchaseRecalc = function () {
    var f = document.getElementById('pform'); if (!f) return; var tot = 0;
    f.querySelectorAll('.pline').forEach(function (r) { var m = matByName(r.querySelector('[name=mat]').value); var pc = r.querySelector('[name=pc]'); if (m && pc.value === '' && !pc.dataset.t) pc.placeholder = String(m.packCost); var t = (parseFloat(r.querySelector('[name=packs]').value) || 0) * (parseFloat(pc.value !== '' ? pc.value : (m ? m.packCost : 0)) || 0); tot += t; r.querySelector('.pt').textContent = U.money(t); });
    document.getElementById('ptot').innerHTML = '<b>Total ' + U.money(tot) + '</b>';
  };
  V.purchaseSave = function () {
    var s = st(), f = document.getElementById('pform'), items = [], errs = [];
    f.querySelectorAll('.pline').forEach(function (r) { var name = r.querySelector('[name=mat]').value.trim(); if (!name) return; var m = matByName(name); if (!m) { errs.push('"' + name + '" is not in Materials.'); return; } var packs = parseFloat(r.querySelector('[name=packs]').value), pcv = r.querySelector('[name=pc]').value, pc = pcv === '' ? m.packCost : parseFloat(pcv); if (!(packs > 0) || !(pc >= 0)) errs.push(name + ': check packs and cost.'); items.push({ matId: m.id, packs: packs, packCost: pc }); });
    if (!items.length) errs.push('Add at least one item.'); if (f.date.value > UI.todayFn()) errs.push('Date cannot be in the future.');
    if (errs.length) { document.getElementById('ferr').innerHTML = '<div class="err">' + errs.map(esc).join('<br>') + '</div>'; return; }
    var p = { id: U.uid('pu'), date: f.date.value, branchId: f.branch.value, supplierId: f.sup.value, ref: f.ref.value.trim(), items: items, payStatus: f.pay.value, paidDate: f.pay.value === 'paid' ? f.date.value : null, account: f.acct.value };
    if (p.ref && s.purchases.some(function (x) { return x.ref === p.ref && x.supplierId === p.supplierId; })) { document.getElementById('ferr').innerHTML = '<div class="err">This invoice / ref was already recorded for this supplier.</div>'; return; }
    var upd = f.upd.checked, th = s.settings.thresholds.costRisePct;
    var r = S.commit({ perm: 'purchase.create', module: 'purchases', action: 'created', entity: 'purchase ' + (p.ref || p.id), entityId: p.id, branchId: p.branchId, date: p.date, neu: p }, function (x) {
      x.purchases.push(p);
      items.forEach(function (it) { var m = E.mat(x, it.matId), pct = m.packCost ? (it.packCost - m.packCost) / m.packCost * 100 : 0;
        if (upd && Math.abs(pct) > 0.001) E.propagateMaterialCost(x, it.matId, it.packCost, p.date, x.user.name);
        else if (Math.abs(pct) >= th) { x.priceAlerts = x.priceAlerts.filter(function (a) { return a.matId !== it.matId; }); x.priceAlerts.push({ id: U.uid('pa'), matId: it.matId, name: m.name, pct: pct, oldCost: m.packCost, newCost: it.packCost, date: p.date }); } });
    });
    if (!r.ok) { document.getElementById('ferr').innerHTML = '<div class="err">' + esc(r.error) + '</div>'; return; } UI.closeModal(); UI.toast('Purchase saved - stock updated');
  };
})(typeof window !== 'undefined' ? window : globalThis);
