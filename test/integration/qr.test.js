import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { env } from '../../src/config/env.js';
import { issueAccessToken } from '../../src/services/jwt.service.js';

const BASE_URL = 'http://127.0.0.1:8080';
const userId = randomUUID();

let token;

async function request(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const body = await response.json().catch(() => null);
  return { response, body };
}

test('rechaza /qr-check sin token', async () => {
  const { response, body } = await request('/api/qr-check', {
    method: 'POST',
    body: JSON.stringify({ url: 'https://example.com/' }),
  });

  assert.equal(response.status, 401);
  assert.equal(body.error.code, 'INVALID_TOKEN');
});

test('rechaza un token inválido', async () => {
  const { response, body } = await request('/api/qr-check', {
    method: 'POST',
    headers: { Authorization: 'Bearer not-a-token' },
    body: JSON.stringify({ url: 'https://example.com/' }),
  });

  assert.equal(response.status, 401);
  assert.equal(body.error.code, 'INVALID_TOKEN');
});

test('rechaza esquemas que no sean http/https', async () => {
  token = await issueAccessToken(userId);

  const { response, body } = await request('/api/qr-check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ url: 'javascript:alert(1)' }),
  });

  assert.equal(response.status, 400);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('rechaza URLs con credenciales embebidas', async () => {
  const { response, body } = await request('/api/qr-check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ url: 'https://user:pass@example.com/' }),
  });

  assert.equal(response.status, 400);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test(
  'responde 503 si Safe Browsing no está configurado',
  { skip: Boolean(env.safeBrowsingApiKey) },
  async () => {
    const { response, body } = await request('/api/qr-check', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: 'https://example.com/' }),
    });

    assert.equal(response.status, 503);
    assert.equal(body.error.code, 'UPSTREAM_UNAVAILABLE');
  },
);

test('limita las peticiones por usuario', async () => {
  let sawRateLimit = false;

  for (let i = 0; i < 22; i += 1) {
    const { response, body } = await request('/api/qr-check', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: 'javascript:alert(1)' }),
    });

    if (response.status === 429) {
      assert.equal(body.error.code, 'RATE_LIMITED');
      assert.ok(response.headers.get('retry-after'));
      sawRateLimit = true;
      break;
    }
  }

  assert.equal(sawRateLimit, true);
});
