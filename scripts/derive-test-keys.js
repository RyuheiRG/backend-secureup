import { createHmac, pbkdf2Sync } from 'node:crypto';

// Solo para pruebas locales. Deriva las mismas claves que CryptoManager.
const password = process.argv[2] ?? 'correct horse battery staple';
const salt = Buffer.from(
  process.argv[3] ?? 'q83v9S2m4Yh0K1pQ7rT5uA==',
  'base64',
);
const iterations = Number(process.argv[4] ?? 600000);

const masterKey = pbkdf2Sync(
  password.normalize('NFC'),
  salt,
  iterations,
  32,
  'sha256',
);

const authHash = createHmac('sha256', masterKey)
  .update(Buffer.concat([Buffer.from('secureup-auth-v1'), Buffer.from([0x01])]))
  .digest();

console.log('auth_hash (base64):', authHash.toString('base64'));
