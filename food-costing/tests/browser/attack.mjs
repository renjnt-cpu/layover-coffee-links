import { open, U } from './lib.mjs'; import assert from 'assert';
for (const who of ['manager', 'barista']) { const { b, p, go } = await open(who);
  for (const r of ['', 'costing', 'costing/products', 'costing/log', 'reports', 'financials', 'audit']) { await go(r); const t = await p.locator('body').innerText(); assert.doesNotMatch(t, /costing|food cost|Test chicken/i, who + ' ' + r); }
  const calls = await p.evaluate(() => window.__calls); assert(!calls.some((c) => c.startsWith('cost_')), 'staff browser asked for costing');
  const raw = await p.evaluate(async (u) => { const go = async (f, a) => (await (await fetch('/rpc/' + f, { method: 'POST', headers: { 'x-user': u }, body: JSON.stringify(a) })).json()); return [await go('cost_load', {}), await go('cost_audit', { p_from: '2020-01-01', p_to: '2100-01-01' }), await go('cost_access', {})]; }, U[who]);
  assert(raw[0].error && raw[1].error && raw[0].data === null && raw[2].data === false); console.log('ok ', who, 'sees nothing in menu, direct links or pages; hand-made requests refused:', raw[0].error.message); await b.close(); }
