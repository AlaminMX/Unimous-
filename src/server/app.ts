import express from 'express';
import { IMAGE_MESSAGE_BODY_LIMIT } from '../shared/config';
import { apiRouter } from './api';
import { API_BUILD_MARKER } from './build-info';
import { isSupabaseConfigured, getMissingSupabaseEnv } from './supabase';
import { DbUnavailableError } from './db-error';
import { getSessionSigningSecret } from './auth-middleware';

export function createApp() {
  getSessionSigningSecret();
  const app = express();

  const parseJson = express.json();
  const parseMessageJson = express.json({ limit: IMAGE_MESSAGE_BODY_LIMIT });
  app.use((req, res, next) => {
    const isMessage = req.method === 'POST' && /^(?:\/api)?\/rooms\/[^/]+\/messages\/?$/i.test(req.path);
    (isMessage ? parseMessageJson : parseJson)(req, res, next);
  });

  // CORS and pre-flight handling for cross-origin deployments (like Vercel preview URLs)
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  // Security headers & noindex on /r/* routes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.path.startsWith('/r/') || req.path.startsWith('/room/') || req.path.startsWith('/rooms/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
    next();
  });

  // Health check endpoint (Task 1 & Task 2)
  app.get('/api/health', (_req, res) => {
    const isConfigured = isSupabaseConfigured();
    const timestamp = Date.now();
    if (!isConfigured) {
      res.json({
        status: 'ok',
        build: API_BUILD_MARKER,
        timestamp,
        db: 'misconfigured',
        missing: getMissingSupabaseEnv(),
      });
      return;
    }
    res.json({
      status: 'ok',
      build: API_BUILD_MARKER,
      timestamp,
    });
  });

  // Mount API router at /api
  app.use('/api', apiRouter);

  // Fallback mount for serverless environments where /api may be stripped by URL rewrites
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) {
      next();
    } else if (
      req.url.startsWith('/auth') ||
      req.url.startsWith('/rooms') ||
      req.url.startsWith('/profile') ||
      req.url.startsWith('/admin') ||
      req.url.startsWith('/clock') ||
      req.url.startsWith('/messages') ||
      req.url.startsWith('/health')
    ) {
      apiRouter(req, res, next);
    } else {
      next();
    }
  });

  // Final Express error middleware (Task 3: Never crash, never lie)
  // Handles DbUnavailableError -> 503 with TEMPORARILY_UNAVAILABLE, anything else -> 500 JSON
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof DbUnavailableError || err?.name === 'DbUnavailableError') {
      res.setHeader('Retry-After', '2');
      res.status(503).json({
        error: 'Temporary problem reaching the server. Please try again.',
        code: 'TEMPORARILY_UNAVAILABLE',
        retryable: true,
      });
      return;
    }

    console.error('[Express Error Handler]', err);
    const statusCode = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(statusCode).json({
      error: err?.message || 'Something went wrong. Please try again.',
      code: err?.code || 'INTERNAL',
    });
  });

  return app;
}

export const app = createApp();
export default app;
