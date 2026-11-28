import { Router } from 'express';
import { rateLimit } from '../middleware/rateLimit.js';
import { getSalt, login, register } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { loginSchema, registerSchema, saltQuerySchema } from '../validation/auth.schemas.js';

const router = Router();

const saltLimiter = rateLimit({ windowMs: 60_000, max: 10 });
const registerLimiter = rateLimit({ windowMs: 60 * 60_000, max: 5 });
const loginLimiter = rateLimit({ windowMs: 60_000, max: 10 });

router.get(
  '/salt',
  saltLimiter,
  asyncHandler(async (req, res) => {
    const { email } = saltQuerySchema.parse(req.query);
    const result = await getSalt(email);

    res.set('Cache-Control', 'no-store');
    res.json(result);
  }),
);

router.post(
  '/register',
  registerLimiter,
  asyncHandler(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const result = await register({
      email: body.email,
      authHash: body.auth_hash,
      kdfSalt: body.kdf_salt,
      kdfVersion: body.kdf_version,
      kdfIterations: body.kdf_iterations,
    });

    res.set('Cache-Control', 'no-store');
    res.status(201).json(result);
  }),
);

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const result = await login({
      email: body.email,
      authHash: body.auth_hash,
    });

    res.set('Cache-Control', 'no-store');
    res.json(result);
  }),
);

export default router;
