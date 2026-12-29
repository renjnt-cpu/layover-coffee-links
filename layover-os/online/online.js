// Online version: same screens, but the records live in the database behind the Owner login. Nothing is kept on the device.
import { sb, rpc, OfflineError } from '../js/api.js';
import { VERSION } from '../js/config.js';

const start = document.getElementById('start'), HOME = '../';
const FILES = ['util', 'store', 'engine', 'demo', 'import', 'ui', 'views1', 'views2', 'views3', 'app'];
const DAILY = { orders: (o) => o.date, audit: (a) => (a.ts || '').slice(0, 10) };   // big lists are stored per day so a save stays small
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);

function split(state) {
  const out = {};
  for (const [k, v] of Object.entries(state)) {
    if (k === 'user' || v === undefined) continue;
    if (!DAILY[k]) { out[k] = v; continue; }
    for (const x of v) { const d = DAILY[k](x), key = isDay(d) ? k + ':' + d : k; (out[key] = out[key] || []).push(x); }
  }
  return out;
}
function join(parts) {
  const st = {};
  for (const k of Object.keys(parts).sort()) { const v = parts[k], n = k.split(':')[0]; if (v == null) continue; if (DAILY[n]) st[n] = (st[n] || []).concat(v); else st[k] = v; }
  return st;
}

const net = { rev: 0, saved: {}, job: null, busy: false, dirty: false, blocked: null, status: 'Saved' };
let S, App;
const strings = (state) => Object.fromEntries(Object.entries(split(state)).map(([k, v]) => [k, JSON.stringify(v)]));

function setStatus(text, error) {
  net.status = text; const el = document.getElementById('sync'); if (el) el.textContent = text;
  if (S.saveError !== (error || null)) { S.saveError = error || null; if (S.onSaveState && !document.getElementById('modalBg')) S.onSaveState(); }
}
net.save = () => { net.dirty = true; push(); };
async function push() {
  if (net.busy || net.blocked) return;
  net.busy = true;
  try {
    while (net.dirty || net.job) {
      if (!net.job) {
        net.dirty = false; const now = strings(S.state), parts = {};
        for (const k of Object.keys(now)) if (now[k] !== net.saved[k]) parts[k] = JSON.parse(now[k]);
        for (const k of Object.keys(net.saved)) if (!(k in now)) parts[k] = null;
        if (!Object.keys(parts).length) break;
        net.job = { id: crypto.randomUUID(), parts, now };
      }
      setStatus('Saving…', S.saveError);
      const r = await rpc('biz_save', { p_id: net.job.id, p_base: net.rev, p_parts: net.job.parts });
      if (!r.ok) { net.blocked = 'Newer entries were saved on your other device, so your last entry here was not saved. Reload this page, then enter it again.'; setStatus('Not saved', net.blocked); return; }
      net.rev = r.rev; net.saved = net.job.now; net.job = null;
    }
    setStatus('Saved');
  } catch (e) {
    setStatus('Not saved yet', e instanceof OfflineError ? 'No internet. Your last entry is not saved yet. Keep this page open; it saves by itself once you are back online.' : 'Your last entry is not saved yet: ' + e.message + ' Keep this page open while it tries again.');
    setTimeout(push, 8000);
  } finally { net.busy = false; }
}
const pending = () => net.busy || net.dirty || !!net.job || !!net.blocked;

// Coming back to this page picks up whatever was entered on another device.
let checked = Date.now();
async function refresh() {
  if (document.visibilityState !== 'visible' || !App || pending() || document.getElementById('modalBg') || Date.now() - checked < 5000) return;
  checked = Date.now();
  try {
    const r = await rpc('biz_load', { p_since: net.rev }); if (r.rev === net.rev || pending() || document.getElementById('modalBg')) return;
    apply({ ...split(S.state), ...r.parts }, r.rev); S.emit();
  } catch (e) { if (/access|session/i.test(e.message)) leave(); }
}
function apply(parts, rev) {
  S.load(join(parts)); const o = S.state.users.find((u) => u.role === 'owner') || { id: 'u_owner', name: 'Owner', role: 'owner' };
  S.state.user = { id: o.id, name: o.name, role: 'owner' }; net.rev = rev; net.saved = strings(S.state);
}

function leave() { location.replace(HOME); }
net.signOut = async () => { if (pending() && !confirm('Your last entry is not saved yet. Sign out and lose it?')) return; quiet = true; await sb.auth.signOut(); leave(); };
let quiet = false;
window.addEventListener('beforeunload', (e) => { if (!quiet && App && pending() && !net.blocked) e.preventDefault(); });
window.addEventListener('online', () => push());
document.addEventListener('visibilitychange', refresh); window.addEventListener('focus', refresh);

// ---------- first use: load the starting data from the file, straight from the Owner's device to the database
function readStart(text) {
  const m = text.match(/window\.LOS_SEED=(\{[\s\S]*?\})<\/script>/), o = JSON.parse(m ? m[1] : text);
  if (Array.isArray(o.channels) && Array.isArray(o.orders)) return window.LOS.Imp.fromSeed(o);
  if (!Array.isArray(o.orders) || !o.settings || !Array.isArray(o.products)) throw new Error('not ours');
  if (o.sampleData) throw new Error('sample'); return Object.assign(S.defaults(), o);
}
function firstUse() {
  const U = window.LOS.U, E = window.LOS.E; let ready = null;
  start.innerHTML = '<div class="card" style="max-width:560px;margin:40px auto"><h2 style="margin-top:0">Load your business data</h2><p>Choose the <b>layover-dashboard.html</b> file, or a backup you downloaded from it. You only do this once. It goes straight from this device to your private database.</p><label class="fld">Dashboard or backup file<input type="file" id="sf" accept=".html,.json,text/html,application/json"></label><div id="so" role="status"></div><div class="row" style="margin-top:14px"><button class="btn" id="sg" disabled>Save to my account</button><button class="btn sec" id="se">Start empty instead</button></div></div>';
  const out = document.getElementById('so'), go = document.getElementById('sg'), empty = document.getElementById('se');
  document.getElementById('sf').onchange = async (ev) => {
    const f = ev.target.files[0]; ready = null; go.disabled = true; if (!f) return; out.innerHTML = '<p class="mut">Reading…</p>';
    try {
      const st = readStart(await f.text()), t = E.salesTotals(E.lineRows(st, {})), ds = st.orders.map((o) => o.date).sort(); ready = st; go.disabled = false;
      out.innerHTML = '<div class="info"><b>' + U.num(t.orders) + ' orders, ' + U.money(t.net) + '</b>' + (ds.length ? '<br>' + U.niceDate(ds[0]) + ' to ' + U.niceDate(ds[ds.length - 1]) : '') + '<br>' + st.products.length + ' products, ' + st.materials.length + ' ingredients</div>';
    } catch (e) { out.innerHTML = '<div class="err">' + (e.message === 'sample' ? 'That backup holds sample data, not your real records.' : 'This is not a Layover dashboard file or backup.') + '</div>'; }
  };
  const save = async (st) => {
    go.disabled = empty.disabled = true; out.insertAdjacentHTML('beforeend', '<p class="mut" id="sw">Saving. Keep this page open…</p>');
    try {
      const r = await rpc('biz_save', { p_id: firstUse.id = firstUse.id || crypto.randomUUID(), p_base: 0, p_parts: split(st) });
      if (r.ok || r.conflict) { await open(); return; }
    } catch (e) { document.getElementById('sw').outerHTML = '<div class="err">Not saved: ' + U.esc(e instanceof OfflineError ? 'no internet connection.' : e.message) + ' Please try again.</div>'; }
    go.disabled = !ready; empty.disabled = false;
  };
  go.onclick = () => ready && save(ready);
  empty.onclick = () => { if (confirm('Start with no sales history? You can still import POS files later.')) save(S.defaults()); };
}

async function open() {
  start.hidden = false; start.innerHTML = '<p class="mut">Loading your records…</p>';
  const r = await rpc('biz_load', { p_since: 0 });
  if (!r.rev) { firstUse(); return; }
  apply(r.parts, r.rev); S.remote = net; start.remove(); document.getElementById('shell').hidden = false; App = window.LOS.App; App.boot();
}

function armIdle(minutes) {
  let t; const arm = () => { clearTimeout(t); t = setTimeout(async () => { if (net.busy) { arm(); return; } quiet = true; await sb.auth.signOut(); leave(); }, minutes * 60000); };
  ['pointerdown', 'keydown', 'touchstart'].forEach((n) => window.addEventListener(n, arm, { passive: true })); arm();
}

(async () => {
  try {
    const { data } = await sb.auth.getSession(); if (!data.session) { leave(); return; }
    if ((await rpc('cost_access')) !== true) { leave(); return; }   // the server decides; the dashboard code is not even requested before this
    const me = await rpc('club_me').catch(() => null); armIdle((me && me.rules && me.rules.idle_minutes) || 30);
    sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { quiet = true; leave(); } });
    for (const f of FILES) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = `js/${f}.js?v=${VERSION}`; s.onload = ok; s.onerror = () => no(new Error('A page file could not be loaded.')); document.head.append(s); });
    S = window.LOS.Store; await open();
  } catch (e) {
    start.hidden = false; start.innerHTML = '<div class="card" style="max-width:480px;margin:40px auto"><h3>The page could not load</h3><p id="em"></p><div class="row"><button class="btn" id="rl">Try again</button><a class="btn sec" href="../">Back</a></div></div>';
    document.getElementById('em').textContent = e instanceof OfflineError ? 'There is no internet connection.' : e.message; document.getElementById('rl').onclick = () => location.reload();
  }
})();
