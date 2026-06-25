'use strict';
const path = require('path');
const express = require('express');
const { all, get, run, ensureSchema, isRemote, url } = require('./db');
const { seed } = require('./db/seed');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ----------------------------------------------------------------------------
// Generic CRUD resource factory
// ----------------------------------------------------------------------------
function crud(resource, table, fields, orderBy) {
  const r = express.Router();
  const cols = fields.join(',');
  const placeholders = fields.map(() => '?').join(',');
  const setClause = fields.map((f) => `${f}=?`).join(',');
  const pick = (body) => fields.map((f) => (body ? body[f] : undefined));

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

  r.post('/', async (req, res) => {
    try {
      const info = await run(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`, pick(req.body));
      res.status(201).json(await get(`SELECT * FROM ${table} WHERE id=?`, [info.lastInsertRowid]));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  r.put('/:id', async (req, res) => {
    try {
      const info = await run(`UPDATE ${table} SET ${setClause} WHERE id=?`, [...pick(req.body), req.params.id]);
      if (!info.changes) return res.status(404).json({ error: 'not found' });
      res.json(await get(`SELECT * FROM ${table} WHERE id=?`, [req.params.id]));
    } catch (e) { res.status(400).json({ error: e.message }); }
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

crud('snapshots', 'snapshots', ['month', 'cash', 'savings', 'investment', 'crypto', 'debt', 'net_flow'], 'month');
crud('yearly', 'yearly', ['year', 'income', 'expense'], 'year');
crud('candles', 'candles', ['month', 'open', 'high', 'low', 'close'], 'month');
crud('budget', 'budget', ['sort', 'category', 'type', 'amount'], 'sort, id');
crud('goals', 'goals', ['sort', 'name', 'emoji', 'current', 'target', 'color', 'color2'], 'sort, id');

// ----------------------------------------------------------------------------
// Meta (key/value settings)
// ----------------------------------------------------------------------------
async function getMeta() {
  const rows = await all('SELECT key,value FROM meta');
  return Object.fromEntries(rows.map((x) => [x.key, x.value]));
}

app.get('/api/meta', async (_req, res, next) => {
  try { res.json(await getMeta()); } catch (e) { next(e); }
});

app.put('/api/meta', async (req, res, next) => {
  try {
    const entries = Object.entries(req.body || {});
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
    });
  } catch (e) {
    console.error('[boot] FAILED to start:', e);
    process.exit(1);
  }
})();
