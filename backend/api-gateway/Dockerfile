# Build from the repo root: docker build -f backend/api-gateway/Dockerfile .
FROM node:24-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @tms/api-gateway...
RUN pnpm --filter @tms/api-gateway... build
RUN pnpm --filter @tms/api-gateway deploy --prod /out
# Only what runs: no Prisma CLI, type declarations or source maps (docs/06 §10).
RUN sh scripts/docker/prune-runtime.sh /out

# Run time: Alpine with only the Node binary, no npm, yarn or C headers (docs/06 §10).
FROM alpine:3.24 AS runtime
RUN apk add --no-cache libstdc++ && addgroup -g 1000 node && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=base /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out .
# Spool for Access records while RabbitMQ is unavailable (ADR-0005); a named volume
# mounted here keeps them across restarts.
RUN mkdir -p /var/lib/tms-gateway && chown node:node /var/lib/tms-gateway
USER node
EXPOSE 8080
CMD ["node", "dist/main.js"]
