import http from 'http'; import fs from 'fs'; import path from 'path'; import pg from 'pg';
const pool = new pg.Pool({ host: '127.0.0.1', user: 'postgres', password: 'x', database: 'costing_test' }), ROOT = '/home/user/renjnt-cpu/layover-club';
const T = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html' };
http.createServer(async (q, s) => {
  if (q.url.startsWith('/rpc/')) { let b = ''; for await (const x of q) b += x; const fn = q.url.slice(5), a = JSON.parse(b || '{}'), uid = q.headers['x-user'], k = Object.keys(a), c = await pool.connect();
    try { await c.query('begin'); await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(uid ? { sub: uid } : {})]); await c.query('set local role ' + (uid ? 'authenticated' : 'anon')); await c.query("set local statement_timeout='8s'");
      const r = await c.query(`select to_jsonb(public."${fn}"(${k.map((n, i) => `"${n}" => $${i + 1}`).join(',')})) v`, k.map((n) => (a[n] && typeof a[n] === 'object' ? JSON.stringify(a[n]) : a[n]))); await c.query('commit'); s.end(JSON.stringify({ data: r.rows[0].v, error: null })); }
    catch (e) { await c.query('rollback'); s.end(JSON.stringify({ data: null, error: { message: e.message, code: e.code } })); } finally { c.release(); } return; }
  const f = path.join(ROOT, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', T[f.split('.').pop()] || 'text/plain'); s.end(fs.readFileSync(f));
}).listen(8123);
