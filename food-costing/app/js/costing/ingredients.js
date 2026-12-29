// Ingredients and packaging: prices, yield, wastage, branch prices, price history.
import { rpc } from '../api.js';
import { h, table, field, badge, fmtDate, fmtDateTime, section } from '../ui.js';
import { UNITS, pct, peso, unitCost, r2, uniq, select, btn, bind, debounce, exportBar, pager, link, filters, full } from './shared.js';

const day = (ts) => fmtDate(new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }));

export function render(c) {
  const d = c.d, f = c.f || (c.f = { q: '', cat: '', kind: '', arch: '' }), out = h('div', { class: 'card' });
  const rows = () => d.ingredients.filter((i) => i.is_archived === (f.arch === '1') && (!f.kind || i.kind === f.kind) && (!f.cat || i.category === f.cat) && (!f.q || [i.name, i.supplier, i.category].join(' ').toLowerCase().includes(f.q.toLowerCase())));
  const change = (i) => { const p = d.price_changes.find((x) => x.ingredient_id === i.id && !x.branch_id && x.pct != null); return p ? Number(p.pct) : null; };
  const costCell = (i) => {
    const v = d.branches.map((b) => i.costs[b.branch_id]);
    if (v.every((x) => x.unit_cost === v[0].unit_cost)) return `${unitCost(v[0].unit_cost)} / ${v[0].unit}`;
    return d.branches.map((b, n) => h('div', {}, h('span', { class: 'hint' }, b.label.replace('Layover ', '') + ' '), `${unitCost(v[n].unit_cost)} / ${v[n].unit}`));
  };
  const cols = [
    { label: 'Name', render: (i) => [link(i.name, () => edit(c, i)), h('div', { class: 'hint' }, [i.kind === 'packaging' ? 'Packaging' : i.category, i.supplier].filter(Boolean).join(' · '))] },
    { label: 'Bought at', num: true, render: (i) => (i.purchase_price == null ? badge('No price', 'yellow') : `${peso(i.purchase_price)} / ${Number(i.purchase_qty)} ${i.purchase_unit}`) },
    { label: 'Usable', num: true, render: (i) => pct(Number(i.yield_pct) * (1 - i.wastage_pct / 100)) }, { label: 'Cost per usable unit', num: true, render: costCell },
    { label: 'Previous price', num: true, render: (i) => peso(i.previous_price) },
    { label: 'Change', num: true, render: (i) => { const p = change(i); return p == null ? '—' : h('span', { style: p > 0 ? 'color:' + d.settings.color_bad : p < 0 ? 'color:' + d.settings.color_good : null }, (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + pct(Math.abs(p))); } },
    { label: 'Price updated', render: (i) => (i.price_updated_at ? day(i.price_updated_at) : '—') }, { label: 'Used in', num: true, key: 'used_in' }];
  const draw = () => out.replaceChildren(pager(rows(), cols, { empty: f.arch ? 'Nothing archived.' : 'No ingredients here. Add one, or bring in a spreadsheet from the Import tab.' }));
  const set = (k) => (v) => { f[k] = v; draw(); };
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Name or supplier', value: f.q, oninput: (e) => set('q')(e.target.value) });
  draw();
  c.show(h('div', { class: 'flex gap-2 flex-wrap justify-between' }, btn('Add ingredient or packaging', async () => edit(c, { kind: 'ingredient', purchase_qty: 1, purchase_unit: 'kg', yield_pct: 100, wastage_pct: 0, overrides: [] }), 'btn-primary'),
    exportBar('ingredients-' + d.today, 'Ingredient costs', () => rows().map((i) => ({ Name: i.name, Type: i.kind, Category: i.category, Supplier: i.supplier, 'Purchase price': r2(i.purchase_price), Quantity: Number(i.purchase_qty), Unit: i.purchase_unit, 'Yield %': Number(i.yield_pct), 'Wastage %': Number(i.wastage_pct),
      ...Object.fromEntries(d.branches.map((b) => [`Cost per unit: ${b.label}`, i.costs[b.branch_id].unit_cost == null ? '' : Math.round(i.costs[b.branch_id].unit_cost * 10000) / 10000])), 'Costed per': i.costs[d.branches[0].branch_id].unit, 'Previous price': r2(i.previous_price), 'Price updated': i.price_updated_at ? day(i.price_updated_at) : '' })))),
    filters(['Search', q], ['Type', select('Type', [['', 'All'], ['ingredient', 'Ingredients'], ['packaging', 'Packaging']], f.kind, set('kind'))], ['Category', select('Category', [['', 'All'], ...uniq(d.ingredients.map((i) => i.category)).map((x) => [x, x])], f.cat, set('cat'))], ['Show', select('Show', [['', 'Active'], ['1', 'Archived']], f.arch, set('arch'))]), out);
}

function edit(c, src) {
  const d = c.d, o = { ...src }, isNew = !o.id;
  o.branches = d.branches.map((b) => ({ branch_id: b.branch_id, ...(src.overrides || []).find((x) => x.branch_id === b.branch_id) }));
  const live = h('div', { class: 'card space-y-3', 'aria-live': 'polite' }), packRow = h('div', { class: 'grid gap-3 grid-cols-2' }), hist = h('div', {});
  const payload = () => { const { costs, overrides, used_in, ...p } = o; return p; };
  let seq = 0;
  const preview = async () => {
    const n = ++seq;
    if (!o.name) { live.replaceChildren(h('p', { class: 'muted' }, 'Enter a name and price to see the cost.')); return; }
    try {
      const r = await rpc('cost_ingredient_save', { p: payload(), p_dry: true }); if (n !== seq) return;
      const eg = { g: [100, 'g'], ml: [100, 'ml'], pcs: [1, 'pc'], packs: [1, 'pack'] };
      live.replaceChildren(h('h2', { class: 'font-extrabold' }, 'Cost per usable unit'),
        h('div', { class: 'grid gap-3 sm:grid-cols-2' }, r.costs.map((x) => h('div', {}, h('div', { class: 'hint font-bold' }, d.branch.get(x.branch_id).label), h('div', { class: 'kpi' }, unitCost(x.unit_cost), h('span', { class: 'text-sm font-bold' }, ' / ' + x.unit)),
          x.unit_cost == null ? h('div', { class: 'hint' }, 'Add a purchase price.') : h('div', { class: 'hint' }, `${eg[x.unit][0]} ${eg[x.unit][1]} in a recipe costs ${unitCost(x.unit_cost * eg[x.unit][0])}. Usable: ${Number(x.usable_qty).toLocaleString('en-PH')} ${x.unit}.`)))),
        !isNew ? h('div', {}, h('h3', { class: 'font-bold mb-1' }, r.impact.length ? `Saving this changes ${new Set(r.impact.map((x) => x.item_id)).size} product(s)` : 'No product cost changes'), r.impact.length ? table([
          { label: 'Product', render: full }, { label: 'Branch', render: (x) => d.branch.get(x.branch_id).label }, { label: 'Cost now', num: true, render: (x) => peso(x.old_cost) }, { label: 'After', num: true, render: (x) => peso(x.new_cost) },
          { label: 'Food cost', num: true, render: (x) => `${pct(x.old_food_pct)} → ${pct(x.new_food_pct)}` }, { label: 'Price to hit target', num: true, render: (x) => peso(x.suggested_price) }], r.impact.slice(0, 40)) : null) : '');
    } catch (e) { if (n === seq) live.replaceChildren(h('p', { class: 'text-red-700 font-semibold', role: 'alert' }, e.message)); }
  };
  const p = debounce(preview), I = (k, a) => bind(o, k, p, a), N = (k, a) => I(k, { num: true, ...a });
  const drawPack = () => packRow.replaceChildren(...(o.purchase_unit === 'packs' ? [field('Contents of one pack', N('pack_size')), field('Contents unit', select('Contents unit', UNITS.slice(0, 5).map((u) => [u, u]), o.pack_unit || (o.pack_unit = 'pcs'), (v) => { o.pack_unit = v; p(); }))] : []));
  drawPack();
  const save = btn(isNew ? 'Add' : 'Save changes', async () => { await rpc('cost_ingredient_save', { p: payload() }); await c.reload('Saved. All affected products were updated.'); }, 'btn-primary');
  c.show(link('← Back to ingredients', () => render(c)), h('h2', { class: 'text-xl font-extrabold' }, isNew ? 'New ingredient or packaging' : src.name),
    h('div', { class: 'grid gap-4 lg:grid-cols-2' }, h('div', { class: 'card space-y-3' },
      h('div', { class: 'grid gap-3 grid-cols-2' }, field('Name', I('name')), field('Type', select('Type', [['ingredient', 'Ingredient'], ['packaging', 'Packaging']], o.kind, (v) => { o.kind = v; p(); })), field('Category', I('category', { list: 'ing-cats' })), field('Supplier', I('supplier', { list: 'ing-sup' }))),
      h('datalist', { id: 'ing-cats' }, uniq(d.ingredients.map((i) => i.category)).map((x) => h('option', { value: x }))), h('datalist', { id: 'ing-sup' }, uniq(d.ingredients.map((i) => i.supplier)).map((x) => h('option', { value: x }))),
      h('div', { class: 'grid gap-3 grid-cols-3' }, field('Purchase price (₱)', N('purchase_price')), field('Quantity', N('purchase_qty')), field('Unit', select('Unit', UNITS.map((u) => [u, u]), o.purchase_unit, (v) => { o.purchase_unit = v; if (v !== 'packs') { o.pack_size = null; o.pack_unit = null; } drawPack(); p(); }))), h('p', { class: 'hint' }, 'Include delivery in the price if you pay for it.'), packRow,
      h('div', { class: 'grid gap-3 grid-cols-2' }, field('Usable yield %', N('yield_pct', { max: '100' }), 'What is left after peeling, trimming or cooking'), field('Wastage %', N('wastage_pct', { max: '99.9' }), 'Spoiled or spilled. Do not repeat loss already in the yield')),
      field('Grams per ml (optional)', N('g_per_ml'), 'Only if you buy by volume and measure by weight, or the reverse. Milk is about 1.03'),
      h('details', { open: (src.overrides || []).length > 0 }, h('summary', { class: 'font-bold', style: 'min-height:2.75rem;cursor:pointer' }, 'Different at a branch'), h('p', { class: 'hint mb-2' }, 'Leave blank to use the values above.'),
        o.branches.map((b) => h('div', { class: 'mb-3' }, h('div', { class: 'font-bold text-sm' }, d.branch.get(b.branch_id).label), h('div', { class: 'grid gap-2 grid-cols-2' }, field('Price (₱)', bind(b, 'purchase_price', p, { num: true })), field('Supplier', bind(b, 'supplier', p)), field('Yield %', bind(b, 'yield_pct', p, { num: true })), field('Wastage %', bind(b, 'wastage_pct', p, { num: true })))))),
      field('Notes', I('notes')),
      h('div', { class: 'flex gap-2 flex-wrap' }, save, isNew ? null : btn(o.is_archived ? 'Restore' : 'Archive', async () => { await rpc('cost_ingredient_archive', { p_id: o.id, p_archive: !o.is_archived }); await c.reload(o.is_archived ? 'Restored.' : 'Archived.'); }))), live), hist);
  preview();
  if (!isNew) rpc('cost_price_history', { p_ingredient: o.id }).then((rows) => hist.replaceChildren(section('Price history', h('div', { class: 'card' }, table([
    { label: 'When', render: (x) => fmtDateTime(x.changed_at) }, { label: 'Branch', render: (x) => x.branch || 'All branches' }, { label: 'Previous', num: true, render: (x) => peso(x.old_price) }, { label: 'New', num: true, render: (x) => `${peso(x.new_price)} / ${Number(x.purchase_qty)} ${x.purchase_unit}` }, { label: 'Change per unit', num: true, render: (x) => pct(x.pct) }], rows, { empty: 'No price recorded yet.' })))), (e) => hist.replaceChildren(e.message));
}
