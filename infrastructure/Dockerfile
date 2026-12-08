# Scout Brain server: API + the web app (served from the same origin).
# Build from the repository root:  docker build -f infrastructure/Dockerfile -t scout-brain .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @scout/web build && pnpm --filter @scout/api build
RUN pnpm --filter @scout/api deploy --legacy --prod /app && cp -r apps/web/out /app/web

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=4000 HOST=0.0.0.0 DATA_DIR=/data UPLOAD_DIR=/data/uploads WEB_DIST_DIR=/app/web
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node dist/migrate.js && node dist/server.js"]
