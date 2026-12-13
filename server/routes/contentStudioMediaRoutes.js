const express = require('express');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { prepareContentStudioUi } = require('../services/contentStudioUi');
const { createContentStudioBucket } = require('../services/contentStudioBucket');
const auth = require('../middleware/auth');
const { canManageContentStudio } = require('../utilities/permissionRegistry');
const db = require('../utilities/db');
const { readRecord } = require('../services/contentStudioRecords');
const { createContentStudioObjects } = require('../services/contentStudioObjects');
const { createContentStudioMedia } = require('../services/contentStudioMedia');
const { registerStudioMultipart } = require('../services/contentStudioMultipart');

const router = express.Router();
const validId = /^[a-zA-Z0-9-]{1,100}$/;
const allowedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime',
]);
const maxUploadBytes = 256 * 1024 * 1024;
const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit',
});
let media;

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (process.env.CONTENT_STUDIO_MEDIA_ENABLED !== 'true') return res.sendStatus(404);
  req.requireFreshAuth = true;
  next();
}, auth, (req, res, next) => {
  if (!canManageContentStudio(req.user)) return res.sendStatus(403);
  next();
});

function handleMedia(handler) {
  return async (req, res) => {
    const abort = new AbortController();
    const close = () => {
      if (!res.writableFinished) abort.abort();
    };
    res.once('close', close);
    try {
      media ??= createContentStudioMedia(db, createContentStudioObjects());
      await handler(req, res, media, abort.signal);
    } catch (error) {
      if (abort.signal.aborted) return;
      if (res.headersSent) return res.destroy();
      if (error?.$metadata?.httpStatusCode === 416) {
        return res.sendStatus(416);
      }
      res.status(503).json({ message: 'Content Studio media is temporarily unavailable.' });
    } finally {
      res.off('close', close);
    }
  };
}

router.post('/media/:postId', handleMedia(async (req, res, store, signal) => {
  const { postId } = req.params;
  if (!validId.test(postId)) return res.sendStatus(400);

  const contentType = req.get('Content-Type');
  if (!allowedTypes.has(contentType)) return res.sendStatus(415);
  const lengthHeader = req.get('Content-Length');
  if (!/^\d+$/.test(lengthHeader || '')) return res.sendStatus(411);
  const contentLength = Number(lengthHeader);
  if (contentLength > maxUploadBytes) return res.sendStatus(413);
  if (contentLength === 0) return res.sendStatus(400);

  const post = await (await readRecord(db, `posts/${postId}`))?.json();
  if (!post || post.deleted || post.purged) return res.sendStatus(404);
  const month = typeof post.date === 'string' ? post.date.slice(0, 7) : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.sendStatus(409);
  const state = await (await readRecord(db, `month-state/${month}`))?.json();
  const parts = monthFormatter.formatToParts(new Date());
  const today = `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
  if (!state?.unlocked && (state?.locked || (month < today && !state?.historicalDraft))) {
    return res.status(423).json({ message: 'This month is locked.' });
  }

  const assetId = randomUUID();
  const key = `assets/${postId}/${assetId}`;
  const saved = await store.upload(key, req, { contentType, contentLength, signal });
  if (!saved) return res.sendStatus(409);
  res.status(201).json({ key });
}));

router.get('/media/:postId/:assetId', handleMedia(async (req, res, store, signal) => {
  const { postId, assetId } = req.params;
  if (!validId.test(postId) || !validId.test(assetId)) return res.sendStatus(400);
  const key = `assets/${postId}/${assetId}`;
  const range = req.get('Range');
  if (range && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) {
    return res.sendStatus(400);
  }

  const post = await (await readRecord(db, `posts/${postId}`))?.json();
  if (!post || post.deleted || post.purged) return res.sendStatus(404);

  const file = req.method === 'HEAD'
    ? { record: await store.head(key) }
    : await store.read(key, { range, signal });
  if (!file?.record) return res.sendStatus(404);
  const { record, object } = file;
  const contentType = allowedTypes.has(record.content_type)
    ? record.content_type : 'application/octet-stream';
  res.set({
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(object?.ContentLength ?? record.byte_length),
  });
  if (object?.ContentRange) {
    res.status(206).set('Content-Range', object.ContentRange);
  }
  if (req.method === 'HEAD') return res.end();
  await pipeline(object.Body, res, { signal });
}));

let studioPromise;
async function loadStudio() {
  const filename = process.env.CONTENT_STUDIO_WORKER_FILE;
  if (!filename) throw new Error('Studio source is not configured');
  const source = await readFile(filename, 'utf8');
  const { default: worker } = await import(pathToFileURL(filename).href);
  const page = await worker.fetch(new Request('http://localhost/'), {});
  return { worker, ...prepareContentStudioUi(source, await page.text()) };
}

function studio() {
  studioPromise ??= loadStudio().catch(error => {
    studioPromise = undefined;
    throw error;
  });
  return studioPromise;
}

registerStudioMultipart(router, {
  db,
  readRecord,
  async finalize(client, upload, completeObject) {
    const target = new URL(`/api/upload/${upload.post_id}`, 'http://localhost');
    target.search = upload.query;
    const { worker } = await studio();
    const bucket = createContentStudioBucket(client, null);
    const recordPut = bucket.put;
    let attachment;
    bucket.put = async (key, body, options) => {
      if (!key.startsWith(`assets/${upload.post_id}/`)) return recordPut(key, body, options);
      await completeObject();
      attachment = { key, kind: options.customMetadata.kind };
      await client.query(
        `INSERT INTO content_studio_media
           (media_key, object_key, byte_length, content_type, metadata, version)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [key, `content-studio/${upload.id}`, upload.bytes, upload.content_type,
          options.customMetadata, upload.id],
      );
      return attachment;
    };
    const request = new Request(target, {
      method: 'POST', headers: { 'Content-Type': upload.content_type }, body: new Uint8Array(),
    });
    const response = await worker.fetch(request, { BUCKET: bucket });
    if (!response.ok) return response.status;
    if (!attachment) throw new Error('Studio did not attach the uploaded file');
    const result = { key: attachment.key };
    const isReel = attachment.kind === 'reel';
    const isCover = attachment.kind === 'graphic' && /^image\/(png|jpeg|gif|webp|avif)$/.test(upload.content_type);
    if (isReel || isCover) {
      const key = `posts/${upload.post_id}`;
      const post = await (await readRecord(client, key))?.json();
      if (post && !post.deleted && !post.purged) {
        const changes = isReel ? { reel: attachment.key, contentType: 'Reel' } : { graphic: attachment.key };
        const updated = await worker.fetch(new Request(new URL(`/api/post/${upload.post_id}`, target), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...post, ...changes }),
        }), { BUCKET: bucket });
        if (updated.ok) {
          const { revision } = await updated.json();
          result.postUpdate = { ...changes, previousRevision: post.revision, revision };
        }
      }
    }
    await client.query(
      'UPDATE content_studio_uploads SET result = $2, updated_at = now() WHERE id = $1',
      [upload.id, result],
    );
    return result;
  },
});

router.get('/ui', async (req, res) => res.type('html').send((await studio()).html));
router.use('/ui', async (req, res) => {
  const name = req.path.slice(1);
  const asset = (await studio()).assets.get(name);
  if (!asset || !['GET', 'HEAD'].includes(req.method)) return res.sendStatus(404);
  if (name === 'studio-js') {
    const account = JSON.stringify(String(req.user.id));
    return res.type(asset.type).send(`const studioQueueAccount = ${account};\n${asset.body}`);
  }
  res.type(asset.type).send(asset.body);
});

router.use('/studio', handleMedia(async (req, res, store, signal) => {
  const target = new URL('http://localhost/api/');
  target.pathname = '/api' + req.path;
  target.search = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const options = { method: req.method, signal, headers: {} };
  const upload = req.method === 'POST' && req.path.startsWith('/upload/');
  const length = Number(req.get('Content-Length'));
  if (!['GET', 'HEAD'].includes(req.method)) {
    const origin = req.get('Origin');
    if (req.get('Sec-Fetch-Site') === 'cross-site' ||
        (origin && new URL(origin).host !== req.get('Host'))) return res.sendStatus(403);
    if (upload) {
      if (!Number.isSafeInteger(length) || length < 1) return res.sendStatus(411);
      if (length > maxUploadBytes) return res.sendStatus(413);
      if (req.readableEnded) return res.sendStatus(415);
      options.body = Readable.toWeb(req);
      options.duplex = 'half';
      options.headers['Content-Type'] = req.get('Content-Type') || 'application/octet-stream';
    } else if (req.body !== undefined) {
      options.body = JSON.stringify(req.body);
      options.headers['Content-Type'] = 'application/json';
    }
  }
  if (req.path === '/file' && req.method === 'GET' && req.get('Range')) {
    const key = target.searchParams.get('key') || '';
    if (!/^assets\/[\w-]+\/[\w-]+$/.test(key)) return res.sendStatus(400);
    const range = req.get('Range');
    if (!/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) return res.sendStatus(416);
    const file = await store.read(key, { range, signal });
    if (!file) return res.sendStatus(404);
    res.status(206).set({
      'Content-Range': file.object.ContentRange,
      'Content-Length': String(file.object.ContentLength),
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': allowedTypes.has(file.record.content_type) ? file.record.content_type : 'application/octet-stream',
    });
    return pipeline(file.object.Body, res, { signal });
  }
  const { worker } = await studio();
  const response = await worker.fetch(new Request(target, options), {
    BUCKET: createContentStudioBucket(db, store, { uploadLength: length, signal }),
  });
  res.status(response.status);
  for (const name of ['content-type', 'content-length', 'content-disposition', 'x-content-type-options']) {
    if (response.headers.has(name)) res.set(name, response.headers.get(name));
  }
  if (!response.body) return res.end();
  await pipeline(Readable.fromWeb(response.body), res, { signal });
}));

module.exports = router;
