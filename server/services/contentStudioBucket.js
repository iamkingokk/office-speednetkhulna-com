const { Readable } = require('node:stream');
const { readRecord, writeRecord, listRecords, deleteRecords } = require('./contentStudioRecords');

const recordPrefix = /^(?:posts|month-state|trash-posts|settings)\//;
const mediaPrefix = /^(?:assets|trash-assets)\//;

function createContentStudioBucket(db, media, { uploadLength, signal } = {}) {
  const sourceRecords = new WeakMap();
  const movedKeys = new Set();

  function mediaInfo(record) {
    if (!record) return null;
    return {
      key: record.media_key,
      etag: record.version,
      size: Number(record.byte_length),
      customMetadata: record.metadata,
      httpMetadata: { contentType: record.content_type },
    };
  }

  return {
    async get(key) {
      if (mediaPrefix.test(key)) {
        const file = await media.read(key, { signal });
        if (!file) return null;
        const info = mediaInfo(file.record);
        const body = file.object.Body.transformToWebStream();
        sourceRecords.set(body, file.record);
        return { ...info, body, arrayBuffer: () => new Response(body).arrayBuffer() };
      }
      return recordPrefix.test(key) ? readRecord(db, key) : null;
    },

    async head(key) {
      if (mediaPrefix.test(key)) return mediaInfo(await media.head(key));
      return recordPrefix.test(key) ? readRecord(db, key) : null;
    },

    async put(key, body, options = {}) {
      if (recordPrefix.test(key) && typeof body === 'string') {
        return writeRecord(db, key, body, options);
      }
      if (mediaPrefix.test(key) && body instanceof ReadableStream) {
        const source = sourceRecords.get(body);
        if (source) {
          await body.cancel();
          const moved = await media.move(source.media_key, key, options.customMetadata ?? {}, source.version);
          if (!moved && !options.onlyIf) throw new Error('Asset changed during update');
          if (moved && source.media_key !== key) movedKeys.add(source.media_key);
          return mediaInfo(moved);
        }
        const contentLength = uploadLength;
        const record = await media.upload(key, Readable.fromWeb(body), {
          contentLength,
          contentType: options.httpMetadata?.contentType || 'application/octet-stream',
          metadata: options.customMetadata,
          signal,
        });
        return mediaInfo(record);
      }
      throw new TypeError('Unsupported Studio bucket write');
    },

    async list(options = {}) {
      const { prefix = '', cursor } = options;
      if (recordPrefix.test(prefix)) return listRecords(db, options);
      if (!mediaPrefix.test(prefix)) throw new TypeError('Unsupported Studio bucket prefix');

      const { rows } = await db.query(
        `SELECT media_key, byte_length, content_type, metadata, version
         FROM (
           SELECT media_key, byte_length, content_type, metadata, version
           FROM content_studio_media WHERE starts_with(media_key, $1)
           UNION ALL
           SELECT 'trash-assets/' || substr(media_key, length('pending-purge/') + 1),
                  byte_length, content_type, metadata, version
           FROM content_studio_media
           WHERE $1 = 'trash-assets/' AND starts_with(media_key, 'pending-purge/')
         ) AS visible_media
         WHERE starts_with(media_key, $1)
           AND ($2::text IS NULL OR media_key COLLATE "C" > $2 COLLATE "C")
         ORDER BY media_key COLLATE "C" LIMIT 1001`,
        [prefix, cursor ?? null],
      );
      const objects = rows.slice(0, 1000).map(mediaInfo);
      const truncated = rows.length > 1000;
      return { objects, truncated, cursor: truncated ? objects.at(-1).key : undefined };
    },

    async delete(key) {
      // The Worker follows a move with a separate delete of the old key.
      if (movedKeys.delete(key)) return;
      if (key.startsWith('trash-assets/')) return media.purge(key);
      if (!recordPrefix.test(key)) {
        throw new Error('Deleting Studio assets requires the media transaction adapter');
      }
      await deleteRecords(db, key);
    },
  };
}

module.exports = { createContentStudioBucket };
