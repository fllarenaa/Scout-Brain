# Sync engine

Scout Brain is offline-first. Every client writes to its local store first; `@scout/sync-engine` reconciles with the server in the background. The same engine code runs on web, desktop and mobile, and in the end-to-end tests.

## Local state per record

| Field | Meaning |
|---|---|
| `data` | What the user sees now |
| `base` | The last server-confirmed data (for three-way merges) |
| `version` | Server version `data` was based on (0 means never synced) |
| `dirty` | Has unsynced local changes |
| `rev` | Local edit counter; detects edits made while a push is in flight |
| `mutationId` | Id of the pending mutation, reused on retry |
| `rejectedReason` | Set if the server refused the change; the data is kept and the user is told |

## Protocol

**Push** (`POST /sync/push`) sends one mutation per dirty record: `{ mutationId, entity, id, op, baseVersion, data, checksum }`. For each mutation the server:

1. Returns the stored result if `mutationId` was already applied. Retries are idempotent, so nothing is applied twice.
2. Verifies `checksum` (SHA-256 of canonical JSON) and validates `data`. A mismatch or invalid data is **rejected**.
3. Checks ownership. A record owned by another account is **rejected**.
4. If the record doesn't exist, inserts it at version 1.
5. If `baseVersion` equals the stored version, applies the change: `version + 1` and a new `seq`.
6. Otherwise returns **conflict** with the current server record. Nothing is written.

Each mutation runs in its own transaction, so one bad record never blocks the rest.

**Pull** (`GET /sync/pull?cursor=N`) returns changes with `seq > N` in order, each with a checksum. The client verifies every checksum **before** applying a page and only then advances its cursor. A corrupted page is retried and never applied.

`sync()` runs push, then pull, then push again for any merge results, up to three rounds. Concurrent calls coalesce.

## Conflict rules: never silently overwrite newer data

When the server reports a conflict, or a pulled change arrives for a record with unpushed local edits:

| Situation | Outcome |
|---|---|
| Different fields edited on two devices | Field-level three-way merge; both edits kept |
| Tags edited on both | Set merge: union, minus tags either side removed |
| Same field edited differently | Server value stays in place; **your version is saved as a "conflict copy"** record (which also syncs) and a notice appears under Settings or Profile → Sync |
| Edited here, deleted elsewhere | Your edit wins; the record is restored |
| Deleted here, edited elsewhere | The edit wins; the delete is cancelled and you're notified |
| Server rejects a change | Local data is kept, marked, and shown as a notice; it isn't retried until you edit it again |

## Retries and status

- Network failures (`NetworkError`) and 5xx/429 responses are retried with exponential backoff and jitter: 2 s, 4 s, 8 s and so on, up to 60 s.
- Connectivity and foreground events trigger an immediate sync: NetInfo and AppState on mobile, `online` and `visibilitychange` on web.
- Local edits trigger a debounced push about 400 ms later. A periodic sync runs every 20–30 s.
- Status (`idle`, `syncing`, `offline` or `error`) plus the pending count, last sync time and conflict count are shown in every app's sync indicator.

## Duplicates and data loss

- IDs are generated on the client (UUID v4), so a retried create can't make a second record.
- Mutation IDs are persisted **before** sending, so a crash mid-push resends the same id.
- On mobile, the queue lives in SQLite and survives restarts. A test kills and relaunches the store mid-queue (`apps/mobile/test/mobile-sync.test.ts`).
- Voice notes and scans made offline are copied into app storage and uploaded when the phone reconnects.
