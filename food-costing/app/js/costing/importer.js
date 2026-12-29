// Spreadsheet import. Always checked first; nothing is saved until every row is clean and the owner confirms.
import { rpc } from '../api.js';
import { h, table, field, badge, toast } from '../ui.js';
import { exportXlsx } from '../exporters.js';
import { readSheet, toDate } from './readsheet.js';
import { select, btn, pager } from './shared.js';

const K = {
  ingredients: { label: 'Ingredients and packaging', cols: { name: ['Name', 'ingredient', 'ingredientname', 'item'], kind: ['Type'], category: ['Category'], supplier: ['Supplier', 'suppliercode'], purchase_price: ['Purchase price', 'price', 'packageprice', 'cost'], purchase_qty: ['Quantity', 'qty', 'qtyperpack', 'purchasequantity'], purchase_unit: ['Unit', 'purchaseunit'], pack_size: ['Contents per pack', 'packsize'], pack_unit: ['Contents unit', 'packunit'], g_per_ml: ['Grams per ml'], yield_pct: ['Yield %', 'usableyield', 'yield'], wastage_pct: ['Wastage %', 'wastage'] }, need: ['name', 'purchase_unit'],
    help: 'One row per ingredient. If the name already exists, its price and details are updated, and blank cells keep what you have. Type is "ingredient" or "packaging".' },
  recipes: { label: 'Recipes', cols: { type: ['Type'], code: ['Item code', 'itemcode', 'code'], product: ['Product', 'productname', 'itemname', 'recipe'], variant: ['Variant', 'size'], category: ['Category'], yield_qty: ['Makes', 'yield', 'servings', 'recipeyield'], yield_unit: ['Makes unit', 'yieldunit'], selling_price: ['Selling price', 'price'], component: ['Ingredient', 'ingredientname', 'component', 'subrecipe'], qty: ['Quantity', 'qty', 'qtyperunit', 'qtyneeded'], unit: ['Unit'] }, need: ['component', 'qty', 'unit'],
    help: 'One row per ingredient line. Repeat the product name or item code on every line. Use "sub-recipe" as the type for syrups, sauces and patties. Importing a product replaces its whole recipe.' },
  sales: { label: 'Actual sales (POS)', cols: { date: ['Date', 'saledate'], branch: ['Branch', 'store'], channel: ['Channel', 'saleschannel', 'ordertype'], code: ['Item code', 'itemcode', 'sku'], product: ['Product', 'productname', 'itemname', 'item'], variant: ['Variant', 'size'], qty: ['Quantity', 'qty', 'qtysold'], gross_sales: ['Gross sales', 'gross', 'sales', 'amount'], discount: ['Discount', 'discounts'], commission: ['Commission', 'platformfee'] }, need: ['date', 'branch', 'channel', 'qty', 'gross_sales'],
    help: 'One row per product, per day, branch and channel. Gross sales is before discounts. Leave Commission blank to use the channel’s rate. Dates as YYYY-MM-DD or MM/DD/YYYY.' } };
const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

export function render(c) {
  let kind = 'ingredients', replace = false; const out = h('div', { class: 'space-y-4' }), guide = h('div', { class: 'space-y-2' }), file = h('input', { type: 'file', class: 'input', accept: '.xlsx,.csv', 'aria-label': 'Spreadsheet' });
  const drawGuide = () => { const k = K[kind]; out.replaceChildren(); file.value = ''; guide.replaceChildren(...[h('p', { class: 'text-sm' }, k.help), h('p', { class: 'hint' }, 'Columns: ' + Object.entries(k.cols).map(([x, n]) => n[0] + (k.need.includes(x) ? ' (required)' : '')).join(', ') + '.'),
    kind === 'sales' ? h('label', { class: 'flex items-center gap-2 text-sm font-bold', style: 'min-height:2.75rem' }, h('input', { type: 'checkbox', checked: replace, onchange: (e) => { replace = e.target.checked; if (file.files[0]) check(); } }), 'Replace days that are already recorded') : null, btn('Download blank template', async () => exportXlsx(`template-${kind}`, [Object.fromEntries(Object.values(k.cols).map((n) => [n[0], '']))]))].filter(Boolean)); };
  const check = async () => {
    const f = file.files[0]; if (!f) return; const k = K[kind]; out.replaceChildren(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Checking…'));
    try {
      const s = await readSheet(f), map = {}; for (const [key, names] of Object.entries(k.cols)) { const hit = names.map(norm).map((n) => s.head.find((x) => norm(x) === n)).find(Boolean); if (hit) map[key] = hit; }
      const miss = k.need.filter((x) => !map[x]).map((x) => k.cols[x][0]); if (kind !== 'ingredients' && !map.code && !map.product) miss.push('Product or Item code');
      if (miss.length) throw new Error('These columns are missing: ' + miss.join(', ') + '.');
      const rows = s.rows.map((r) => { const o = {}; for (const [key, col] of Object.entries(map)) if (r[col] !== '') o[key] = key === 'date' ? toDate(r[col]) : key === 'kind' ? (/^pack/i.test(r[col]) ? 'packaging' : 'ingredient') : r[col]; return o; });
      const send = (dry) => rpc('cost_import', { p_kind: kind, p_rows: rows, p_dry: dry, p_file: f.name, p_replace: replace }), r = await send(true), order = [...r.rows].sort((a, b) => (b.result === 'error') - (a.result === 'error') || a.row - b.row);
      out.replaceChildren(h('div', { class: 'card space-y-3' }, h('div', { class: 'flex justify-between items-center gap-3 flex-wrap' }, h('h2', { class: 'font-extrabold' }, r.errors ? `${r.errors} to fix. Nothing has been saved.` : `${rows.length} rows ready`), r.errors ? null : btn(`Import ${rows.length} rows`, async () => { const x = await send(false); if (!x.applied) throw new Error('Something changed since the check. Choose the file again.'); await c.reload('Import complete.'); }, 'btn-primary')),
        pager(order, [{ label: 'Row', num: true, key: 'row' }, { label: 'Name', render: (x) => x.name || '—' }, { label: 'Result', render: (x) => badge(x.result, x.result === 'error' ? 'red' : x.result === 'new' ? 'green' : 'blue') }, { label: 'Note', render: (x) => x.message || '' }])));
    } catch (e) { out.replaceChildren(h('div', { class: 'card text-red-700 font-semibold', role: 'alert' }, e.message)); }
  };
  file.onchange = check; drawGuide();
  c.show(h('div', { class: 'card space-y-3' }, field('What are you importing?', select('Import type', Object.entries(K).map(([k, v]) => [k, v.label]), kind, (v) => { kind = v; drawGuide(); })), guide, field('Spreadsheet (.xlsx or .csv)', file)), out);
}
