import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

const SAFE_BROWSING_URL = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';
const THREAT_TYPES = [
  'MALWARE',
  'SOCIAL_ENGINEERING',
  'UNWANTED_SOFTWARE',
  'POTENTIALLY_HARMFUL_APPLICATION',
];
const DEFAULT_SAFE_TTL_SECONDS = 300;
const MAX_CACHE_SECONDS = 86400;
const CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/;

export function validateUrl(rawUrl) {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > 2048 ||
    CONTROL_OR_SPACE.test(rawUrl)
  ) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'URL inválida');
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'URL inválida');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Solo se permiten URLs http o https');
  }

  if (url.username || url.password) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'La URL no puede incluir credenciales');
  }

  return url.toString();
}

function parseCacheDuration(value) {
  const seconds = typeof value === 'number'
    ? value
    : Number.parseInt(String(value ?? ''), 10);

  if (!Number.isFinite(seconds)) {
    return DEFAULT_SAFE_TTL_SECONDS;
  }

  return Math.min(MAX_CACHE_SECONDS, Math.max(DEFAULT_SAFE_TTL_SECONDS, seconds));
}

export function parseSafeBrowsingResponse(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'Respuesta inválida del verificador');
  }

  if (data.matches !== undefined && !Array.isArray(data.matches)) {
    throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'Respuesta inválida del verificador');
  }

  const matches = data.matches ?? [];

  if (matches.length === 0) {
    return {
      verdict: 'SAFE',
      threats: [],
      cacheSeconds: DEFAULT_SAFE_TTL_SECONDS,
    };
  }

  const threats = [
    ...new Set(
      matches
        .map((match) => match?.threatType)
        .filter((value) => typeof value === 'string' && value.length > 0),
    ),
  ];

  const cacheSeconds = matches.reduce(
    (max, match) => Math.max(max, parseCacheDuration(match?.cacheDuration)),
    DEFAULT_SAFE_TTL_SECONDS,
  );

  return {
    verdict: 'DANGEROUS',
    threats,
    cacheSeconds,
  };
}

export function createSafeBrowsingService({
  apiKey = env.safeBrowsingApiKey,
  fetchImpl = fetch,
  timeoutMs = env.safeBrowsingTimeoutMs,
  safeTtlSeconds = env.qrCacheTtlSeconds,
  now = Date.now,
} = {}) {
  const cache = new Map();

  const cleanup = setInterval(() => {
    const current = now();
    for (const [key, entry] of cache) {
      if (entry.expiresAt <= current) {
        cache.delete(key);
      }
    }
  }, 60_000);
  cleanup.unref();

  async function checkUrl(rawUrl) {
    const url = validateUrl(rawUrl);
    const cacheKey = createHash('sha256').update(url).digest('hex');
    const current = now();
    const cached = cache.get(cacheKey);

    if (cached && cached.expiresAt > current) {
      return {
        verdict: cached.verdict,
        threats: [...cached.threats],
        checked_at: cached.checkedAt,
        cached: true,
      };
    }

    if (!apiKey) {
      throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'Verificación no disponible');
    }

    let response;
    try {
      response = await fetchImpl(
        `${SAFE_BROWSING_URL}?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client: { clientId: 'secureup', clientVersion: '1.0.0' },
            threatInfo: {
              threatTypes: THREAT_TYPES,
              platformTypes: ['ANY_PLATFORM'],
              threatEntryTypes: ['URL'],
              threatEntries: [{ url }],
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    } catch {
      throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'No se pudo verificar la URL');
    }

    if (!response.ok) {
      throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'No se pudo verificar la URL');
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'Respuesta inválida del verificador');
    }

    const parsed = parseSafeBrowsingResponse(data);
    const checkedAt = new Date(current).toISOString();
    const ttlSeconds = parsed.verdict === 'SAFE'
      ? Math.max(safeTtlSeconds, DEFAULT_SAFE_TTL_SECONDS)
      : Math.max(safeTtlSeconds, parsed.cacheSeconds);

    cache.set(cacheKey, {
      verdict: parsed.verdict,
      threats: parsed.threats,
      checkedAt,
      expiresAt: current + ttlSeconds * 1000,
    });

    return {
      verdict: parsed.verdict,
      threats: parsed.threats,
      checked_at: checkedAt,
      cached: false,
    };
  }

  return { checkUrl };
}

export const { checkUrl } = createSafeBrowsingService();
