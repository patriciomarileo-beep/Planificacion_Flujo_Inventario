FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS builder
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
# Keep the copy below valid even when the project has no public assets yet.
RUN mkdir -p public && npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080 \
    TZ=America/Santiago

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/deploy/start.mjs /app/deploy/runtime-config.mjs ./deploy/
RUN mkdir -p .cache/inventory-data-v1 .next/cache && chown -R node:node .cache .next/cache

USER node
EXPOSE 8080
CMD ["node", "deploy/start.mjs"]
