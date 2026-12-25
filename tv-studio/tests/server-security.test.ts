import { describe, it, expect } from 'vitest';
import http from 'node:http';
import { createStudioServer } from '../src/server.js';

function rawHttpRequest(opts: {
  port: number;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: opts.port,
        path: opts.path,
        method: opts.method ?? 'GET',
        headers: opts.headers,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
      },
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

describe('tv-studio local server security (127.0.0.1, Host, Origin, Session Token)', () => {
  it('binds strictly to 127.0.0.1 and rejects missing token, bad Origin, and DNS-rebinding Host header', async () => {
    const srv = createStudioServer();
    const handle = await srv.start(0);
    try {
      expect(handle.host).toBe('127.0.0.1');
      expect(handle.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=[a-f0-9]{64}$/);

      // 1. Missing X-Aura-Token -> 403
      const noToken = await rawHttpRequest({ port: handle.port, path: '/api/catalog' });
      expect(noToken.status).toBe(403);

      // 2. Wrong X-Aura-Token -> 403
      const wrongToken = await rawHttpRequest({
        port: handle.port,
        path: '/api/catalog',
        headers: { 'X-Aura-Token': '0'.repeat(64) },
      });
      expect(wrongToken.status).toBe(403);

      // 3. DNS rebinding foreign Host header -> 403 even with valid token
      const badHost = await rawHttpRequest({
        port: handle.port,
        path: '/api/catalog',
        headers: {
          Host: 'evil.example:4177',
          'X-Aura-Token': srv.token,
        },
      });
      expect(badHost.status).toBe(403);

      // 4. Cross-origin POST CSRF attempt -> 403 even with valid token
      const badOrigin = await rawHttpRequest({
        port: handle.port,
        path: '/api/transform',
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'X-Aura-Token': srv.token,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      expect(badOrigin.status).toBe(403);

      // 5. POST missing Origin header -> 403
      const noOriginPost = await rawHttpRequest({
        port: handle.port,
        path: '/api/transform',
        method: 'POST',
        headers: {
          'X-Aura-Token': srv.token,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      expect(noOriginPost.status).toBe(403);

      // 6. Valid local Host + valid token -> 200 with strict CSP header (C1)
      const okCatalog = await rawHttpRequest({
        port: handle.port,
        path: '/api/catalog',
        headers: { 'X-Aura-Token': srv.token },
      });
      expect(okCatalog.status).toBe(200);
      const parsed = JSON.parse(okCatalog.body) as { entries: unknown[] };
      expect(parsed.entries.length).toBeGreaterThanOrEqual(8);

      const okEditions = await rawHttpRequest({
        port: handle.port,
        path: '/api/editions',
        headers: { 'X-Aura-Token': srv.token },
      });
      expect(okEditions.status).toBe(200);
      const parsedEditions = JSON.parse(okEditions.body) as { editions: Array<{ id: string }> };
      expect(parsedEditions.editions.map((e) => e.id)).toEqual(['standard', 'medium', 'lite']);

      // 7. Index page emits strict Content-Security-Policy (C1) and app.js has zero innerHTML XSS sinks
      const indexRes = await new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: handle.port, path: '/' }, (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
        });
        req.on('error', reject);
        req.end();
      });
      expect(indexRes.status).toBe(200);
      expect(String(indexRes.headers['content-security-policy'] ?? '')).toContain("script-src 'self'");

      const fsMod = await import('node:fs/promises');
      const pathMod = await import('node:path');
      const appJs = await fsMod.readFile(pathMod.resolve('tv-studio/public/app.js'), 'utf8');
      expect(appJs).not.toContain('.innerHTML = `');

      // 8. Invalid tier returns HTTP 400 (I6)
      const badTier = await rawHttpRequest({
        port: handle.port,
        path: '/api/transform',
        method: 'POST',
        headers: {
          Origin: `http://127.0.0.1:${handle.port}`,
          'X-Aura-Token': srv.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ target: '192.168.1.45', tier: 'lite' }),
      });
      expect(badTier.status).toBe(400);

      // 9. Exact trusted public HTTPS web origin (https://mosa0114.github.io) works ONLY with valid token + emits PNA header
      const webPreflight = await new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: handle.port,
            path: '/api/ping',
            method: 'OPTIONS',
            headers: { Origin: 'https://mosa0114.github.io' },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(webPreflight.status).toBe(204);
      expect(webPreflight.headers['access-control-allow-origin']).toBe('https://mosa0114.github.io');
      expect(webPreflight.headers['access-control-allow-private-network']).toBe('true');

      const webNoToken = await rawHttpRequest({
        port: handle.port,
        path: '/api/ping',
        headers: { Origin: 'https://mosa0114.github.io' },
      });
      expect(webNoToken.status).toBe(403);

      const webWithToken = await rawHttpRequest({
        port: handle.port,
        path: '/api/ping',
        headers: { Origin: 'https://mosa0114.github.io', 'X-Aura-Token': srv.token },
      });
      expect(webWithToken.status).toBe(200);

      // Look-alike subdomain/suffix attack MUST be rejected with 403
      const evilLookalike = await rawHttpRequest({
        port: handle.port,
        path: '/api/ping',
        headers: { Origin: 'https://mosa0114.github.io.evil.com', 'X-Aura-Token': srv.token },
      });
      expect(evilLookalike.status).toBe(403);
    } finally {
      await handle.close();
    }
  });
});
