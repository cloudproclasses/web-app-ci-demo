// All settings come from environment variables, with safe defaults (12-factor style).
function toInt(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function loadConfig(env = process.env) {
  return Object.freeze({
    env: env.NODE_ENV ?? 'development',
    host: env.HOST ?? '0.0.0.0',
    port: toInt(env.PORT, 3000),
    // Set at image build time by the CI pipeline, so the page shows which release is live.
    version: env.APP_VERSION ?? 'dev',
    commit: env.APP_COMMIT ?? 'local',
    shutdownTimeoutMs: toInt(env.SHUTDOWN_TIMEOUT_MS, 10_000),
  });
}
