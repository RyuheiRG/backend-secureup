import app from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { logger } from './logger.js';
import { getDummyVerifier } from './services/password.service.js';

async function start() {
  if (!env.safeBrowsingApiKey) {
    logger.warn('SAFE_BROWSING_API_KEY is not configured; /api/qr-check will return 503');
  }

  // Se genera antes de aceptar tráfico para igualar tiempos en login.
  await getDummyVerifier();
  await runMigrations();

  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, 'SecureUP API listening');
  });

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutdown requested');

    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  logger.fatal({ err: error }, 'failed to start');
  process.exitCode = 1;
  logger.flush(() => process.exit(1));
});
