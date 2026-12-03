FROM oven/bun:1.4.5-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock* ./
COPY apps/server/package.json ./apps/server/
COPY apps/platform/package.json ./apps/platform/
COPY apps/widget/package.json ./apps/widget/
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY packages/auth/package.json ./packages/auth/
COPY packages/channels/package.json ./packages/channels/
COPY packages/kb/package.json ./packages/kb/
COPY packages/ai/package.json ./packages/ai/
COPY packages/sdk-react/package.json ./packages/sdk-react/
RUN bun install --frozen-lockfile

FROM deps AS build
COPY tsconfig.base.json turbo.json ./
COPY packages ./packages
COPY apps ./apps
RUN bunx turbo run build --filter=@subiza/widget --filter=@subiza/platform --filter=@subiza/server
RUN bunx turbo run check:size --filter=@subiza/widget

FROM oven/bun:1.4.5-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV SUBIZA_MIGRATIONS_DIR=/app/packages/db/drizzle

RUN addgroup -S subiza && adduser -S subiza -G subiza \
  && mkdir -p /data/uploads && chown -R subiza:subiza /data/uploads

COPY --from=build /app/apps/server/dist/index.js ./apps/server/dist/index.js
COPY --from=build /app/apps/platform/dist ./apps/platform/dist
COPY --from=build /app/apps/widget/dist ./apps/widget/dist
COPY --from=build /app/packages/db/drizzle ./packages/db/drizzle

USER subiza
EXPOSE 3000
CMD ["bun", "run", "./apps/server/dist/index.js"]
