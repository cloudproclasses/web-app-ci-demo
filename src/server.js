import http from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();

// JSON logs on stdout: Docker collects them, any log tool can parse them.
function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }));
}

const state = { shuttingDown: false };
const app = createApp({ config, log, state });
const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(config.port, config.host, () => {
  log('info', 'server listening', {
    port: config.port,
    version: config.version,
    commit: config.commit,
  });
});

// Graceful shutdown: on `docker stop` finish in-flight requests, then exit.
function shutdown(signal) {
  if (state.shuttingDown) return;
  state.shuttingDown = true;
  log('info', 'shutdown started', { signal });

  setTimeout(() => {
    log('error', 'shutdown timed out, forcing exit');
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();

  server.close(() => {
    log('info', 'shutdown complete');
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
