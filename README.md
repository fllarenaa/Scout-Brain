# Scout Brain

**Your knowledge, everywhere.** Scout Brain is a second brain for notes, tasks, projects and documents. It ships as three apps, web, mobile (Android and iOS) and desktop (Windows, macOS and Linux), that share one backend, one account and one sync engine. Its AI assistant answers from your own notes and cites them.

| | Stack | Where |
|---|---|---|
| Web | Next.js 16 · React 19 · Tailwind 4 · shadcn-style components | `apps/web` |
| Mobile | Expo SDK 58 · React Native 0.88 · Expo Router · SQLite | `apps/mobile` |
| Desktop | Tauri 2 (reuses the web build) · tray · global shortcut | `apps/desktop` |
| API | Fastify 5 · PostgreSQL (or embedded PGlite) · JWT | `apps/api` |
| Shared | types · validation · core · api-client · sync-engine · ai-engine · design-tokens | `packages/*` |

## What it does

- **Notes and knowledge:** Markdown notes, `[[wiki links]]`, backlinks, related notes, `#tags`, collections, pinning, and full-text search that also works offline.
- **Quick capture:** notes, ideas and tasks in one keystroke (`Ctrl J` on the web, `Ctrl Shift Space` from anywhere on the desktop, the share sheet and home actions on mobile).
- **Documents:** upload PDFs (the text layer is extracted), photograph documents (OCR in English and Portuguese, bundled and free) and import audio. Each becomes a searchable note that syncs to every device, and you can ask the assistant about a specific document.
- **Voice:** record voice notes or dictate. Transcription uses a free self-hosted Whisper server, or Gemini if you configure it.
- **Tasks and projects:** due dates, reminders, priorities, statuses, project progress and deadlines. Reminders are local notifications on mobile and native notifications on desktop.
- **AI assistant:** streaming answers grounded in your notes, with numbered source references and conversation history shared across devices. It works with **Ollama (free, local)**, Gemini, OpenRouter or Anthropic. API keys stay on the server and never ship inside an app. With no model configured, the assistant shows the most relevant passages from your notes and says plainly that no model generated them.
- **Offline first:** every client writes locally first (SQLite on the phone, a local store on desktop and web) and syncs incrementally. Conflicting edits are never silently overwritten (see [documentation/SYNC.md](documentation/SYNC.md)).

## Quick start (Windows, macOS or Linux)

Requirements: **Node.js 20.19+** and **pnpm 10** (`corepack enable`). No database install is needed for local use.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env      # optional: add AI keys or Ollama
pnpm dev                                     # API on :4000 + web on :3000
```

Open http://localhost:3000 and create an account. For free local AI, install [Ollama](https://ollama.com) and run `ollama pull llama3.2`. The server finds it automatically.

- **Phone:** see [documentation/DEVELOPMENT.md](documentation/DEVELOPMENT.md#mobile). The phone must reach your PC's Wi-Fi IP, for example `http://192.168.0.10:4000`, not `localhost`.
- **Desktop app:** run `pnpm dev:desktop`. This needs Rust and, on Windows, the WebView2 runtime that Windows 11 already includes.

## Tests

```bash
pnpm test                       # unit tests + API end-to-end + mobile SQLite sync
TEST_DATABASE_URL=postgres://… pnpm test:e2e   # same e2e suite against real PostgreSQL
```

The end-to-end suite runs a real server and simulated phone and desktop clients on the shared sync engine. It covers sign-up and sign-in, notes and tasks syncing both ways, the offline queue, three-way merge, conflict copies, edit versus delete, idempotent retries, checksum rejection, account isolation, search, AI chat with sources, document upload, and refresh-token rotation.

## Documentation

- [Architecture](documentation/ARCHITECTURE.md): how the pieces fit together and where logic lives.
- [Sync engine](documentation/SYNC.md): the protocol, conflict rules and integrity checks.
- [Development](documentation/DEVELOPMENT.md): running every app locally, including on a phone.
- [Build and distribution](documentation/DISTRIBUTION.md): APK/AAB, iOS, Windows/macOS/Linux installers, signing, accounts and fees.
- [Self-hosting](documentation/SELF_HOSTING.md): Docker, PostgreSQL, HTTPS and backups.

## Repository layout

```
apps/
  api/        REST API, sync server, AI gateway, file extraction
  web/        Next.js app (static export, also bundled into desktop)
  mobile/     Expo app (Android + iOS)
  desktop/    Tauri shell around the web build
packages/
  types/          domain + protocol types (single source of truth)
  validation/     zod schemas shared by API and clients
  core/           domain logic: links, backlinks, search, task rules, formatting
  api-client/     typed HTTP + SSE client used by every app
  sync-engine/    offline-first sync (push/pull, merge, conflicts, retries)
  ai-engine/      providers (Ollama/Gemini/OpenRouter/Anthropic), RAG prompts, transcription
  design-tokens/  palette, type, spacing, icon mark, used by web, desktop and mobile
infrastructure/   Dockerfile, docker-compose, brand assets
documentation/
```
