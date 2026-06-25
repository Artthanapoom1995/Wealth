'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const { all, get, run, ensureSchema, isRemote, url } = require('./db');
const { seed } = require('./db/seed');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1); // Render/Vercel run behind a proxy

// Security headers. CSP is permissive enough for the jsDelivr + Google Fonts
// CDNs the page uses; frame-ancestors is intentionally left open so the app
// can be embedded in dev preview tools. No inline scripts are used.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self'",
      "manifest-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
});

app.use(compression());
app.use(express.json({ limit: '512kb' }));
// Revalidate HTML/JS/CSS on every load (etag → cheap 304s) so updates ship
// immediately; long-cache only the rarely-changing images.
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  setHeaders: (res, filePath) => {
    if (/\.(png|svg|ico|webmanifest)$/i.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=86400');
    else res.setHeader('Cache-Control', 'no-cache');
  },
}));

// ----------------------------------------------------------------------------
// Authentication (opt-in). Set DASHBOARD_PASSWORD to lock the dashboard.
// With no password set, the API is open (handy for local dev) but we warn.
// Static files (the empty HTML shell) stay public; all data lives behind /api.
// ----------------------------------------------------------------------------
const AUTH_PASSWORD = process.env.DASHBOARD_PASSWORD || '';
const AUTH_ENABLED = !!AUTH_PASSWORD;
const SIGNING_KEY = process.env.SESSION_SECRET || AUTH_PASSWORD || 'dev-insecure-key';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', SIGNING_KEY).update(data).digest('base64url');
function makeToken() {
  const payload = b64(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS }));
  return payload + '.' + sign(payload);
}
function validToken(tok) {
  if (!tok || tok.indexOf('.') < 0) return false;
  const [p, s] = tok.split('.');
  const expected = sign(p);
  if (s.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
function parseCookies(req) {
  return (req.headers.cookie || '').split(';').reduce((acc, c) => {
    const i = c.indexOf('='); if (i < 0) return acc;
    acc[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); return acc;
  }, {});
}
const isAuthed = (req) => !AUTH_ENABLED || validToken(parseCookies(req).sid);
const isHttps = (req) => req.secure || req.headers['x-forwarded-proto'] === 'https';

app.get('/api/session', (req, res) => res.json({ authRequired: AUTH_ENABLED, authed: isAuthed(req) }));

app.post('/api/login', (req, res) => {
  if (!AUTH_ENABLED) return res.json({ ok: true, authRequired: false });
  const pw = Buffer.from(String((req.body && req.body.password) || ''));
  const expected = Buffer.from(AUTH_PASSWORD);
  const ok = pw.length === expected.length && crypto.timingSafeEqual(pw, expected);
  if (!ok) return res.status(401).json({ error: 'รหัสผ่านไม่ถูกต้อง' });
  res.setHeader('Set-Cookie',
    `sid=${makeToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${isHttps(req) ? '; Secure' : ''}`);
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
  res.json({ ok: true });
});

// Guard everything else under /api (login/logout/session are already handled).
app.use('/api', (req, res, next) => {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: 'unauthorized' });
});

// ----------------------------------------------------------------------------
// Field specs (drive both SQL and validation/coercion)
// ----------------------------------------------------------------------------
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/;

function coerce(field, value) {
  const { name, type, required } = field;
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`field "${name}" is required`);
    if (type === 'num' || type === 'int') return 0;
    if (type === 'text') return '';
    if (type === 'month' || type === 'enum') throw new Error(`field "${name}" is required`);
  }
  switch (type) {
    case 'num': {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`field "${name}" must be a number`);
      return n;
    }
    case 'int': {
      const n = parseInt(value, 10);
      if (!Number.isFinite(n)) throw new Error(`field "${name}" must be an integer`);
      return n;
    }
    case 'month': {
      const s = String(value);
      if (!MONTH_RE.test(s)) throw new Error(`field "${name}" must be YYYY-MM`);
      return s.length === 7 ? s + '-01' : s;
    }
    case 'enum':
      if (!field.values.includes(value)) throw new Error(`field "${name}" must be one of ${field.values.join(', ')}`);
      return value;
    case 'text':
    default: {
      const s = String(value).trim();
      if (required && !s) throw new Error(`field "${name}" is required`);
      return s;
    }
  }
}

// ----------------------------------------------------------------------------
// Generic CRUD resource factory
// ----------------------------------------------------------------------------
function crud(resource, table, fields, orderBy) {
  const r = express.Router();
  const names = fields.map((f) => f.name);
  const cols = names.join(',');
  const placeholders = names.map(() => '?').join(',');
  const setClause = names.map((n) => `${n}=?`).join(',');
  const build = (body) => fields.map((f) => coerce(f, body ? body[f.name] : undefined));

  r.get('/', async (_req, res, next) => {
    try { res.json(await all(`SELECT * FROM ${table} ORDER BY ${orderBy}`)); } catch (e) { next(e); }
  });

  r.get('/:id', async (req, res, next) => {
    try {
      const row = await get(`SELECT * FROM ${table} WHERE id=?`, [req.params.id]);
      if (!row) return res.status(404).json({ error: 'not found' });
      res.json(row);
    } catch (e) { next(e); }
  });

  r.post('/', async (req, res, next) => {
    let values;
    try { values = build(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
    try {
      const info = await run(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`, values);
      res.status(201).json(await get(`SELECT * FROM ${table} WHERE id=?`, [info.lastInsertRowid]));
    } catch (e) { next(e); }
  });

  r.put('/:id', async (req, res, next) => {
    let values;
    try { values = build(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
    try {
      const info = await run(`UPDATE ${table} SET ${setClause} WHERE id=?`, [...values, req.params.id]);
      if (!info.changes) return res.status(404).json({ error: 'not found' });
      res.json(await get(`SELECT * FROM ${table} WHERE id=?`, [req.params.id]));
    } catch (e) { next(e); }
  });

  r.delete('/:id', async (req, res, next) => {
    try {
      const info = await run(`DELETE FROM ${table} WHERE id=?`, [req.params.id]);
      if (!info.changes) return res.status(404).json({ error: 'not found' });
      res.status(204).end();
    } catch (e) { next(e); }
  });

  app.use(`/api/${resource}`, r);
}

crud('snapshots', 'snapshots', [
  { name: 'month', type: 'month', required: true },
  { name: 'cash', type: 'num' }, { name: 'savings', type: 'num' }, { name: 'investment', type: 'num' },
  { name: 'crypto', type: 'num' }, { name: 'debt', type: 'num' }, { name: 'net_flow', type: 'num' },
], 'month');

crud('yearly', 'yearly', [
  { name: 'year', type: 'int', required: true },
  { name: 'income', type: 'num' }, { name: 'expense', type: 'num' },
], 'year');

crud('candles', 'candles', [
  { name: 'month', type: 'month', required: true },
  { name: 'open', type: 'num', required: true }, { name: 'high', type: 'num', required: true },
  { name: 'low', type: 'num', required: true }, { name: 'close', type: 'num', required: true },
], 'month');

crud('budget', 'budget', [
  { name: 'sort', type: 'int' },
  { name: 'category', type: 'text', required: true },
  { name: 'type', type: 'enum', values: ['income', 'expense'], required: true },
  { name: 'amount', type: 'num' },
], 'sort, id');

crud('goals', 'goals', [
  { name: 'sort', type: 'int' },
  { name: 'name', type: 'text', required: true },
  { name: 'emoji', type: 'text' },
  { name: 'current', type: 'num' }, { name: 'target', type: 'num' },
  { name: 'color', type: 'text' }, { name: 'color2', type: 'text' },
], 'sort, id');

// ----------------------------------------------------------------------------
// Meta (key/value settings)
// ----------------------------------------------------------------------------
const META_KEYS = new Set(['owner_name', 'as_of', 'accent', 'show_projection', 'currency', 'range_label']);

async function getMeta() {
  const rows = await all('SELECT key,value FROM meta');
  return Object.fromEntries(rows.map((x) => [x.key, x.value]));
}

app.get('/api/meta', async (_req, res, next) => {
  try { res.json(await getMeta()); } catch (e) { next(e); }
});

app.put('/api/meta', async (req, res, next) => {
  try {
    const entries = Object.entries(req.body || {}).filter(([k]) => META_KEYS.has(k));
    if (entries.length) {
      await Promise.all(entries.map(([k, v]) =>
        run('INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, String(v)])
      ));
    }
    res.json(await getMeta());
  } catch (e) { next(e); }
});

// ----------------------------------------------------------------------------
// Aggregate endpoint the dashboard reads — raw series + derived KPIs
// ----------------------------------------------------------------------------
const assetsOf = (s) => s.cash + s.savings + s.investment + s.crypto;
const netOf = (s) => assetsOf(s) - s.debt;
const pct = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : null);

app.get('/api/dashboard', async (_req, res, next) => {
  try {
    const [meta, snaps, yearly, candles, budget, goals] = await Promise.all([
      getMeta(),
      all('SELECT * FROM snapshots ORDER BY month'),
      all('SELECT * FROM yearly ORDER BY year'),
      all('SELECT * FROM candles ORDER BY month'),
      all('SELECT * FROM budget ORDER BY sort, id'),
      all('SELECT * FROM goals ORDER BY sort, id'),
    ]);

    const asOf = meta.as_of || (snaps.length ? snaps[snaps.length - 1].month : null);
    let nowIdx = snaps.findIndex((s) => s.month === asOf);
    if (nowIdx < 0) {
      nowIdx = snaps.filter((s) => s.month <= asOf).length - 1;
      if (nowIdx < 0) nowIdx = snaps.length - 1;
    }

    const cur = snaps[nowIdx] || null;
    const prev12 = nowIdx >= 12 ? snaps[nowIdx - 12] : null;
    const last = snaps.length ? snaps[snaps.length - 1] : null;

    const curYearNum = cur ? Number(cur.month.slice(0, 4)) : null;
    const curYear = yearly.find((y) => y.year === curYearNum) || yearly[yearly.length - 1] || null;
    const prevYear = curYear ? yearly.find((y) => y.year === curYear.year - 1) : null;

    let kpis = null;
    if (cur && curYear) {
      const assets = assetsOf(cur);
      const debt = cur.debt;
      const net = assets - debt;
      const incomeMo = curYear.income / 12;
      const expenseMo = curYear.expense / 12;
      const cashflowMo = incomeMo - expenseMo;
      const savingsRate = curYear.income ? (cashflowMo / incomeMo) * 100 : 0;
      const prevSavingsRate =
        prevYear && prevYear.income ? ((prevYear.income - prevYear.expense) / prevYear.income) * 100 : null;

      const first = snaps[0];
      const yearsElapsed = first ? nowIdx / 12 : 0;
      const annualGrowth =
        first && netOf(first) > 0 && yearsElapsed > 0
          ? (Math.pow(net / netOf(first), 1 / yearsElapsed) - 1) * 100
          : null;

      kpis = {
        asOf,
        ownerName: meta.owner_name || '',
        rangeLabel: meta.range_label || '',
        currency: meta.currency || 'THB',
        netWorth: net, assets, debt, annualGrowth,
        projection: last ? netOf(last) : null,
        incomeMo, expenseMo, cashflowMo, savingsRate,
        changes: {
          assets: prev12 ? pct(assets, assetsOf(prev12)) : null,
          debt: prev12 ? pct(debt, prev12.debt) : null,
          income: prevYear ? pct(curYear.income, prevYear.income) : null,
          expense: prevYear ? pct(curYear.expense, prevYear.expense) : null,
          cashflow: prevYear && prevYear.income ? pct(cashflowMo, (prevYear.income - prevYear.expense) / 12) : null,
          savingsRatePoints: prevSavingsRate != null ? savingsRate - prevSavingsRate : null,
        },
      };
    }

    res.json({ meta, nowIdx, snapshots: snaps, yearly, candles, budget, goals, kpis });
  } catch (e) { next(e); }
});

// Health check — for uptime monitors (keep-awake) and platform probes.
app.get('/healthz', async (_req, res) => {
  try {
    await get('SELECT 1 AS ok');
    res.json({ status: 'ok', db: isRemote ? 'turso' : 'local', time: new Date().toISOString() });
  } catch (e) {
    res.status(503).json({ status: 'degraded', error: e.message });
  }
});

// Unknown API routes → JSON 404 (instead of falling through to static).
app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

// Centralised error handler.
app.use((err, _req, res, _next) => {
  console.error('[api error]', err);
  res.status(500).json({ error: err.message || 'internal error' });
});

// ----------------------------------------------------------------------------
// Boot: ensure schema, auto-seed an empty database, then listen.
// ----------------------------------------------------------------------------
(async () => {
  try {
    await ensureSchema();
    const result = await seed(); // no-op if data already exists
    if (!result.skipped) console.log('[boot] empty database detected — seeded sample data.');
    app.listen(PORT, () => {
      console.log(`Wealth Dashboard running →  http://localhost:${PORT}`);
      console.log(`[boot] database: ${isRemote ? 'Turso (' + url + ')' : 'local SQLite file'}`);
      console.log(`[boot] auth: ${AUTH_ENABLED ? 'ENABLED (password protected)' : 'DISABLED'}`);
      if (!AUTH_ENABLED && isRemote) {
        console.warn('[boot] ⚠  Running on a cloud database with NO password — set DASHBOARD_PASSWORD to protect your data.');
      }
    });
  } catch (e) {
    console.error('[boot] FAILED to start:', e);
    process.exit(1);
  }
})();
