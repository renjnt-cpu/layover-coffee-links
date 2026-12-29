// Owner-only change log. It is separate from the Club audit log, which managers can be given.
import { rpc } from '../api.js';
import { h, field, badge, fmtDateTime, addDays } from '../ui.js';
import { exportBar, pager, filters } from './shared.js';

const SKIP = new Set(['id', 'created_at', 'updated_at', 'menu_price', 'result']);
const show = (v) => (v == null || v === '' ? 'blank' : typeof v === 'object' ? (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? (x.name ? [x.name, x.qty, x.unit].filter((y) => y != null).join(' ') : Object.entries(x).filter(([k, y]) => y != null && !k.endsWith('_id')).map(([k, y]) => `${k.replace(/_/g, ' ')} ${y}`).join(' ')) : x)).filter(Boolean).join(', ') || 'none' : Object.entries(v).map(([k, y]) => `${k.replace(/_/g, ' ')} ${typeof y === 'object' ? JSON.stringify(y) : y}`).join(', ')) : String(v));
export function changes(a) {
  if (!a.before || !a.after || Array.isArray(a.before)) return [];
  if (a.entity === 'settings') return Object.keys(a.after).flatMap((g) => (Array.isArray(a.after[g]) ? a.after[g].flatMap((x) => { const key = x.id || x.branch_id || x.category, o = (a.before[g] || []).find((y) => (y.id || y.branch_id || y.category) === key) || {}; return diff(o, x).map((t) => `${x.name || x.label || x.category}: ${t}`); }) : diff(a.before[g] || {}, a.after[g] || {})));
  return diff(a.before, a.after);
}
const diff = (b, a) => Object.keys(a).filter((k) => !SKIP.has(k) && !k.endsWith('_id') && JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null)).map((k) => `${k.replace(/_/g, ' ')}: ${show(b[k])} → ${show(a[k])}`);

export function render(c) {
  const out = h('div', { class: 'card' }), from = h('input', { class: 'input', type: 'date', value: addDays(c.today, -30) }), to = h('input', { class: 'input', type: 'date', value: c.today }), q = h('input', { class: 'input', type: 'search', placeholder: 'Name, action or value' }); let all = [];
  const rows = () => all.filter((r) => !q.value || [r.name, r.action, r.entity, ...r.ch].join(' ').toLowerCase().includes(q.value.toLowerCase()));
  const draw = () => out.replaceChildren(pager(rows(), [{ label: 'When', render: (r) => fmtDateTime(r.at) }, { label: 'Who', key: 'who' }, { label: 'Action', render: (r) => badge(r.action, 'blue') }, { label: 'What', render: (r) => [h('div', { class: 'font-bold' }, r.name || ''), h('div', { class: 'hint' }, r.entity)] }, { label: 'Changes', render: (r) => r.ch.map((t) => h('div', { style: 'overflow-wrap:anywhere' }, t)) }], { empty: 'No changes in this period.' }));
  const go = async () => { try { all = (await rpc('cost_audit', { p_from: from.value, p_to: to.value })).map((r) => ({ ...r, ch: changes(r) })); draw(); } catch (e) { out.replaceChildren(e.message); } };
  from.onchange = go; to.onchange = go; q.oninput = draw;
  c.show(filters(['From', from], ['To', to], ['Search', q]), exportBar('costing-log-' + c.today, 'Costing change log', () => rows().map((r) => ({ When: fmtDateTime(r.at), Who: r.who, Action: r.action, Type: r.entity, Name: r.name, Changes: r.ch.join('; ') }))), out); go();
}
