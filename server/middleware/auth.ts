import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebaseAdmin.js';
import type { ByokKeys } from '../../shared/types.js';

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  name: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  byok?: Partial<ByokKeys>;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(match[1]);
    req.user = {
      uid: decoded.uid,
      email: decoded.email ?? null,
      name: typeof decoded.name === 'string' ? decoded.name : null,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
}

export function extractByok(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const gemini = req.headers['x-byok-gemini'];
  req.byok = {
    gemini: typeof gemini === 'string' ? gemini.trim() : '',
  };
  next();
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '') ||
      req.socket.remoteAddress ||
      'unknown';

    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 5000) {
        for (const [key, value] of buckets.entries()) {
          if (value.resetAt <= now) buckets.delete(key);
        }
      }
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: 'Rate limit reached. Please wait a moment and try again.',
        retryAfterSeconds: retrySec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
