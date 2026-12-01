import express from 'express';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './logger.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { requestId } from './middleware/requestId.js';
import authRoutes from './routes/auth.routes.js';
import qrRoutes from './routes/qr.routes.js';

const app = express();

app.disable('x-powered-by');

if (env.nodeEnv === 'production') {
  // En producción el API va detrás de nginx; confía solo en el primer proxy.
  app.set('trust proxy', 1);
}

app.use(requestId);
app.use(
  pinoHttp({
    logger,
    genReqId: (req) => req.id,
    customProps: (req) => ({ request_id: req.id }),
    serializers: {
      // Nunca se registran cabeceras ni cuerpos; la query se descarta.
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split('?')[0],
        };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime_seconds: Math.floor(process.uptime()),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api', qrRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
