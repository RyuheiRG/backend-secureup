import assert from 'node:assert/strict';
import { createHmac, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import { SignJWT } from 'jose';
import { env } from '../../src/config/env.js';
import { pool } from '../../src/db/pool.js';
import { verifyAccessToken } from '../../src/services/jwt.service.js';

const BASE_URL = 'http://127.0.0.1:8080';
const PASSWORD = 'correct horse battery staple';
const email = `test-${randomUUID()}@example.com`;
const wrongSaltEmail = `test-${randomUUID()}@example.com`;

let salt;
let authHash;

async function request(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const body = await response.json().catch(() => null);
  return { response, body };
}

function deriveAuthHash(password, saltBase64, iterations) {
  const masterKey = pbkdf2Sync(
    password.normalize('NFC'),
    Buffer.from(saltBase64, 'base64'),
    iterations,
    32,
    'sha256',
  );

  return createHmac('sha256', masterKey)
    .update(Buffer.concat([Buffer.from('secureup-auth-v1'), Buffer.from([0x01])]))
    .digest();
}

after(async () => {
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [[email, wrongSaltEmail]]);
  await pool.end();
});

test('health responde sin autenticación', async () => {
  const { response, body } = await request('/health');

  assert.equal(response.status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.uptime_seconds, 'number');
});

test('el salt es estable para un correo desconocido', async () => {
  const first = await request(`/api/auth/salt?email=${encodeURIComponent(email)}`);
  const second = await request(`/api/auth/salt?email=${encodeURIComponent(email)}`);

  assert.equal(first.response.status, 200);
  assert.equal(second.response.status, 200);
  assert.equal(first.body.salt, second.body.salt);
  assert.equal(Buffer.from(first.body.salt, 'base64').length, 16);
  assert.equal(first.body.kdf_version, 1);
  assert.equal(first.body.kdf_iterations, 600000);
  assert.equal(first.response.headers.get('cache-control'), 'no-store');
  assert.ok(first.response.headers.get('x-request-id'));

  salt = first.body.salt;
});

test('registra un usuario y devuelve un JWT verificable', async () => {
  authHash = deriveAuthHash(PASSWORD, salt, 600000);

  const { response, body } = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email,
      auth_hash: authHash.toString('base64'),
      kdf_salt: salt,
      kdf_version: 1,
      kdf_iterations: 600000,
    }),
  });

  assert.equal(response.status, 201);
  assert.equal(body.token_type, 'Bearer');
  assert.equal(body.expires_in, 1800);
  assert.equal(body.user.email, email);

  const payload = await verifyAccessToken(body.access_token);
  assert.equal(payload.sub, body.user.id);

  const stored = await pool.query(
    'SELECT auth_verifier, kdf_salt, kdf_version, kdf_iterations FROM users WHERE email = $1',
    [email],
  );

  assert.equal(stored.rowCount, 1);
  assert.match(stored.rows[0].auth_verifier, /^\$argon2id\$/);
  assert.notEqual(stored.rows[0].auth_verifier, authHash.toString('base64'));
  assert.equal(stored.rows[0].kdf_salt.toString('base64'), salt);
  assert.equal(stored.rows[0].kdf_version, 1);
  assert.equal(stored.rows[0].kdf_iterations, 600000);
});

test('devuelve el salt guardado para un correo registrado', async () => {
  const { response, body } = await request(
    `/api/auth/salt?email=${encodeURIComponent(email.toUpperCase())}`,
  );

  assert.equal(response.status, 200);
  assert.equal(body.salt, salt);
  assert.equal(body.kdf_version, 1);
  assert.equal(body.kdf_iterations, 600000);
});

test('inicia sesión con el auth_hash correcto', async () => {
  const { response, body } = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      auth_hash: authHash.toString('base64'),
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(body.user.email, email);
  assert.ok(body.access_token);
});

test('rechaza un auth_hash incorrecto con un error genérico', async () => {
  const { response, body } = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      auth_hash: randomBytes(32).toString('base64'),
    }),
  });

  assert.equal(response.status, 401);
  assert.equal(body.error.code, 'INVALID_CREDENTIALS');
});

test('un correo inexistente devuelve el mismo error genérico', async () => {
  const missingEmail = `missing-${randomUUID()}@example.com`;
  const { response, body } = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: missingEmail,
      auth_hash: randomBytes(32).toString('base64'),
    }),
  });

  assert.equal(response.status, 401);
  assert.equal(body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(body.error.message, 'Credenciales incorrectas');
});

test('rechaza un registro duplicado', async () => {
  const { response, body } = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email,
      auth_hash: authHash.toString('base64'),
      kdf_salt: salt,
      kdf_version: 1,
      kdf_iterations: 600000,
    }),
  });

  assert.equal(response.status, 409);
  assert.equal(body.error.code, 'EMAIL_TAKEN');
});

test('rechaza un registro cuyo salt no coincide', async () => {
  const { response, body } = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: wrongSaltEmail,
      auth_hash: randomBytes(32).toString('base64'),
      kdf_salt: randomBytes(16).toString('base64'),
      kdf_version: 1,
      kdf_iterations: 600000,
    }),
  });

  assert.equal(response.status, 409);
  assert.equal(body.error.code, 'SALT_CHANGED');
});

test('valida el correo y el auth_hash', async () => {
  const invalidEmail = await request('/api/auth/salt?email=not-an-email');
  assert.equal(invalidEmail.response.status, 400);
  assert.equal(invalidEmail.body.error.code, 'VALIDATION_ERROR');

  const invalidHash = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, auth_hash: 'abc' }),
  });
  assert.equal(invalidHash.response.status, 400);
  assert.equal(invalidHash.body.error.code, 'VALIDATION_ERROR');
});

test('las rutas desconocidas usan el formato único de error', async () => {
  const { response, body } = await request('/api/unknown');

  assert.equal(response.status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(body.error.request_id, response.headers.get('x-request-id'));
});

test('rechaza un JWT vencido con TOKEN_EXPIRED', async () => {
  const now = Math.floor(Date.now() / 1000);
  const secret = new Uint8Array(Buffer.from(env.jwtSecret, 'base64'));

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(randomUUID())
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt(now - 3600)
    .setExpirationTime(now - 1800)
    .sign(secret);

  const { response, body } = await request('/api/qr-check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ url: 'https://example.com/' }),
  });

  assert.equal(response.status, 401);
  assert.equal(body.error.code, 'TOKEN_EXPIRED');
});

test('rechaza JSON inválido y cuerpos demasiado grandes', async () => {
  const malformed = await request('/api/auth/login', {
    method: 'POST',
    body: '{',
  });

  assert.equal(malformed.response.status, 400);
  assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');

  const tooLarge = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: `${'a'.repeat(1_100_000)}@example.com` }),
  });

  assert.equal(tooLarge.response.status, 413);
  assert.equal(tooLarge.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('limita los intentos de login repetidos', async () => {
  let sawRateLimit = false;

  for (let i = 0; i < 12; i += 1) {
    const { response, body } = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        auth_hash: randomBytes(32).toString('base64'),
      }),
    });

    if (response.status === 429) {
      assert.equal(body.error.code, 'RATE_LIMITED');
      assert.ok(response.headers.get('retry-after'));
      sawRateLimit = true;
      break;
    }
  }

  assert.equal(sawRateLimit, true);
});
