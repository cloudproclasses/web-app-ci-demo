# syntax=docker/dockerfile:1

# ---- deps: install production dependencies from the lockfile -------------
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# ---- runtime: small, non-root image --------------------------------------
FROM node:26-alpine AS runtime
WORKDIR /app

# Stamped in by CI so the running app knows which release it is.
ARG APP_VERSION=dev
ARG APP_COMMIT=local
ENV NODE_ENV=production \
    PORT=3000 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT}

LABEL org.opencontainers.image.title="web-app-ci-demo" \
      org.opencontainers.image.source="https://github.com/cloudproclasses/web-app-ci-demo" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_COMMIT}"

# tini forwards stop signals to Node, so `docker stop` shuts down gracefully.
# npm/yarn are not needed at runtime: removing them shrinks the attack surface.
RUN apk add --no-cache tini \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY scr ./src
COPY public ./public

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=2s --retries=3 \
  CMD ["node", "src/healthcheck.js"]

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/server.js"]
