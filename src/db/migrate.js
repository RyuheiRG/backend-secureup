import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const MIGRATION_LOCK_KEY = 724001;

export async function runMigrations() {
  const client = await pool.connect();

  try {
    // Evita que dos instancias apliquen migraciones al mismo tiempo.
    await client.query(`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.name));

    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    let appliedCount = 0;

    for (const file of files) {
      if (applied.has(file)) continue;

      const sql = await readFile(path.join(migrationsDir, file), 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        appliedCount += 1;
        console.log(`Migration applied: ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration failed: ${file}`, { cause: error });
      }
    }

    if (appliedCount === 0) {
      console.log('Database schema is up to date');
    }

    return appliedCount;
  } finally {
    await client
      .query(`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`)
      .catch(() => {});
    client.release();
  }
}
