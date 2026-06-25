'use strict';
// Seeds the database with the same illustrative data the original design
// generated. Exposed as seed() so the server can auto-seed an empty Turso DB
// on first boot; also runnable directly:  `npm run seed`  /  `npm run reset`.
const { db, ensureSchema, get } = require('./index');

// ---- Synthetic generators (ported from the original design's build()) ----
function buildData() {
  const N = 108, nowIdx = 53; // 2022-01 .. 2030-12 ; nowIdx -> 2026-06
  const pad = (n) => String(n).padStart(2, '0');
  const monthStr = (i) => `${2022 + Math.floor(i / 12)}-${pad((i % 12) + 1)}-01`;

  const mk = (s, n, e, amp) => {
    const a = [];
    for (let i = 0; i < N; i++) {
      let v;
      if (i <= nowIdx) {
        const t = i / nowIdx;
        v = s + (n - s) * Math.pow(t, 1.12);
        v += Math.sin(i * 0.6) * amp + Math.sin(i * 0.27 + 1) * amp * 0.5;
      } else {
        const t = (i - nowIdx) / (N - 1 - nowIdx);
        v = n + (e - n) * t;
      }
      a.push(Math.max(0, Math.round(v / 100) * 100));
    }
    return a;
  };

  const cash = mk(120000, 450000, 700000, 16000);
  const save = mk(50000, 350000, 1100000, 12000);
  const inv = mk(380000, 1200000, 3400000, 55000);
  const cry = mk(40000, 280000, 900000, 30000);
  const debt = mk(300000, 180000, 50000, 9000);
  const flow = mk(8000, 36000, 62000, 3500);

  const candles = [];
  let prev = 600000;
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const trend = 620000 + (1200000 - 620000) * t;
    const o = prev;
    const drift = Math.sin(i * 0.9) * 42000 + Math.sin(i * 0.42 + 0.5) * 55000;
    const c = Math.round((trend + drift) / 100) * 100;
    const h = Math.round((Math.max(o, c) + Math.abs(Math.sin(i * 1.7)) * 36000 + 14000) / 100) * 100;
    const l = Math.round((Math.min(o, c) - Math.abs(Math.cos(i * 1.3)) * 32000 - 11000) / 100) * 100;
    const y = 2024 + Math.floor((6 + i) / 12), m = (6 + i) % 12;
    candles.push({ month: `${y}-${pad(m + 1)}-01`, o, h, l, c });
    prev = c;
  }

  const years = [2022, 2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030];
  const income = [720000, 840000, 960000, 1020000, 1080000, 1200000, 1320000, 1440000, 1560000];
  const expense = [560000, 600000, 640000, 660000, 680000, 720000, 760000, 800000, 840000];

  const snaps = [];
  for (let i = 0; i < N; i++) {
    snaps.push({ month: monthStr(i), cash: cash[i], savings: save[i], investment: inv[i], crypto: cry[i], debt: debt[i], net_flow: flow[i] });
  }

  const budget = [
    { sort: 0, category: 'รายรับ', type: 'income', amount: 85000 },
    { sort: 1, category: 'ที่อยู่อาศัย', type: 'expense', amount: 18000 },
    { sort: 2, category: 'อาหาร', type: 'expense', amount: 12000 },
    { sort: 3, category: 'เดินทาง', type: 'expense', amount: 6000 },
    { sort: 4, category: 'ช้อปปิ้ง', type: 'expense', amount: 8000 },
    { sort: 5, category: 'ออม/ลงทุน', type: 'expense', amount: 20000 },
    { sort: 6, category: 'อื่นๆ', type: 'expense', amount: 5000 },
  ];

  const goals = [
    { sort: 0, name: 'กองทุนฉุกเฉิน', emoji: '💰', current: 300000, target: 300000, color: '#10B981', color2: '#34D399' },
    { sort: 1, name: 'ดาวน์บ้าน', emoji: '🏠', current: 850000, target: 1500000, color: '#5B5BD6', color2: '#818CF8' },
    { sort: 2, name: 'เกษียณ (FIRE)', emoji: '🌴', current: 2100000, target: 10000000, color: '#A855F7', color2: '#C084FC' },
    { sort: 3, name: 'เที่ยวญี่ปุ่น', emoji: '✈️', current: 80000, target: 120000, color: '#F59E0B', color2: '#FBBF24' },
  ];

  const meta = {
    owner_name: 'พอร์ตของภูมิ',
    as_of: '2026-06-01',
    accent: 'iris',
    show_projection: '1',
    currency: 'THB',
    range_label: '2022 – 2030',
  };

  return { snaps, years, income, expense, candles, budget, goals, meta, N };
}

// Seeds the DB. Skips if data already exists unless { force: true }.
async function seed({ force = false } = {}) {
  await ensureSchema();
  const existing = await get('SELECT COUNT(*) AS c FROM snapshots');
  if (existing && existing.c > 0 && !force) {
    return { skipped: true };
  }

  const d = buildData();
  const stmts = [];
  for (const t of ['snapshots', 'yearly', 'candles', 'budget', 'goals', 'meta']) {
    stmts.push({ sql: `DELETE FROM ${t}`, args: [] });
  }
  for (const s of d.snaps) {
    stmts.push({ sql: 'INSERT INTO snapshots (month,cash,savings,investment,crypto,debt,net_flow) VALUES (?,?,?,?,?,?,?)', args: [s.month, s.cash, s.savings, s.investment, s.crypto, s.debt, s.net_flow] });
  }
  d.years.forEach((y, i) => stmts.push({ sql: 'INSERT INTO yearly (year,income,expense) VALUES (?,?,?)', args: [y, d.income[i], d.expense[i]] }));
  for (const k of d.candles) {
    stmts.push({ sql: 'INSERT INTO candles (month,open,high,low,close) VALUES (?,?,?,?,?)', args: [k.month, k.o, k.h, k.l, k.c] });
  }
  for (const b of d.budget) {
    stmts.push({ sql: 'INSERT INTO budget (sort,category,type,amount) VALUES (?,?,?,?)', args: [b.sort, b.category, b.type, b.amount] });
  }
  for (const g of d.goals) {
    stmts.push({ sql: 'INSERT INTO goals (sort,name,emoji,current,target,color,color2) VALUES (?,?,?,?,?,?,?)', args: [g.sort, g.name, g.emoji, g.current, g.target, g.color, g.color2] });
  }
  for (const [k, v] of Object.entries(d.meta)) {
    stmts.push({ sql: 'INSERT INTO meta (key,value) VALUES (?,?)', args: [k, v] });
  }

  await db.batch(stmts, 'write');
  return { skipped: false, counts: { snapshots: d.N, yearly: d.years.length, candles: d.candles.length, budget: d.budget.length, goals: d.goals.length } };
}

module.exports = { seed, buildData };

// CLI entry — `node db/seed.js [--force]`
if (require.main === module) {
  const force = process.argv.includes('--force');
  seed({ force })
    .then((r) => {
      if (r.skipped) console.log('[seed] database already has data — skipping. Use `npm run reset` to wipe & reseed.');
      else console.log(`[seed] done —`, r.counts);
      process.exit(0);
    })
    .catch((e) => { console.error('[seed] FAILED:', e); process.exit(1); });
}
