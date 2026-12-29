// Products and reusable sub-recipes share one editor. The panel on the right is the server's own answer for the recipe as typed.
import { rpc } from '../api.js';
import { h, table, field, badge } from '../ui.js';
import { UNITS, pct, peso, unitCost, r2, uniq, select, btn, bind, debounce, exportBar, pager, link, filters, full, pill } from './shared.js';

export function render(c) {
  const d = c.d, sub = c.tab === 'subs', f = c.f || (c.f = { q: '', cat: '', br: d.branches[0].branch_id, st: '' }), out = h('div', { class: 'card' });
  const econ = new Map(d.econ.map((e) => [e.item_id + e.branch_id, e])), sc = new Map(d.subs.map((e) => [e.item_id + e.branch_id, e]));
  const rows = () => d.items.filter((i) => (i.kind === 'sub') === sub && i.is_archived === (f.st === 'archived') && (!f.cat || i.category === f.cat) && (!f.q || [full(i), i.code, i.category].join(' ').toLowerCase().includes(f.q.toLowerCase())))
    .map((i) => ({ i, e: sub ? sc.get(i.id + f.br) : econ.get(i.id + f.br) })).filter((r) => sub || f.st === 'archived' || (r.e && (!f.st || r.e.status === f.st || (f.st === 'below' && r.e.below_margin))));
  const E = (k, fmt) => (r) => fmt(r.e && r.e[k]);
  const name = { label: 'Name', render: (r) => [link(full(r.i), () => open(c, r.i)), h('div', { class: 'hint', style: 'min-width:9rem' }, [r.i.category, r.i.branch_id ? d.branch.get(r.i.branch_id).label + ' only' : null].filter(Boolean).join(' · '))] };
  const cols = sub ? [name, { label: 'Makes', num: true, render: (r) => `${Number(r.i.yield_qty)} ${r.i.yield_unit}` }, { label: 'Lines', num: true, render: (r) => r.i.line_count }, { label: 'Cost per unit', num: true, render: (r) => (r.e && r.e.cost != null ? `${unitCost(r.e.cost)} / ${r.i.yield_unit}` : badge((r.e && r.e.missing[0]) || 'Archived', 'yellow')) }]
    : [name, { label: 'Status', render: (r) => (r.e ? pill(r.e, d.settings) : badge('Archived')) }, { label: 'Price', num: true, render: E('price', peso) }, { label: 'Ingredients', num: true, render: E('ingredient_cost', peso) }, { label: 'Total cost', num: true, render: E('production_cost', peso) },
      { label: 'Food cost', num: true, render: E('food_pct', pct) }, { label: 'Gross profit', num: true, render: E('gross_profit', peso) }, { label: 'Contribution', num: true, render: (r) => (r.e && r.e.contribution != null ? `${peso(r.e.contribution)} (${pct(r.e.contribution_pct)})` : '—') }, { label: 'Price to hit target', num: true, render: E('suggested_price', peso) }];
  const draw = () => out.replaceChildren(pager(rows(), cols, { empty: sub ? 'No sub-recipes yet. Use them for syrups, sauces, coffee bases, dessert mixtures and patties you make in batches.' : 'No products match.' }));
  const set = (k) => (v) => { f[k] = v; draw(); };
  draw();
  c.show(h('div', { class: 'flex gap-2 flex-wrap justify-between' }, h('div', { class: 'flex gap-2 flex-wrap' }, btn(sub ? 'New sub-recipe' : 'New product', async () => edit(c, { kind: sub ? 'sub' : 'product', category: sub ? 'Sub-recipe' : null, yield_qty: 1, yield_unit: sub ? 'g' : 'pcs', lines: [], branches: [], prices: [] }), 'btn-primary'),
      !sub && d.menu_unlinked ? btn(`Bring in ${d.menu_unlinked} menu products`, async () => { const n = await rpc('cost_sync_menu'); await c.reload(`${n} products brought in with their menu prices.`); }) : null),
    exportBar(`${sub ? 'sub-recipes' : 'product-costing'}-${d.today}`, `${sub ? 'Sub-recipe costs' : 'Product costing'}: ${d.branch.get(f.br).label}`, () => rows().map((r) => (sub ? { Name: r.i.name, Yield: Number(r.i.yield_qty), Unit: r.i.yield_unit, 'Cost per unit': r.e && r.e.cost != null ? Math.round(r.e.cost * 10000) / 10000 : '' } : productRow(d, r.i, r.e))))),
    filters(['Search', h('input', { class: 'input', type: 'search', placeholder: 'Name or code', value: f.q, oninput: (e) => set('q')(e.target.value) })], ['Branch', select('Branch', d.branches.map((b) => [b.branch_id, b.label]), f.br, set('br'))],
      ['Category', select('Category', [['', 'All'], ...uniq(d.items.filter((i) => (i.kind === 'sub') === sub).map((i) => i.category)).map((x) => [x, x])], f.cat, set('cat'))], ['Status', select('Status', sub ? [['', 'Active'], ['archived', 'Archived']] : [['', 'All active'], ['bad', 'Critical or losing'], ['warn', 'Close to or above target'], ['good', 'Within target'], ['below', 'Below target margin'], ['incomplete', 'Needs costing'], ['archived', 'Archived']], f.st, set('st'))]), out);
}

export function productRow(d, i, e) {
  e = e || {};
  return { Product: full(i), Category: i.category, 'Selling price': r2(e.price), Ingredients: r2(e.ingredient_cost), Packaging: r2(e.packaging_cost), Labor: r2(e.labor_cost), Overhead: r2(e.overhead_cost), 'Total cost': r2(e.production_cost), 'Gross profit': r2(e.gross_profit), 'Food cost %': r2(e.food_pct), 'Gross margin %': r2(e.gross_margin_pct), Contribution: r2(e.contribution), 'Contribution %': r2(e.contribution_pct), 'Price to hit target': r2(e.suggested_price) };
}

async function open(c, i) { edit(c, await rpc('cost_item_get', { p_id: i.id })); }

function edit(c, o) {
  const d = c.d, isNew = !o.id, sub = o.kind === 'sub', title = isNew ? (sub ? 'New sub-recipe' : 'New product') : full(o), lines = h('div', { class: 'space-y-2' }), live = h('div', { class: 'space-y-3', 'aria-live': 'polite' }), wasArchived = o.is_archived;
  const br = d.branches.map((b) => (o.branches.find((x) => x.branch_id === b.branch_id) || o.branches[o.branches.push({ branch_id: b.branch_id, is_sold: true }) - 1]));
  const priceCell = (ch, b) => o.prices.find((x) => x.channel_id === ch && (x.branch_id || null) === b) || o.prices[o.prices.push({ channel_id: ch, branch_id: b, price: null }) - 1];
  let seq = 0, costs = [];
  const payload = () => { const { menu_price, ...p } = o; return { ...p, lines: o.lines.filter((l) => l.ingredient_id || l.sub_id) }; };
  const preview = async () => {
    const n = ++seq;
    if (!o.name) { live.replaceChildren(h('div', { class: 'card muted' }, 'Enter a name to see the costing.')); return; }
    const kept = o.lines.filter((l) => l.ingredient_id || l.sub_id);
    if (kept.some((l) => l.qty == null)) { live.replaceChildren(h('div', { class: 'card muted' }, 'Enter a quantity on every line.')); return; }
    try {
      const r = await rpc('cost_item_save', { p: payload(), p_dry: true }); if (n !== seq) return;
      costs.forEach((el, k) => { const at = kept.indexOf(o.lines[k]) + 1; const v = r.lines.filter((x) => x.sort === at); el.replaceChildren(at && v.length ? (v[0].missing ? h('span', { class: 'text-amber-800' }, v[0].missing) : [...new Set(v.map((x) => peso(x.cost)))].join(' / ')) : ''); });
      const row = (l, v, cls) => h('div', { class: 'flex justify-between gap-3 py-1 ' + (cls || '') }, h('span', {}, l), h('span', { class: 'tabular-nums font-bold' }, v));
      live.replaceChildren(...d.branches.map((b) => {
        const e = r.econ.find((x) => x.branch_id === b.branch_id && d.channel.get(x.channel_id).code === 'walk_in'), k = r.costs.find((x) => x.branch_id === b.branch_id);
        const head = h('div', { class: 'flex justify-between items-center gap-2 mb-1' }, h('h3', { class: 'font-extrabold' }, b.label), e ? pill(e, d.settings) : null);
        if (k.missing.length) return h('div', { class: 'card' }, head, h('p', { class: 'text-sm text-amber-800 font-semibold' }, 'Still needed: ' + k.missing.join('; ') + '.'));
        if (sub) return h('div', { class: 'card' }, head, row('Cost per ' + o.yield_unit, unitCost(k.ingredient_cost), 'text-lg'), row('Whole batch', peso(k.ingredient_cost * (o.yield_qty || 1))));
        if (!e) return h('div', { class: 'card muted' }, head, 'Not sold at this branch.');
        const chan = r.econ.filter((x) => x.branch_id === b.branch_id && Number(d.channel.get(x.channel_id).commission_pct) > 0);
        return h('div', { class: 'card text-sm' }, head, row('Ingredients', peso(e.ingredient_cost)), row('Packaging', peso(e.packaging_cost)), row('Direct labor', peso(e.labor_cost)), row('Allocated overhead', peso(e.overhead_cost)), row('Total production cost', peso(e.production_cost), 'border-t border-slate-200 font-bold'),
          row('Selling price', peso(e.price), 'mt-2'), row('Gross profit', `${peso(e.gross_profit)} (${pct(e.gross_margin_pct)})`), row('Contribution', `${peso(e.contribution)} (${pct(e.contribution_pct)})`), row('Food cost', `${pct(e.food_pct)} (target ${pct(e.target_food_pct)})`), row('Price to hit target', peso(e.suggested_price)),
          chan.map((x) => row(`Contribution on ${d.channel.get(x.channel_id).name}`, h('span', { style: Number(x.contribution) < 0 ? 'color:' + d.settings.color_bad : null }, peso(x.contribution)))));
      }));
    } catch (e) { if (n === seq) live.replaceChildren(h('div', { class: 'card text-red-700 font-semibold', role: 'alert' }, e.message)); }
  };
  const p = debounce(preview), I = (k, a) => bind(o, k, p, a), N = (k, a) => I(k, { num: true, ...a });
  const ings = d.ingredients.filter((i) => !i.is_archived), subs = d.items.filter((i) => i.kind === 'sub' && !i.is_archived && i.id !== o.id);
  const drawLines = () => {
    costs = [];
    lines.replaceChildren(...o.lines.map((l, n) => {
      const cost = h('div', { class: 'text-sm font-bold tabular-nums' }); costs.push(cost);
      const grp = (label, list, pre) => (list.length ? h('optgroup', { label }, list.map((i) => h('option', { value: pre + i.id, selected: (pre === 'i' ? l.ingredient_id : l.sub_id) === i.id }, i.name))) : null);
      const unit = select('Unit', UNITS.map((u) => [u, u]), l.unit, (v) => { l.unit = v; p(); });
      const pick = h('select', { class: 'input', 'aria-label': 'Ingredient or sub-recipe', onchange: (e) => { const v = e.target.value, id = v.slice(1); l.ingredient_id = v[0] === 'i' ? id : null; l.sub_id = v[0] === 's' ? id : null; const u = v[0] === 'i' ? d.ing.get(id).costs[d.branches[0].branch_id].unit : v[0] === 's' ? ({ kg: 'g', L: 'ml' }[d.item.get(id).yield_unit] || d.item.get(id).yield_unit) : null; if (u) { l.unit = u; unit.value = u; } p(); } },
        h('option', { value: '' }, 'Choose…'), grp('Sub-recipes', subs, 's'), grp('Ingredients', ings.filter((i) => i.kind === 'ingredient'), 'i'), sub ? null : grp('Packaging (per serving)', ings.filter((i) => i.kind === 'packaging'), 'i'));
      return h('div', { class: 'cost-line' }, pick, bind(l, 'qty', p, { num: true, 'aria-label': 'Quantity', placeholder: 'Qty' }), unit, cost, h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Remove line', onclick: () => { o.lines.splice(n, 1); drawLines(); p(); } }, '✕'));
    }), btn('Add line', async () => { o.lines.push({ qty: null, unit: 'g' }); drawLines(); }));
  };
  drawLines();
  const allChan = d.channels.filter((x) => x.is_active && x.code !== 'walk_in');
  c.show(link('← Back', () => render(c)), h('h2', { class: 'text-xl font-extrabold' }, title), h('div', { class: 'grid gap-4 lg:grid-cols-2' }, h('div', { class: 'space-y-4 min-w-0' },
    h('div', { class: 'card space-y-3' }, h('div', { class: 'grid gap-3 grid-cols-2' }, field('Name', I('name')), sub ? null : field('Size or variant', I('variant')), field('Category', I('category', { list: 'item-cats' })), sub ? null : field('Item code', I('code')), field('Branch', select('Branch', [['', 'All branches'], ...d.branches.map((b) => [b.branch_id, b.label])], o.branch_id, (v) => { o.branch_id = v || null; p(); })),
      field(sub ? 'This recipe makes' : 'Servings this recipe makes', N('yield_qty')), sub ? field('Unit', select('Yield unit', UNITS.slice(0, 5).map((u) => [u, u]), o.yield_unit, (v) => { o.yield_unit = v; p(); })) : field('Selling price (₱)', N('selling_price', { placeholder: o.menu_price != null ? `${o.menu_price} (menu price)` : '' }), o.menu_price != null ? 'Blank follows the menu price' : null),
      sub ? field('Grams per ml (optional)', N('g_per_ml'), 'Only if you make it by volume and use it by weight') : null), h('datalist', { id: 'item-cats' }, uniq(d.items.map((i) => i.category)).map((x) => h('option', { value: x })))),
    h('div', { class: 'card space-y-2' }, h('h3', { class: 'font-extrabold' }, 'Recipe'), h('p', { class: 'hint' }, sub ? 'Quantities for the whole batch. Add labor and overhead on the finished product, so they are counted once.' : 'Ingredient quantities are for the whole recipe and are divided by the servings. Packaging quantities are per serving.'), lines),
    sub ? null : h('div', { class: 'card space-y-3' }, h('h3', { class: 'font-extrabold' }, 'Other costs per serving (₱)'), h('div', { class: 'grid gap-3 grid-cols-3' }, field('Other packaging', N('packaging_extra')), field('Direct labor', N('direct_labor')), field('Overhead', N('overhead'))), h('p', { class: 'hint' }, 'Blank labor or overhead uses the branch default from Settings.')),
    sub ? null : h('details', { class: 'card', open: br.some((b) => !b.is_sold || b.selling_price != null || b.packaging_extra != null || b.direct_labor != null || b.overhead != null) }, h('summary', { class: 'font-extrabold', style: 'min-height:2.75rem;cursor:pointer' }, 'Different at a branch'), br.map((b) => h('div', { class: 'mb-3' },
      h('label', { class: 'flex items-center gap-2 font-bold', style: 'min-height:2.75rem' }, h('input', { type: 'checkbox', checked: b.is_sold, onchange: (e) => { b.is_sold = e.target.checked; p(); } }), 'Sold at ' + d.branch.get(b.branch_id).label),
      h('div', { class: 'grid gap-2 grid-cols-2' }, [['selling_price', 'Price'], ['packaging_extra', 'Packaging'], ['direct_labor', 'Labor'], ['overhead', 'Overhead']].map(([k, l]) => field(l, bind(b, k, p, { num: true }))))))),
    sub ? null : h('details', { class: 'card', open: o.prices.some((x) => x.price != null) }, h('summary', { class: 'font-extrabold', style: 'min-height:2.75rem;cursor:pointer' }, 'Different price on a sales channel'), h('p', { class: 'hint mb-2' }, 'For example, a higher price on GrabFood to cover its fee.'), table([{ label: 'Channel', key: 'name' }, { label: 'All branches', render: (x) => bind(priceCell(x.id, null), 'price', p, { num: true, 'aria-label': x.name + ' all branches' }) }, ...d.branches.map((b) => ({ label: b.label, render: (x) => bind(priceCell(x.id, b.branch_id), 'price', p, { num: true, 'aria-label': `${x.name} ${b.label}` }) }))], allChan)),
    h('div', { class: 'card space-y-3' }, field('Notes', I('notes')), h('div', { class: 'flex gap-2 flex-wrap' }, btn(isNew ? 'Add' : 'Save changes', async () => { await rpc('cost_item_save', { p: payload() }); await c.reload('Saved.'); }, 'btn-primary'),
      isNew ? null : btn(wasArchived ? 'Restore' : 'Archive', async () => { await rpc('cost_item_archive', { p_id: o.id, p_archive: !wasArchived }); await c.reload(wasArchived ? 'Restored.' : 'Archived.'); })))), live));
  preview();
}
