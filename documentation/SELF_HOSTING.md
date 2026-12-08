# Self-hosting

## Option 1: one machine, no Docker (simplest)

```bash
pnpm install
pnpm --filter @scout/web build
pnpm --filter @scout/api build
cd apps/api
cp .env.example .env      # set JWT_SECRET; optionally DATABASE_URL and AI settings
WEB_DIST_DIR=../web/out NODE_ENV=production pnpm start
```

Then open `http://<server>:4000`. The web app and API share the same origin. Without `DATABASE_URL`, data lives in the embedded database under `DATA_DIR`. That's fine for one person; use PostgreSQL for anything more.

## Option 2: Docker Compose (PostgreSQL included)

```bash
cp infrastructure/.env.example infrastructure/.env    # set POSTGRES_PASSWORD and JWT_SECRET
docker compose -f infrastructure/docker-compose.yml up -d --build
# Optional: local AI + transcription containers
docker compose -f infrastructure/docker-compose.yml --profile ai up -d
docker compose -f infrastructure/docker-compose.yml exec ollama ollama pull llama3.2
```

With the `ai` profile, set `OLLAMA_BASE_URL=http://ollama:11434` and `WHISPER_URL=http://whisper:8000/v1` in `infrastructure/.env`.

## HTTPS

Phones and the App Store expect HTTPS for anything beyond your home network. Put a reverse proxy in front of port 4000. With [Caddy](https://caddyserver.com), certificates are automatic:

```
brain.example.com {
  reverse_proxy localhost:4000
}
```

Then set `PUBLIC_URL=https://brain.example.com` and, to lock down browsers, `CORS_ORIGINS=https://brain.example.com`.

## Security checklist

- Set a long random `JWT_SECRET`. The server refuses to start in production without one.
- After creating your account(s), set `ALLOW_REGISTRATION=false`.
- Keep AI API keys only in the server environment. Clients never receive them.
- Auth endpoints are rate-limited (10 per minute per IP for sign-in and sign-up).

## Backups

- PostgreSQL: `pg_dump scout > scout-$(date +%F).sql`
- Embedded database: stop the server and copy `DATA_DIR`.
- Uploaded files: copy `UPLOAD_DIR` (`/data/uploads` in Docker).

## Upgrades

Migrations run automatically on start: `node dist/migrate.js` in Docker, or at app boot. Migrations are append-only.
