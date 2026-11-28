import app from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { getDummyVerifier } from './services/password.service.js';

async function start() {
  if (!env.safeBrowsingApiKey) {
    console.warn('SAFE_BROWSING_API_KEY is not configured; /api/qr-check will return 503');
  }

  // Se genera antes de aceptar tráfico para igualar tiempos en login.
  await getDummyVerifier();
  await runMigrations();

  const server = app.listen(env.port, () => {
    console.log(`SecureUP API listening on port ${env.port}`);
  });

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);

    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('Failed to start:', error.message);
  if (error.cause?.message) {
    console.error('Cause:', error.cause.message);
  }
  process.exit(1);
});
