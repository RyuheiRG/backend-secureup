import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import { createLogger } from '../../src/logger.js';

test('redacta credenciales, hashes y blobs', async () => {
  const chunks = [];
  const stream = new Writable({
    write(chunk, encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });

  const log = createLogger({ level: 'info', stream });

  log.info(
    {
      req: {
        headers: { authorization: 'Bearer secreto' },
        body: {
          auth_hash: 'hash-secreto',
          current_auth_hash: 'hash-viejo',
          new_auth_hash: 'hash-nuevo',
          blob: 'blob-secreto',
          password: 'password-secreta',
        },
      },
    },
    'prueba',
  );

  await new Promise((resolve) => log.flush(resolve));

  const output = chunks.join('');

  assert.match(output, /\[Redacted\]/);
  assert.doesNotMatch(output, /Bearer secreto/);
  assert.doesNotMatch(output, /hash-secreto/);
  assert.doesNotMatch(output, /hash-viejo/);
  assert.doesNotMatch(output, /hash-nuevo/);
  assert.doesNotMatch(output, /blob-secreto/);
  assert.doesNotMatch(output, /password-secreta/);
});
