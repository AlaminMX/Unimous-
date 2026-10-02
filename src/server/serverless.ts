import app from './app';

// Serverless function handler for deployment environments (Vercel, etc.)
export default function handler(req: any, res: any) {
  return app(req, res);
}
