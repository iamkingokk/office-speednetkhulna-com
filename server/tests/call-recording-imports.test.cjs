const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { registerRecordingImports, PART_BYTES } = require('../services/callRecordingImports');

test('recording import admits 10 GiB, isolates owners, acknowledges parts once and queues completed uploads', async () => {
  const jobs = new Map();
  const received = [];
  let completions = 0;
  const client = {
    release() {},
    async query(sql, params = []) {
      if (sql.includes('SELECT * FROM call_recording_imports') || sql.includes('user_id FROM call_recording_imports')) {
        const row = jobs.get(params[0]);
        return { rows: row && (!params[1] || row.user_id === params[1]) ? [row] : [] };
      }
      if (sql.includes(' AS count,') || sql.includes('COALESCE(sum(bytes),0)')) return { rows: [{ count:0, bytes:0 }] };
      if (sql.includes('INSERT INTO call_recording_imports')) {
        const [id,user_id,name,kind,content_type,fingerprint,bytes,storage_upload_id] = params;
        const row = { id,user_id,name,kind,content_type,fingerprint,bytes,storage_upload_id,parts:{},status:'uploading' };
        jobs.set(id,row);
        return { rows:[row] };
      }
      if (sql.includes('SET parts=')) jobs.get(params[0]).parts = params[1];
      else if (sql.includes("SET status='queued'")) jobs.get(params[0]).status = 'queued';
      else if (!/^(BEGIN|COMMIT|ROLLBACK|SELECT id FROM users|SELECT pg_advisory_xact_lock)/.test(sql)) {
        throw Error('Unexpected query: ' + sql);
      }
      return { rows:[] };
    },
  };
  const app = express();
  app.use(express.json(),(req,res,next)=>{req.user={id:Number(req.get('Test-Account') || 1)};next();});
  registerRecordingImports(app,{connect:async()=>client},()=>({
    beginMultipart:async()=>({UploadId:'fake-upload-id'}),
    async uploadPart(key,id,part,stream,length){
      let consumed=0;
      for await (const chunk of stream) consumed+=chunk.length;
      assert.equal(consumed,length);
      received.push(part);
      return {ETag:'part-'+part};
    },
    async completeMultipart(key,id,parts){
      assert.deepEqual(parts,[{PartNumber:1,ETag:'part-1'},{PartNumber:2,ETag:'part-2'}]);
      completions++;
    },
  }));
  const server=await new Promise(resolve=>{
    const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));
  });
  try {
    const url='http://127.0.0.1:'+server.address().port+'/imports/';
    const id=randomUUID();
    const max=10*1024**3;
    const start=(id,bytes,account=1)=>fetch(url+id,{
      method:'POST',headers:{'Content-Type':'application/json','Test-Account':account},
      body:JSON.stringify({name:'recordings.zip',kind:'zip',bytes,fingerprint:'c'.repeat(64)}),
    });
    const part=(part,size,account=1)=>fetch(url+id+'/parts/'+part,{
      method:'PUT',headers:{'Content-Type':'application/octet-stream','Test-Account':account},body:Buffer.alloc(size),
    });
    const complete=()=>fetch(url+id+'/complete',{method:'POST'});
    assert.equal((await start(randomUUID(),max+1)).status,413);
    assert.equal((await start(randomUUID(),max)).status,200);
    assert.deepEqual((await (await start(id,PART_BYTES+1)).json()).received,[]);
    assert.equal((await start(id,PART_BYTES+1,2)).status,404);
    assert.equal((await part(2,1,2)).status,404);
    assert.equal((await part(2,2)).status,400);
    assert.equal((await part(1,PART_BYTES)).status,204);
    assert.equal((await part(1,PART_BYTES)).status,204);
    assert.equal((await complete()).status,409);
    assert.deepEqual((await (await start(id,PART_BYTES+1)).json()).received,[1]);
    assert.equal((await part(2,1)).status,204);
    assert.equal((await complete()).status,204);
    assert.equal((await complete()).status,204);
    assert.deepEqual(received,[1,2]);
    assert.equal(completions,1);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
