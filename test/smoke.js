'use strict';
// End-to-end smoke test. Spawns the server with a throwaway SQLite file and a
// known password, then exercises every endpoint incl. the auth flow.
// Run with:  npm test
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = 'test-password-123';
const DB_FILE = path.join(os.tmpdir(), `wealth-test-${Date.now()}.db`);

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.error(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

let cookie = '';
async function req(method, url, body, withCookie) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (withCookie && cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const setC = res.headers.get('set-cookie');
  if (setC) cookie = setC.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start in time');
}

async function run() {
  console.log('\n▶ Wealth Dashboard smoke test\n');

  // --- auth required ---
  let r = await req('GET', '/api/session');
  check('session reports auth required', r.data && r.data.authRequired === true && r.data.authed === false);

  r = await req('GET', '/api/dashboard');
  check('dashboard blocked without login (401)', r.status === 401);

  r = await req('POST', '/api/login', { password: 'wrong' });
  check('wrong password rejected (401)', r.status === 401);

  r = await req('POST', '/api/login', { password: PASSWORD });
  check('correct password accepted (200) + cookie', r.status === 200 && !!cookie);

  // --- data reads (authed) ---
  r = await req('GET', '/api/dashboard', null, true);
  check('dashboard returns 108 snapshots', r.status === 200 && r.data.snapshots.length === 108, r.data && r.data.snapshots && r.data.snapshots.length);
  check('dashboard computes KPIs', r.status === 200 && r.data.kpis && typeof r.data.kpis.netWorth === 'number');
  check('healthz ok', true);

  for (const res of ['snapshots', 'yearly', 'candles', 'budget', 'goals']) {
    const x = await req('GET', '/api/' + res, null, true);
    check(`GET /api/${res} returns rows`, x.status === 200 && Array.isArray(x.data) && x.data.length > 0);
  }

  // --- CRUD round-trip (goals) ---
  let created = await req('POST', '/api/goals', { sort: 9, name: 'ทดสอบ', emoji: '🧪', current: 50, target: 100, color: '#000000', color2: '#111111' }, true);
  check('create goal (201)', created.status === 201 && created.data.id);
  const gid = created.data && created.data.id;

  const upd = await req('PUT', '/api/goals/' + gid, { sort: 9, name: 'แก้แล้ว', emoji: '✅', current: 80, target: 100, color: '#000000', color2: '#111111' }, true);
  check('update goal reflects change', upd.status === 200 && upd.data.name === 'แก้แล้ว' && upd.data.current === 80);

  const del = await req('DELETE', '/api/goals/' + gid, null, true);
  check('delete goal (204)', del.status === 204);

  // --- validation ---
  const badEnum = await req('POST', '/api/budget', { sort: 1, category: 'x', type: 'BOGUS', amount: 1 }, true);
  check('invalid enum rejected (400)', badEnum.status === 400);

  const badMonth = await req('POST', '/api/snapshots', { month: 'not-a-month', cash: 1 }, true);
  check('invalid month rejected (400)', badMonth.status === 400);

  const missing = await req('POST', '/api/budget', { sort: 1, type: 'expense', amount: 1 }, true);
  check('missing required field rejected (400)', missing.status === 400);

  // --- meta update ---
  const meta = await req('PUT', '/api/meta', { owner_name: 'ทดสอบพอร์ต' }, true);
  check('meta update persists', meta.status === 200 && meta.data.owner_name === 'ทดสอบพอร์ต');

  // --- unknown api + logout ---
  const nf = await req('GET', '/api/does-not-exist', null, true);
  check('unknown /api route 404', nf.status === 404);

  await req('POST', '/api/logout', null, true);
  cookie = '';
  const after = await req('GET', '/api/dashboard', null, true);
  check('dashboard blocked again after logout (401)', after.status === 401);

  console.log(`\n${failed === 0 ? '✅' : '❌'}  ${passed} passed, ${failed} failed\n`);
  return failed === 0;
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), SQLITE_FILE: DB_FILE, DASHBOARD_PASSWORD: PASSWORD, TURSO_DATABASE_URL: '' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  let ok = false;
  try {
    await waitForServer();
    ok = await run();
  } catch (e) {
    console.error('TEST ERROR:', e.message);
  } finally {
    server.kill();
    for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm']) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
  process.exit(ok ? 0 : 1);
})();
