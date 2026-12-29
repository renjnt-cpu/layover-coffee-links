/* LAYOVER OS - UI helpers: tables (sort/expand/limit/export), forms, modals, charts, filters state. */
(function (root) {
  'use strict';
  var U = root.LOS.U, S = root.LOS.Store, E = root.LOS.E, esc = U.esc;
  var UI = { sort: {}, limit: {}, expanded: {}, tab: {}, cur: null, today: null };
  root.LOS.UI = UI;
  UI.todayFn = function () { return UI.today || U.todayStr(); };
  UI.st = function () { return S.state; };

  // ---- Global/shared filter state (one object shared by every module)
  UI.F = { preset: 'this_month', from: null, to: null, branch: 'all', product: 'all', category: 'all', staff: 'all', payment: 'all', orderType: 'all', expCat: 'all', supplier: 'all', status: 'all', payStatus: 'all', search: '' };
  UI.applyPreset = function (p) {
    UI.F.preset = p;
    if (p !== 'custom') { var r = U.presetRange(p, UI.todayFn()); UI.F.from = r[0]; UI.F.to = r[1]; }
  };
  UI.filt = function (extra) { return Object.assign({ from: UI.F.from, to: UI.F.to, branch: UI.F.branch, product: UI.F.product, category: UI.F.category, staff: UI.F.staff, payment: UI.F.payment, orderType: UI.F.orderType, expCat: UI.F.expCat, supplier: UI.F.supplier, status: UI.F.status, payStatus: UI.F.payStatus, search: UI.F.search }, extra || {}); };
  UI.rangeLabel = function () { return UI.F.from ? (UI.F.from === UI.F.to ? U.niceDate(UI.F.from) : U.niceDate(UI.F.from) + ' - ' + U.niceDate(UI.F.to)) : 'All time'; };
  UI.filterSummary = function (keys) {
    var st = S.state, p = [], F = UI.F; keys = keys || ['branch', 'product', 'category', 'staff', 'payment', 'expCat', 'supplier', 'status', 'search'];
    keys.forEach(function (k) {
      var v = F[k]; if (!v || v === 'all') return;
      var nm = k === 'branch' ? E.branchName(st, v) : k === 'product' ? E.nameOf(st.products, v) : k === 'category' ? E.nameOf(st.categories, v) : k === 'staff' ? E.nameOf(st.users, v) : k === 'payment' ? E.nameOf(st.payMethods, v) : k === 'expCat' ? E.nameOf(st.expCategories, v) : k === 'supplier' ? E.nameOf(st.suppliers, v) : v;
      p.push(k + ': ' + nm);
    });
    return p.join('; ') || 'none';
  };

  // ---- formatting
  UI.fmt = function (t, v) { if (typeof v === 'string' && t) return '<span class="mut">' + esc(v) + '</span>';
    if (v == null || v === '') return '';
    if (t === 'money') return U.money(v); if (t === 'num') return U.num(v, 0); if (t === 'num2') return U.num(v, 2); if (t === 'pct') return U.fmtPct(v);
    return esc(v);
  };
  UI.delta = function (cur, prev, invert) {
    var d = U.delta(cur, prev); if (d == null) return '<span class="mut">no comparison</span>';
    var good = invert ? d <= 0 : d >= 0; return '<span class="' + (good ? 'up' : 'dn') + '">' + (d >= 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(1) + '%</span>';
  };
  UI.kpi = function (label, value, sub, act, extra) { return '<button class="kpi" ' + (act ? 'data-act="' + act + '" ' : '') + (extra || '') + '><div class="l">' + esc(label) + '</div><div class="v">' + value + '</div><div class="d">' + (sub || '') + '</div></button>'; };
  UI.opts = function (list, sel, allLabel, idk, nameFn) {
    var h = allLabel ? '<option value="all">' + esc(allLabel) + '</option>' : '';
    list.forEach(function (x) { var id = idk ? x[idk] : x.id, nm = nameFn ? nameFn(x) : x.name; h += '<option value="' + esc(id) + '"' + (String(id) === String(sel) ? ' selected' : '') + '>' + esc(nm) + '</option>'; });
    return h;
  };

  // ---- Tables. cols: [{h, v:(r)=>raw, f:(r)=>html, t:'money'|'num'|'pct', sum:true, n:true, noSort}]
  UI.table = function (id, cols, rows, o) {
    o = o || {}; var sort = UI.sort[id] || o.defSort || null, lim = UI.limit[id] || o.limit || 100;
    var data = rows.slice();
    if (sort) { var c = cols[sort.k]; if (c) data.sort(function (a, b) { var x = c.v(a), y = c.v(b); if (x == null) x = ''; if (y == null) y = ''; var r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)); return sort.dir === 'desc' ? -r : r; }); }
    var h = '<div class="tw"><table class="tbl" id="t_' + id + '"><thead><tr>' + (o.expand ? '<th></th>' : '');
    cols.forEach(function (c, i) { var arrow = sort && sort.k === i ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''; h += '<th class="' + (c.t || c.n ? 'n' : '') + '"' + (c.noSort ? '' : ' data-act="sort" data-t="' + id + '" data-k="' + i + '"') + '>' + esc(c.h) + arrow + '</th>'; });
    if (o.actions) h += '<th></th>'; h += '</tr></thead><tbody>';
    if (!data.length) h += '<tr><td colspan="' + (cols.length + 2) + '" class="mut" style="padding:18px;text-align:center">' + esc(o.empty || 'No records for the selected filters.') + '</td></tr>';
    data.slice(0, lim).forEach(function (r, ri) {
      var key = id + ':' + (o.key ? o.key(r) : ri), open = UI.expanded[key];
      h += '<tr class="trow">' + (o.expand ? '<td data-l=""><button class="x" data-act="expand" data-key="' + esc(key) + '" aria-expanded="' + !!open + '" aria-label="Expand">' + (open ? '▾' : '▸') + '</button></td>' : '');
      cols.forEach(function (c) { h += '<td data-l="' + esc(c.h) + '" class="' + (c.t || c.n ? 'n' : '') + '">' + (c.f ? c.f(r) : UI.fmt(c.t, c.v(r))) + '</td>'; });
      if (o.actions) h += '<td style="white-space:nowrap">' + o.actions(r) + '</td>';
      h += '</tr>';
      if (o.expand && open) h += '<tr class="sub"><td colspan="' + (cols.length + 2) + '">' + o.expand(r) + '</td></tr>';
    });
    h += '</tbody>';
    if (o.foot !== false && rows.length && cols.some(function (c) { return c.sum; })) {
      h += '<tfoot><tr>' + (o.expand ? '<td></td>' : '');
      cols.forEach(function (c, i) { var v = c.sum ? UI.colTotal(c, rows) : null; h += '<td class="' + (c.t || c.n ? 'n' : '') + '" data-l="' + esc(c.h) + '">' + (c.sum ? UI.fmt(c.t, v) : (i === 0 ? 'Total (' + rows.length + ')' : '')) + '</td>'; });
      if (o.actions) h += '<td></td>'; h += '</tr></tfoot>';
    }
    h += '</table></div>';
    if (rows.length > lim) h += '<div class="row" style="margin-top:8px"><span class="mut">Showing ' + lim + ' of ' + rows.length + ' (totals include all rows)</span><button class="btn sec sm" data-act="more" data-t="' + id + '">Show more</button></div>';
    // export dataset = all rows in current sort, raw values
    if (o.export !== false) UI.setExport(o.title || id, cols, data);
    return h;
  };
  // A column with any "Not ready" row has no honest total, so it is left out instead of shown as zero.
  UI.colTotal = function (c, rows) { if (c.sumFn) return c.sumFn(rows); var vs = rows.map(c.v); return vs.some(function (v) { return typeof v === 'string'; }) ? 'Not ready' : U.sum(vs, function (v) { return +v || 0; }); };
  UI.setExport = function (title, cols, rows) {
    var head = cols.map(function (c) { return c.h; }), body = rows.map(function (r) { return cols.map(function (c) { var v = c.xv ? c.xv(r) : c.v(r); return v == null ? '' : (typeof v === 'number' ? U.r2(v) : v); }); });
    if (cols.some(function (c) { return c.sum; })) body.push(cols.map(function (c, i) { var tv = c.sum ? UI.colTotal(c, rows) : null; return c.sum ? (typeof tv === 'string' ? tv : U.r2(tv)) : (i === 0 ? 'TOTAL' : ''); }));
    UI.exp = UI.exp || []; UI.exp.push({ title: title, head: head, rows: body });
  };

  // ---- Charts (inline SVG/CSS)
  UI.bars = function (pts, o) { // pts [{label,value,part}]
    o = o || {}; var max = Math.max.apply(null, pts.map(function (p) { return p.value; }).concat([1]));
    return '<div class="bars" role="img" aria-label="' + esc(o.label || 'bar chart') + '">' + pts.map(function (p) { return '<div class="b ' + (p.part ? 'part' : '') + '" style="height:' + Math.max(p.value / max * 100, p.value > 0 ? 2 : 0) + '%" data-tip="' + esc(p.label + ': ' + U.money(p.value) + (p.part ? ' (incomplete)' : '')) + '"></div>'; }).join('') + '</div><div class="tip" aria-live="polite">&nbsp;</div><div class="row mut" style="justify-content:space-between;font-size:11px"><span>' + esc(pts.length ? pts[0].label : '') + '</span><span>' + esc(pts.length ? pts[pts.length - 1].label : '') + '</span></div>';
  };
  // Horizontal bars with the value written beside each one: readable on a phone without hovering. rows [{label,value,note,act}]
  UI.hbars = function (rows, o) {
    o = o || {}; var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1])), tot = U.sum(rows, function (r) { return r.value; });
    return '<div class="hbars">' + rows.map(function (r) { return '<div class="hb" title="' + esc(r.label + ': ' + U.money(r.value)) + '"><span class="hl">' + (r.html || esc(r.label)) + '</span><span class="ht"><i style="width:' + Math.max(r.value / max * 100, r.value > 0 ? 1 : 0) + '%"></i></span><span class="hv">' + U.moneyShort(r.value) + (o.share === false ? '' : ' <span class="mut">' + U.pct(r.value, tot, 0) + '</span>') + (r.note ? ' <span class="mut">' + r.note + '</span>' : '') + '</span></div>'; }).join('') + '</div>';
  };
  UI.hbar = function (pct) { return '<div class="hbar"><i style="width:' + Math.min(100, Math.max(0, pct || 0)) + '%"></i></div>'; };

  // ---- Modals & forms
  UI.modal = function (html, o) {
    o = o || {}; UI.closeModal(); var d = document.createElement('div'); d.className = 'modal-bg'; d.id = 'modalBg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div class="modal ' + (o.wide ? 'wide' : '') + '">' + html + '</div>'; document.body.appendChild(d); document.body.style.overflow = 'hidden';
    var f = d.querySelector('input,select,textarea,button'); if (f && !o.noFocus) f.focus(); return d;
  };
  UI.closeModal = function () { var d = document.getElementById('modalBg'); if (d) d.remove(); document.body.style.overflow = ''; UI.formHandler = null; };
  UI.toast = function (msg, bad) { var t = document.createElement('div'); t.className = 'toast ' + (bad ? 'bad' : ''); t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, bad ? 5000 : 2600); };
  UI.field = function (f, val) {
    var id = 'f_' + f.k, v = val == null ? (f.def == null ? '' : f.def) : val, lab = '<label class="fld ' + (f.full ? 'full' : '') + '" for="' + id + '">' + esc(f.label) + (f.req ? ' *' : '');
    if (f.type === 'select') return lab + '<select id="' + id + '" name="' + f.k + '"' + (f.req ? ' required' : '') + '>' + (f.blank ? '<option value="">' + esc(f.blank) + '</option>' : '') + f.opts.map(function (o) { return '<option value="' + esc(o.v) + '"' + (String(o.v) === String(v) ? ' selected' : '') + '>' + esc(o.l) + '</option>'; }).join('') + '</select></label>';
    if (f.type === 'textarea') return lab + '<textarea id="' + id + '" name="' + f.k + '" rows="2">' + esc(v) + '</textarea></label>';
    if (f.type === 'checkbox') return '<label class="fld ' + (f.full ? 'full' : '') + '"><span><input type="checkbox" name="' + f.k + '"' + (v ? ' checked' : '') + '> ' + esc(f.label) + '</span></label>';
    return lab + '<input id="' + id + '" name="' + f.k + '" type="' + (f.type || 'text') + '" value="' + esc(v) + '"' + (f.type === 'number' ? ' step="' + (f.step || 'any') + '" inputmode="decimal"' : '') + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '') + (f.req ? ' required' : '') + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : '') + '></label>';
  };
  // openForm(title, fields, values, onSubmit(vals) -> error string | null, {submit, wide, note})
  UI.openForm = function (title, fields, values, onSubmit, o) {
    o = o || {}; values = values || {};
    var html = '<h3>' + esc(title) + '</h3>' + (o.note ? '<div class="info">' + o.note + '</div>' : '') + '<form id="mform" novalidate><div id="ferr"></div><div class="fg">' + fields.map(function (f) { return UI.field(f, values[f.k]); }).join('') + '</div><div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn sec" data-act="closeModal">Cancel</button><button class="btn" type="submit">' + esc(o.submit || 'Save') + '</button></div></form>';
    UI.modal(html, o);
    UI.formHandler = function () {
      var form = document.getElementById('mform'), vals = {}, errs = [];
      fields.forEach(function (f) {
        var el = form.elements[f.k]; if (!el) return; var v = f.type === 'checkbox' ? el.checked : el.value;
        if (f.type === 'number') v = v === '' ? null : parseFloat(v);
        if (f.req && (v === '' || v == null || (f.type === 'number' && isNaN(v)))) errs.push(f.label + ' is required.');
        if (f.type === 'number' && v != null && f.min != null && v < f.min) errs.push(f.label + ' must be at least ' + f.min + '.');
        vals[f.k] = typeof v === 'string' ? v.trim() : v;
      });
      var e2 = errs.length ? errs.join(' ') : onSubmit(vals);
      if (e2) { document.getElementById('ferr').innerHTML = '<div class="err" role="alert">' + esc(e2) + '</div>'; return; }
      UI.closeModal();
    };
  };
  UI.confirm = function (msg, onYes, o) {
    o = o || {}; UI.modal('<h3>' + esc(o.title || 'Please confirm') + '</h3><p>' + esc(msg) + '</p>' + (o.reason ? '<label class="fld">Reason (required)<input id="creason"></label><div id="ferr"></div>' : '') + '<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn ' + (o.danger ? 'bad' : '') + '" id="cyes">' + esc(o.yes || 'Confirm') + '</button></div>');
    document.getElementById('cyes').onclick = function () { var r = ''; if (o.reason) { r = document.getElementById('creason').value.trim(); if (!r) { document.getElementById('ferr').innerHTML = '<div class="err">A reason is required.</div>'; return; } } UI.closeModal(); onYes(r); };
  };

  // ---- Export / print
  UI.exportName = function (ext) { return (S.state.settings.business + '_' + (UI.cur ? UI.cur.title : 'report') + '_' + (UI.F.from || 'all') + '_' + (UI.F.to || 'time') + '.' + ext).replace(/\s+/g, '-'); };
  // Shown on screen, in print and in exports whenever profit figures would be incomplete.
  UI.profitNote = function () {
    var f = UI.filt(), r = E.readiness(S.state, f); if (r.profitReady) return '';
    return 'Profit is not final: ' + (r.cogsReady ? '' : 'only ' + U.fmtPct(r.costedPct, 0) + ' of these sales have a recipe cost') + (!r.cogsReady && !r.hasOpex ? ' and ' : '') + (r.hasOpex ? '' : 'no operating expenses are recorded for this period') + '.';
  };
  UI.metaRows = function (title) {
    return [[S.state.settings.business], [title], ['Branch', UI.F.branch === 'all' ? 'All branches' : E.branchName(S.state, UI.F.branch)], ['Date range', UI.rangeLabel()], ['Generated', U.todayStr() + ' ' + U.nowTime() + ' (' + U.TZ + ')'], ['Filters', UI.filterSummary()]].concat(UI.profitNote() ? [['Note', UI.profitNote()]] : [], [[]]);
  };
  UI.exportCSV = function () {
    if (!UI.exp || !UI.exp.length) return UI.toast('Nothing to export here.', true);
    var rows = UI.metaRows(UI.cur.title); UI.exp.forEach(function (t, i) { if (UI.exp.length > 1) rows.push([t.title]); rows.push(t.head); t.rows.forEach(function (r) { rows.push(r); }); rows.push([]); });
    U.download(UI.exportName('csv'), '﻿' + U.toCSV(rows), 'text/csv;charset=utf-8');
  };
  UI.exportXLSX = function () {
    if (!UI.exp || !UI.exp.length) return UI.toast('Nothing to export here.', true);
    var sheets = [{ name: 'Report info', boldHeader: false, rows: UI.metaRows(UI.cur.title) }]; UI.exp.forEach(function (t) { sheets.push({ name: t.title, rows: [t.head].concat(t.rows) }); });
    U.download(UI.exportName('xlsx'), U.xlsx(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  UI.printHead = function (title) {
    return '<div class="print-head"><h2 style="margin:0">' + esc(S.state.settings.business) + '</h2><div><b>' + esc(title) + '</b></div><div>Branch: ' + esc(UI.F.branch === 'all' ? 'All branches' : E.branchName(S.state, UI.F.branch)) + ' &middot; Date range: ' + esc(UI.rangeLabel()) + ' &middot; Generated: ' + esc(U.todayStr() + ' ' + U.nowTime()) + '</div><div>Filters: ' + esc(UI.filterSummary()) + '</div></div>';
  };
  UI.exportBar = function () { return '<div class="row no-print" style="margin:0 0 10px"><button class="btn sec sm" data-act="exp" data-w="csv">CSV</button><button class="btn sec sm" data-act="exp" data-w="xlsx">Excel (XLSX)</button><button class="btn sec sm" data-act="exp" data-w="print">Print / PDF</button></div>'; };

  UI.empty = function (msg, actLabel, act) { return '<div class="card" style="text-align:center;padding:26px"><p class="mut">' + esc(msg) + '</p>' + (act ? '<button class="btn" data-act="' + act + '">' + esc(actLabel) + '</button>' : '') + '</div>'; };
  UI.tabs = function (id, list, cur) { return '<div class="tabs" role="tablist">' + list.map(function (t) { return '<button role="tab" class="' + (t[0] === cur ? 'on' : '') + '" data-act="tab" data-t="' + id + '" data-v="' + t[0] + '">' + esc(t[1]) + '</button>'; }).join('') + '</div>'; };
  UI.drill = function (label, mod, filters) { return '<a href="#" data-act="drill" data-mod="' + mod + '" data-fl=\'' + esc(JSON.stringify(filters || {})) + '\'>' + label + '</a>'; };
})(typeof window !== 'undefined' ? window : globalThis);
