import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createLocalSecurityMiddleware(getBoundPort: () => number, sessionToken: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const port = getBoundPort();
    const expectedHost = `127.0.0.1:${port}`;
    const expectedOrigin = `http://127.0.0.1:${port}`;

    // 1. Strict Host header check (prevents DNS rebinding)
    const hostHeader = (req.headers.host ?? '').trim().toLowerCase();
    if (hostHeader !== expectedHost) {
      res.status(403).json({ error: 'Forbidden: invalid Host header' });
      return;
    }

    // 2. Strict Origin check (reject any foreign origin; require exact Origin on all state-changing methods)
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (originHeader) {
      if (originHeader !== expectedOrigin) {
        res.status(403).json({ error: 'Forbidden: cross-origin request rejected' });
        return;
      }
    } else if (isMutating) {
      res.status(403).json({ error: 'Forbidden: missing Origin header on state-changing request' });
      return;
    }

    // 3. Per-session random token check (X-Aura-Token header)
    const headerToken = typeof req.headers['x-aura-token'] === 'string' ? req.headers['x-aura-token'].trim() : '';
    if (!headerToken || !timingSafeEquals(headerToken, sessionToken)) {
      res.status(403).json({ error: 'Forbidden: missing or invalid session token' });
      return;
    }

    // Never allow cross-origin embedding or MIME sniffing
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    next();
  };
}
