import { verifyAccessToken } from '../services/jwt.service.js';
import { HttpError } from '../utils/HttpError.js';

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

function invalidToken(res, next, message = 'Token inválido') {
  res.setHeader('WWW-Authenticate', 'Bearer');
  return next(new HttpError(401, 'INVALID_TOKEN', message));
}

export async function requireAuth(req, res, next) {
  const match = BEARER_PATTERN.exec(req.get('Authorization') ?? '');

  if (!match) {
    return invalidToken(res, next);
  }

  let payload;

  try {
    payload = await verifyAccessToken(match[1].trim());
  } catch (error) {
    res.setHeader('WWW-Authenticate', 'Bearer');

    if (error?.code === 'ERR_JWT_EXPIRED') {
      return next(new HttpError(401, 'TOKEN_EXPIRED', 'Token expirado'));
    }

    return next(new HttpError(401, 'INVALID_TOKEN', 'Token inválido'));
  }

  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    return invalidToken(res, next);
  }

  req.user = { id: payload.sub };
  next();
}
