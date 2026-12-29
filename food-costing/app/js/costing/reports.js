// History reports. Snapshots are frozen when they are taken, so today's prices never rewrite the past.
import { rpc } from '../api.js';
import { h, field, addDays, fmtDateTime } from '../ui.js';
import { pct, peso, r2, select, exportBar, pager, full } from './shared.js';

const ch = (a, b) => (a == null || b == null || !Number(a) ? null : 100 * (b / a - 1));
const arrow = (p) => (p == null ? '—' : (p > 0.005 ? '▲ ' : p < -0.005 ? '▼ ' : '') + pct(Math.abs(p)));

export function render(c) {
  const d = c.d, f = c.f || (c.f = { kind: 'compare', from: addDays(d.today, -30), to: d.today, br: '', cat: '', q: '' }), bar = h('div', {}), out = h('div', { class: 'card' }), top = h('div', { class: 'card grid gap-2 grid-cols-2 lg:grid-cols-5' }); let data = [];
  const by = { br: (r) => !f.br || r.branch_id === f.br || r.branch === d.branch.get(f.br).label || (f.kind === 'prices' && !r.branch), cat: (r) => !f.cat || r.category === f.cat, q: (r) => !f.q || (r.product || r.name || '').toLowerCase().includes(f.q.toLowerCase()) };
  const rows = () => data.filter((r) => by.br(r) && (f.kind === 'prices' || by.cat(r)) && by.q(r));
  const R = {
    compare: ['Previous and current cost', async () => (await rpc('cost_compare', { p_date: f.from })).map((r) => { const i = d.item.get(r.item_id); return { ...r, product: full(i), category: i.category, branch: d.branch.get(r.branch_id).label }; }),
      [{ label: 'Product', key: 'product' }, { label: 'Branch', key: 'branch' }, { label: 'Cost then', num: true, render: (r) => peso(r.old_cost) }, { label: 'Cost now', num: true, render: (r) => peso(r.new_cost) }, { label: 'Change', num: true, render: (r) => arrow(ch(r.old_cost, r.new_cost)) }, { label: 'Price then', num: true, render: (r) => peso(r.old_price) }, { label: 'Price now', num: true, render: (r) => peso(r.new_price) }],
      (r) => ({ Product: r.product, Category: r.category, Branch: r.branch, 'Cost then': r2(r.old_cost), 'Cost now': r2(r.new_cost), 'Cost change %': r2(ch(r.old_cost, r.new_cost)), 'Price then': r2(r.old_price), 'Price now': r2(r.new_price) }), 'No saved cost that old. Pick a later date.'],
    history: ['Cost history of every product', () => rpc('cost_history', { p_from: f.from, p_to: f.to }),
      [{ label: 'When', render: (r) => fmtDateTime(r.taken_at) }, { label: 'Product', key: 'product' }, { label: 'Branch', key: 'branch' }, { label: 'Ingredients', num: true, render: (r) => peso(r.ingredient_cost) }, { label: 'Total cost', num: true, render: (r) => peso(r.production_cost) }, { label: 'Change', num: true, render: (r) => arrow(ch(r.previous_cost, r.production_cost)) }, { label: 'Price', num: true, render: (r) => peso(r.selling_price) }, { label: 'Why', key: 'reason' }],
      (r) => ({ When: fmtDateTime(r.taken_at), Product: r.product, Category: r.category, Branch: r.branch, Ingredients: r2(r.ingredient_cost), Packaging: r2(r.packaging_cost), Labor: r2(r.labor_cost), Overhead: r2(r.overhead_cost), 'Total cost': r2(r.production_cost), 'Previous cost': r2(r.previous_cost), 'Selling price': r2(r.selling_price), Why: r.reason }), 'No cost changes in this period.'],
    pricing: ['Selling price changes', async () => (await rpc('cost_history', { p_from: f.from, p_to: f.to })).filter((r) => r.previous_price != null && Number(r.previous_price) !== Number(r.selling_price)),
      [{ label: 'When', render: (r) => fmtDateTime(r.taken_at) }, { label: 'Product', key: 'product' }, { label: 'Branch', key: 'branch' }, { label: 'Previous price', num: true, render: (r) => peso(r.previous_price) }, { label: 'New price', num: true, render: (r) => peso(r.selling_price) }, { label: 'Change', num: true, render: (r) => arrow(ch(r.previous_price, r.selling_price)) }],
      (r) => ({ When: fmtDateTime(r.taken_at), Product: r.product, Branch: r.branch, 'Previous price': r2(r.previous_price), 'New price': r2(r.selling_price), 'Change %': r2(ch(r.previous_price, r.selling_price)) }), 'No selling price changed in this period.'],
    prices: ['Ingredient price changes', () => rpc('cost_price_history', { p_from: f.from, p_to: f.to }),
      [{ label: 'When', render: (r) => fmtDateTime(r.changed_at) }, { label: 'Ingredient', key: 'name' }, { label: 'Supplier', render: (r) => r.supplier || '—' }, { label: 'Branch', render: (r) => r.branch || 'All' }, { label: 'Previous', num: true, render: (r) => peso(r.old_price) }, { label: 'New', num: true, render: (r) => `${peso(r.new_price)} / ${Number(r.purchase_qty)} ${r.purchase_unit}` }, { label: 'Change per unit', num: true, render: (r) => arrow(r.pct == null ? null : Number(r.pct)) }],
      (r) => ({ When: fmtDateTime(r.changed_at), Ingredient: r.name, Supplier: r.supplier, Branch: r.branch || 'All', 'Previous price': r2(r.old_price), 'New price': r2(r.new_price), Quantity: Number(r.purchase_qty), Unit: r.purchase_unit, 'Change per unit %': r2(r.pct) }), 'No ingredient price changed in this period.'] };
  const draw = () => { const [title, , cols, exp, empty] = R[f.kind]; bar.replaceChildren(exportBar(`${f.kind}-${d.today}`, title, () => rows().map(exp))); out.replaceChildren(pager(rows(), cols, { empty })); };
  let seq = 0;
  const go = async () => { const n = ++seq; out.replaceChildren(h('span', { class: 'spinner' })); try { const x = await R[f.kind][1](); if (n === seq) { data = x; draw(); } } catch (e) { if (n === seq) out.replaceChildren(h('p', { class: 'text-red-700 font-semibold', role: 'alert' }, e.message)); } };
  const date = (k, l) => field(l, h('input', { class: 'input', type: 'date', value: f[k], onchange: (e) => { if (e.target.value) { f[k] = e.target.value; go(); } } }));
  const drawTop = () => top.replaceChildren(...[field('Report', select('Report', Object.entries(R).map(([k, v]) => [k, v[0]]), f.kind, (v) => { f.kind = v; drawTop(); go(); })), date('from', f.kind === 'compare' ? 'Compare today with' : 'From'), f.kind === 'compare' ? null : date('to', 'To'),
    field('Branch', select('Branch', [['', 'All'], ...d.branches.map((b) => [b.branch_id, b.label])], f.br, (v) => { f.br = v; draw(); })), f.kind === 'prices' ? null : field('Category', select('Category', [['', 'All'], ...d.categories.map((x) => [x, x])], f.cat, (v) => { f.cat = v; draw(); })), field('Search', h('input', { class: 'input', type: 'search', value: f.q, oninput: (e) => { f.q = e.target.value; draw(); } }))].filter(Boolean));
  drawTop(); c.show(top, bar, out); go();
}
