import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loginSchema,
  registerSchema,
  saltQuerySchema,
} from '../../src/validation/auth.schemas.js';

const authHash = Buffer.alloc(32, 1).toString('base64');
const salt = Buffer.alloc(16, 2).toString('base64');

const validRegister = {
  email: 'ana@example.com',
  auth_hash: authHash,
  kdf_salt: salt,
  kdf_version: 1,
  kdf_iterations: 600000,
};

test('normaliza el correo en la query de salt', () => {
  const parsed = saltQuerySchema.parse({ email: '  Ana@Example.COM ' });

  assert.equal(parsed.email, 'ana@example.com');
});

test('acepta un registro válido y decodifica los binarios', () => {
  const parsed = registerSchema.parse(validRegister);

  assert.equal(parsed.auth_hash.length, 32);
  assert.equal(parsed.kdf_salt.length, 16);
});

test('rechaza auth_hash que no sean 32 bytes', () => {
  assert.throws(() =>
    loginSchema.parse({
      email: 'ana@example.com',
      auth_hash: Buffer.alloc(31).toString('base64'),
    }),
  );
});

test('rechaza iteraciones fuera del rango permitido', () => {
  assert.throws(() =>
    registerSchema.parse({
      ...validRegister,
      kdf_iterations: 599999,
    }),
  );
});

test('rechaza campos desconocidos', () => {
  assert.throws(() =>
    loginSchema.parse({
      email: 'ana@example.com',
      auth_hash: authHash,
      extra: true,
    }),
  );
});
