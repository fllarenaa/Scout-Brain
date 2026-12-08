# Architecture

```
        ┌──────────────┐   ┌──────────────┐   ┌──────────────────────┐
        │  Web (Next)  │   │ Desktop      │   │ Mobile (Expo)        │
        │  local store │   │ (Tauri +     │   │ SQLite store         │
        │  localStorage│   │  web build)  │   │ local notifications  │
        │              │   │  file store  │   │ share sheet, camera  │
        └──────┬───────┘   └──────┬───────┘   └──────────┬───────────┘
               │  @scout/sync-engine · @scout/api-client · @scout/core
               └──────────────────┼──────────────────────┘
                                  │ HTTPS (REST + SSE)
                     ┌────────────▼────────────┐
                     │ API (Fastify)           │
                     │ auth · sync · search    │
                     │ AI gateway · files/OCR  │
                     └──────┬─────────┬────────┘
                            │         │ server-side keys only
                 PostgreSQL / PGlite  Ollama · Gemini · OpenRouter · Anthropic · Whisper
```

## Where logic lives (no duplication)

| Concern | Package | Used by |
|---|---|---|
| Entity and protocol types | `@scout/types` | everything |
| Validation (zod) | `@scout/validation` | API (authoritative); schemas are importable by clients |
| Wiki links, backlinks, related notes, tags, offline search, due-date buckets, reminders, project progress, date formatting | `@scout/core` | web, mobile, desktop, API |
| HTTP client, token refresh, SSE streaming | `@scout/api-client` | web, mobile, desktop, tests |
| Offline store contract, push/pull, three-way merge, conflict copies, retries, status | `@scout/sync-engine` | web, mobile, desktop, tests |
| AI providers, retrieval prompt, chunking, transcription | `@scout/ai-engine` | API |
| Palette, type scale, spacing, radius, logo mark | `@scout/design-tokens` | web CSS variables (generated), mobile theme, icons |

Each app contains only presentation, platform integration (camera, notifications, tray and so on) and a small storage adapter for the sync engine:

- mobile: `apps/mobile/src/lib/sqlite-store.ts`
- web: `createMemoryStore` persisted to `localStorage`
- desktop: the same store persisted to a JSON file in the app-data folder through Rust commands (atomic writes)

## API surface

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Accounts; 15-minute access JWT plus rotating 60-day refresh token (reuse revokes all sessions) |
| GET/PATCH | `/auth/me` | Profile and settings (AI provider, reminders, morning summary) |
| POST | `/sync/push` | Apply client mutations (optimistic concurrency, idempotent) |
| GET | `/sync/pull?cursor=` | Incremental changes since a cursor |
| GET | `/search?q=` | Server full-text search |
| GET | `/ai/providers` | Configured providers and reachability (never keys) |
| POST | `/ai/chat` | Streams an answer over SSE, with retrieval from the user's notes and sources |
| GET/DELETE | `/ai/conversations…` | Shared conversation history |
| POST | `/ai/transcribe` | Speech to text (Whisper-compatible server or Gemini) |
| GET | `/ai/summary` | Daily briefing (optionally phrased by the model) |
| POST/GET | `/files`, `/files/:id`, `/files/:id/link`, `/files/:id/raw` | Upload with text extraction (PDF, OCR, audio) and short-lived signed download links |
| GET | `/health` | Status and capabilities |

## Data model

All synchronized entities (`note`, `task`, `project`, `collection`) live in one `records` table:

- `id` is a client-generated UUID, so records are never duplicated
- `data` is JSONB, validated by `@scout/validation`
- `version` is a per-record optimistic-lock counter
- `seq` is a global change sequence that clients use as their pull cursor
- `deleted` marks a tombstone
- `checksum` holds a SHA-256 of the canonical data

Full-text search uses a GIN expression index (`simple` configuration, so it works for any language). Uploaded files, conversations and messages have their own tables.

## AI retrieval

1. The question becomes an OR prefix query against the full-text index, and the top notes are taken.
2. Notes are split into roughly 900-character overlapping chunks, scored by term hits, with at most two passages per note.
3. Passages go to the model inside `<sources>` and are numbered. The prompt asks for inline `[n]` citations. Clients turn citations and source chips into links to the notes.
4. Provider choice is the user's preference if it's configured; otherwise the first reachable of Ollama, Gemini, OpenRouter and Anthropic; otherwise the built-in retrieval-only answer.
