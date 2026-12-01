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

test('rechaza base64 no canónico o sin padding', () => {
  const withoutPadding = authHash.replace(/=+$/, '');

  assert.throws(() =>
    loginSchema.parse({
      email: 'ana@example.com',
      auth_hash: withoutPadding,
    }),
  );
});

test('rechaza kdf_version distinto de 1', () => {
  assert.throws(() =>
    registerSchema.parse({
      ...validRegister,
      kdf_version: 2,
    }),
  );
});

test('rechaza kdf_iterations fuera del máximo', () => {
  assert.throws(() =>
    registerSchema.parse({
      ...validRegister,
      kdf_iterations: 3000001,
    }),
  );
});

test('rechaza un kdf_salt de 15 bytes', () => {
  assert.throws(() =>
    registerSchema.parse({
      ...validRegister,
      kdf_salt: Buffer.alloc(15, 2).toString('base64'),
    }),
  );
});

test('rechaza un correo de más de 254 caracteres', () => {
  assert.throws(() =>
    saltQuerySchema.parse({
      email: `${'a'.repeat(245)}@example.com`,
    }),
  );
});
