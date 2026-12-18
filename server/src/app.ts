import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { env } from './config/env.js';
import { errorHandler } from './utils/httpError.js';
import { authRouter } from './routes/authRoutes.js';
import { publicRouter } from './routes/publicRoutes.js';
import { qrRouter } from './routes/qrRoutes.js';
import { menuRouter } from './routes/menuRoutes.js';
import { posRouter } from './routes/posRoutes.js';
import { bookingRouter } from './routes/bookingRoutes.js';
import { financeRouter } from './routes/financeRoutes.js';
import { managementRouter } from './routes/managementRoutes.js';
import { getDbMode } from './db/client.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false
    })
  );
  app.use(
    cors({
      origin: env.NODE_ENV === 'production' && process.env.CLIENT_URL ? env.CLIENT_URL : true,
      credentials: true
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  fs.mkdirSync(env.UPLOADS_DIR, { recursive: true });
  app.use('/uploads', express.static(env.UPLOADS_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Taste of Rebellions Platform API',
      dbMode: getDbMode(),
      timezone: env.APP_TIMEZONE,
      currency: env.APP_CURRENCY
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/qr', qrRouter);
  app.use('/api/menu', menuRouter);
  app.use('/api/pos', posRouter);
  app.use('/api', bookingRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api', managementRouter);

  // Serve built client in production if present
  const clientDist = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
