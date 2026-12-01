import assert from 'node:assert/strict';
import test from 'node:test';
import { SignJWT } from 'jose';
import { env } from '../../src/config/env.js';
import { issueAccessToken, verifyAccessToken } from '../../src/services/jwt.service.js';

test('emite un JWT HS256 con los claims esperados', async () => {
  const userId = '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d';
  const token = await issueAccessToken(userId);
  const payload = await verifyAccessToken(token);

  assert.equal(payload.sub, userId);
  assert.equal(payload.iss, env.jwtIssuer);
  assert.equal(payload.aud, env.jwtAudience);
  assert.equal(payload.exp - payload.iat, env.jwtTtlSeconds);
});

test('rechaza un token firmado con otro secreto', async () => {
  const otherSecret = new TextEncoder().encode('x'.repeat(32));
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d')
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(otherSecret);

  await assert.rejects(() => verifyAccessToken(token));
});

test('rechaza un token vencido con el código esperado', async () => {
  const now = Math.floor(Date.now() / 1000);
  const secret = new Uint8Array(Buffer.from(env.jwtSecret, 'base64'));

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d')
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt(now - 3600)
    .setExpirationTime(now - 1800)
    .sign(secret);

  await assert.rejects(
    () => verifyAccessToken(token),
    (error) => error.code === 'ERR_JWT_EXPIRED',
  );
});

test('rechaza un token con audiencia distinta', async () => {
  const secret = new Uint8Array(Buffer.from(env.jwtSecret, 'base64'));

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d')
    .setIssuer(env.jwtIssuer)
    .setAudience('otra-app')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(secret);

  await assert.rejects(() => verifyAccessToken(token));
});
