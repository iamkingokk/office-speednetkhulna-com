INSERT INTO permissions (code, legacy_key, module)
VALUES ('call_recordings.manage', 'p_call_recordings_manage', 'call_recordings')
ON CONFLICT (code) DO UPDATE
SET legacy_key = COALESCE(permissions.legacy_key, EXCLUDED.legacy_key);
