CREATE TABLE IF NOT EXISTS call_recording_imports (
  id uuid PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('zip', 'audio')),
  content_type text NOT NULL,
  fingerprint text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 10737418240),
  storage_upload_id text NOT NULL,
  parts jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading', 'queued', 'processing', 'complete', 'failed', 'cancelled')),
  entries integer NOT NULL DEFAULT 0,
  next_entry integer NOT NULL DEFAULT 0,
  saved integer NOT NULL DEFAULT 0,
  duplicates integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  expanded_bytes bigint NOT NULL DEFAULT 0,
  error text,
  staged_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS call_recording_imports_owner_idx
  ON call_recording_imports (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS call_recording_imports_pending_idx
  ON call_recording_imports (created_at) WHERE status IN ('queued','processing');
