// Promo simulator: what a deal really earns after discounts and platform fees.
import { rpc } from '../api.js';
import { h, table, field, badge, fmtDateTime } from '../ui.js';
import { pct, peso, r2, select, btn, bind, debounce, exportBar, link, full } from './shared.js';

const TYPES = [['bogo', 'Buy 1 Get 1'], ['percent', 'Percentage discount'], ['fixed', 'Fixed discount'], ['bundle', 'Meal bundle'], ['student', 'Student package'], ['member', 'Membership discount'], ['custom', 'Custom']];
const USES = { bogo: ['free'], percent: ['discount_pct'], fixed: ['discount_fixed'], bundle: ['bundle_price'], student: ['bundle_price'], member: ['discount_pct'], custom: ['free', 'discount_pct', 'discount_fixed', 'bundle_price'] };
const V = { ok: ['good', 'Good to run: meets your target margin'], below_target: ['warn', 'Warning: below your target margin'], loss: ['bad', 'Warning: this promotion loses money'] };
const typeName = (t) => (TYPES.find((x) => x[0] === t) || TYPES[6])[1];

export function render(c) {
  const d = c.d, box = h('div', { class: 'card' }); let arch = false, list = [];
  const draw = () => box.replaceChildren(table([{ label: 'Promotion', render: (p) => link(p.name, () => edit(c, p)) }, { label: 'Type', render: (p) => typeName(p.input.type) }, { label: 'Channel', render: (p) => p.result.channel }, { label: 'Customer pays', num: true, render: (p) => peso(p.result.customer_pays) }, { label: 'Contribution per order', num: true, render: (p) => peso(p.result.contribution) }, { label: 'Margin', num: true, render: (p) => pct(p.result.margin_pct) }, { label: 'Result', render: (p) => verdict(d, p.result) }, { label: 'Calculated', render: (p) => fmtDateTime(p.updated_at) }],
    list.filter((p) => p.is_archived === arch), { empty: arch ? 'Nothing archived.' : 'No saved promotions yet.' }), h('p', { class: 'hint mt-2' }, 'Saved results keep the costs of the day they were calculated. Open one to recalculate it with today’s costs.'));
  c.show(h('div', { class: 'flex gap-2 flex-wrap justify-between' }, btn('New simulation', async () => edit(c, null), 'btn-primary'), h('div', { class: 'flex gap-2 flex-wrap' }, select('Show', [['', 'Active'], ['1', 'Archived']], '', (v) => { arch = v === '1'; draw(); }, { style: 'width:auto' }),
    exportBar('promotions-' + d.today, 'Promotions', () => list.filter((p) => p.is_archived === arch).map((p) => ({ Promotion: p.name, Type: typeName(p.input.type), Channel: p.result.channel, 'Regular value': r2(p.result.list_value), Discount: r2(p.result.discount), 'Customer pays': r2(p.result.customer_pays), 'Platform fee': r2(p.result.platform_fee), 'Product cost': r2(p.result.product_cost), 'Contribution per order': r2(p.result.contribution), Orders: Number(p.result.orders), 'Total contribution': r2(p.result.total_contribution), 'Margin %': r2(p.result.margin_pct) }))))), box);
  box.replaceChildren(h('span', { class: 'spinner' })); rpc('cost_promos').then((r) => { list = r; draw(); }, (e) => box.replaceChildren(e.message));
}
const verdict = (d, r) => { const [k, t] = V[r.verdict]; const col = d.settings['color_' + k]; return h('span', { class: 'badge', style: `background:${col}1a;color:${col};border-color:${col}66;white-space:normal` }, t); };

function edit(c, src) {
  const d = c.d, o = src ? JSON.parse(JSON.stringify(src.input)) : { type: 'bogo', branch_id: d.branches[0].branch_id, channel_id: d.channels.find((x) => x.code === 'walk_in').id, orders: 100, lines: [{ item_id: null, qty: 1, free_qty: 1 }] };
  const meta = { name: src && src.name }, live = h('div', { class: 'card space-y-2', 'aria-live': 'polite' }), lines = h('div', { class: 'space-y-2' }), terms = h('div', { class: 'grid gap-3 grid-cols-2' }); let seq = 0;
  const payload = () => { const u = USES[o.type]; const p = { ...o, lines: o.lines.filter((l) => l.item_id).map((l) => ({ ...l, free_qty: u.includes('free') ? l.free_qty : 0 })) }; for (const k of ['discount_pct', 'discount_fixed', 'bundle_price']) if (!u.includes(k)) delete p[k]; return p; };
  const preview = async () => {
    const n = ++seq;
    if (!o.lines.some((l) => l.item_id)) { live.replaceChildren(h('p', { class: 'muted' }, 'Choose a product to start.')); return; }
    try {
      const r = await rpc('cost_promo_simulate', { p: payload() }); if (n !== seq) return;
      if (r.incomplete) { live.replaceChildren(h('p', { class: 'text-amber-800 font-semibold' }, 'Finish costing these first: ' + r.incomplete.join(', ') + '.')); return; }
      const row = (l, a, b, cls) => h('tr', { class: cls || '' }, h('td', {}, l), h('td', { class: 'num' }, a), h('td', { class: 'num' }, b));
      const T = (x) => Number(x) * Number(r.orders), neg = (x) => (Number(x) ? '−' + peso(x) : peso(0)), col = Number(r.contribution) < 0 ? 'color:' + d.settings.color_bad : null;
      live.replaceChildren(verdict(d, r), h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), h('th', { class: 'num', scope: 'col' }, 'Per order'), h('th', { class: 'num', scope: 'col' }, `${Number(r.orders).toLocaleString('en-PH')} orders`))), h('tbody', {},
        row('Regular value', peso(r.list_value), peso(T(r.list_value))), row('Discounts given', neg(r.discount), neg(r.total_discount)), Number(r.vat) ? row('VAT', neg(r.vat), neg(T(r.vat))) : null, row('Revenue', peso(r.net_sales), peso(r.total_revenue), 'font-bold'), row(`Platform fee (${pct(r.commission_pct)})`, neg(r.platform_fee), neg(r.total_fee)), row('Combined product cost', neg(r.product_cost), neg(r.total_cost)), Number(r.extra_cost) ? row('Other promo costs', '', neg(r.extra_cost)) : null,
        h('tr', { class: 'font-bold', style: col }, h('td', {}, 'Remaining contribution'), h('td', { class: 'num' }, peso(r.contribution)), h('td', { class: 'num' }, peso(r.total_contribution))), row('Margin (target ' + pct(r.target_margin_pct) + ')', '', pct(r.margin_pct)), row('Food cost of what the customer pays', '', pct(r.food_pct))))),
        r.normal_contribution != null ? h('p', { class: 'text-sm' }, `The same paid items at normal price earn ${peso(r.normal_contribution)} per order. `, r.orders_to_match ? `You would need about ${Number(r.orders_to_match).toLocaleString('en-PH')} promo orders to earn the same as ${Number(r.orders).toLocaleString('en-PH')} normal ones.` : Number(r.contribution) <= 0 ? 'More orders will not fix this: each one loses money.' : '') : '');
    } catch (e) { if (n === seq) live.replaceChildren(h('p', { class: 'text-red-700 font-semibold', role: 'alert' }, e.message)); }
  };
  const p = debounce(preview), products = d.items.filter((i) => i.kind === 'product' && !i.is_archived);
  const N = (k, l, hint) => field(l, bind(o, k, p, { num: true }), hint);
  const draw = () => {
    const u = USES[o.type];
    terms.replaceChildren(...[u.includes('discount_pct') ? N('discount_pct', 'Discount %') : null, u.includes('discount_fixed') ? N('discount_fixed', 'Discount per order (₱)') : null, u.includes('bundle_price') ? N('bundle_price', 'Package price (₱)', o.type === 'custom' ? 'Replaces the discounts when filled in' : null) : null, N('orders', 'Expected orders'), N('extra_cost', 'Other promo costs (₱)', 'Flyers, ads and similar, in total')].filter(Boolean));
    lines.replaceChildren(...o.lines.map((l, n) => h('div', { class: 'cost-line promo' }, h('select', { class: 'input', 'aria-label': 'Product', onchange: (e) => { l.item_id = e.target.value || null; p(); } }, h('option', { value: '' }, 'Choose a product…'), d.categories.map((cat) => h('optgroup', { label: cat }, products.filter((i) => i.category === cat).map((i) => h('option', { value: i.id, selected: i.id === l.item_id }, full(i)))))),
      field('Paid', bind(l, 'qty', p, { num: true })), u.includes('free') ? field('Free', bind(l, 'free_qty', p, { num: true })) : h('span', {}), h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Remove product', onclick: () => { o.lines.splice(n, 1); draw(); p(); } }, '✕'))), btn('Add product', async () => { o.lines.push({ item_id: null, qty: 1, free_qty: 0 }); draw(); }));
  };
  draw();
  c.show(link('← Back to promotions', () => render(c)), h('div', { class: 'grid gap-4 lg:grid-cols-2' }, h('div', { class: 'card space-y-3 min-w-0' }, field('Promotion name', bind(meta, 'name')), field('Type', select('Type', TYPES, o.type, (v) => { o.type = v; draw(); p(); })),
    h('div', { class: 'grid gap-3 grid-cols-2' }, field('Branch', select('Branch', d.branches.map((b) => [b.branch_id, b.label]), o.branch_id, (v) => { o.branch_id = v; p(); })), field('Channel', select('Channel', d.channels.filter((x) => x.is_active).map((x) => [x.id, x.name]), o.channel_id, (v) => { o.channel_id = v; p(); }))), lines, terms,
    h('div', { class: 'flex gap-2 flex-wrap' }, btn('Save', async () => { await rpc('cost_promo_save', { p_id: src ? src.id : null, p_name: meta.name, p: payload() }); await c.reload('Promotion saved.'); }, 'btn-primary'), src ? btn(src.is_archived ? 'Restore' : 'Archive', async () => { await rpc('cost_promo_archive', { p_id: src.id, p_archive: !src.is_archived }); await c.reload('Done.'); }) : null)), live));
  preview();
}
