import { runMigrations } from './migrate.js';
import { pool } from './pool.js';

try {
  await runMigrations();
} catch (error) {
  console.error('Migration failed:', error.message);
  if (error.cause?.message) {
    console.error('Cause:', error.cause.message);
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
