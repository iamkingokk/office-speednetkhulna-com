const studioQueuePartBytes = 8 * 1024 * 1024;
const studioQueueMaxBytes = 2 * 1024 * 1024 * 1024;
const studioQueueEndpoint = '/api/content-studio/multipart/';
let studioQueueDatabase;
let studioQueueRunning = false;
let studioQueueRerun = false;
let studioQueueTimer;
let studioQueueTransfer;
let studioQueueAnnouncement = '';

function openStudioQueue() {
  studioQueueDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('office-content-studio-' + studioQueueAccount, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('jobs', { keyPath: 'id' });
      request.result.createObjectStore('parts');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return studioQueueDatabase;
}

async function studioQueueTransaction(stores, mode, work) {
  const db = await openStudioQueue();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = work(tx);
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = () => reject(tx.error || Error('Upload queue could not be saved.'));
  });
}

const listStudioUploads = () => studioQueueTransaction(['jobs'], 'readonly', tx => tx.objectStore('jobs').getAll());
const putStudioUpload = job => studioQueueTransaction(['jobs'], 'readwrite', tx => tx.objectStore('jobs').put(job));
const getStudioUpload = id => studioQueueTransaction(['jobs'], 'readonly', tx => tx.objectStore('jobs').get(id));
const studioPartKey = (id, part) => [id, part];

function updateStudioUpload(job) {
  return studioQueueTransaction(['jobs'], 'readwrite', tx => {
    const store = tx.objectStore('jobs');
    const request = store.get(job.id);
    request.onsuccess = () => {
      if (request.result && !request.result.cancelled) store.put(job);
    };
    return request;
  });
}

function stageStudioUpload(job, file) {
  return studioQueueTransaction(['jobs', 'parts'], 'readwrite', tx => {
    for (let offset = 0, part = 1; offset < file.size; offset += studioQueuePartBytes, part++) {
      tx.objectStore('parts').put(file.slice(offset, offset + studioQueuePartBytes), studioPartKey(job.id, part));
    }
    tx.objectStore('jobs').add(job);
  });
}

function clearStudioUpload(job, preserveResult) {
  return studioQueueTransaction(['jobs', 'parts'], 'readwrite', tx => {
    tx.objectStore('parts').delete(IDBKeyRange.bound(studioPartKey(job.id, 1), studioPartKey(job.id, 256)));
    if (preserveResult) tx.objectStore('jobs').put(job);
    else tx.objectStore('jobs').delete(job.id);
  });
}

const studioUploadPanel = document.createElement('aside');
studioUploadPanel.className = 'studio-upload-queue';
studioUploadPanel.setAttribute('aria-label', 'Content Studio uploads');
studioUploadPanel.setAttribute('popover', 'manual');
document.body.append(studioUploadPanel);

async function paintStudioUploadQueue() {
  const jobs = await listStudioUploads();
  studioUploadPanel.replaceChildren();
  studioUploadPanel.hidden = !jobs.length && !studioQueueAnnouncement;
  if (studioUploadPanel.hidden) {
    if (studioUploadPanel.matches(':popover-open')) studioUploadPanel.hidePopover();
    return;
  }
  if (studioUploadPanel.showPopover && !studioUploadPanel.matches(':popover-open')) studioUploadPanel.showPopover();
  const heading = document.createElement('strong');
  heading.textContent = 'Uploads';
  studioUploadPanel.append(heading);
  if (studioQueueAnnouncement) {
    const message = document.createElement('div');
    message.setAttribute('role', 'status');
    message.textContent = studioQueueAnnouncement;
    studioUploadPanel.append(message);
  }
  for (const job of jobs.sort((a, b) => a.createdAt - b.createdAt)) {
    const row = document.createElement('div');
    row.className = 'studio-upload-job';
    const name = document.createElement('div');
    const status = document.createElement('span');
    const button = document.createElement('button');
    button.type = 'button';
    name.textContent = job.name;
    status.textContent = job.cancelled ? 'Cancelling…' : job.result ? 'Uploaded' :
      job.error || (navigator.onLine ? Math.floor(100 * job.sent / job.bytes) + '%' : 'Waiting for connection');
    button.textContent = job.result ? 'Dismiss' : 'Cancel';
    button.disabled = Boolean(job.cancelled);
    button.onclick = async () => {
      if (job.result) await clearStudioUpload(job, false);
      else {
        if (studioQueueTransfer?.id === job.id) studioQueueTransfer.controller.abort();
        job.cancelled = true;
        await putStudioUpload(job);
        scheduleStudioQueue();
      }
      await paintStudioUploadQueue();
    };
    row.append(name, status, button);
    if (job.error && !job.cancelled) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.onclick = async () => {
        delete job.error;
        await putStudioUpload(job);
        scheduleStudioQueue();
      };
      row.append(retry);
    }
    if (!job.result && !job.cancelled) {
      const progress = document.createElement('progress');
      progress.max = job.bytes;
      progress.value = job.sent;
      progress.setAttribute('aria-label', job.name);
      row.append(progress);
    }
    studioUploadPanel.append(row);
  }
}

async function studioUploadRequest(job, suffix, options) {
  const response = await fetch(studioQueueEndpoint + job.id + suffix, options);
  if (!response.ok) {
    const messages = {
      401: 'Sign in again to resume.',
      403: 'Upload permission is unavailable.',
      404: 'The post or upload no longer exists.',
      409: 'Upload could not be completed. Retry to check its status.',
      413: 'This file exceeds the upload limit.',
      429: 'Too many uploads are pending.',
    };
    const error = Error(messages[response.status] || 'Upload service unavailable.');
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function sendStudioUpload(job, signal) {
  const state = await studioUploadRequest(job, '', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postId: job.postId, query: job.query, contentType: job.contentType, bytes: job.bytes }),
  });
  if (state.result) return state.result;
  if (state.partBytes !== studioQueuePartBytes) throw Error('Upload format changed. Please start a new upload.');
  const count = Math.ceil(job.bytes / studioQueuePartBytes);
  const received = new Set(state.parts);
  job.sent = [...received].reduce((sum, part) =>
    sum + Math.min(studioQueuePartBytes, job.bytes - (part - 1) * studioQueuePartBytes), 0);
  for (let part = 1; part <= count; part++) {
    if (received.has(part)) continue;
    if ((await getStudioUpload(job.id))?.cancelled) return;
    const body = await studioQueueTransaction(['parts'], 'readonly',
      tx => tx.objectStore('parts').get(studioPartKey(job.id, part)));
    if (!body) throw Error('A local file part is missing. Please start a new upload.');
    await studioUploadRequest(job, '/parts/' + part, {
      method: 'PUT', body, signal, headers: { 'Content-Type': 'application/octet-stream' },
    });
    job.sent += body.size;
    if (signal.aborted) return;
    if ((await updateStudioUpload(job))?.cancelled) return;
    await paintStudioUploadQueue();
  }
  if ((await getStudioUpload(job.id))?.cancelled) return;
  return studioUploadRequest(job, '/complete', { method: 'POST', signal });
}

async function runStudioQueue() {
  if (!navigator.onLine) return;
  if (studioQueueRunning) {
    studioQueueRerun = true;
    return;
  }
  studioQueueRunning = true;
  try {
    const processQueue = async () => {
      for (const job of (await listStudioUploads()).sort((a, b) => a.createdAt - b.createdAt)) {
        if (!navigator.onLine) break;
        if (job.cancelled) {
          try {
            const result = await studioUploadRequest(job, '', { method: 'DELETE' });
            if (result) {
              delete job.cancelled;
              job.result = result;
              job.sent = job.bytes;
              await clearStudioUpload(job, true);
              continue;
            }
          } catch (error) {
            if (error.status !== 404 && error.status !== 409) {
              if (!error.status || error.status >= 500) scheduleStudioQueue(5000);
              continue;
            }
          }
          await clearStudioUpload(job, false);
          continue;
        }
        if (job.result || job.error) continue;
        const controller = new AbortController();
        studioQueueTransfer = { id: job.id, controller };
        try {
          const result = await sendStudioUpload(job, controller.signal);
          if (!result || controller.signal.aborted) continue;
          job.result = result;
          job.sent = job.bytes;
          await clearStudioUpload(job, true);
          if (current?.id === job.postId && $('#modal').open) {
            if (result.postUpdate) {
              const { previousRevision, ...changes } = result.postUpdate;
              if (current.revision === previousRevision) {
                Object.assign(current, changes);
                if (changes.contentType) $('#f-contentType').value = changes.contentType;
              }
            }
            const updatedAssets = await api('assets/' + job.postId);
            if (current?.id === job.postId && $('#modal').open) {
              assets = updatedAssets;
              showAssets();
            }
          }
        } catch (error) {
          if (controller.signal.aborted || job.result) continue;
          if (!navigator.onLine || error instanceof TypeError || error.status >= 500) {
            scheduleStudioQueue(5000);
            continue;
          }
          job.error = error.message;
          await updateStudioUpload(job);
        } finally {
          studioQueueTransfer = undefined;
          await paintStudioUploadQueue();
        }
      }
    };
    if (navigator.locks) await navigator.locks.request('studio-uploads-' + studioQueueAccount, processQueue);
    else await processQueue();
  } finally {
    studioQueueRunning = false;
    await paintStudioUploadQueue();
    if (studioQueueRerun) {
      studioQueueRerun = false;
      scheduleStudioQueue();
    }
  }
}

function scheduleStudioQueue(delay = 0) {
  clearTimeout(studioQueueTimer);
  studioQueueTimer = setTimeout(() => runStudioQueue().catch(error => {
    studioQueueAnnouncement = error.message;
    studioUploadPanel.hidden = false;
    studioUploadPanel.textContent = studioQueueAnnouncement;
  }), delay);
}

async function queueStudioFiles(input, platform, kind = 'graphic', files = [...input.files]) {
  if (!files.length) return;
  const post = current;
  if (!post?.id) return;
  input.value = '';
  studioQueueAnnouncement = 'Preparing files…';
  try {
    await paintStudioUploadQueue();
    await save();
    for (const file of files) {
      if (file.size < 1 || file.size > studioQueueMaxBytes) {
        studioQueueAnnouncement = file.name + ': maximum file size is 2 GiB.';
        continue;
      }
      const fallback = post.platform === 'Instagram' ? 'Instagram' : 'Facebook';
      const dimensions = await creativeDimensions(file, detectCreativeFile(file, fallback).kind);
      const route = platform === 'auto'
        ? detectCreativeFile(file, platformFromRatio(dimensions.ratio) || fallback)
        : { platform, kind };
      const query = new URLSearchParams({
        name: file.name, path: file.webkitRelativePath || file.name, kind: route.kind,
        platform: route.platform, date: post.date, ...dimensions,
      });
      await stageStudioUpload({
        id: crypto.randomUUID(), postId: post.id, query: query.toString(), name: file.name,
        contentType: file.type || 'application/octet-stream', bytes: file.size,
        sent: 0, createdAt: Date.now(),
      }, file);
    }
    if (studioQueueAnnouncement === 'Preparing files…') studioQueueAnnouncement = '';
  } catch (error) {
    studioQueueAnnouncement = error.name === 'QuotaExceededError'
      ? 'Browser storage is full. Free space before adding files to the queue.' : error.message;
  } finally {
    await paintStudioUploadQueue();
    scheduleStudioQueue();
  }
}

document.addEventListener('dragover', event => {
  if (event.target.matches?.('#editor input[type=file]')) event.preventDefault();
});
document.addEventListener('drop', event => {
  if (!event.target.matches?.('#editor input[type=file]') || !event.dataTransfer.files.length) return;
  event.preventDefault();
  event.target.files = event.dataTransfer.files;
  event.target.dispatchEvent(new Event('change', { bubbles: true }));
});
window.addEventListener('online', () => scheduleStudioQueue());
window.addEventListener('offline', () => paintStudioUploadQueue().catch(() => {}));
scheduleStudioQueue();
