import { ZodError } from 'zod';
import { HttpError } from '../utils/HttpError.js';

function errorBody(req, code, message) {
  return {
    error: {
      code,
      message,
      request_id: req.id ?? null,
    },
  };
}

export function notFound(req, res) {
  res.status(404).json(errorBody(req, 'NOT_FOUND', 'Recurso no encontrado'));
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Error interno';

  if (error instanceof ZodError) {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Datos inválidos';
  } else if (error instanceof HttpError) {
    status = error.status;
    code = error.code;
    message = error.message;
  } else if (error?.type === 'entity.parse.failed') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'JSON inválido';
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Cuerpo demasiado grande';
  } else if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
    status = error.status;
    code = 'VALIDATION_ERROR';
    message = 'Solicitud inválida';
  }

  if (status >= 500) {
    if (error instanceof HttpError) {
      // 5xx controlado (p. ej. Safe Browsing caído): no es un fallo interno.
      console.warn(`Request ${req.id ?? 'unknown'} failed: ${error.code}`);
    } else {
      const detail = process.env.NODE_ENV === 'production'
        ? (error.name ?? 'Error')
        : error.message;
      console.error(`Unhandled error [${req.id ?? 'unknown'}]: ${detail}`);
    }
  }

  res.status(status).json(errorBody(req, code, message));
}
