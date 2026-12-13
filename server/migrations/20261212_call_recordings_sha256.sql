ALTER TABLE call_recordings
  ADD COLUMN IF NOT EXISTS sha256 char(64);

CREATE UNIQUE INDEX IF NOT EXISTS call_recordings_sha256_uidx
  ON call_recordings (sha256) WHERE sha256 IS NOT NULL;
