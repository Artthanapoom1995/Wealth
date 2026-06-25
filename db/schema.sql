-- Wealth Dashboard schema (libSQL / SQLite — works locally and on Turso)
-- Each table maps to one editable part of the dashboard.

-- Monthly balance sheet snapshot. Drives the net-worth area chart,
-- the allocation donut (latest row), the monthly-cashflow chart (net_flow)
-- and the net-worth KPI cards. Rows after meta.as_of are the projection.
CREATE TABLE IF NOT EXISTS snapshots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  month      TEXT    NOT NULL UNIQUE,            -- 'YYYY-MM-01'
  cash       REAL    NOT NULL DEFAULT 0,
  savings    REAL    NOT NULL DEFAULT 0,
  investment REAL    NOT NULL DEFAULT 0,
  crypto     REAL    NOT NULL DEFAULT 0,
  debt       REAL    NOT NULL DEFAULT 0,
  net_flow   REAL    NOT NULL DEFAULT 0
);

-- Yearly income vs expense. Drives the yearly bar chart and the
-- income/expense/cashflow/savings-rate KPI cards.
CREATE TABLE IF NOT EXISTS yearly (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  year    INTEGER NOT NULL UNIQUE,
  income  REAL    NOT NULL DEFAULT 0,
  expense REAL    NOT NULL DEFAULT 0
);

-- Monthly OHLC of the investment portfolio. Drives the candlestick chart.
CREATE TABLE IF NOT EXISTS candles (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT    NOT NULL UNIQUE,                 -- 'YYYY-MM-01'
  open  REAL    NOT NULL,
  high  REAL    NOT NULL,
  low   REAL    NOT NULL,
  close REAL    NOT NULL
);

-- Monthly budget line items. Drives the waterfall chart.
CREATE TABLE IF NOT EXISTS budget (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sort     INTEGER NOT NULL DEFAULT 0,
  category TEXT    NOT NULL,
  type     TEXT    NOT NULL CHECK (type IN ('income','expense')),
  amount   REAL    NOT NULL DEFAULT 0
);

-- Savings goals. Drives the goal progress bars.
CREATE TABLE IF NOT EXISTS goals (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  sort    INTEGER NOT NULL DEFAULT 0,
  name    TEXT    NOT NULL,
  emoji   TEXT    NOT NULL DEFAULT '🎯',
  current REAL    NOT NULL DEFAULT 0,
  target  REAL    NOT NULL DEFAULT 0,
  color   TEXT    NOT NULL DEFAULT '#5B5BD6',    -- gradient start
  color2  TEXT    NOT NULL DEFAULT '#818CF8'     -- gradient end
);

-- Single-row settings as key/value (owner name, as-of month, accent, etc.)
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
