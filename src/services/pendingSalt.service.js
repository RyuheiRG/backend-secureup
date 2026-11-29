import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';

const LABEL = Buffer.from('secureup-pending-salt-v1', 'utf8');

export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

export function pendingSaltFor(email) {
  const normalized = normalizeEmail(email);
  const digest = createHmac('sha256', Buffer.from(env.pendingSaltSecret, 'base64'))
    .update(LABEL)
    .update(Buffer.from(normalized, 'utf8'))
    .digest();

  return digest.subarray(0, 16);
}
