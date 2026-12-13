const { randomUUID } = require('node:crypto');

const mediaKeyPattern = /^(?:assets\/[a-zA-Z0-9-]+\/|trash-assets\/)[a-zA-Z0-9-]+$/;

function validateMediaKey(key) {
  if (typeof key !== 'string' || !mediaKeyPattern.test(key)) {
    throw new TypeError('Invalid Content Studio media key');
  }
}

function createContentStudioMedia(db, objects) {
  async function head(key) {
    validateMediaKey(key);
    const result = await db.query(
      `SELECT media_key, object_key, byte_length, content_type, metadata, version
       FROM content_studio_media WHERE media_key = $1`,
      [key],
    );
    return result.rows[0] ?? null;
  }

  async function read(key, { range, signal } = {}) {
    const record = await head(key);
    if (!record) return null;
    const object = await objects.get(record.object_key, { range, signal });
    return { record, object };
  }

  async function move(sourceKey, targetKey, metadata, expectedVersion) {
    validateMediaKey(sourceKey);
    validateMediaKey(targetKey);
    const result = await db.query(
      `UPDATE content_studio_media
       SET media_key = $2, metadata = $3, version = $4, updated_at = now()
       WHERE media_key = $1 AND version::text = $5
         AND ($1 = $2 OR NOT EXISTS (SELECT 1 FROM content_studio_media WHERE media_key = $2))
       RETURNING media_key, object_key, byte_length, content_type, metadata, version`,
      [sourceKey, targetKey, JSON.stringify(metadata), randomUUID(), expectedVersion],
    );
    return result.rows[0] ?? null;
  }

  async function upload(key, body, { contentLength, contentType, metadata = {}, signal }) {
    validateMediaKey(key);
    if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
      throw new TypeError('A valid Content-Length is required for Studio media');
    }
    const version = randomUUID();
    const objectKey = `content-studio/${version}`;
    await objects.put(objectKey, body, { contentLength, contentType, signal });
    const result = await db.query(
      `INSERT INTO content_studio_media
         (media_key, object_key, byte_length, content_type, metadata, version)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (media_key) DO NOTHING
       RETURNING media_key, object_key, byte_length, content_type, metadata, version`,
      [key, objectKey, contentLength, contentType, JSON.stringify(metadata), version],
    );
    if (!result.rows.length) {
      await objects.remove(objectKey);
      return null;
    }
    return result.rows[0];
  }

  async function purge(key) {
    validateMediaKey(key);
    if (!key.startsWith('trash-assets/')) throw new TypeError('Only trashed assets can be purged');
    const pendingKey = key.replace('trash-assets/', 'pending-purge/');
    await db.query(
      'UPDATE content_studio_media SET media_key = $2, updated_at = now() WHERE media_key = $1',
      [key, pendingKey],
    );
    const result = await db.query(
      'SELECT object_key FROM content_studio_media WHERE media_key = $1',
      [pendingKey],
    );
    const pending = result.rows[0];
    if (!pending) return;
    await objects.remove(pending.object_key);
    await db.query(
      'DELETE FROM content_studio_media WHERE media_key = $1 AND object_key = $2',
      [pendingKey, pending.object_key],
    );
  }

  return { head, read, upload, move, purge };
}

module.exports = { createContentStudioMedia };
