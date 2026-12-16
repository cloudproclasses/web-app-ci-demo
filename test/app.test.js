import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

describe('web app', () => {
  let server;
  let baseUrl;
  const state = { shuttingDown: false };

  before(async () => {
    const config = loadConfig({ NODE_ENV: 'test', APP_VERSION: 'sha-test123', APP_COMMIT: 'abc123' });
    server = createApp({ config, state }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it('serves the home page', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /<h1>.+<\/h1>/);
  });

  it('reports liveness', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('reports readiness, and 503 while shutting down', async () => {
    assert.equal((await fetch(`${baseUrl}/readyz`)).status, 200);
    state.shuttingDown = true;
    try {
      assert.equal((await fetch(`${baseUrl}/readyz`)).status, 503);
    } finally {
      state.shuttingDown = false;
    }
  });

  it('shows the running release in /api/info', async () => {
    const info = await (await fetch(`${baseUrl}/api/info`)).json();
    assert.equal(info.version, 'sha-test123');
    assert.equal(info.commit, 'abc123');
    assert.equal(info.environment, 'test');
  });

  it('sets security headers and a request id', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy'));
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('x-request-id'));
  });

  it('returns JSON 404 for unknown routes', async () => {
    const res = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found' });
  });
});

describe('config', () => {
  it('uses safe defaults', () => {
    const config = loadConfig({});
    assert.equal(config.port, 3000);
    assert.equal(config.version, 'dev');
  });

  it('ignores an invalid port', () => {
    assert.equal(loadConfig({ PORT: 'abc' }).port, 3000);
  });
});
