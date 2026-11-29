import { verifyAccessToken } from '../services/jwt.service.js';
import { HttpError } from '../utils/HttpError.js';

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

export async function requireAuth(req, res, next) {
  const match = BEARER_PATTERN.exec(req.get('Authorization') ?? '');

  if (!match) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return next(new HttpError(401, 'INVALID_TOKEN', 'Token inválido'));
  }

  try {
    const payload = await verifyAccessToken(match[1].trim());

    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new Error('Token sin subject');
    }

    req.user = { id: payload.sub };
    next();
  } catch (error) {
    res.setHeader('WWW-Authenticate', 'Bearer');

    if (error?.code === 'ERR_JWT_EXPIRED') {
      return next(new HttpError(401, 'TOKEN_EXPIRED', 'Token expirado'));
    }

    next(new HttpError(401, 'INVALID_TOKEN', 'Token inválido'));
  }
}
