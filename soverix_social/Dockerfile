# SPDX-License-Identifier: AGPL-3.0-or-later
# Soverix Social service image (soverix-fluxer-social).
# Build context: the repository root, like the other Fluxer images:
#   docker build -f soverix_social/Dockerfile -t soverix-fluxer-social:<tag> .
# soverix_social is its own pnpm root with its own lockfile, so only that folder is copied.
ARG BUILD_VERSION

FROM node:26-trixie-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS base

RUN npm install -g pnpm@11.27.0

FROM base AS deps

WORKDIR /usr/src/app/soverix_social

COPY soverix_social/package.json soverix_social/pnpm-lock.yaml soverix_social/pnpm-workspace.yaml ./
# Production dependencies only (tsx runs the TypeScript sources; sharp ships its own libvips).
RUN pnpm install --frozen-lockfile --prod

FROM node:26-trixie-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072

ARG BUILD_VERSION
ARG SOURCE_SHA
ARG SOURCE_DATE

LABEL org.opencontainers.image.title="soverix-social"
LABEL org.opencontainers.image.description="Soverix Social: friends feed, likes and comments"
LABEL org.opencontainers.image.licenses="AGPL-3.0-or-later"
LABEL org.opencontainers.image.vendor="Soverix"
LABEL org.opencontainers.image.url="https://web.soverix.chat"
LABEL org.opencontainers.image.source="https://github.com/LiamBoyo/soverix"
LABEL org.opencontainers.image.version="${BUILD_VERSION}"
LABEL org.opencontainers.image.revision="${SOURCE_SHA}"
LABEL org.opencontainers.image.created="${SOURCE_DATE}"
LABEL app.fluxer.build-version="${BUILD_VERSION}"

RUN apt-get update && apt-get install -y --no-install-recommends \
		ca-certificates && \
	rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app/soverix_social

COPY --from=deps --chown=65532:65532 /usr/src/app/soverix_social/node_modules ./node_modules
COPY --chown=65532:65532 soverix_social/package.json soverix_social/tsconfig.json ./
COPY --chown=65532:65532 soverix_social/src ./src

ENV HOME=/usr/src/app
ENV NODE_ENV=production
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
ENV BUILD_VERSION=${BUILD_VERSION}
ENV SOCIAL_PORT=8080

RUN chown 65532:65532 /usr/src/app

USER 65532:65532

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=10 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:8080/_health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node_modules/.bin/tsx", "src/Main.ts"]
