/** Ordered, append-only schema migrations. Never edit a shipped migration — add a new one. */
export const migrations: Array<{ version: number; name: string; sql: string }> = [
  {
    version: 1,
    name: "initial",
    sql: `
CREATE SEQUENCE IF NOT EXISTS sync_seq;

CREATE TABLE users (
  id            uuid PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  user_agent  text,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user ON refresh_tokens(user_id);

-- One table for every synchronized entity. Data shape is validated by @scout/validation.
CREATE TABLE records (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity      text NOT NULL CHECK (entity IN ('note','task','project','collection')),
  data        jsonb NOT NULL,
  version     integer NOT NULL,
  seq         bigint NOT NULL,
  deleted     boolean NOT NULL DEFAULT false,
  checksum    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
CREATE INDEX records_user_seq ON records(user_id, seq);
CREATE INDEX records_user_entity ON records(user_id, entity) WHERE NOT deleted;
CREATE INDEX records_fts ON records USING gin (
  to_tsvector('simple'::regconfig,
    coalesce(data->>'title','') || ' ' || coalesce(data->>'name','') || ' ' ||
    coalesce(data->>'body','') || ' ' || coalesce(data->>'details','') || ' ' || coalesce(data->>'description',''))
);

-- Idempotency log: a retried mutation returns its original result instead of applying twice.
CREATE TABLE applied_mutations (
  mutation_id uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE files (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename        text NOT NULL,
  mime_type       text NOT NULL,
  size            bigint NOT NULL,
  storage_key     text NOT NULL,
  sha256          text NOT NULL,
  extracted_text  text,
  note_id         uuid,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_user ON files(user_id);

CREATE TABLE conversations (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  note_id     uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_user ON conversations(user_id, updated_at DESC);

CREATE TABLE messages (
  id               uuid PRIMARY KEY,
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('user','assistant','system')),
  content          text NOT NULL,
  sources          jsonb NOT NULL DEFAULT '[]'::jsonb,
  provider         text,
  model            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation ON messages(conversation_id, created_at);
`,
  },
];
