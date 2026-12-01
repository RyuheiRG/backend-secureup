import { ipKeyGenerator, rateLimit as createRateLimiter } from 'express-rate-limit';
import { HttpError } from '../utils/HttpError.js';

export function rateLimit({ windowMs, max, keyGenerator }) {
  return createRateLimiter({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: keyGenerator ?? ((req) => (req.ip ? ipKeyGenerator(req.ip) : 'unknown')),
    handler(req, res, next) {
      const resetTime = req.rateLimit?.resetTime;
      const resetMs = resetTime instanceof Date ? resetTime.getTime() : Number(resetTime);
      const retryAfter = Number.isFinite(resetMs)
        ? Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))
        : Math.ceil(windowMs / 1000);

      res.setHeader('Retry-After', String(retryAfter));
      next(new HttpError(429, 'RATE_LIMITED', 'Demasiadas peticiones'));
    },
  });
}
