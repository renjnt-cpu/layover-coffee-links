// Shared pieces of the Food Costing screens. Every number shown here was calculated by the server.
// Nothing is kept in module variables: when a screen closes or the owner signs out, the costing data is gone.
import { rpc } from '../api.js';
import { h, money, toast, busy, field, table } from '../ui.js';
import { exportXlsx, exportPdf } from '../exporters.js';

export const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'packs'];
export const pct = (n) => (n == null ? '—' : (Number(n) < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');
export const peso = (n) => (n == null ? '—' : Number(n) < 0 ? '−' + money(-n) : money(n));
export const unitCost = (n) => (n == null ? '—' : '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
export const r2 = (n) => (n == null ? '' : Math.round(Number(n) * 100) / 100);
export const full = (i) => [i.name, i.variant].filter(Boolean).join(' ');
export const uniq = (a) => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));

export async function load() {
  const d = await rpc('cost_load');
  d.item = new Map(d.items.map((i) => [i.id, i])); d.ing = new Map(d.ingredients.map((i) => [i.id, i])); d.branch = new Map(d.branches.map((b) => [b.branch_id, b])); d.channel = new Map(d.channels.map((c) => [c.id, c]));
  d.categories = uniq(d.items.filter((i) => i.kind === 'product' && !i.is_archived).map((i) => i.category));
  return d;
}

export function statusText(e) {
  if (e.status === 'incomplete') return 'Needs costing';
  if (e.status === 'bad') return Number(e.contribution) < 0 ? 'Losing money' : 'Critical food cost';
  if (e.status === 'warn') return Number(e.food_pct) >= Number(e.target_food_pct) ? 'Above target' : 'Close to target';
  return 'Within target';
}
export function pill(e, s) {
  const c = { good: s.color_good, warn: s.color_warn, bad: s.color_bad }[e.status] || '#64748b';
  return h('span', { class: 'badge', style: `background:${c}1a;color:${c};border-color:${c}66`, title: (e.missing || []).join('; ') || null }, { good: '● ', warn: '▲ ', bad: '■ ' }[e.status] || '○ ', statusText(e));
}

export const kpi = (label, value, sub, color) => h('div', { class: 'card' }, h('div', { class: 'hint font-bold' }, label), h('div', { class: 'kpi mt-1', style: color ? 'color:' + color : null }, value), sub ? h('div', { class: 'hint mt-1' }, sub) : null);
export const select = (label, opts, value, on, attrs = {}) => h('select', { class: 'input', 'aria-label': label, onchange: (e) => on(e.target.value), ...attrs }, opts.map(([v, t]) => h('option', { value: v ?? '', selected: (v ?? '') === (value ?? '') }, t)));
export const btn = (text, on, cls = 'btn-secondary btn-sm') => { const b = h('button', { class: 'btn ' + cls, type: 'button', onclick: () => busy(b, on) }, text); return b; };

// An input that writes straight into an object. Empty means "not set", never zero.
export function bind(o, k, on, attrs = {}) {
  const { num: isNum, ...rest } = attrs;
  return h('input', { class: 'input', value: o[k] ?? '', ...(isNum ? { type: 'number', step: 'any', min: '0', inputmode: 'decimal' } : { type: 'text' }), ...rest, oninput: (e) => { o[k] = e.target.value === '' ? null : e.target.value; if (on) on(); } });
}
export const debounce = (fn, ms = 450) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };

// Exports are written to the owner-only audit log first. If that fails, no file is made.
export function exportBar(name, title, rowsFn) {
  const go = (kind, make) => btn(kind, async () => { const rows = rowsFn(); if (!rows.length) { toast('Nothing to export.', 'warn'); return; } await rpc('cost_log_export', { p_name: `${title} (${kind})`, p_rows: rows.length }); await make(rows); });
  return h('div', { class: 'flex gap-2 flex-wrap' }, go('Excel', (r) => exportXlsx(name, r)), go('PDF', (r) => exportPdf(name, title, r.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/₱/g, 'PHP ').replace(/−/g, '-') : typeof v === 'number' ? v.toLocaleString('en-PH') : v]))))));
}

export function pager(rows, cols, opts = {}) {     // long lists draw in steps so phones stay quick
  let n = 60; const box = h('div', {});
  const draw = () => box.replaceChildren(table(cols, rows.slice(0, n), opts), rows.length > n ? h('div', { class: 'pt-2' }, h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => { n += 100; draw(); } }, `Show more (${rows.length - n} left)`)) : '');
  draw(); return box;
}
export const link = (text, on) => h('button', { type: 'button', class: 'text-left font-bold underline', style: 'color:var(--brand);min-height:2.75rem', onclick: on }, text);
export const filters = (...f) => h('div', { class: 'card grid gap-2 grid-cols-2 lg:grid-cols-4' }, f.map(([l, el]) => field(l, el)));
