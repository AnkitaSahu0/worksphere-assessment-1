# Multi-stage build for WorkSphere Express API & Background Worker (Assessment 09)
FROM node:24-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --ignore-scripts

FROM deps AS builder
WORKDIR /app

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY docs ./docs
COPY db ./db

RUN npm run build --workspace=@worksphere/shared && npm run build --workspace=@worksphere/api

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
RUN addgroup -S worksphere -g 1001 && adduser -S worksphere -u 1001 -G worksphere

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/docs ./docs
COPY --from=builder /app/db ./db

RUN mkdir -p /app/data && chown -R worksphere:worksphere /app
USER worksphere

EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || 4000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
