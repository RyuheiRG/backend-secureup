const PLACEHOLDER = 'CAMBIAR';

function fail(message) {
  throw new Error(`Invalid configuration: ${message}`);
}

function read(name) {
  return process.env[name]?.trim() ?? '';
}

function required(name) {
  const value = read(name);
  if (!value) fail(`missing ${name}`);
  if (value === PLACEHOLDER) fail(`${name} still has the placeholder value`);
  return value;
}

function optional(name) {
  const value = read(name);
  if (!value || value === PLACEHOLDER) return undefined;
  return value;
}

function integer(name, { min, max, fallback }) {
  const raw = read(name);
  if (!raw) {
    if (fallback !== undefined) return fallback;
    fail(`missing ${name}`);
  }
  if (!/^\d+$/.test(raw)) fail(`${name} must be an integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(`${name} must be between ${min} and ${max}`);
  }
  return value;
}

function base64Secret(name, minBytes) {
  const raw = required(name).replace(/\s/g, '');
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.toString('base64') !== raw) {
    fail(`${name} must be valid base64`);
  }
  if (bytes.length < minBytes) {
    fail(`${name} must decode to at least ${minBytes} bytes`);
  }
  return raw;
}

function postgresUrl(name) {
  const value = required(name);
  if (value.includes(PLACEHOLDER)) {
    fail(`${name} still has the placeholder value`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${name} must be a valid URL`);
  }

  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    fail(`${name} must start with postgres:// or postgresql://`);
  }

  return value;
}

function loadEnv() {
  const nodeEnv = read('NODE_ENV') || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    fail('NODE_ENV must be development, test or production');
  }

  const port = integer('PORT', { min: 1, max: 65535, fallback: 8080 });

  // Runtime queries use the restricted application role.
  const databaseUrl = postgresUrl('DATABASE_URL');
  // Only migrations use this role; it is the owner/admin of the schema.
  const migrationDatabaseUrl = postgresUrl('MIGRATION_DATABASE_URL');

  const jwtSecret = base64Secret('JWT_SECRET', 32);
  const jwtIssuer = required('JWT_ISSUER');
  const jwtAudience = required('JWT_AUDIENCE');
  const jwtTtlSeconds = integer('JWT_TTL_SECONDS', { min: 60, max: 1800, fallback: 1800 });

  // Only kdf_version 1 is implemented. The client also rejects anything else.
  const kdfVersion = integer('KDF_VERSION', { min: 1, max: 1, fallback: 1 });
  const kdfIterations = integer('KDF_ITERATIONS', { min: 600000, max: 3000000, fallback: 600000 });

  const pendingSaltSecret = base64Secret('PENDING_SALT_SECRET', 32);

  // Optional: without a key, /api/qr-check fails closed with 503.
  const safeBrowsingApiKey = optional('SAFE_BROWSING_API_KEY');
  const safeBrowsingTimeoutMs = integer('SAFE_BROWSING_TIMEOUT_MS', {
    min: 500,
    max: 3000,
    fallback: 3000,
  });
  const qrCacheTtlSeconds = integer('QR_CACHE_TTL_SECONDS', {
    min: 60,
    max: 300,
    fallback: 300,
  });

  return Object.freeze({
    nodeEnv,
    port,
    databaseUrl,
    migrationDatabaseUrl,
    jwtSecret,
    jwtIssuer,
    jwtAudience,
    jwtTtlSeconds,
    kdfVersion,
    kdfIterations,
    pendingSaltSecret,
    safeBrowsingApiKey,
    safeBrowsingTimeoutMs,
    qrCacheTtlSeconds,
  });
}

export const env = loadEnv();
