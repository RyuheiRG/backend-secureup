#!/usr/bin/env node
/**
 * Ejecuta lint, pruebas unitarias y pruebas de integración.
 *
 * Las pruebas de integración se ejecutan dentro del contenedor `api` para que
 * usen la red interna de Docker (`db:5432`) y el entorno real del servicio.
 * Requiere `docker compose up -d --build` y un `.env` local válido.
 *
 * Uso: npm run test:all
 */

import { spawnSync } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, args, { allowFailure = false } = {}) {
  // En Windows, Node 22 exige shell para ejecutar .cmd (npm.cmd); sin esto
  // spawnSync falla con EINVAL.
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    if (!allowFailure) throw result.error;
    return 1;
  }
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`Falló: ${command} ${args.join(' ')} (código ${result.status})`);
  }
  return result.status ?? 1;
}

function main() {
  run(npm, ['run', 'lint']);
  run(npm, ['test']);

  try {
    run('docker', ['compose', 'exec', '-T', '-u', 'root', 'api', 'rm', '-rf', '/app/test']);
    run('docker', ['compose', 'cp', 'test', 'api:/app/test']);
    run('docker', ['compose', 'exec', '-T', 'api', 'node', '--test', 'test/integration/*.test.js']);
  } finally {
    // Reinicia la API para limpiar los rate limits en memoria, incluso si la
    // suite falló. No oculta el error original si el reinicio también falla.
    run('docker', ['compose', 'restart', 'api'], { allowFailure: true });
  }
}

try {
  main();
  console.log('test:all OK');
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
