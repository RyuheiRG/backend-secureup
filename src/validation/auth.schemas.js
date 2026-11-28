import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

function base64BytesSchema(length, field) {
  return z
    .string()
    .refine((value) => {
      const bytes = Buffer.from(value, 'base64');
      return bytes.toString('base64') === value && bytes.length === length;
    }, `${field} debe ser base64 de ${length} bytes`)
    .transform((value) => Buffer.from(value, 'base64'));
}

export const saltQuerySchema = z.strictObject({
  email: emailSchema,
});

export const registerSchema = z.strictObject({
  email: emailSchema,
  auth_hash: base64BytesSchema(32, 'auth_hash'),
  kdf_salt: base64BytesSchema(16, 'kdf_salt'),
  kdf_version: z.literal(1),
  kdf_iterations: z.number().int().min(600000).max(3000000),
});

export const loginSchema = z.strictObject({
  email: emailSchema,
  auth_hash: base64BytesSchema(32, 'auth_hash'),
});
