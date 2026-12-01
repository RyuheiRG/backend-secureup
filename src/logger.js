import pino from 'pino';
import { env } from './config/env.js';

const REDACT_PATHS = [
  // Se redactan objetos completos, no solo campos conocidos: así un log
  // accidental de `req` no filtra cabeceras, cuerpos ni credenciales.
  'req.headers',
  'req.body',
  'req.query',
  'auth_hash',
  'current_auth_hash',
  'new_auth_hash',
  'blob',
  'password',
];

export function createLogger({ level, stream } = {}) {
  return pino(
    {
      level: level ?? (env.nodeEnv === 'production' ? 'info' : 'debug'),
      redact: {
        paths: REDACT_PATHS,
        censor: '[Redacted]',
      },
      serializers: {
        err: pino.stdSerializers.err,
      },
    },
    stream,
  );
}

export const logger = createLogger();
