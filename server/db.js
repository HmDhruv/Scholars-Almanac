/**
 * Postgres connection pool. One DATABASE_URL drives both local development
 * and the hosted database — nothing else in the app touches the driver.
 *
 * On Neon, DATABASE_URL is the POOLED (-pooler) connection string, which is the
 * right endpoint for a long-running Express server: many app connections share
 * a few Postgres backends. Schema migrations use DATABASE_URL_UNPOOLED instead
 * (see db/migrate.js).
 */
require('dotenv').config();
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.warn('[db] DATABASE_URL is not set — copy .env.example to .env and fill it in.');
}

const pool = new Pool({
  connectionString: connectionString || undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  application_name: 'scholars-almanac',
});

pool.on('error', (err) => {
  console.error('[db] idle client error:', err.message);
});

async function query(text, params) {
  return pool.query(text, params);
}

/** Runs fn inside a transaction with a dedicated client. */
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, tx };
