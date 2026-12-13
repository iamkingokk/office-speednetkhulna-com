require('../utilities/envLoader').loadEnv();

const { mkdir } = require('node:fs/promises');
const { isAbsolute } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const db = require('../utilities/db');
const { createCallRecordingObjects } = require('../services/contentStudioObjects');
const { stagedKey } = require('../services/callRecordingImports');
const { processRecordingImport } = require('../services/callRecordingImportWorker');

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true; });

async function cleanupStaging(client, store) {
  const { rows } = await client.query(
    `SELECT id FROM call_recording_imports WHERE NOT staged_deleted
     AND (status='complete' OR (status='failed' AND updated_at<now()-interval '7 days'))
     ORDER BY updated_at LIMIT 20`,
  );
  for (const { id } of rows) {
    await store.remove(stagedKey(id));
    await client.query('UPDATE call_recording_imports SET staged_deleted=true WHERE id=$1', [id]);
  }

  await client.query('BEGIN');
  try {
    const { rows: [expired] } = await client.query(
      `SELECT id,storage_upload_id FROM call_recording_imports WHERE status='uploading'
       AND updated_at<now()-interval '7 days' ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    if (expired) {
      await store.abortMultipart(stagedKey(expired.id), expired.storage_upload_id).catch(async error => {
        if (error.name !== 'NoSuchUpload' && error.$metadata?.httpStatusCode !== 404) throw error;
        await store.remove(stagedKey(expired.id));
      });
      await client.query(
        "UPDATE call_recording_imports SET status='cancelled',staged_deleted=true,updated_at=now() WHERE id=$1",
        [expired.id],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function run() {
  const scratch = process.env.CALL_RECORDINGS_IMPORT_SCRATCH;
  if (!scratch || !isAbsolute(scratch)) throw Error('Configure an absolute recording import scratch directory on the storage volume.');
  await mkdir(scratch, { recursive: true, mode: 0o700 });
  const store = createCallRecordingObjects();
  while (!stopping) {
    let client;
    let acquired = false;
    let work = false;
    try {
      client = await db.connect();
      const { rows: [lock] } = await client.query('SELECT pg_try_advisory_lock(171051042, 81300) AS acquired');
      acquired = lock.acquired;
      if (acquired) {
        await cleanupStaging(client, store).catch(error => {
          console.error('[Call recording import cleanup]', error.code || error.name);
        });
        const { rows: [job] } = await client.query(
          `SELECT * FROM call_recording_imports
           WHERE status='queued' OR (status='processing' AND updated_at<now()-interval '20 seconds')
           ORDER BY updated_at LIMIT 1`,
        );
        if (job) {
          work = true;
          await client.query("UPDATE call_recording_imports SET status='processing',error=NULL,updated_at=now() WHERE id=$1", [job.id]);
          try {
            await processRecordingImport(client, store, job, scratch);
          } catch (error) {
            await client.query(
              'UPDATE call_recording_imports SET error=$2,updated_at=now() WHERE id=$1',
              [job.id, 'Processing paused. The worker will retry.'],
            ).catch(() => {});
            throw error;
          }
        }
      }
    } catch (error) {
      work = false;
      console.error('[Call recording import worker]', error.code || error.name);
    } finally {
      if (acquired) await client.query('SELECT pg_advisory_unlock(171051042, 81300)').catch(() => {});
      client?.release();
    }
    if (!work && !stopping) await delay(5000);
  }
}

run().catch(error => {
  console.error('[Call recording import worker]', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
