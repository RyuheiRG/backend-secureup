import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { pool } from '../../src/db/pool.js';

after(async () => {
  await pool.end();
});

test('el rol de la API no puede crear tablas', async () => {
  await assert.rejects(
    () => pool.query('CREATE TABLE app_role_must_not_create (id integer)'),
    (error) => error.code === '42501',
  );
});

test('el rol de la API no puede leer el historial de migraciones', async () => {
  await assert.rejects(
    () => pool.query('SELECT * FROM schema_migrations'),
    (error) => error.code === '42501',
  );
});
