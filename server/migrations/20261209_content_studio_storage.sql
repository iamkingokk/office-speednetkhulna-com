BEGIN;

CREATE TABLE IF NOT EXISTS content_studio_records (
    record_key text PRIMARY KEY,
    body text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    version uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS content_studio_media (
    media_key text PRIMARY KEY,
    object_key text NOT NULL UNIQUE,
    byte_length bigint NOT NULL CHECK (byte_length >= 0),
    content_type text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    version uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
