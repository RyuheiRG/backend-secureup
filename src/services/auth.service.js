import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { HttpError } from '../utils/HttpError.js';
import { issueAccessToken } from './jwt.service.js';
import { getDummyVerifier, hashAuthHash, verifyAuthHash } from './password.service.js';
import { normalizeEmail, pendingSaltFor } from './pendingSalt.service.js';

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function authResponse(user) {
  const accessToken = await issueAccessToken(user.id);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: env.jwtTtlSeconds,
    user: {
      id: user.id,
      email: user.email,
    },
  };
}

export async function getSalt(email) {
  const normalized = normalizeEmail(email);
  const { rows } = await pool.query(
    'SELECT kdf_salt, kdf_version, kdf_iterations FROM users WHERE email = $1',
    [normalized],
  );

  if (rows.length > 0) {
    const user = rows[0];
    return {
      salt: user.kdf_salt.toString('base64'),
      kdf_version: user.kdf_version,
      kdf_iterations: user.kdf_iterations,
    };
  }

  return {
    salt: pendingSaltFor(normalized).toString('base64'),
    kdf_version: env.kdfVersion,
    kdf_iterations: env.kdfIterations,
  };
}

export async function register({ email, authHash, kdfSalt, kdfVersion, kdfIterations }) {
  const normalized = normalizeEmail(email);

  const existing = await pool.query('SELECT 1 FROM users WHERE email = $1', [normalized]);
  if (existing.rowCount > 0) {
    throw new HttpError(409, 'EMAIL_TAKEN', 'El correo ya está registrado');
  }

  if (!safeEqual(pendingSaltFor(normalized), kdfSalt)) {
    throw new HttpError(409, 'SALT_CHANGED', 'El salt cambió; repite el flujo');
  }

  const authVerifier = await hashAuthHash(authHash);

  let user;
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (email, auth_verifier, kdf_salt, kdf_version, kdf_iterations)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email`,
      [normalized, authVerifier, kdfSalt, kdfVersion, kdfIterations],
    );
    user = rows[0];
  } catch (error) {
    if (error?.code === '23505') {
      throw new HttpError(409, 'EMAIL_TAKEN', 'El correo ya está registrado');
    }
    throw error;
  }

  return authResponse(user);
}

export async function login({ email, authHash }) {
  const normalized = normalizeEmail(email);
  const { rows } = await pool.query(
    'SELECT id, email, auth_verifier FROM users WHERE email = $1',
    [normalized],
  );

  if (rows.length === 0) {
    // Verificación señuelo: mismo coste que un usuario real.
    await verifyAuthHash(await getDummyVerifier(), authHash);
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Credenciales incorrectas');
  }

  const user = rows[0];
  const valid = await verifyAuthHash(user.auth_verifier, authHash);

  if (!valid) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Credenciales incorrectas');
  }

  return authResponse(user);
}
