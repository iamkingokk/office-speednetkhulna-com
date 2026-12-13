INSERT INTO permissions (code, legacy_key, module)
VALUES ('content_studio.manage', 'p_content_studio_manage', 'content_studio')
ON CONFLICT (code) DO UPDATE
SET legacy_key = COALESCE(permissions.legacy_key, EXCLUDED.legacy_key);
