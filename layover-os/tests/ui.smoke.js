// Run: node layover-os/tests/ui.smoke.js  (needs playwright; serves the folder statically)
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const srv = http.createServer((q, r) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html'; fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(d); } }); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const port = srv.address().port, base = 'http://localhost:' + port + '/?today=2026-03-20';
  const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
  for (const vp of [{ w: 1280, h: 900, n: 'desktop' }, { w: 390, h: 800, n: 'mobile' }]) {
    const pg = await b.newPage({ viewport: { width: vp.w, height: vp.h } }); const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(base); await pg.waitForSelector('#content .card');
    ok(/Welcome/.test(await pg.textContent('#content')), vp.n + ': empty state shows guided start');
    await pg.evaluate(() => { const n = LOS.Store.defaults(); LOS.Demo.load(n, '2026-03-20', 45); LOS.Store.replace(n); LOS.App.go('dashboard'); });
    ok(/SAMPLE DATA/.test(await pg.textContent('#banner')), vp.n + ': sample banner');
    for (const m of ['dashboard', 'sales', 'costing', 'materials', 'inventory', 'purchases', 'expenses', 'cashflow', 'budget', 'pnl', 'reports', 'alerts', 'settings']) { await pg.evaluate(m => LOS.App.go(m), m); const t = await pg.textContent('#content'); ok(t.length > 40 && !/Something went wrong/.test(t), vp.n + ': module ' + m + ' renders'); }
    // tabs inside modules
    const tabs = { sales: ['tracker', 'summary', 'payments', 'daily'], inventory: ['stock', 'moves', 'waste', 'counts'], expenses: ['tracker', 'opex', 'recurring', 'approvals'], cashflow: ['flow', 'position', 'eod', 'entries'], settings: ['general', 'branches', 'lists', 'users', 'integrity', 'audit', 'data'], purchases: ['list', 'suppliers'] }; const key = { sales: 'sales', inventory: 'inv', expenses: 'exp', cashflow: 'cf', settings: 'set', purchases: 'pur' };
    for (const m in tabs) for (const t of tabs[m]) { await pg.evaluate(([m, k, t]) => { LOS.UI.tab[k] = t; LOS.App.go(m); }, [m, key[m], t]); const x = await pg.textContent('#content'); if (/Something went wrong/.test(x)) { ok(false, vp.n + ': ' + m + '/' + t); } }
    await pg.evaluate(() => { LOS.UI.tab.report = 'exec'; });
    for (const r of ['exec', 'sales', 'product', 'profit', 'cogs', 'inventory', 'purchases', 'expenses', 'opex', 'cash', 'budget', 'pnl', 'waste', 'branch', 'staff', 'payment', 'eod', 'audit']) { await pg.evaluate(r => { LOS.UI.tab.report = r; LOS.App.go('reports'); }, r); const x = await pg.textContent('#content'); if (/Something went wrong/.test(x)) ok(false, vp.n + ': report ' + r); }
    ok(true, vp.n + ': all tabs/reports rendered');
    // horizontal overflow check on mobile
    if (vp.n === 'mobile') { for (const m of ['dashboard', 'sales', 'costing', 'expenses']) { await pg.evaluate(m => LOS.App.go(m), m); const ov = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ok(ov <= 2, 'mobile: no horizontal page scroll on ' + m + ' (' + ov + 'px)'); } }
    ok(errs.length === 0, vp.n + ': no console/page errors ' + errs.slice(0, 3).join(' | '));
    await pg.close();
  }
  // flow test: add a sale through the UI and see totals move
  const pg = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message)); await pg.goto(base); await pg.waitForSelector('#content .card');
  await pg.evaluate(() => { const n = LOS.Store.defaults(); LOS.Demo.load(n, '2026-03-20', 45); LOS.Store.replace(n); UI = LOS.UI; UI.F.preset = 'today'; UI.applyPreset('today'); LOS.App.go('sales'); });
  const before = await pg.evaluate(() => LOS.E.salesTotals(LOS.E.lineRows(LOS.Store.state, { from: '2026-03-20', to: '2026-03-20' })).net);
  await pg.click('text=+ New sale'); await pg.selectOption('#oform [name=prod]', 'p_latte'); await pg.click('[data-act=oPayFull]'); await pg.click('#osave'); await pg.waitForTimeout(150);
  const after = await pg.evaluate(() => LOS.E.salesTotals(LOS.E.lineRows(LOS.Store.state, { from: '2026-03-20', to: '2026-03-20' })).net);
  ok(Math.abs(after - before - 130) < 0.01, 'UI sale adds 130 to net sales (' + before + ' -> ' + after + ')');
  await pg.click('text=+ New sale'); await pg.selectOption('#oform [name=prod]', 'p_latte'); await pg.click('#osave');
  ok(/must equal|Add a payment/.test(await pg.textContent('#ferr')), 'unbalanced payment is rejected with a clear message');
  await pg.click('[data-act=closeModal]');
  // costing editor live calc
  await pg.evaluate(() => LOS.App.go('costing')); await pg.click('[data-act=editCosting][data-id=p_latte]'); const c1 = await pg.textContent('#csum');
  await pg.fill('#cform [name=waste]', '10'); const c2 = await pg.textContent('#csum'); ok(c1 !== c2, 'costing recalculates live when wastage changes');
  await pg.fill('#cform .cline [name=mat]', 'Not a real material'); ok(/not in your Materials/.test(await pg.textContent('#csum')), 'costing rejects materials not in the database');
  await pg.click('[data-act=closeModal]');
  // export
  await pg.evaluate(() => LOS.App.go('sales')); const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-w=xlsx]')]); const f = await dl.path(); ok(fs.statSync(f).size > 500, 'XLSX export downloads (' + dl.suggestedFilename() + ')'); fs.copyFileSync(f, '/tmp/ui_export.xlsx');
  const [dc] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-w=csv]')]); const csv = fs.readFileSync(await dc.path(), 'utf8'); ok(/Date range/.test(csv) && /Filters/.test(csv), 'CSV carries date range and filters');
  ok(errs.length === 0, 'flow: no page errors ' + errs.join('|'));
  await b.close(); srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL UI CHECKS PASSED'); process.exit(fail ? 1 : 0);
})();
