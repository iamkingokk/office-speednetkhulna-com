CREATE TABLE IF NOT EXISTS content_studio_uploads (
  id uuid PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id text NOT NULL,
  query text NOT NULL,
  content_type text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 2147483648),
  upload_id text NOT NULL,
  parts jsonb NOT NULL DEFAULT '{}',
  result jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_studio_uploads_user_idx
  ON content_studio_uploads (user_id);
