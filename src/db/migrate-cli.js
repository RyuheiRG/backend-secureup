import { logger } from '../logger.js';
import { runMigrations } from './migrate.js';

try {
  await runMigrations();
} catch (error) {
  logger.fatal({ err: error }, 'migration failed');
  process.exitCode = 1;
  logger.flush();
}
