import express from 'express';
import { apiRouter } from './api';

export function createApp() {
  const app = express();

  app.use(express.json());

  // CORS and pre-flight handling for cross-origin deployments (like Vercel preview URLs)
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-password');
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

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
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

  return app;
}

export const app = createApp();
export default app;
