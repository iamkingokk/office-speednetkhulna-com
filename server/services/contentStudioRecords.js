const { randomUUID } = require('node:crypto');

function asRecord(row) {
  if (!row) return null;
  return {
    key: row.record_key,
    etag: row.version,
    customMetadata: row.metadata,
    text: async () => row.body,
    json: async () => JSON.parse(row.body),
  };
}

async function readRecord(db, key) {
  const result = await db.query(
    'SELECT record_key, body, metadata, version FROM content_studio_records WHERE record_key = $1',
    [key],
  );
  return asRecord(result.rows[0]);
}

async function writeRecord(db, key, body, { customMetadata = {}, onlyIf } = {}) {
  const values = [key, body, JSON.stringify(customMetadata), randomUUID()];
  let sql = `
    INSERT INTO content_studio_records (record_key, body, metadata, version)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (record_key) DO UPDATE
    SET body = EXCLUDED.body, metadata = EXCLUDED.metadata,
        version = EXCLUDED.version, updated_at = now()
  `;

  if (onlyIf?.etagMatches !== undefined) {
    values.push(onlyIf.etagMatches);
    sql = `
      UPDATE content_studio_records
      SET body = $2, metadata = $3, version = $4, updated_at = now()
      WHERE record_key = $1 AND version::text = $5
    `;
  } else if (onlyIf?.etagDoesNotMatch === '*') {
    sql = `
      INSERT INTO content_studio_records (record_key, body, metadata, version)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (record_key) DO NOTHING
    `;
  }

  const result = await db.query(`${sql} RETURNING record_key, body, metadata, version`, values);
  return asRecord(result.rows[0]);
}

async function listRecords(db, { prefix = '', cursor, limit = 1000 } = {}) {
  const pageSize = Math.max(1, Math.min(1000, Number.isSafeInteger(limit) ? limit : 1000));
  const result = await db.query(
    `SELECT record_key, metadata, version
     FROM content_studio_records
     WHERE starts_with(record_key, $1)
       AND ($2::text IS NULL OR record_key COLLATE "C" > $2 COLLATE "C")
     ORDER BY record_key COLLATE "C"
     LIMIT $3`,
    [prefix, cursor ?? null, pageSize + 1],
  );
  const truncated = result.rows.length > pageSize;
  const page = result.rows.slice(0, pageSize);
  return {
    objects: page.map(row => ({
      key: row.record_key,
      customMetadata: row.metadata,
      etag: row.version,
    })),
    truncated,
    cursor: truncated ? page.at(-1).record_key : undefined,
  };
}

async function deleteRecords(db, keys) {
  await db.query(
    'DELETE FROM content_studio_records WHERE record_key = ANY($1::text[])',
    [Array.isArray(keys) ? keys : [keys]],
  );
}

module.exports = { readRecord, writeRecord, listRecords, deleteRecords };
