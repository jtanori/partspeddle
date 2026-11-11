# Multi-stage build for every TypeScript service (Issue #12).
#
#   docker build -f infrastructure/docker/services/Dockerfile \
#     --build-arg SERVICE_NAME=auth-service .

# ─── deps: install with the full workspace manifest set ───────────
FROM node:20-bookworm-slim AS deps
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

# Copy only manifests first: this layer is cached until a dependency changes.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/*/package.json ./packages/ 2>/dev/null || true
COPY apps/*/package.json   ./apps/   2>/dev/null || true
COPY services/*/package.json ./services/ 2>/dev/null || true

RUN pnpm install --frozen-lockfile

# ─── build: compile the requested service ─────────────────────────
FROM deps AS build
ARG SERVICE_NAME
ENV SERVICE_NAME=${SERVICE_NAME}

COPY . .
RUN pnpm --filter "@partspeddle/${SERVICE_NAME}" exec tsc \
    --outDir dist --noEmit false --declaration false || \
    pnpm --filter "@partspeddle/${SERVICE_NAME}" run build

# ─── runtime: minimal, non-root ───────────────────────────────────
FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
 && apt-get install -y --no-install-recommends dumb-init \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nodeapp

ARG SERVICE_NAME
ENV SERVICE_NAME=${SERVICE_NAME}

COPY --from=build --chown=nodeapp:nodejs /repo/node_modules ./node_modules
COPY --from=build --chown=nodeapp:nodejs /repo/packages ./packages
COPY --from=build --chown=nodeapp:nodejs /repo/services ./services

USER nodeapp
ENTRYPOINT ["dumb-init", "--"]
CMD ["sh", "-c", "node services/${SERVICE_NAME}/dist/index.js"]
