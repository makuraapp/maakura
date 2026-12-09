# syntax=docker/dockerfile:1.7

# Stage 1: Dependencies
FROM node:24-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json* .npmrc* ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --legacy-peer-deps --no-audit --no-fund

# Stage 2: Builder (inherits deps directly to avoid duplicating node_modules across stages)
FROM deps AS builder
WORKDIR /app

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

# Mount .next/cache so Turbopack/Next build cache is reused across local builds
# without bloating the committed builder layer in CI cache exports
RUN --mount=type=cache,target=/app/.next/cache \
    npm run build

# Stage 3: Production Runner (minimal Next.js standalone image)
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME="0.0.0.0"

# Install docker-cli and libc6-compat for containerized Docker management
RUN apk add --no-cache docker-cli libc6-compat

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    (addgroup docker || true) && \
    addgroup nextjs docker && \
    mkdir -p /app/.next/cache/images && \
    chown -R nextjs:nodejs /app

# Copy only traced standalone server, static assets, and public files with ownership set at copy time
# (Avoids `RUN chown -R` copy-up layer that previously duplicated the entire /app tree)
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
