const { createCallRecordingObjects } = require('./contentStudioObjects');

const PART_BYTES = 16 * 1024 ** 2;
const MAX_ZIP_BYTES = 10 * 1024 ** 3;
const MAX_AUDIO_BYTES = 2 * 1024 ** 3;
const MAX_ENTRIES = 10000;
const MAX_EXPANDED_BYTES = 32 * 1024 ** 3;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const mimeByExtension = Object.freeze({
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  webm: 'audio/webm', flac: 'audio/flac', aac: 'audio/aac',
});
const stagedKey = id => `imports/${id}`;
const publicFields = 'id,name,kind,fingerprint,bytes,parts,status,entries,next_entry,saved,duplicates,skipped,failed,error';
const noUpload = error => error.name === 'NoSuchUpload' || error.$metadata?.httpStatusCode === 404;

function status(row) {
  const { parts, bytes, ...job } = row;
  return { ...job, bytes: Number(bytes), received: Object.keys(parts).map(Number), partBytes: PART_BYTES };
}

async function transaction(pool, work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

function registerRecordingImports(router, pool, createObjects = createCallRecordingObjects) {
  let storage;
  const objects = () => (storage ??= createObjects());
  const handler = work => async (req, res) => {
    const origin = req.get('Origin');
    if (req.get('Sec-Fetch-Site') === 'cross-site' ||
        (origin && origin !== `https://${req.get('Host')}` && origin !== `http://${req.get('Host')}`)) {
      return res.sendStatus(403);
    }
    if (req.params.id && !uuid.test(req.params.id)) return res.sendStatus(400);
    try {
      const result = await work(req);
      return typeof result === 'number' ? res.sendStatus(result) : res.json(result);
    } catch (error) {
      if (req.aborted || res.destroyed) return;
      console.error('[Call recording imports]', error.code || error.name);
      return res.status(503).json({ message: 'The recording import service is temporarily unavailable.' });
    }
  };
  const locked = work => handler(req => transaction(pool, async db => {
    const { rows: [job] } = await db.query(
      'SELECT * FROM call_recording_imports WHERE id=$1 AND user_id=$2 FOR UPDATE',
      [req.params.id, req.user.id],
    );
    return job ? work(req, db, job) : 404;
  }));

  router.get('/imports', handler(async req => {
    const { rows } = await pool.query(
      `SELECT ${publicFields} FROM call_recording_imports WHERE user_id=$1
       AND (status IN ('uploading','queued','processing') OR updated_at>now()-interval '7 days')
       AND (kind='zip' OR status IN ('uploading','failed'))
       ORDER BY (status IN ('uploading','queued','processing')) DESC, created_at DESC LIMIT 100`, [req.user.id],
    );
    const { rows: [counts] } = await pool.query(
      `SELECT count(*) FILTER (WHERE status IN ('queued','processing'))::int AS pending,
              count(*) FILTER (WHERE status='complete' AND saved>0
                AND updated_at>now()-interval '7 days')::int AS complete
       FROM call_recording_imports WHERE user_id=$1 AND kind='audio'`, [req.user.id],
    );
    return { jobs: rows.map(status), audioPending: counts.pending, audioComplete: counts.complete };
  }));

  router.get('/imports/:id', handler(async req => {
    const { rows: [row] } = await pool.query(
      `SELECT ${publicFields} FROM call_recording_imports WHERE id=$1 AND user_id=$2`,
      [req.params.id, req.user.id],
    );
    return row ? status(row) : 404;
  }));

  router.post('/imports/:id', handler(req => transaction(pool, async db => {
    const { name, kind, bytes, fingerprint } = req.body || {};
    const extension = typeof name === 'string' ? name.split('.').pop().toLowerCase() : '';
    const mime = kind === 'zip' && extension === 'zip' ? 'application/zip' :
      kind === 'audio' && Object.hasOwn(mimeByExtension, extension) ? mimeByExtension[extension] : null;
    if (!mime || !name.trim() || name.length > 240 || !/^[a-f0-9]{64}$/.test(fingerprint || '') ||
        !Number.isSafeInteger(bytes) || bytes < 1) return 400;
    if (bytes > (kind === 'zip' ? MAX_ZIP_BYTES : MAX_AUDIO_BYTES)) return 413;

    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    const { rows: [existing] } = await db.query(
      `SELECT ${publicFields},user_id FROM call_recording_imports WHERE id=$1 FOR UPDATE`, [req.params.id],
    );
    if (existing) {
      const { user_id, ...row } = existing;
      if (String(user_id) !== String(req.user.id)) return 404;
      if (row.name !== name || row.kind !== kind || row.fingerprint !== fingerprint || Number(row.bytes) !== bytes) return 409;
      return status(row);
    }
    const { rows: [active] } = await db.query(
      `SELECT count(*) FILTER (WHERE status='uploading')::int AS count,
              COALESCE(sum(bytes),0) AS bytes FROM call_recording_imports
       WHERE user_id=$1 AND status IN ('uploading','queued','processing')`, [req.user.id],
    );
    if (active.count >= 10 || Number(active.bytes) + bytes > 64 * 1024 ** 3) return 429;
    await db.query('SELECT pg_advisory_xact_lock(171051042, 81301)');
    const { rows: [staging] } = await db.query(
      'SELECT COALESCE(sum(bytes),0) AS bytes FROM call_recording_imports WHERE NOT staged_deleted',
    );
    if (Number(staging.bytes) + bytes > 256 * 1024 ** 3) return 429;
    const id = req.params.id;
    const { UploadId } = await objects().beginMultipart(stagedKey(id), mime);
    if (!UploadId) throw Error('No storage upload ID');
    try {
      const { rows: [row] } = await db.query(
        `INSERT INTO call_recording_imports (id,user_id,name,kind,content_type,fingerprint,bytes,storage_upload_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${publicFields}`,
        [id, req.user.id, name, kind, mime, fingerprint, bytes, UploadId],
      );
      return status(row);
    } catch (error) {
      await objects().abortMultipart(stagedKey(id), UploadId).catch(() => {});
      throw error;
    }
  })));

  router.put('/imports/:id/parts/:part', locked(async (req, db, job) => {
    if (job.status !== 'uploading') return 409;
    const part = Number(req.params.part);
    const size = Number(job.bytes);
    if (!Number.isInteger(part) || part < 1 || part > Math.ceil(size / PART_BYTES)) return 400;
    const length = Math.min(PART_BYTES, size - (part - 1) * PART_BYTES);
    if (Number(req.get('Content-Length')) !== length || req.get('Content-Type') !== 'application/octet-stream') return 400;
    if (job.parts[part]) return 204;
    const controller = new AbortController();
    const stop = () => controller.abort();
    req.once('aborted', stop);
    try {
      const { ETag } = await objects().uploadPart(stagedKey(job.id), job.storage_upload_id, part, req, length, controller.signal);
      if (!ETag) throw Error('No part acknowledgement');
      job.parts[part] = ETag;
      await db.query('UPDATE call_recording_imports SET parts=$2,updated_at=now() WHERE id=$1', [job.id, job.parts]);
      return 204;
    } finally {
      req.off('aborted', stop);
    }
  }));

  router.post('/imports/:id/complete', locked(async (req, db, job) => {
    if (job.status === 'cancelled') return 409;
    if (job.status !== 'uploading') return 204;
    const parts = Array.from({ length: Math.ceil(Number(job.bytes) / PART_BYTES) }, (_, index) => ({
      PartNumber: index + 1, ETag: job.parts[index + 1],
    }));
    if (parts.some(part => !part.ETag)) return 409;
    try {
      await objects().completeMultipart(stagedKey(job.id), job.storage_upload_id, parts);
    } catch (error) {
      if (!noUpload(error)) throw error;
      const head = await objects().head(stagedKey(job.id));
      if (Number(head.ContentLength) !== Number(job.bytes)) throw error;
    }
    await db.query("UPDATE call_recording_imports SET status='queued',updated_at=now() WHERE id=$1", [job.id]);
    return 204;
  }));

  router.delete('/imports/:id', locked(async (req, db, job) => {
    if (job.status === 'cancelled') return 204;
    if (job.status !== 'uploading') return 409;
    await objects().abortMultipart(stagedKey(job.id), job.storage_upload_id).catch(async error => {
      if (!noUpload(error)) throw error;
      await objects().remove(stagedKey(job.id));
    });
    await db.query("UPDATE call_recording_imports SET status='cancelled',staged_deleted=true,updated_at=now() WHERE id=$1", [job.id]);
    return 204;
  }));
}

module.exports = { registerRecordingImports, stagedKey, PART_BYTES, MAX_ENTRIES, MAX_EXPANDED_BYTES, MAX_AUDIO_BYTES, mimeByExtension };
