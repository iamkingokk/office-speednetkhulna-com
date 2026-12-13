CREATE TABLE IF NOT EXISTS call_recordings (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  mime text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes > 0),
  uploaded_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  sha256 char(64),
  ready boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS call_recordings_list_idx
  ON call_recordings (archived, created_at DESC, id DESC) WHERE ready;
CREATE UNIQUE INDEX IF NOT EXISTS call_recordings_sha256_uidx
  ON call_recordings (sha256) WHERE sha256 IS NOT NULL;
