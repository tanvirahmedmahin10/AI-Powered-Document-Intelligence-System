import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';
import { requireAuth } from './middleware/auth.js';
import { AppError, errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { crossVerifyRouter } from './modules/crossVerify/crossVerify.routes.js';
import { createDocumentsRouter } from './modules/documents/document.routes.js';
import { getQueueMode } from './modules/processing/queue.service.js';
import { recordsRouter } from './modules/records/record.routes.js';
import { searchRouter } from './modules/search/search.routes.js';

export interface AppOptions {
  uploadDir?: string;
  maxFileSizeMb?: number;
  maxFiles?: number;
  autoEnqueue?: boolean;
  disableRateLimit?: boolean;
  disableAuth?: boolean;
}

export function createApp(options?: AppOptions): Express {
  const app = express();
  if (process.env.VERCEL) app.set('trust proxy', 1);

  app.use(helmet());
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
  if (process.env.BETTER_AUTH_URL) allowedOrigins.push(process.env.BETTER_AUTH_URL);
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.includes(origin)) return cb(null, true);
        if (process.env.VERCEL && origin.endsWith('.vercel.app')) return cb(null, true);
        return cb(new Error('Not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Ensure MongoDB is connected in serverless environments (e.g., Vercel)
  app.use(async (_req, _res, next) => {
    try {
      if (mongoose.connection.readyState !== 1 && env.NODE_ENV !== 'test') {
        await connectDB();
      }
      next();
    } catch (err) {
      console.error('MongoDB connection failed', err instanceof Error ? err.name : err);
      next(new AppError('Database unavailable. Please try again shortly.', 503, 'DB_UNAVAILABLE'));
    }
  });

  if (!options?.disableRateLimit && env.NODE_ENV !== 'test') {
    app.use(
      '/api',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 300,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
      })
    );
    app.use(
      '/api/documents/upload',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 100,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
      })
    );
  }

  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'AI-Powered Document Intelligence API is running',
    });
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      queueMode: getQueueMode(),
      aiModel: env.GEMINI_MODEL,
      timestamp: new Date().toISOString(),
    });
  });

  const authGuard = options?.disableAuth
    ? (_req: express.Request, _res: express.Response, next: express.NextFunction) => next()
    : requireAuth;

  app.use(
    '/api/documents',
    authGuard,
    createDocumentsRouter({
      uploadDir: options?.uploadDir,
      maxFileSizeMb: options?.maxFileSizeMb,
      maxFiles: options?.maxFiles,
      autoEnqueue: options?.autoEnqueue,
    })
  );
  app.use('/api/records', authGuard, recordsRouter);
  app.use('/api/search', authGuard, searchRouter);
  app.use('/api/cross-verify', authGuard, crossVerifyRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
