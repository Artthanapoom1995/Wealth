'use strict';
const path = require('path');
const fs = require('fs');
const { createClient } = require('@libsql/client');

// In production set TURSO_DATABASE_URL (+ TURSO_AUTH_TOKEN) → uses Turso cloud.
// Locally, with neither set, it falls back to a plain SQLite file
// (override the path with SQLITE_FILE — used by the test suite).
const localFile = process.env.SQLITE_FILE || path.join(__dirname, 'wealth.db');
const url = process.env.TURSO_DATABASE_URL || 'file:' + localFile;
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
const isRemote = !!process.env.TURSO_DATABASE_URL;

const db = createClient({ url, authToken });

// Apply schema (idempotent — every statement is CREATE TABLE IF NOT EXISTS).
async function ensureSchema() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await db.executeMultiple(sql);
}

const norm = (args) => (args || []).map((v) => (v === undefined ? null : v));

// Return rows as plain objects keyed by column name.
async function all(sql, args = []) {
  const r = await db.execute({ sql, args: norm(args) });
  return r.rows.map((row) => {
    const o = {};
    for (const c of r.columns) o[c] = row[c];
    return o;
  });
}

async function get(sql, args = []) {
  const rows = await all(sql, args);
  return rows[0] || null;
}

async function run(sql, args = []) {
  const r = await db.execute({ sql, args: norm(args) });
  return {
    changes: r.rowsAffected,
    lastInsertRowid: r.lastInsertRowid != null ? Number(r.lastInsertRowid) : null,
  };
}

module.exports = { db, ensureSchema, all, get, run, isRemote, url };
