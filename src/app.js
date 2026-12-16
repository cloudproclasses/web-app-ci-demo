import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp({ config, log = () => {}, state = { shuttingDown: false } }) {
  const app = express();
  const startedAt = new Date().toISOString();

  app.disable('x-powered-by');

  // Request ID + one structured log line per request.
  app.use((req, res, next) => {
    const id = req.get('x-request-id') || randomUUID();
    res.set('X-Request-Id', id);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path === '/healthz' || req.path === '/readyz') return;
      log('info', 'request', {
        id,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - start) / 1_000_000n),
      });
    });
    next();
  });

  // Basic security headers.
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  // Liveness: the process is running.
  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });

  // Readiness: the app should receive traffic (false while shutting down).
  app.get('/readyz', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (state.shuttingDown) return res.status(503).json({ status: 'shutting_down' });
    res.json({ status: 'ready' });
  });

  // Which release is running: shown on the home page.
  app.get('/api/info', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({
      app: 'web-app-ci-demo',
      version: config.version,
      commit: config.commit,
      environment: config.env,
      host: os.hostname(),
      startedAt,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use(express.static(publicDir, { maxAge: config.env === 'production' ? '1h' : 0 }));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Never leak internal error details to clients.
  app.use((err, _req, res, _next) => {
    log('error', 'unhandled error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
