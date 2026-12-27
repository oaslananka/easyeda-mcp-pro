# ── Multi-stage Build Stage ───────────────────────────────────
# node:26.15.1-alpine
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder

# Install the exact pnpm release (Node 26 does not bundle Corepack). The lockfile
# pins pnpm and its platform binaries by SHA-512 for every image architecture.
COPY config/container-pnpm/package.json config/container-pnpm/package-lock.json /opt/pnpm/
RUN npm ci --prefix /opt/pnpm --no-audit --no-fund
ENV PATH=/opt/pnpm/node_modules/.bin:$PATH

WORKDIR /app

# Copy root workspace and package manifests
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY easyeda-bridge-extension/package.json ./easyeda-bridge-extension/
# Provide the reviewed first-party picomatch fork before frozen dependency installation.
COPY vendor/picomatch/ ./vendor/picomatch/
COPY config/runtime-policy.json ./config/runtime-policy.json
COPY scripts/check-runtime.mjs ./scripts/check-runtime.mjs

# Fail before dependency installation when the builder runtime drifts.
RUN node scripts/check-runtime.mjs --require-pnpm

# Install dependencies (including devDependencies for build)
RUN pnpm install --frozen-lockfile --ignore-scripts

# Copy tsconfig and source directories
COPY tsconfig.json tsconfig.build.json CHANGELOG.md ./
COPY scripts/ ./scripts/
COPY apps/ ./apps/
COPY skills/ ./skills/
COPY src/ ./src/
COPY easyeda-bridge-extension/ ./easyeda-bridge-extension/

# Build the server and the bridge extension package
RUN pnpm build
RUN pnpm build:extension

# Materialize a production-only tree from the shared lockfile. Keep the
# install frozen so the deployed graph cannot drift from the reviewed lockfile.
RUN pnpm --filter easyeda-mcp-pro deploy --prod --frozen-lockfile /prod

# ── Production Runner Stage ────────────────────────────────────
# node:26.15.1-alpine
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV TRANSPORT=http
ENV HTTP_HOST=127.0.0.1
ENV HTTP_PORT=3000
ENV ALLOWED_ORIGINS=
# The commit this image was built from; empty outside the Cloud deploy workflow.
ARG EASYEDA_REVISION=
ENV EASYEDA_REVISION=$EASYEDA_REVISION
# Non-loopback HTTP requires OAuth/JWKS plus an explicit non-wildcard ALLOWED_ORIGINS value.

# Copy only the clean production deployment produced from the package allowlist,
# owned by the non-root "node" user baked into the official image (uid/gid 1000).
COPY --from=builder --chown=node:node /prod ./

# Keep the immutable Node base image while retaining explicit reviewed Alpine
# security package versions. Keep the reviewed OpenSSL and BusyBox package
# pins; the build must fail rather than silently drift if they become unavailable.
# The production process invokes Node directly and never needs npm, npx, or
# corepack. Remove package-manager payloads from the runtime stage to reduce
# image size and eliminate vulnerabilities in tooling that is not executed.
# Cloud's dedicated named volume mounts at /app/data. Pre-create this path
# with the runtime user's ownership before Docker's first empty-volume copy-up.
# Local installs keep their existing DATA_DIR and do not use the Cloud mount.
# In-container HTTP health checks need wget (BusyBox in Alpine).
RUN apk add --no-cache --upgrade libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 \
    busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    && mkdir -p /app/data     && chown node:node /app /app/data     && chmod 0700 /app/data     && command -v wget >/dev/null

USER node

EXPOSE 3000

CMD ["node", "dist/index.js"]
