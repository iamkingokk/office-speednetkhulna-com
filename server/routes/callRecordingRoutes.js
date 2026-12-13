const express = require('express');
const { randomUUID } = require('node:crypto');
const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const AdmZip = require('adm-zip');
const auth = require('../middleware/auth');
const { canManageCallRecordings } = require('../utilities/permissionRegistry');
const db = require('../utilities/db');
const { createCallRecordingObjects } = require('../services/contentStudioObjects');
const { registerRecordingImports } = require('../services/callRecordingImports');

const router = express.Router();
const formats = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/aac', 'audio/x-m4a']);
let store;
const objects = () => (store ??= createCallRecordingObjects());
const fields = 'id, title, mime, bytes, uploaded_by, created_at, archived, notes';
router.use((req, res, next) => {
  req.requireFreshAuth = true;
  res.set('Cache-Control', 'private, no-store');
  next();
}, auth, (req, res, next) => {
  if (!canManageCallRecordings(req.user)) {
    return res.sendStatus(403);
  }
  next();
});
registerRecordingImports(router, db);

router.param('id', (req, res, next, id) => {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return res.sendStatus(400);
  next();
});

router.get('/', async (req, res) => {
  const page = Math.max(0, Math.min(100000, parseInt(req.query.page, 10) || 0));
  const search = String(req.query.search || '').trim().slice(0, 200);
  const dateFrom = String(req.query.dateFrom || '').trim();
  const dateTo = String(req.query.dateTo || '').trim();
  const parseDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value+'T00:00:00.000Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value ? date : null;
  };
  const from = dateFrom ? parseDate(dateFrom) : null;
  const to = dateTo ? parseDate(dateTo) : null;
  if ((dateFrom && !from) || (dateTo && !to) || (from && to && from > to)) return res.sendStatus(400);
  if (to) to.setUTCHours(23,59,59,999);
  const sortOrders = {
    newest:'created_at DESC, id DESC',
    oldest:'created_at ASC, id ASC',
    title:'lower(title) ASC, created_at DESC, id DESC',
  };
  const sort = sortOrders[String(req.query.sort || 'newest')] || sortOrders.newest;
  const { rows } = await db.query(
    `SELECT ${fields} FROM call_recordings WHERE ready AND archived=$1
     AND (strpos(lower(title),lower($2))>0 OR strpos(lower(notes),lower($2))>0)
     AND created_at >= COALESCE($3::timestamptz, '-infinity')
     AND created_at <= COALESCE($4::timestamptz, 'infinity')
     ORDER BY ${sort} LIMIT 26 OFFSET $5`,
    [req.query.archived === 'true', search, from, to, page * 25],
  );
  res.json({ recordings: rows.slice(0, 25), hasMore: rows.length > 25 });
});

async function spoolUpload(req, maxBytes) {
  const directory = await mkdtemp(join(tmpdir(), 'call-recording-'));
  const path = join(directory, 'upload');
  const hash = createHash('sha256');
  let received = 0;
  const hashing = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > maxBytes) return callback(Object.assign(new Error('Upload exceeds its size limit'), { status: 413 }));
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(req, hashing, createWriteStream(path));
    return { directory, path, sha256: hash.digest('hex') };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

router.post('/', async (req, res) => {
  const mime = req.get('Content-Type')?.split(';')[0].toLowerCase();
  if (!formats.has(mime)) return res.sendStatus(415);
  const bytes = Number(req.get('Content-Length'));
  if (!Number.isSafeInteger(bytes) || bytes < 1) return res.sendStatus(411);
  if (bytes > 256 * 1024 * 1024) return res.sendStatus(413);
  let title;
  try { title = decodeURIComponent(req.get('X-Recording-Title') || '').trim(); }
  catch { return res.sendStatus(400); }
  if (!title || title.length > 240) return res.sendStatus(400);
  const storage = objects();
  const id = req.get('X-Recording-Upload-Id') || randomUUID();
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return res.sendStatus(400);
  const key = 'audio/' + id;
  const upload = await spoolUpload(req, 256 * 1024 * 1024);
  try {
    const duplicate = await db.query(
      'SELECT id FROM call_recordings WHERE sha256=$1 AND ready LIMIT 1',
      [upload.sha256],
    );
    if (duplicate.rows.length) {
      return res.status(409).set('X-Recording-Duplicate', 'true').json({ id: duplicate.rows[0].id });
    }
    const created = await db.query(
      'INSERT INTO call_recordings (id,title,mime,bytes,uploaded_by,sha256) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [id,title,mime,bytes,req.user.id,upload.sha256],
    );
    if (!created.rowCount) {
      const { rows } = await db.query(
        'SELECT ready FROM call_recordings WHERE id=$1 AND uploaded_by=$2 AND mime=$3 AND bytes=$4 AND sha256=$5',
        [id,req.user.id,mime,bytes,upload.sha256],
      );
      if (rows[0]?.ready) return res.json({ id });
      const duplicateAfterInsert = await db.query(
        'SELECT id FROM call_recordings WHERE sha256=$1 AND ready LIMIT 1',
        [upload.sha256],
      );
      if (duplicateAfterInsert.rows.length) {
        return res.status(409).set('X-Recording-Duplicate', 'true').json({ id: duplicateAfterInsert.rows[0].id });
      }
      return res.sendStatus(409);
    }
    try {
      await storage.put(key, createReadStream(upload.path), { contentType: mime, contentLength: bytes });
    } catch (error) {
      await storage.remove(key);
      await db.query('DELETE FROM call_recordings WHERE id=$1 AND NOT ready', [id]);
      throw error;
    }
    await db.query('UPDATE call_recordings SET ready=true WHERE id=$1', [id]);
    res.status(201).json({ id });
  } finally {
    await rm(upload.directory, { recursive: true, force: true });
  }
});

const mimeByExtension = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
  aac: 'audio/aac',
};

async function processZipUpload(zipPath, userId) {
  const zip = new AdmZip(zipPath);
  const zipEntries = zip.getEntries();
  if (zipEntries.length > 10000) {
    throw new Error('ZIP ফাইলের ভেতর ১০,০০০টির বেশি ফাইল গ্রহণযোগ্য নয়।');
  }
  const storage = objects();
  const totalInZip = zipEntries.length;
  let audioFilesFound = 0;
  let saved = 0;
  let duplicates = 0;
  let failed = 0;

  for (const entry of zipEntries) {
    if (entry.isDirectory) continue;
    const entryName = entry.entryName;
    if (!entryName || entryName.includes('__MACOSX') || entryName.startsWith('.')) continue;

    const fileName = entryName.split('/').pop();
    if (!fileName || fileName.startsWith('.')) continue;

    const ext = fileName.split('.').pop()?.toLowerCase();
    const mime = mimeByExtension[ext];
    if (!mime) continue;

    audioFilesFound++;
    try {
      if (entry.header.size < 1 || entry.header.size > 256 * 1024 * 1024) {
        failed++;
        continue;
      }
      const buffer = entry.getData();
      if (!buffer || buffer.length === 0 || buffer.length > 256 * 1024 * 1024) {
        failed++;
        continue;
      }

      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const bytes = buffer.length;
      const baseName = fileName.replace(/\.[^/.]+$/, '').trim();
      const title = baseName.slice(0, 240) || 'Untitled Recording';

      const duplicate = await db.query(
        'SELECT id FROM call_recordings WHERE sha256=$1 AND ready LIMIT 1',
        [sha256],
      );
      if (duplicate.rows.length) {
        duplicates++;
        continue;
      }

      const id = randomUUID();
      const key = 'audio/' + id;

      const created = await db.query(
        'INSERT INTO call_recordings (id,title,mime,bytes,uploaded_by,sha256) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
        [id, title, mime, bytes, userId, sha256],
      );

      if (!created.rowCount) {
        duplicates++;
        continue;
      }

      try {
        await storage.put(key, buffer, { contentType: mime, contentLength: bytes });
        await db.query('UPDATE call_recordings SET ready=true WHERE id=$1', [id]);
        saved++;
      } catch (err) {
        await db.query('DELETE FROM call_recordings WHERE id=$1 AND NOT ready', [id]);
        failed++;
      }
    } catch {
      failed++;
    }
  }

  return { totalInZip, audioFilesFound, saved, duplicates, failed };
}

router.post('/zip', async (req, res) => {
  const mime = req.get('Content-Type')?.split(';')[0].toLowerCase();
  const isZip = mime === 'application/zip' || mime === 'application/x-zip-compressed' || mime === 'application/octet-stream';
  if (!isZip) return res.status(415).json({ message: 'শুধুমাত্র ZIP ফাইল সমর্থিত।' });

  const bytes = Number(req.get('Content-Length'));
  if (Number.isSafeInteger(bytes) && bytes > 1024 * 1024 * 1024) {
    return res.status(413).json({ message: 'ZIP ফাইলের সাইজ ১ GiB-এর বেশি হতে পারবে না।' });
  }

  const upload = await spoolUpload(req, 1024 * 1024 * 1024);
  try {
    const summary = await processZipUpload(upload.path, req.user.id);
    res.json({
      success: true,
      summary,
      message: `ZIP প্রসেসিং সম্পন্ন! মোট অডিও: ${summary.audioFilesFound}টি, নতুন সংরক্ষিত: ${summary.saved}টি, ডুপ্লিকেট বাদ: ${summary.duplicates}টি।`,
    });
  } catch (error) {
    console.error('ZIP process error:', error);
    res.status(500).json({ message: 'ZIP ফাইল প্রসেস করতে ব্যর্থ হয়েছে।' });
  } finally {
    await rm(upload.directory, { recursive: true, force: true });
  }
});

router.patch('/:id', async (req, res) => {
  const { title, notes, archived } = req.body || {};
  if (typeof title !== 'string' || !title.trim() || title.length > 240 ||
      typeof notes !== 'string' || notes.length > 4000 || typeof archived !== 'boolean') return res.sendStatus(400);
  const result = await db.query('UPDATE call_recordings SET title=$2,notes=$3,archived=$4 WHERE id=$1 AND ready', [req.params.id,title.trim(),notes,archived]);
  res.sendStatus(result.rowCount ? 204 : 404);
});

router.get('/:id/audio', async (req, res) => {
  const { rows } = await db.query('SELECT mime, bytes FROM call_recordings WHERE id=$1 AND ready', [req.params.id]);
  if (!rows.length) return res.sendStatus(404);
  const range = req.get('Range');
  if (range && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) return res.status(416).set('Content-Range', 'bytes */'+rows[0].bytes).end();
  res.set({'Content-Type':rows[0].mime,'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'});
  if (req.method === 'HEAD') return res.set('Content-Length',String(rows[0].bytes)).end();
  let object;
  try { object = await objects().get('audio/'+req.params.id, { range }); }
  catch (error) {
    if (error?.$metadata?.httpStatusCode === 416) return res.status(416).set('Content-Range','bytes */'+rows[0].bytes).end();
    throw error;
  }
  if (object.ContentRange) res.status(206).set('Content-Range', object.ContentRange);
  res.set('Content-Length',String(object.ContentLength));
  await pipeline(object.Body,res);
});
module.exports = router;
