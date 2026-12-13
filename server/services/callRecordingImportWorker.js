const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { stat, unlink, rename, statfs } = require('node:fs/promises');
const { join } = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { crc32 } = require('node:zlib');
const yauzl = require('yauzl');
const { stagedKey, MAX_ENTRIES, MAX_EXPANDED_BYTES, MAX_AUDIO_BYTES, mimeByExtension } = require('./callRecordingImports');

const GIB = 1024 ** 3;

class InvalidRecordingArchive extends Error {}

async function ignoreMissing(path) {
  await unlink(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
}

async function openArchive(path) {
  return yauzl.openPromise(path, { lazyEntries: true, validateEntrySizes: true });
}

async function inspectArchive(path) {
  let archive;
  try {
    archive = await openArchive(path);
    if (archive.entryCount > MAX_ENTRIES) throw Error('ZIP has more than 10,000 entries.');
    let bytes = 0;
    for await (const entry of archive.eachEntry()) {
      bytes += entry.uncompressedSize;
      if (!Number.isSafeInteger(bytes) || bytes > MAX_EXPANDED_BYTES) {
        throw Error('Expanded ZIP exceeds 32 GiB.');
      }
    }
    return { entries: archive.entryCount, bytes };
  } catch (error) {
    if (error.code) throw error;
    throw new InvalidRecordingArchive(error.message);
  } finally {
    archive?.close();
  }
}

function recordingId(jobId, entry) {
  const hex = createHash('sha256').update(jobId + ':' + entry).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function importAudio(db, store, job, entry, { path, bytes, sha256, title, mime }) {
  const id = recordingId(job.id, entry);
  const { rows: [already] } = await db.query(
    'SELECT id,ready FROM call_recordings WHERE sha256=$1', [sha256],
  );
  if (already?.ready) return already.id === id ? 'saved' : 'duplicates';
  if (already && already.id !== id) {
    throw Error('A matching recording is still being committed.');
  }
  const { rowCount } = await db.query(
    `INSERT INTO call_recordings (id,title,mime,bytes,uploaded_by,sha256)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
    [id, title.slice(0, 240) || 'Untitled recording', mime, bytes, job.user_id, sha256],
  );
  if (!rowCount && !already) {
    const { rows: [conflict] } = await db.query('SELECT id,ready FROM call_recordings WHERE sha256=$1', [sha256]);
    if (conflict?.ready) return conflict.id === id ? 'saved' : 'duplicates';
    if (conflict?.id !== id) throw Error('A matching recording is still being committed.');
  }
  await store.put('audio/' + id, createReadStream(path), {
    contentLength: bytes, contentType: mime, signal: AbortSignal.timeout(15 * 60_000),
  });
  await db.query('UPDATE call_recordings SET ready=true WHERE id=$1', [id]);
  return 'saved';
}

async function audioDigest(stream, path, expectedBytes, expectedCrc) {
  const hash = createHash('sha256');
  let bytes = 0;
  let crc = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > expectedBytes || bytes > MAX_AUDIO_BYTES) return callback(new InvalidRecordingArchive('Invalid audio entry size.'));
      hash.update(chunk);
      if (expectedCrc !== undefined) crc = crc32(chunk, crc);
      callback(null, chunk);
    },
  });
  await pipeline(stream, meter, createWriteStream(path, { mode: 0o600 }));
  if (bytes !== expectedBytes || (expectedCrc !== undefined && crc !== expectedCrc)) {
    throw new InvalidRecordingArchive('Audio entry failed size or CRC validation.');
  }
  return hash.digest('hex');
}

async function downloadInput(store, job, path) {
  const size = Number(job.bytes);
  const existing = await stat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing?.size === size) return;
  const space = await statfs(join(path, '..'));
  if (space.bavail * space.bsize < size + MAX_AUDIO_BYTES + 2 * GIB) {
    throw Error('Import scratch storage has insufficient capacity.');
  }
  const incoming = path + '.partial';
  const signal = AbortSignal.timeout(45 * 60_000);
  try {
    const object = await store.get(stagedKey(job.id), { signal });
    if (Number(object.ContentLength) !== size) throw new InvalidRecordingArchive('Stored upload size does not match.');
    await pipeline(object.Body, createWriteStream(incoming, { mode: 0o600 }), { signal });
    if ((await stat(incoming)).size !== size) throw Error('Incomplete storage transfer.');
    await rename(incoming, path);
  } finally {
    await ignoreMissing(incoming);
  }
}

const outcomes = new Set(['saved', 'duplicates', 'skipped', 'failed']);

async function recordProgress(db, jobId, index, outcome) {
  if (!outcomes.has(outcome)) throw Error('Invalid import outcome');
  await db.query(
    `UPDATE call_recording_imports SET ${outcome}=${outcome}+1, next_entry=$2, updated_at=now()
     WHERE id=$1 AND next_entry=$2-1`, [jobId, index + 1],
  );
}

async function processRecordingImport(db, store, job, scratch) {
  const input = join(scratch, job.id + '.source');
  const audio = join(scratch, job.id + '.audio');
  let archive;
  try {
    await downloadInput(store, job, input);
    if (job.kind === 'audio') {
      if (!job.next_entry) {
        const bytes = Number(job.bytes);
        const sha256 = await audioDigest(createReadStream(input), audio, bytes);
        const outcome = await importAudio(db, store, job, 0, {
          path: audio, bytes, sha256, title: job.name, mime: job.content_type,
        });
        await db.query('UPDATE call_recording_imports SET entries=1,expanded_bytes=$2 WHERE id=$1', [job.id, bytes]);
        await recordProgress(db, job.id, 0, outcome);
      }
    } else {
      const summary = await inspectArchive(input);
      await db.query('UPDATE call_recording_imports SET entries=$2,expanded_bytes=$3 WHERE id=$1', [job.id, summary.entries, summary.bytes]);
      archive = await openArchive(input);
      let index = -1;
      for await (const entry of archive.eachEntry()) {
        index++;
        if (index < job.next_entry) continue;
        const pieces = entry.fileName.split('/');
        const name = pieces.at(-1);
        const ext = name.split('.').pop()?.toLowerCase();
        const mime = Object.hasOwn(mimeByExtension, ext) ? mimeByExtension[ext] : null;
        let outcome = 'skipped';
        if (name && !pieces.some(piece => piece.startsWith('.') || piece === '__MACOSX') && mime) {
          const bytes = entry.uncompressedSize;
          outcome = 'failed';
          if (bytes > 0 && bytes <= MAX_AUDIO_BYTES && !entry.isEncrypted()) {
            let sha256;
            try {
              const stream = await archive.openReadStreamPromise(entry);
              sha256 = await audioDigest(stream, audio, bytes, entry.crc32);
            } catch (error) {
              if (['ENOSPC', 'EACCES', 'EIO', 'EMFILE'].includes(error.code)) throw error;
            }
            if (sha256) {
              outcome = await importAudio(db, store, job, index, {
                path: audio, bytes, sha256, title: name.replace(/\.[^.]+$/, ''), mime,
              });
            }
          }
        }
        await recordProgress(db, job.id, index, outcome);
        await ignoreMissing(audio);
      }
    }
    await db.query("UPDATE call_recording_imports SET status='complete',updated_at=now() WHERE id=$1", [job.id]);
    await ignoreMissing(input);
  } catch (error) {
    if (!(error instanceof InvalidRecordingArchive)) throw error;
    await db.query(
      "UPDATE call_recording_imports SET status='failed',error=$2,updated_at=now() WHERE id=$1",
      [job.id, error.message.slice(0, 400)],
    );
    await ignoreMissing(input);
  } finally {
    archive?.close();
    await ignoreMissing(audio);
  }
}

module.exports = { inspectArchive, processRecordingImport, InvalidRecordingArchive };
