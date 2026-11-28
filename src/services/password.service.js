import { randomBytes } from 'node:crypto';
import { Algorithm, hash, verify } from '@node-rs/argon2';

// Parámetros mínimos recomendados por OWASP (BACKEND.md §4.2).
const ARGON2_OPTIONS = Object.freeze({
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
});

// verify() de @node-rs/argon2 interpreta un Buffer como UTF-8, así que se usa
// la representación base64 tanto al hashear como al verificar.
function toPassword(authHash) {
  return Buffer.isBuffer(authHash) ? authHash.toString('base64') : authHash;
}

export function hashAuthHash(authHash) {
  return hash(toPassword(authHash), ARGON2_OPTIONS);
}

export async function verifyAuthHash(verifier, authHash) {
  try {
    return await verify(verifier, toPassword(authHash));
  } catch {
    return false;
  }
}

// Verificador señuelo para que un correo inexistente tarde lo mismo que uno real.
const dummyVerifierPromise = hash(randomBytes(32).toString('base64'), ARGON2_OPTIONS);

export function getDummyVerifier() {
  return dummyVerifierPromise;
}
