import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSafeBrowsingService,
  parseSafeBrowsingResponse,
  validateUrl,
} from '../../src/services/safeBrowsing.service.js';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('acepta solo URLs http/https sin credenciales ni espacios', () => {
  assert.equal(validateUrl('https://example.com/login'), 'https://example.com/login');
  assert.equal(validateUrl('http://example.com'), 'http://example.com/');

  assert.throws(() => validateUrl('javascript:alert(1)'), /http o https/);
  assert.throws(() => validateUrl('ftp://example.com'), /http o https/);
  assert.throws(() => validateUrl('https://user:pass@example.com'), /credenciales/);
  assert.throws(() => validateUrl('https://example.com/a b'), /inválida/);
  assert.throws(() => validateUrl(`https://example.com/${'a'.repeat(2048)}`), /inválida/);
});

test('interpreta la respuesta de Safe Browsing', () => {
  assert.deepEqual(parseSafeBrowsingResponse({}), {
    verdict: 'SAFE',
    threats: [],
    cacheSeconds: 300,
  });

  const dangerous = parseSafeBrowsingResponse({
    matches: [
      { threatType: 'MALWARE', cacheDuration: '600s' },
      { threatType: 'SOCIAL_ENGINEERING', cacheDuration: '120s' },
      { threatType: 'MALWARE', cacheDuration: '300s' },
    ],
  });

  assert.equal(dangerous.verdict, 'DANGEROUS');
  assert.deepEqual(dangerous.threats.sort(), ['MALWARE', 'SOCIAL_ENGINEERING']);
  assert.equal(dangerous.cacheSeconds, 600);

  assert.throws(() => parseSafeBrowsingResponse(null), /Respuesta inválida/);
  assert.throws(() => parseSafeBrowsingResponse({ matches: 'bad' }), /Respuesta inválida/);
});

test('devuelve SAFE y reutiliza la caché', async () => {
  let current = 1_700_000_000_000;
  let calls = 0;

  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({});
    },
    now: () => current,
    safeTtlSeconds: 300,
    timeoutMs: 3000,
  });

  const first = await service.checkUrl('https://example.com');
  assert.equal(first.verdict, 'SAFE');
  assert.equal(first.cached, false);
  assert.equal(first.checked_at, new Date(current).toISOString());

  const second = await service.checkUrl('https://example.com');
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  current += 301_000;
  const third = await service.checkUrl('https://example.com');
  assert.equal(third.cached, false);
  assert.equal(calls, 2);
});

test('devuelve DANGEROUS y respeta el cacheDuration de Google', async () => {
  let current = 1_700_000_000_000;
  let calls = 0;

  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({
        matches: [{ threatType: 'MALWARE', cacheDuration: '600s' }],
      });
    },
    now: () => current,
  });

  const first = await service.checkUrl('https://malware.example');
  assert.equal(first.verdict, 'DANGEROUS');
  assert.deepEqual(first.threats, ['MALWARE']);

  const second = await service.checkUrl('https://malware.example');
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  current += 601_000;
  await service.checkUrl('https://malware.example');
  assert.equal(calls, 2);
});

test('falla cerrado si no hay API key', async () => {
  const service = createSafeBrowsingService({
    apiKey: undefined,
    fetchImpl: async () => {
      throw new Error('no debería llamarse');
    },
  });

  await assert.rejects(
    () => service.checkUrl('https://example.com'),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
      return true;
    },
  );
});

test('convierte fallos del upstream en 503', async () => {
  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async () => new Response('{}', { status: 500 }),
  });

  await assert.rejects(
    () => service.checkUrl('https://example.com'),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
      return true;
    },
  );
});

test('convierte un timeout en 503', async () => {
  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async () => {
      const error = new Error('timeout');
      error.name = 'TimeoutError';
      throw error;
    },
    timeoutMs: 1,
  });

  await assert.rejects(
    () => service.checkUrl('https://example.com'),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
      return true;
    },
  );
});

test('convierte una respuesta JSON inválida en 503', async () => {
  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async () => new Response('no-json', { status: 200 }),
  });

  await assert.rejects(
    () => service.checkUrl('https://example.com'),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
      return true;
    },
  );
});

test('envía la URL normalizada y los tipos de amenaza', async () => {
  let captured;

  const service = createSafeBrowsingService({
    apiKey: 'test-key',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return jsonResponse({});
    },
  });

  await service.checkUrl('https://example.com');

  const body = JSON.parse(captured.options.body);
  assert.match(captured.url, /key=test-key/);
  assert.deepEqual(body.threatInfo.threatEntries, [{ url: 'https://example.com/' }]);
  assert.deepEqual(body.threatInfo.threatTypes, [
    'MALWARE',
    'SOCIAL_ENGINEERING',
    'UNWANTED_SOFTWARE',
    'POTENTIALLY_HARMFUL_APPLICATION',
  ]);
});
