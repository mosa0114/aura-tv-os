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

      // 6. Valid local Host + valid token -> 200
      const okCatalog = await rawHttpRequest({
        port: handle.port,
        path: '/api/catalog',
        headers: { 'X-Aura-Token': srv.token },
      });
      expect(okCatalog.status).toBe(200);
      const parsed = JSON.parse(okCatalog.body) as { entries: unknown[] };
      expect(parsed.entries.length).toBeGreaterThanOrEqual(3);
    } finally {
      await handle.close();
    }
  });
});
