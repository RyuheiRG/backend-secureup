import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import {
  getDummyVerifier,
  hashAuthHash,
  verifyAuthHash,
} from '../../src/services/password.service.js';

test('hashea y verifica un auth_hash con Argon2id', async () => {
  const authHash = randomBytes(32);
  const verifier = await hashAuthHash(authHash);

  assert.match(verifier, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await verifyAuthHash(verifier, authHash), true);
  assert.equal(await verifyAuthHash(verifier, randomBytes(32)), false);
});

test('el verificador señuelo es válido y no acepta un hash arbitrario', async () => {
  const verifier = await getDummyVerifier();

  assert.match(verifier, /^\$argon2id\$/);
  assert.equal(await verifyAuthHash(verifier, randomBytes(32)), false);
});
