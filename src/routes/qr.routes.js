import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { checkUrl } from '../services/safeBrowsing.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const qrCheckSchema = z.strictObject({
  url: z.string().max(2048),
});

const qrLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  keyGenerator: (req) => req.user.id,
});

router.post(
  '/qr-check',
  requireAuth,
  qrLimiter,
  asyncHandler(async (req, res) => {
    const { url } = qrCheckSchema.parse(req.body);
    const result = await checkUrl(url);

    res.set('Cache-Control', 'no-store');
    res.json(result);
  }),
);

export default router;
