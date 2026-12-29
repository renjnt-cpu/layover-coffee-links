// Food Costing & Profitability. Designated Owner account only: the server refuses every request from anyone else.
import { h, toast } from '../ui.js';
import { load } from '../costing/shared.js';

const TABS = [['dashboard', 'Overview'], ['products', 'Products'], ['ingredients', 'Ingredients'], ['subs', 'Sub-recipes'], ['channels', 'Channels'], ['promos', 'Promo simulator'], ['sales', 'Actual sales'], ['reports', 'Reports'], ['import', 'Import'], ['log', 'Change log'], ['setup', 'Settings']];
const MOD = { dashboard: () => import('../costing/dashboard.js'), products: () => import('../costing/products.js'), subs: () => import('../costing/products.js'), ingredients: () => import('../costing/ingredients.js'), channels: () => import('../costing/channels.js'),
  promos: () => import('../costing/promos.js'), sales: () => import('../costing/sales.js'), reports: () => import('../costing/reports.js'), import: () => import('../costing/importer.js'), log: () => import('../costing/log.js'), setup: () => import('../costing/setup.js') };

export async function render(ctx) {
  const tab = MOD[ctx.param] ? ctx.param : 'dashboard';
  const [mod, d] = await Promise.all([MOD[tab](), load()]);
  const body = h('div', { class: 'space-y-4' });
  const c = { ...ctx, d, tab, today: d.today,
    show: (...kids) => { body.replaceChildren(...kids.flat().filter(Boolean)); window.scrollTo(0, 0); },
    reload: async (msg) => { const fresh = await load(); for (const k of Object.keys(d)) delete d[k]; Object.assign(d, fresh); mod.render(c); if (msg) toast(msg); } };
  mod.render(c);
  const nav = h('nav', { class: 'cost-tabs no-print', 'aria-label': 'Food costing' }, TABS.map(([k, l]) => h('a', { href: '#/costing/' + k, class: k === tab ? 'active' : '', 'aria-current': k === tab ? 'page' : null }, l)));
  setTimeout(() => { const a = nav.querySelector('.active'); if (a) nav.scrollLeft = a.offsetLeft - nav.offsetLeft - 40; });
  return h('div', { class: 'space-y-4 costing' }, h('div', { class: 'flex items-center justify-between gap-2 flex-wrap' }, h('h1', { class: 'text-2xl font-extrabold' }, 'Food costing'), h('span', { class: 'badge b-blue' }, 'Owner only')), nav, body);
}
