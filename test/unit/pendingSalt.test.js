import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeEmail, pendingSaltFor } from '../../src/services/pendingSalt.service.js';

test('deriva un salt determinista de 16 bytes', () => {
  const first = pendingSaltFor('ana@example.com');
  const second = pendingSaltFor('ana@example.com');

  assert.equal(first.length, 16);
  assert.deepEqual(first, second);
});

test('normaliza mayúsculas y espacios antes de derivar', () => {
  assert.equal(normalizeEmail('  Ana@Example.COM '), 'ana@example.com');
  assert.deepEqual(pendingSaltFor('  Ana@Example.COM '), pendingSaltFor('ana@example.com'));
});

test('correos distintos producen salts distintos', () => {
  assert.notDeepEqual(pendingSaltFor('ana@example.com'), pendingSaltFor('beto@example.com'));
});
