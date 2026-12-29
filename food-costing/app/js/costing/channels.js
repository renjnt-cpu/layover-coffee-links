// What each product really earns on every sales channel.
import { rpc } from '../api.js';
import { h, table } from '../ui.js';
import { pct, peso, r2, select, exportBar, pager, filters, full, pill } from './shared.js';

export function render(c) {
  const d = c.d, f = c.f || (c.f = { br: d.branches[0].branch_id, ch: (d.channels.find((x) => x.code === 'grabfood' && x.is_active) || d.channels[0]).id, cat: '', q: '' }), out = h('div', { class: 'space-y-4' });
  let all = [], loaded = null;
  const rows = () => all.filter((e) => e.channel_id === f.ch).map((e) => ({ ...e, i: d.item.get(e.item_id) })).filter((r) => (!f.cat || r.i.category === f.cat) && (!f.q || full(r.i).toLowerCase().includes(f.q.toLowerCase()))).sort((a, b) => (a.contribution ?? 1e9) - (b.contribution ?? 1e9));
  // The price on this channel that would leave the same contribution as walk-in.
  const match = (r) => { const w = all.find((x) => x.item_id === r.item_id && d.channel.get(x.channel_id).code === 'walk_in'), k = d.channel.get(r.channel_id), v = d.settings.vat_pct / (100 + Number(d.settings.vat_pct)), fee = k.commission_pct / 100, after = 1 - k.discount_pct / 100; if (!w || w.contribution == null || r.contribution == null) return null;
    const perPeso = after * (1 - v) - (d.settings.commission_basis === 'before_discount' ? fee : after * fee), fixed = k.discount_fixed * ((1 - v) - (d.settings.commission_basis === 'before_discount' ? 0 : fee)); return perPeso > 0 ? (Number(w.contribution) + Number(r.ingredient_cost) + Number(r.packaging_cost) + Number(r.labor_cost) + fixed) / perPeso : null; };
  const cols = [{ label: 'Product', render: (r) => full(r.i) }, { label: 'Status', render: (r) => pill(r, d.settings) }, { label: 'Price', num: true, render: (r) => peso(r.price) }, { label: 'Discount', num: true, render: (r) => peso(r.discount) }, { label: 'Commission', num: true, render: (r) => peso(r.commission) }, { label: 'Net revenue', num: true, render: (r) => peso(r.net_revenue) },
    { label: 'Product cost', num: true, render: (r) => peso(r.ingredient_cost == null ? null : Number(r.ingredient_cost) + Number(r.packaging_cost) + Number(r.labor_cost)) }, { label: 'Contribution', num: true, render: (r) => h('span', { class: 'font-bold', style: r.contribution != null && Number(r.contribution) < 0 ? 'color:' + d.settings.color_bad : null }, peso(r.contribution)) }, { label: 'Margin', num: true, render: (r) => pct(r.contribution_pct) }, { label: 'Price to match walk-in', num: true, render: (r) => peso(match(r)) }];
  const draw = () => {
    const sum = d.channels.filter((x) => x.is_active).map((x) => { const r = all.filter((e) => e.channel_id === x.id && e.contribution != null); return { x, n: r.length, avg: r.length ? r.reduce((s, e) => s + Number(e.contribution), 0) / r.length : null, m: r.length ? r.reduce((s, e) => s + Number(e.contribution_pct || 0), 0) / r.length : null, loss: r.filter((e) => Number(e.contribution) < 0).length }; });
    out.replaceChildren(h('div', { class: 'card' }, table([{ label: 'Channel', render: (s) => s.x.name }, { label: 'Commission', num: true, render: (s) => pct(s.x.commission_pct) }, { label: 'Costed products', num: true, key: 'n' }, { label: 'Avg contribution', num: true, render: (s) => peso(s.avg) }, { label: 'Avg margin', num: true, render: (s) => pct(s.m) }, { label: 'Selling at a loss', num: true, render: (s) => h('span', { style: s.loss ? 'font-weight:800;color:' + d.settings.color_bad : null }, String(s.loss)) }], sum)),
      exportBar(`channel-profit-${d.today}`, `${d.channel.get(f.ch).name} profitability: ${d.branch.get(f.br).label}`, () => rows().map((r) => ({ Product: full(r.i), Category: r.i.category, Price: r2(r.price), Discount: r2(r.discount), VAT: r2(r.vat), Commission: r2(r.commission), 'Net revenue': r2(r.net_revenue), Ingredients: r2(r.ingredient_cost), Packaging: r2(r.packaging_cost), Labor: r2(r.labor_cost), Contribution: r2(r.contribution), 'Margin %': r2(r.contribution_pct), 'Price to match walk-in': r2(match(r)) }))),
      h('div', { class: 'card' }, pager(rows(), cols, { empty: 'No products match.' })));
  };
  const go = async () => { if (loaded !== f.br) { all = await rpc('cost_channels', { p_branch: f.br }); loaded = f.br; } draw(); };
  const set = (k) => (v) => { f[k] = v; go().catch((e) => out.replaceChildren(h('div', { class: 'card text-red-700' }, e.message))); };
  c.show(filters(['Branch', select('Branch', d.branches.map((b) => [b.branch_id, b.label]), f.br, set('br'))], ['Channel', select('Channel', d.channels.filter((x) => x.is_active).map((x) => [x.id, x.name]), f.ch, set('ch'))], ['Category', select('Category', [['', 'All'], ...d.categories.map((x) => [x, x])], f.cat, set('cat'))], ['Search', h('input', { class: 'input', type: 'search', value: f.q, placeholder: 'Product', oninput: (e) => set('q')(e.target.value) })]), out);
  set('q')(f.q);
}
