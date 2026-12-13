import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import api from '../config/axiosConfig';

const endpoint = '/api/call-recordings/imports';
const zipLimit = 10 * 1024 ** 3;
const audioLimit = 2 * 1024 ** 3;
const audioName = /\.(mp3|m4a|wav|ogg|webm|flac|aac)$/i;

function handleStorage(account, mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('call-recording-import-handles', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('handles', mode);
      const request = work(tx.objectStore('handles'), account);
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const loadHandle = account => handleStorage(account, 'readonly', (store, key) => store.get(key));
const saveHandle = (account, item) => handleStorage(account, 'readwrite', (store, key) => store.put(item, key));
const clearHandle = account => handleStorage(account, 'readwrite', (store, key) => store.delete(key));
const toHex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');

async function fingerprint(file) {
  const sample = 128 * 1024;
  const fingerprintBytes = await new Blob([
    JSON.stringify([file.name, file.size, file.lastModified]),
    file.slice(0, sample), file.slice(Math.max(0, file.size - sample)),
  ]).arrayBuffer();
  return toHex(await crypto.subtle.digest('SHA-256', fingerprintBytes));
}

async function folderFiles(directory, prefix = '') {
  const files = [];
  for await (const [name, entry] of directory.entries()) {
    const relative = prefix + name;
    if (entry.kind === 'directory') files.push(...await folderFiles(entry, relative + '/'));
    else if (audioName.test(name)) files.push({ relative, entry });
    if (files.length > 10000) throw Error('This folder contains more than 10,000 supported audio files.');
  }
  return files.sort((a, b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const done = () => { signal.removeEventListener('abort', abort); resolve(); };
  const timer = setTimeout(done, ms);
  const abort = () => { clearTimeout(timer); reject(signal.reason); };
  signal.addEventListener('abort', abort, { once:true });
  if (signal.aborted) abort();
});

async function retryTransfer(run, signal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await run();
    } catch (error) {
      const status = error.response?.status;
      if (signal.aborted || (status && status < 500 && status !== 408 && status !== 429) || attempt === 5) throw error;
      await sleep(Math.min(15000, 1000 * 2 ** attempt), signal);
    }
  }
}

export default function CallRecordingImports({ pickerRef, onSaved }) {
  const [jobs, setJobs] = useState([]);
  const [audioPending, setAudioPending] = useState(0);
  const [message, setMessage] = useState('');
  const [active, setActive] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [resumeAvailable, setResumeAvailable] = useState(false);
  const inputRef = useRef(null);
  const folderRef = useRef(null);
  const transfer = useRef(null);
  const recentCompleted = useRef(new Set());
  const recentAudioComplete = useRef(null);
  const refresh = useRef(onSaved);
  refresh.current = onSaved;
  const [account] = useState(() => {
    try { return String(JSON.parse(localStorage.getItem('user'))?.id || ''); }
    catch { return ''; }
  });

  async function refreshJobs(signal) {
    const { data } = await api.get(endpoint, { signal });
    setJobs(data.jobs);
    setAudioPending(data.audioPending);
    const complete = new Set(data.jobs.filter(job => job.status === 'complete' && job.saved).map(job => job.id));
    if ([...complete].some(id => !recentCompleted.current.has(id)) ||
        (recentAudioComplete.current !== null && recentAudioComplete.current !== data.audioComplete)) refresh.current();
    recentCompleted.current = complete;
    recentAudioComplete.current = data.audioComplete;
    return data.jobs;
  }

  async function upload(file, kind, id, signal, prefix = '') {
    if (file.size < 1 || file.size > (kind === 'zip' ? zipLimit : audioLimit)) {
      throw Error(kind === 'zip' ? 'Choose a ZIP up to 10 GiB.' : 'Audio files must be between 1 byte and 2 GiB.');
    }
    const stamp = await fingerprint(file);
    const name = file.name;
    if (name.length > 240) throw Error('This filename exceeds 240 characters.');
    const known = id ? null : (await refreshJobs(signal)).find(job =>
      job.status === 'uploading' && job.fingerprint === stamp && job.kind === kind && job.name === name);
    const uploadId = id || known?.id || crypto.randomUUID();
    const path = endpoint + '/' + uploadId;
    const { data } = await retryTransfer(() => api.post(path, {
      name, kind, fingerprint: stamp, bytes: file.size,
    }, { signal }), signal);
    if (data.status !== 'uploading') return;
    const received = new Set(data.received);
    const total = Math.ceil(file.size / data.partBytes);
    for (let part = 1; part <= total; part++) {
      if (received.has(part)) continue;
      signal.throwIfAborted();
      const offset = (part - 1) * data.partBytes;
      const body = file.slice(offset, offset + data.partBytes);
      await retryTransfer(() => api.put(path + '/parts/' + part, body, {
        signal, timeout: 0, headers: { 'Content-Type': 'application/octet-stream' },
        onUploadProgress: ({ loaded }) => setSnapshot({ name: prefix + name, done: offset + loaded, size: file.size }),
      }), signal);
      setSnapshot({ name: prefix + name, done: offset + body.size, size: file.size });
    }
    await retryTransfer(() => api.post(path + '/complete', {}, { signal, timeout: 0 }), signal);
  }

  async function run(source, handles = {}) {
    if (transfer.current) return;
    const controller = new AbortController();
    transfer.current = controller;
    setActive(true);
    setMessage('');
    const execute = async () => {
      const { signal } = controller;
      let batch;
      if (source.kind === 'zip') {
        await upload(source.file || await source.handle.getFile(), 'zip', undefined, signal);
      } else {
        batch = source.files || await folderFiles(source.handle);
        if (!batch.length) throw Error('No supported audio files were found.');
        const paths = batch.map(item => item.relative).join('\n');
        const folderStamp = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(paths)));
        if (source.folderStamp !== folderStamp) source.cursor = 0;
        source.folderStamp = folderStamp;
        source.id ||= folderStamp;
        let failed = 0;
        for (let index = source.cursor || 0; index < batch.length; index++) {
          signal.throwIfAborted();
          const item = batch[index];
          const idHash = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source.id + ':' + item.relative)));
          const id = `${idHash.slice(0, 8)}-${idHash.slice(8, 12)}-4${idHash.slice(13, 16)}-a${idHash.slice(17, 20)}-${idHash.slice(20, 32)}`;
          try {
            await upload(item.file || await item.entry.getFile(), 'audio', id, signal, `${index + 1}/${batch.length} · `);
          } catch (error) {
            if (signal.aborted) throw error;
            const status = error.response?.status;
            if ((!status && error.isAxiosError) || [401, 403, 408, 429].includes(status) || status >= 500) throw error;
            failed++;
          }
          if (source.handle && account) await saveHandle(account, { ...source, cursor: index + 1 });
        }
        if (failed) setMessage(`${failed} folder file(s) could not be queued. Check file sizes and retry the files separately.`);
      }
      if (source.handle && account) await clearHandle(account);
      setResumeAvailable(false);
      await refreshJobs(signal);
      if (!batch) setMessage('ZIP received. You can close this page while the server imports recordings.');
    };
    try {
      if (source.handle && account && !handles.restoring) {
        try { await saveHandle(account, source); }
        catch { setMessage('The browser could not remember this file. Reselect it after refreshing to resume.'); }
      }
      if (navigator.locks) {
        await navigator.locks.request('recording-import-' + account, { signal: controller.signal }, execute);
      } else await execute();
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error.response?.data?.message || error.message || 'Upload paused. Reselect the source to continue.');
        setResumeAvailable(Boolean(source.handle));
      } else if (source.handle) {
        setResumeAvailable(true);
      }
    } finally {
      transfer.current = null;
      setActive(false);
      setSnapshot(null);
    }
  }

  async function pick(kind) {
    if (transfer.current) return;
    try {
      if (kind === 'zip' && window.showOpenFilePicker) {
        const [handle] = await window.showOpenFilePicker({
          types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
        });
        await run({ kind, handle });
      } else if (kind === 'folder' && window.showDirectoryPicker) {
        const handle = await window.showDirectoryPicker({ mode: 'read' });
        const previous = account ? await loadHandle(account).catch(() => null) : null;
        const same = previous?.kind === 'folder' && await handle.isSameEntry(previous.handle);
        await run({ kind, handle, id: same ? previous.id : crypto.randomUUID(), cursor: same ? previous.cursor : 0 });
      } else {
        (kind === 'zip' ? inputRef : folderRef).current.click();
      }
    } catch (error) {
      if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        (kind === 'zip' ? inputRef : folderRef).current.click();
      } else if (error.name !== 'AbortError') setMessage(error.message);
    }
  }

  useImperativeHandle(pickerRef, () => ({ pick }));

  async function resume(prompt) {
    if (!account || transfer.current) return;
    const source = await loadHandle(account);
    if (!source) return;
    const permission = prompt
      ? await source.handle.requestPermission({ mode: 'read' })
      : await source.handle.queryPermission({ mode: 'read' });
    setResumeAvailable(permission !== 'granted');
    if (permission === 'granted') await run(source, { restoring:true });
  }

  useEffect(() => {
    const controller = new AbortController();
    const poll = () => refreshJobs(controller.signal).catch(() => {});
    poll();
    const timer = setInterval(poll, 5000);
    const onConnection = () => resume(false).catch(() => {});
    onConnection();
    window.addEventListener('online', onConnection);
    return () => {
      window.removeEventListener('online', onConnection);
      clearInterval(timer);
      controller.abort();
      transfer.current?.abort();
    };
  }, [account]);

  async function cancel(job) {
    try {
      await api.delete(endpoint + '/' + job.id);
      await refreshJobs();
    } catch (error) {
      setMessage(error.response?.status === 409 ? 'This batch is already processing.' : 'Cancellation failed. Retry.');
    }
  }

  const visible = jobs.filter(job => job.kind === 'zip' || ['uploading','failed'].includes(job.status));
  return <>
    <input hidden ref={inputRef} type="file" accept=".zip" onChange={event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) run({ kind:'zip', file });
    }} />
    <input hidden ref={folderRef} type="file" webkitdirectory="" multiple onChange={event => {
      const files = [...event.target.files].filter(file => audioName.test(file.name)).map(file => ({
        relative: file.webkitRelativePath || file.name, file,
      })).sort((a,b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
      event.target.value = '';
      run({ kind:'folder', files });
    }} />
    {(active || visible.length > 0 || audioPending > 0 || message || resumeAvailable) && (
      <section className="cr-panel cr-zip-progress-panel" aria-label="Recording imports">
        <div className="cr-queue-heading">
          <strong>Recording imports</strong>
          {active && <button type="button" className="cr-secondary-button" onClick={() => transfer.current?.abort()}>Pause upload</button>}
          {resumeAvailable && !active && <button type="button" className="cr-secondary-button" onClick={() => resume(true).catch(error => setMessage(error.message))}>Resume upload</button>}
        </div>
        {message && <p role="status">{message}</p>}
        {snapshot && <p>{snapshot.name} · {Math.min(100, Math.floor(snapshot.done * 100 / snapshot.size))}%</p>}
        {audioPending > 0 && <p>{audioPending} audio files pending import</p>}
        {visible.map(job => (
          <div key={job.id} className="cr-overall-progress">
            <div className="cr-overall-heading"><strong>{job.name}</strong><span>{job.status}</span></div>
            {job.status === 'uploading' ? (
              <p>{job.received.length} / {Math.ceil(job.bytes / job.partBytes)} parts received
                {!active && <> · <button type="button" onClick={() => pick(job.kind === 'zip' ? 'zip' : 'folder')}>Reselect to resume</button>
                {' '}<button type="button" onClick={() => cancel(job)}>Cancel upload</button></>}
              </p>
            ) : <p>{job.next_entry} / {job.entries} checked · {job.saved} saved · {job.duplicates} duplicates · {job.skipped} skipped · {job.failed} failed</p>}
            {job.error && <p>{job.error}</p>}
          </div>
        ))}
      </section>
    )}
  </>;
}
