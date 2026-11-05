/**
 * Applies every .sql file in db/ exactly once, recording each in
 * schema_migrations. Safe to run repeatedly (server boots through it too).
 *
 * Neon guidance: schema migrations go over the DIRECT (non-pooled) connection,
 * application traffic goes over the pooled one. When neon deploy pulls
 * DATABASE_URL_UNPOOLED we use it here and fall back to DATABASE_URL otherwise
 * (local Postgres, CI, any single-endpoint database).
 */
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { pool } = require('../server/db');

/** A one-connection pool on the direct endpoint, or null if there isn't one. */
function directPool() {
  const direct = process.env.DATABASE_URL_UNPOOLED;
  if (!direct || direct === process.env.DATABASE_URL) return null;
  return new Pool({
    connectionString: direct,
    max: 1,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
    application_name: 'scholars-almanac-migrate',
  });
}

async function migrate() {
  const own = directPool();
  const db = own || pool;
  console.log(`[migrate] using ${own ? 'direct (unpooled)' : 'pooled'} connection`);
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

    const dir = __dirname;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      const already = await db.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
      if (already.rowCount) continue;
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[migrate] applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  } finally {
    if (own) await own.end();
  }
}

module.exports = { migrate };

if (require.main === module) {
  migrate()
    .then(() => { console.log('[migrate] up to date'); return pool.end(); })
    .catch((err) => { console.error('[migrate] failed:', err.message); process.exit(1); });
}
