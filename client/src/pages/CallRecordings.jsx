import React, { useEffect, useRef, useState } from 'react';
import api from '../config/axiosConfig';
import CallRecordingImports from '../components/CallRecordingImports';
import '../styles/CallRecordings.css';

const url = '/api/call-recordings';
const mimeByExtension = { mp3:'audio/mpeg', m4a:'audio/mp4', wav:'audio/wav', ogg:'audio/ogg', webm:'audio/webm', flac:'audio/flac', aac:'audio/aac' };

const queueLabels = {
  pending: 'অপেক্ষায়',
  uploading: 'আপলোড হচ্ছে',
  saved: 'সংরক্ষিত',
  failed: 'ব্যর্থ',
  skipped: 'বাদ',
};

function formatBytes(bytes) {
  return `${(Number(bytes) / 1048576).toFixed(2)} MiB`;
}

export default function CallRecordings() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [revision, refresh] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [queue, setQueue] = useState([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [overallProgress, setOverallProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [showAllQueue, setShowAllQueue] = useState(false);
  const uploadMenuButtonRef = useRef(null);
  const importPicker = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setMore(false);
    setLoading(true);
    setListError('');
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(url, {
          params:{ search, archived, page, dateFrom, dateTo, sort },
          signal:controller.signal,
        });
        if (!controller.signal.aborted) {
          setRows(data.recordings);
          setMore(data.hasMore);
        }
      } catch {
        if (!controller.signal.aborted) {
          setListError('রেকর্ডিং তালিকা লোড হয়নি।');
          setMessage('রেকর্ডিং তালিকা লোড হয়নি।');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, archived, page, dateFrom, dateTo, sort, revision]);

  useEffect(() => {
    if (!uploadMenuOpen) return undefined;
    function closeOnEscape(event) {
      if (event.key !== 'Escape') return;
      setUploadMenuOpen(false);
      uploadMenuButtonRef.current?.focus();
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [uploadMenuOpen]);

  async function uploadPending(pending, title) {
    if (!pending.length || batchBusy) return;
    const totalBytes = pending.reduce((sum, item) => sum + item.file.size, 0);
    let completedBytes = 0;
    setBatchBusy(true);
    setOverallProgress(0);
    let saved = 0;
    try {
      for (const item of pending) {
        const update = change => setQueue(items => items.map(entry => entry.id === item.id ? {...entry,...change} : entry));
        update({ status:'uploading', progress:0 });
        try {
          await api.post(url, item.file, {
            timeout:0,
            headers:{
              'Content-Type':item.mime,
              'X-Recording-Upload-Id':item.id,
              'X-Recording-Title':encodeURIComponent(Array.from(title || item.file.name).slice(0, 120).join('')),
            },
            onUploadProgress: ({loaded}) => {
              const itemProgress = Math.min(99, Math.floor(loaded/item.file.size*100));
              update({ progress:itemProgress });
              setOverallProgress(Math.min(99, Math.floor((completedBytes+loaded)/totalBytes*100)));
            },
          });
          saved++;
          completedBytes += item.file.size;
          update({ status:'saved', progress:100 });
          setOverallProgress(Math.floor(completedBytes/totalBytes*100));
        } catch (error) {
          const duplicate = error.response?.headers?.['x-recording-duplicate'] === 'true';
          update({
            status: duplicate ? 'skipped' : 'failed',
            error: duplicate ? 'Duplicate recording' : error.response?.status ? `HTTP ${error.response.status}` : 'সংযোগ বিচ্ছিন্ন হয়েছে',
          });
          setOverallProgress(Math.floor(completedBytes/totalBytes*100));
        }
      }
      if (saved) {
        setSearch('');
        setPage(0);
        setArchived(false);
        refresh(v=>v+1);
      }
      setMessage(`${saved}টি সংরক্ষিত, ${pending.length-saved}টি ব্যর্থ।`);
    } finally {
      setBatchBusy(false);
    }
  }

  async function upload(event) {
    event.preventDefault();
    const pending = queue.filter(item => item.status === 'pending' || item.status === 'failed');
    if (!pending.length || batchBusy) return;
    await uploadPending(pending, queue.length === 1 ? customTitle.trim() : '');
  }

  function selectFiles(event) {
    const next = Array.from(event.target.files, file => {
      const mime = mimeByExtension[file.name.split('.').pop()?.toLowerCase()];
      const error = !mime ? 'অসমর্থিত file type' : !file.size ? 'খালি file' :
        file.size > 256*1024*1024 ? '256 MiB-এর বেশি' : '';
      return { id:crypto.randomUUID(), file, mime, error, status:error ? 'skipped' : 'pending', progress:0 };
    });
    setQueue(items => [...items, ...next]);
    setOverallProgress(0);
    event.target.value = '';
  }

  function selectFilesFromMenu(event) {
    selectFiles(event);
    setUploadMenuOpen(false);
  }


  function retryFile(item) {
    if (batchBusy || item.status !== 'failed') return;
    uploadPending([item], queue.length === 1 ? customTitle.trim() : '');
  }

  function dateInputValue(date) {
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime()-offset*60000).toISOString().slice(0,10);
  }

  function setDatePreset(days) {
    const to = new Date();
    const from = new Date(to);
    from.setDate(to.getDate()-days+1);
    setDateFrom(dateInputValue(from));
    setDateTo(dateInputValue(to));
    setPage(0);
  }

  function clearFilters() {
    setSearch('');
    setArchived(false);
    setDateFrom('');
    setDateTo('');
    setSort('newest');
    setPage(0);
  }

  async function save(row) {
    setBusy(true);
    try {
      await api.patch(url+'/'+row.id, { title:row.title, notes:row.notes, archived:row.archived });
      setEdit(null);
      refresh(v=>v+1);
      setMessage('পরিবর্তন সংরক্ষিত হয়েছে।');
    } catch {
      setMessage('পরিবর্তন সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = queue.filter(item => ['pending','failed'].includes(item.status)).length;
  const resultLabel = loading ? 'লোড হচ্ছে...' : listError ? 'লোড হয়নি' : `${rows.length}টি ফলাফল`;
  const hasFilters = Boolean(search || archived || dateFrom || dateTo || sort !== 'newest');

  return (
    <main className="call-recordings-page">
      <div className="cr-shell">
        <header className="cr-page-header">
          <div className="cr-title-group">
            <span className="cr-icon-badge" aria-hidden="true">
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
              <span className="cr-wave-bar" />
            </span>
            <div>
              <h1>Call Recordings</h1>
              <p>কল রেকর্ডিং আপলোড, খোঁজ ও ব্যবস্থাপনা</p>
            </div>
          </div>
          <div className="cr-header-actions">
            <div className="cr-summary" aria-live="polite">
              <span className="cr-summary-dot" />
              <span>{archived ? 'Archived' : 'Active'} · {resultLabel}</span>
            </div>
            <div className="cr-upload-menu-wrap">
              <button
                ref={uploadMenuButtonRef}
                type="button"
                className="cr-add-recordings-button"
                aria-haspopup="menu"
                aria-expanded={uploadMenuOpen}
                onClick={()=>setUploadMenuOpen(open=>!open)}
                disabled={batchBusy}
              >
                <span aria-hidden="true">＋</span>
                <span>Add recordings</span>
                <span className="cr-menu-chevron" aria-hidden="true">⌄</span>
              </button>

              {uploadMenuOpen && (
                <div className="cr-upload-menu" role="menu">
                  <label className="cr-upload-menu-option" role="menuitem">
                    <input
                      multiple
                      disabled={batchBusy}
                      onChange={selectFilesFromMenu}
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm"
                      aria-label="Select audio files"
                    />
                    <span className="cr-upload-menu-icon" aria-hidden="true">♪</span>
                    <span>
                      <strong>Audio files</strong>
                      <small>Choose multiple audio files</small>
                    </span>
                  </label>

                  <button type="button" className="cr-upload-menu-option" role="menuitem" onClick={() => {
                    setUploadMenuOpen(false);
                    importPicker.current?.pick('folder');
                  }}>
                    <span className="cr-upload-menu-icon" aria-hidden="true">?</span>
                    <span><strong>Folder</strong><small>Queue an entire folder</small></span>
                  </button>
                  <button type="button" className="cr-upload-menu-option" role="menuitem" onClick={() => {
                    setUploadMenuOpen(false);
                    importPicker.current?.pick('zip');
                  }}>
                    <span className="cr-upload-menu-icon" aria-hidden="true">??</span>
                    <span><strong>ZIP Archive</strong><small>Resumable upload up to 10 GiB</small></span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <CallRecordingImports pickerRef={importPicker} onSaved={() => refresh(value => value + 1)} />

        {queue.length > 0 && (
          <form className="cr-panel cr-upload-queue-panel" onSubmit={upload} aria-labelledby="upload-queue-heading">
            {queue.length === 1 && (
              <label className="cr-title-field">
                <span>কলের শিরোনাম</span>
                <input
                  name="title"
                  maxLength={120}
                  disabled={batchBusy}
                  placeholder="খালি রাখলে ফাইলের নাম ব্যবহার হবে"
                  value={customTitle}
                  onChange={e=>setCustomTitle(e.target.value)}
                />
              </label>
            )}

            <div className="cr-queue">
              <div className="cr-queue-heading">
                <strong id="upload-queue-heading">Upload queue</strong>
                <span>{queue.length}টি file</span>
              </div>
              <ul className="cr-queue-list">
                {(queue.length > 20 && !showAllQueue
                  ? queue.slice(0, 15)
                  : queue
                ).map(item => (
                  <li className={`cr-queue-item cr-status-${item.status}`} key={item.id}>
                    <div className="cr-file-name">
                      <span className="cr-file-icon" aria-hidden="true">♪</span>
                      <span>
                        <strong>{item.file.webkitRelativePath || item.file.name}</strong>
                        <small>{formatBytes(item.file.size)} · {queueLabels[item.status]}</small>
                      </span>
                    </div>
                    <div className="cr-progress-wrap">
                      <div
                        className="cr-progress-track"
                        role="progressbar"
                        aria-label={`${item.file.name} upload progress`}
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow={item.progress}
                      >
                        <span style={{width:`${item.progress}%`}} />
                      </div>
                      {item.error && <small className="cr-file-error">{item.error}</small>}
                    </div>
                    <div className="cr-file-actions">
                      {item.status === 'failed' && (
                        <button type="button" onClick={()=>retryFile(item)} disabled={batchBusy}>Retry</button>
                      )}
                      <button
                        type="button"
                        className="cr-remove-file"
                        onClick={()=>setQueue(items=>items.filter(entry=>entry.id!==item.id))}
                        disabled={batchBusy}
                        aria-label={`${item.file.name} queue থেকে remove করুন`}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {queue.length > 20 && (
                <div style={{ marginTop: '0.5rem', textAlign: 'center' }}>
                  <button
                    type="button"
                    className="cr-text-button"
                    onClick={() => setShowAllQueue(v => !v)}
                  >
                    {showAllQueue ? 'কম তালিকা দেখান' : `সবগুলো ${queue.length}টি ফাইলের তালিকা দেখুন`}
                  </button>
                </div>
              )}
            </div>

            <div className="cr-overall-progress">
              <div className="cr-overall-heading">
                <strong>Upload progress</strong>
                <span>{overallProgress}%</span>
              </div>
              <div
                className="cr-progress-track"
                role="progressbar"
                aria-label="Combined folder upload progress"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={overallProgress}
              >
                <span style={{width:`${overallProgress}%`}} />
              </div>
            </div>

            <div className="cr-upload-actions">
              <button className="cr-primary-button" disabled={batchBusy || !pendingCount}>
                {batchBusy ? 'Uploading...' : queue.some(item=>item.status==='failed') ? 'Upload / Retry' : 'Upload recordings'}
              </button>
              <button
                type="button"
                className="cr-secondary-button"
                disabled={batchBusy || !queue.length}
                onClick={()=>{setQueue([]);setCustomTitle('');setOverallProgress(0);}}
              >
                Clear list
              </button>
            </div>
          </form>
        )}

        <p className="cr-status-message" role="status" aria-live="polite">{message}</p>

        <section className="cr-panel cr-toolbar" aria-labelledby="recordings-heading">
          <div className="cr-toolbar-heading">
            <div>
              <span className="cr-eyebrow">Library</span>
              <h2 id="recordings-heading">Recordings</h2>
            </div>
            <span className="cr-result-count" aria-live="polite">{resultLabel}</span>
          </div>
          <div className="cr-filter-grid">
            <label className="cr-search-field">
              <span>Search recordings</span>
              <span className="cr-search-control">
                <span aria-hidden="true">⌕</span>
                <input
                  placeholder="শিরোনাম বা নোট খুঁজুন"
                  value={search}
                  onChange={e=>{setSearch(e.target.value);setPage(0);}}
                />
                {search && (
                  <button type="button" onClick={()=>{setSearch('');setPage(0);}} aria-label="Clear search">×</button>
                )}
              </span>
            </label>
            <label className="cr-status-filter">
              <span>Recording status</span>
              <select
                value={String(archived)}
                onChange={e=>{setArchived(e.target.value==='true');setPage(0);setEdit(null);}}
              >
                <option value="false">Active</option>
                <option value="true">Archived</option>
              </select>
            </label>
            <label className="cr-date-filter">
              <span>From date</span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={e=>{setDateFrom(e.target.value);setPage(0);}}
              />
            </label>
            <label className="cr-date-filter">
              <span>To date</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={e=>{setDateTo(e.target.value);setPage(0);}}
              />
            </label>
            <label className="cr-status-filter">
              <span>Sort recordings</span>
              <select value={sort} onChange={e=>{setSort(e.target.value);setPage(0);}}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title">Title A–Z</option>
              </select>
            </label>
          </div>
          <div className="cr-filter-presets">
            <span>Quick date</span>
            <button type="button" onClick={()=>setDatePreset(1)}>Today</button>
            <button type="button" onClick={()=>setDatePreset(7)}>7 days</button>
            <button type="button" onClick={()=>setDatePreset(30)}>30 days</button>
            <button type="button" className="cr-clear-filter" disabled={!hasFilters} onClick={clearFilters}>Clear filters</button>
          </div>
        </section>

        <section className="cr-recording-section" aria-label="Recording results" aria-busy={loading}>
          {loading && (
            <div className="cr-loading-list" aria-label="Loading recordings">
              {[0,1,2].map(item=>(
                <div className="cr-skeleton-card" key={item}>
                  <span className="cr-skeleton cr-skeleton-title" />
                  <span className="cr-skeleton cr-skeleton-line" />
                  <span className="cr-skeleton cr-skeleton-player" />
                </div>
              ))}
            </div>
          )}

          {!loading && listError && (
            <div className="cr-state-card cr-error-state" role="alert">
              <span className="cr-state-icon" aria-hidden="true">!</span>
              <div>
                <strong>তালিকা লোড করা যায়নি</strong>
                <p>সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।</p>
              </div>
              <button type="button" onClick={()=>refresh(v=>v+1)}>Retry</button>
            </div>
          )}

          {!loading && !listError && rows.length === 0 && (
            <div className="cr-state-card cr-empty-state">
              <span className="cr-state-icon" aria-hidden="true">♪</span>
              <div>
                <strong>{archived ? 'Archived recording নেই' : 'কোনো recording পাওয়া যায়নি'}</strong>
                <p>{search ? 'Search বা filter পরিবর্তন করে আবার চেষ্টা করুন।' : 'নতুন recording upload করলে এখানে দেখা যাবে।'}</p>
              </div>
            </div>
          )}

          {!loading && !listError && rows.map(row=>(
            <article className="cr-recording-card" key={row.id}>
              {edit?.id===row.id ? (
                <form className="cr-edit-form" onSubmit={e=>{e.preventDefault();save(edit);}}>
                  <div className="cr-edit-heading">
                    <span>Recording edit</span>
                    <strong>{row.title}</strong>
                  </div>
                  <label>
                    <span>শিরোনাম</span>
                    <input required maxLength={240} value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/>
                  </label>
                  <label>
                    <span>নোট</span>
                    <textarea maxLength={4000} value={edit.notes} onChange={e=>setEdit({...edit,notes:e.target.value})}/>
                  </label>
                  <div className="cr-edit-actions">
                    <button className="cr-primary-button" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                    <button type="button" className="cr-secondary-button" onClick={()=>setEdit(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="cr-recording-info">
                    <div className="cr-recording-heading">
                      <div>
                        <span className={`cr-status-badge ${row.archived ? 'is-archived' : 'is-active'}`}>
                          {row.archived ? 'Archived' : 'Active'}
                        </span>
                        <h3>{row.title}</h3>
                      </div>
                      <span className="cr-recording-size">{formatBytes(row.bytes)}</span>
                    </div>
                    <p className="cr-recording-meta">
                      <span>{new Date(row.created_at).toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(row.bytes)}</span>
                    </p>
                    {row.notes && <p className="cr-recording-notes">{row.notes}</p>}
                  </div>
                  <div className="cr-player-area">
                    <audio controls preload="none" src={url+'/'+row.id+'/audio'} aria-label={row.title}/>
                  </div>
                  <div className="cr-recording-actions">
                    <button type="button" className="cr-text-button" disabled={busy} onClick={()=>setEdit({...row})}>Edit</button>
                    <button
                      type="button"
                      className={row.archived ? 'cr-text-button is-restore' : 'cr-text-button is-archive'}
                      disabled={busy}
                      onClick={()=>save({...row,archived:!row.archived})}
                    >
                      {row.archived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
        </section>

        {!loading && !listError && rows.length > 0 && (
          <nav className="cr-pagination" aria-label="Recording pages">
            <button disabled={!page} onClick={()=>setPage(v=>v-1)}>Previous</button>
            <span aria-live="polite">Page {page+1}</span>
            <button disabled={!more} onClick={()=>setPage(v=>v+1)}>Next</button>
          </nav>
        )}
      </div>
    </main>
  );
}
