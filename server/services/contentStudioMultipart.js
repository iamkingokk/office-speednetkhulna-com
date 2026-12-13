const { createContentStudioObjects } = require('./contentStudioObjects');

const PART_BYTES = 8 * 1024 * 1024;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const postIdPattern = /^[a-zA-Z0-9-]{1,100}$/;
const mimePattern = /^[\w.+-]+\/[\w.+-]+$/;
const objectKey = id => `content-studio/${id}`;

async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function state(row) {
  return { partBytes: PART_BYTES, parts: Object.keys(row.parts).map(Number), result: row.result };
}

function missingUpload(error) {
  return error.name === 'NoSuchUpload' || error.$metadata?.httpStatusCode === 404;
}

function registerStudioMultipart(router, { db, readRecord, finalize, createObjects = createContentStudioObjects }) {
  let store;
  const objects = () => (store ??= createObjects());

  function endpoint(work) {
    return async (req, res) => {
      const origin = req.get('Origin');
      try {
        if (req.get('Sec-Fetch-Site') === 'cross-site' ||
            (origin && new URL(origin).host !== req.get('Host'))) return res.sendStatus(403);
        if (!uuid.test(req.params.id)) return res.sendStatus(400);
        const result = await work(req);
        return typeof result === 'number' ? res.sendStatus(result) : res.json(result);
      } catch (error) {
        if (req.aborted || res.destroyed) return;
        return res.status(503).json({ message: 'Upload storage is temporarily unavailable.' });
      }
    };
  }

  const withUpload = work => endpoint(req => transaction(db, async client => {
    const { rows: [row] } = await client.query(
      'SELECT * FROM content_studio_uploads WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [req.params.id, req.user.id],
    );
    return row ? work(req, client, row) : 404;
  }));

  router.post('/multipart/:id', endpoint(req => transaction(db, async client => {
    const { id } = req.params;
    const { postId, query, contentType, bytes } = req.body || {};
    if (typeof postId !== 'string' || !postIdPattern.test(postId) ||
        typeof query !== 'string' || query.length > 4096 ||
        typeof contentType !== 'string' || contentType.length > 127 || !mimePattern.test(contentType) ||
        !Number.isSafeInteger(bytes) || bytes < 1) return 400;
    if (bytes > MAX_BYTES) return 413;
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
    const { rows: [existing] } = await client.query(
      'SELECT * FROM content_studio_uploads WHERE id = $1 FOR UPDATE', [id],
    );
    if (existing) {
      if (String(existing.user_id) !== String(req.user.id)) return 404;
      if (existing.post_id !== postId || existing.query !== query ||
          existing.content_type !== contentType || Number(existing.bytes) !== bytes) return 409;
      return state(existing);
    }
    const post = await (await readRecord(client, `posts/${postId}`))?.json();
    if (!post || post.deleted || post.purged) return 404;
    const { rows: stale } = await client.query(
      `SELECT id, upload_id FROM content_studio_uploads
       WHERE user_id = $1 AND result IS NULL AND updated_at < now() - interval '7 days'
       FOR UPDATE`, [req.user.id],
    );
    for (const row of stale) {
      await objects().abortMultipart(objectKey(row.id), row.upload_id).catch(async error => {
        if (!missingUpload(error)) throw error;
        await objects().remove(objectKey(row.id));
      });
      await client.query('DELETE FROM content_studio_uploads WHERE id = $1', [row.id]);
    }
    const { rows: [active] } = await client.query(
      'SELECT count(*)::int AS count FROM content_studio_uploads WHERE user_id = $1 AND result IS NULL',
      [req.user.id],
    );
    if (active.count >= 10) return 429;
    const { UploadId } = await objects().beginMultipart(objectKey(id), contentType);
    if (!UploadId) throw new Error('Storage did not return an upload ID');
    try {
      await client.query(
        `INSERT INTO content_studio_uploads (id, user_id, post_id, query, content_type, bytes, upload_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, req.user.id, postId, query, contentType, bytes, UploadId],
      );
    } catch (error) {
      await objects().abortMultipart(objectKey(id), UploadId).catch(() => {});
      throw error;
    }
    return { partBytes: PART_BYTES, parts: [], result: null };
  })));

  router.put('/multipart/:id/parts/:part', withUpload(async (req, client, row) => {
    const part = Number(req.params.part);
    const bytes = Number(row.bytes);
    if (!Number.isInteger(part) || part < 1 || part > Math.ceil(bytes / PART_BYTES)) return 400;
    const length = Math.min(PART_BYTES, bytes - (part - 1) * PART_BYTES);
    if (Number(req.get('Content-Length')) !== length) return 400;
    if (row.result || row.parts[part]) return state(row);
    if (req.readableEnded) return 415;
    const controller = new AbortController();
    const abort = () => controller.abort();
    req.once('aborted', abort);
    try {
      const { ETag } = await objects().uploadPart(objectKey(row.id), row.upload_id, part, req, length, controller.signal);
      if (!ETag) throw new Error('Storage did not confirm the part');
      row.parts[part] = ETag;
      await client.query(
        'UPDATE content_studio_uploads SET parts = $2, updated_at = now() WHERE id = $1',
        [row.id, row.parts],
      );
      return state(row);
    } finally {
      req.off('aborted', abort);
    }
  }));

  router.post('/multipart/:id/complete', withUpload(async (req, client, row) => {
    if (row.result) return row.result;
    const count = Math.ceil(Number(row.bytes) / PART_BYTES);
    const parts = Array.from({ length: count }, (_, i) => ({
      PartNumber: i + 1, ETag: row.parts[i + 1],
    }));
    if (parts.some(part => !part.ETag)) return 409;
    return finalize(client, row, async () => {
      try {
        await objects().completeMultipart(objectKey(row.id), row.upload_id, parts);
      } catch (error) {
        if (!missingUpload(error)) throw error;
        const head = await objects().head(objectKey(row.id));
        if (Number(head.ContentLength) !== Number(row.bytes)) throw error;
      }
    });
  }));

  router.delete('/multipart/:id', withUpload(async (req, client, row) => {
    if (row.result) return row.result;
    await objects().abortMultipart(objectKey(row.id), row.upload_id).catch(async error => {
      if (!missingUpload(error)) throw error;
      await objects().remove(objectKey(row.id));
    });
    await client.query('DELETE FROM content_studio_uploads WHERE id = $1', [row.id]);
    return 204;
  }));
}

module.exports = { registerStudioMultipart };
