import app from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { logger } from './logger.js';
import { getDummyVerifier } from './services/password.service.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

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

    // Deja de aceptar tráfico y cierra las conexiones idle de inmediato.
    server.closeIdleConnections();

    // Si una petición se queda colgada, fuerza el cierre a los 10 s. El
    // callback de close() se ejecuta después y permite cerrar el pool.
    const forceCloseTimer = setTimeout(() => {
      logger.warn({ timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'forcing open connections closed');
      server.closeAllConnections();
    }, SHUTDOWN_TIMEOUT_MS);
    forceCloseTimer.unref();

    // Red de seguridad: si el pool tampoco termina, no dejamos el contenedor
    // colgado hasta que Docker lo mate.
    const hardExitTimer = setTimeout(() => {
      logger.warn('shutdown did not finish in time; exiting');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS + 2_000);
    hardExitTimer.unref();

    server.close(async () => {
      clearTimeout(forceCloseTimer);
      clearTimeout(hardExitTimer);
      await pool.end();
      logger.info('shutdown complete');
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
