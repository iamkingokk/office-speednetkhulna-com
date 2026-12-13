const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { registerStudioMultipart } = require('../services/contentStudioMultipart');

test('multipart upload resumes from acknowledged parts and finalizes once per owner', async () => {
  const rows = new Map();
  const transfer = [];
  let failSecondPart = true;
  let completionCount = 0;
  const client = {
    release() {},
    async query(sql, params = []) {
      if (sql.startsWith('SELECT * FROM content_studio_uploads')) {
        const row = rows.get(params[0]);
        return { rows: row && (!params[1] || row.user_id === params[1]) ? [row] : [] };
      }
      if (sql.startsWith('SELECT id, upload_id')) return { rows: [] };
      if (sql.startsWith('SELECT count(*)')) return { rows: [{ count: rows.size }] };
      if (sql.startsWith('INSERT INTO content_studio_uploads')) {
        const [id, user_id, post_id, query, content_type, bytes, upload_id] = params;
        rows.set(id, { id, user_id, post_id, query, content_type, bytes, upload_id, parts: {}, result: null });
        return { rows: [] };
      }
      if (/^(BEGIN|COMMIT|ROLLBACK|SELECT id FROM users|UPDATE content_studio_uploads)/.test(sql)) {
        return { rows: [] };
      }
      throw Error('Unexpected query: ' + sql);
    },
  };
  const router = express.Router();
  registerStudioMultipart(router, {
    db: { connect: async () => client },
    readRecord: async () => ({ json: async () => ({ id: 'post-1' }) }),
    createObjects: () => ({
      beginMultipart: async () => ({ UploadId: 'storage-upload' }),
      async uploadPart(key, uploadId, part, stream, length) {
        let received = 0;
        for await (const chunk of stream) received += chunk.length;
        assert.equal(received, length);
        transfer.push(part);
        if (part === 2 && failSecondPart) {
          failSecondPart = false;
          throw Error('Interrupted transfer');
        }
        return { ETag: 'part-' + part };
      },
      async completeMultipart(key, uploadId, parts) {
        completionCount++;
        assert.deepEqual(parts.map(part => part.PartNumber), [1, 2]);
      },
    }),
    async finalize(client, row, complete) {
      await complete();
      row.result = { key: 'assets/post-1/test-object' };
      return row.result;
    },
  });
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.user = { id: Number(req.get('Test-User') || 1) };
    next();
  }, router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/multipart/';
    const id = randomUUID();
    const bytes = 8 * 1024 * 1024;
    const post = (id, size, user = 1) => fetch(url + id, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Test-User': user },
      body: JSON.stringify({ postId: 'post-1', query: 'name=test.psd', contentType: 'application/octet-stream', bytes: size }),
    });
    const send = (part, length) => fetch(url + id + '/parts/' + part, {
      method: 'PUT', body: Buffer.alloc(length),
    });
    const complete = (user = 1) => fetch(url + id + '/complete', {
      method: 'POST', headers: { 'Test-User': user },
    });
    assert.equal((await post(randomUUID(), 2 * 1024 ** 3 + 1)).status, 413);
    assert.equal((await post(randomUUID(), 2 * 1024 ** 3)).status, 200);
    assert.deepEqual((await (await post(id, bytes + 1)).json()).parts, []);
    assert.equal((await post(id, bytes + 1, 2)).status, 404);
    assert.equal((await send(1, bytes)).status, 200);
    assert.equal((await send(1, bytes)).status, 200);
    assert.equal((await send(2, 1)).status, 503);
    assert.deepEqual((await (await post(id, bytes + 1)).json()).parts, [1]);
    assert.equal((await complete()).status, 409);
    assert.equal((await send(2, 1)).status, 200);
    assert.equal((await complete(2)).status, 404);
    const expected = { key: 'assets/post-1/test-object' };
    assert.deepEqual(await (await complete()).json(), expected);
    assert.deepEqual(await (await complete()).json(), expected);
    assert.deepEqual(transfer, [1, 2, 2]);
    assert.equal(completionCount, 1);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
