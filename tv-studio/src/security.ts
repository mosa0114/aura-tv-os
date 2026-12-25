import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

/** Exact trusted public HTTPS web origin permitted to talk to the paired local ADB bridge. */
export const TRUSTED_WEB_ORIGIN = 'https://mosa0114.github.io';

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
    const allowedOrigins = new Set([expectedOrigin, TRUSTED_WEB_ORIGIN]);

    // 1. Strict Host header check (prevents DNS rebinding)
    const hostHeader = (req.headers.host ?? '').trim().toLowerCase();
    if (hostHeader !== expectedHost) {
      res.status(403).json({ error: 'Forbidden: invalid Host header' });
      return;
    }

    // 2. Strict Origin check (only localhost or exact trusted HTTPS web platform origin)
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const method = req.method.toUpperCase();
    const isPreflight = method === 'OPTIONS';
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);

    if (originHeader) {
      if (!allowedOrigins.has(originHeader)) {
        res.status(403).json({ error: 'Forbidden: cross-origin request rejected' });
        return;
      }
      if (originHeader === TRUSTED_WEB_ORIGIN) {
        res.setHeader('Access-Control-Allow-Origin', TRUSTED_WEB_ORIGIN);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Aura-Token');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
    } else if (isMutating || isPreflight) {
      res.status(403).json({ error: 'Forbidden: missing Origin header on state-changing request' });
      return;
    }

    // Never allow cross-origin embedding or MIME sniffing
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');

    // Allow CORS / Private Network Access preflight ONLY for exact trusted web origin
    if (isPreflight) {
      res.status(204).end();
      return;
    }

    // 3. Per-session random 256-bit token check (X-Aura-Token header)
    const headerToken = typeof req.headers['x-aura-token'] === 'string' ? req.headers['x-aura-token'].trim() : '';
    if (!headerToken || !timingSafeEquals(headerToken, sessionToken)) {
      res.status(403).json({ error: 'Forbidden: missing or invalid session token' });
      return;
    }

    next();
  };
}
