import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';

const secret = new Uint8Array(Buffer.from(env.jwtSecret, 'base64'));

export async function issueAccessToken(userId) {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt(now)
    .setExpirationTime(now + env.jwtTtlSeconds)
    .sign(secret);
}

export async function verifyAccessToken(token) {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ['HS256'],
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });

  return payload;
}
