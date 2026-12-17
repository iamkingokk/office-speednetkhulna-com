import React, { useMemo, useRef } from 'react';
import QRCode from 'react-qr-code';
import { notify } from '@/utils/notify';
import '@styles/BarcodeBadge.css';

// ISO/IEC 16388 Code-39 encoding patterns (9 alternating bar/space widths: n=1, w=3)
const CODE39_MAP = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

const sanitizeCode39Value = (raw) => {
  const upper = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '-');
  return upper || 'N-A';
};

const encodeCode39Bars = (value) => {
  const clean = sanitizeCode39Value(value);
  const full = `*${clean}*`;
  const bars = [];
  let cursor = 6; // Quiet zone

  for (let i = 0; i < full.length; i += 1) {
    const ch = full[i];
    const pattern = CODE39_MAP[ch] || CODE39_MAP['-'];
    for (let j = 0; j < pattern.length; j += 1) {
      const width = pattern[j] === 'w' ? 3 : 1;
      const isBar = j % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
    cursor += 1; // Inter-character narrow space
  }
  cursor += 5; // Trailing quiet zone
  return { clean, bars, totalWidth: cursor };
};

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const cleanContactField = (val) => {
  const s = String(val ?? '').trim();
  return s && s !== '—' && s !== '-' ? s : '';
};

const BarcodeBadge = ({
  code,
  publicId = null,
  title = '',
  subtitle = '',
  contactInfo = null,
  showContactInBox = false,
  variant = 'card', // 'card' | 'compact' | 'table' | 'pill'
  height = 36,
  showActions = true,
  showQr = false,
  onTrack = null,
  className = '',
}) => {
  const svgRef = useRef(null);
  const qrWrapRef = useRef(null);
  const { clean, bars, totalWidth } = useMemo(() => encodeCode39Bars(code), [code]);

  const normalizedContact = useMemo(() => {
    if (!contactInfo || typeof contactInfo !== 'object') return null;
    const name = cleanContactField(contactInfo.name);
    const designation = cleanContactField(contactInfo.designation);
    const phone = cleanContactField(contactInfo.phone);
    const email = cleanContactField(contactInfo.email);
    if (!name && !designation && !phone && !email) return null;
    return { name, designation, phone, email };
  }, [contactInfo]);

  if (!code) return null;

  const lookupSegment = publicId || clean;
  const onlineTrackPath = `/asset-track/${encodeURIComponent(lookupSegment)}`;
  const onlineTrackUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${onlineTrackPath}` : onlineTrackPath;

  const handleCopy = async (e) => {
    e.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
        notify.success(`Copied code ${clean}`);
      }
    } catch {
      notify.error('Could not copy code to clipboard');
    }
  };

  const handleOpenOnline = (e) => {
    e.stopPropagation();
    window.open(onlineTrackPath, '_blank', 'noopener,noreferrer');
  };

  const handlePrint = (e) => {
    e.stopPropagation();
    const barcodeSvgHtml = svgRef.current ? svgRef.current.outerHTML : '';
    const qrSvgEl = qrWrapRef.current ? qrWrapRef.current.querySelector('svg') : null;
    const qrSvgHtml = qrSvgEl ? qrSvgEl.outerHTML : '';

    const win = window.open('', '_blank', 'width=520,height=420');
    if (!win) {
      notify.error('Please allow popups to print barcode labels');
      return;
    }

    const showSubtitle =
      subtitle &&
      (!normalizedContact?.name ||
        String(subtitle).trim().toLowerCase() !== String(normalizedContact.name).trim().toLowerCase());

    const contactHtml = normalizedContact
      ? `<div class="contact-box">
          <div class="c-name">${escapeHtml(normalizedContact.name || 'Unassigned')}</div>
          <div class="c-role">${escapeHtml(normalizedContact.designation || '—')}</div>
          <div class="c-meta">
            <div class="c-line"><span class="c-lbl">Office Phone:</span> <span>${escapeHtml(normalizedContact.phone || '—')}</span></div>
            <div class="c-line"><span class="c-lbl">Office Mail:</span> <span>${escapeHtml(normalizedContact.email || '—')}</span></div>
          </div>
        </div>`
      : '';

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Label ${escapeHtml(clean)}</title>
  <style>
    body { margin: 0; padding: 18px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; display: flex; justify-content: center; background: #fff; color: #0f172a; }
    .sticker { border: 1.5px dashed #94a3b8; border-radius: 10px; padding: 14px 16px; width: 380px; box-sizing: border-box; }
    .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .brand { font-size: 10px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #2563eb; }
    .title { font-size: 13px; font-weight: 700; margin-bottom: 2px; color: #0f172a; }
    .sub { font-size: 11px; color: #475569; margin-bottom: 8px; }
    .codes { display: flex; align-items: center; gap: 12px; margin-top: 4px; }
    .bar-col { flex: 1; text-align: center; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px 4px; background: #fff; }
    .bar-col svg { width: 100%; height: 46px; display: block; }
    .code { margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; font-weight: 800; letter-spacing: 0.08em; color: #0f172a; }
    .qr-col { width: 72px; text-align: center; padding: 4px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; flex-shrink: 0; }
    .qr-col svg { width: 64px; height: 64px; display: block; margin: 0 auto; }
    .qr-note { font-size: 8px; color: #475569; margin-top: 2px; font-weight: 600; }
    .contact-box { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; }
    .c-name { font-size: 12.5px; font-weight: 800; color: #0f172a; line-height: 1.25; }
    .c-role { font-size: 11px; font-weight: 600; color: #475569; margin-top: 1px; }
    .c-meta { margin-top: 4px; display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; color: #1e293b; }
    .c-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .c-lbl { font-weight: 700; color: #64748b; }
    .foot { margin-top: 8px; padding-top: 6px; border-top: 1px solid #e2e8f0; font-size: 9px; color: #64748b; text-align: center; }
    @media print { body { padding: 0; } .sticker { border: 1px solid #cbd5e1; } }
  </style>
</head>
<body>
  <div class="sticker">
    <div class="head">
      <div class="brand">Speed Net Khulna</div>
      <div style="font-size:10px;color:#64748b;">Online Asset Tag</div>
    </div>
    ${title ? `<div class="title">${escapeHtml(title)}</div>` : ''}
    ${showSubtitle ? `<div class="sub">${escapeHtml(subtitle)}</div>` : ''}
    <div class="codes">
      <div class="bar-col">
        ${barcodeSvgHtml}
        <div class="code">${escapeHtml(clean)}</div>
      </div>
      ${
        qrSvgHtml
          ? `<div class="qr-col">${qrSvgHtml}<div class="qr-note">Scan QR Online</div></div>`
          : ''
      }
    </div>
    ${contactHtml}
    <div class="foot">Scan QR with phone camera to view live online details</div>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  if (variant === 'pill') {
    return (
      <span
        className={`barcode-code-pill ${onTrack ? 'is-clickable' : ''} ${className}`}
        onClick={onTrack ? () => onTrack(clean) : undefined}
        title={onTrack ? `Click to track ${clean}` : clean}
      >
        <i className="fa-solid fa-barcode" aria-hidden="true" />
        <span>{clean}</span>
      </span>
    );
  }

  if (variant === 'table') {
    return (
      <div className={`barcode-table-cell ${className}`} onClick={(e) => e.stopPropagation()}>
        <div
          className={`barcode-table-strip ${onTrack ? 'is-clickable' : ''}`}
          onClick={onTrack ? () => onTrack(clean) : undefined}
          title={onTrack ? `Track ${clean}` : clean}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${totalWidth} ${height}`}
            preserveAspectRatio="none"
            className="barcode-svg"
            role="img"
            aria-label={`Barcode ${clean}`}
          >
            <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
            {bars.map((bar, idx) => (
              <rect
                key={`${bar.x}-${idx}`}
                x={bar.x}
                y={1}
                width={bar.w}
                height={height - 2}
                fill="#0f172a"
              />
            ))}
          </svg>
          <div className="barcode-text">{clean}</div>
        </div>
        <div ref={qrWrapRef} className="barcode-qr-hidden-print" aria-hidden="true">
          <QRCode value={onlineTrackUrl} size={66} level="M" />
        </div>
        {showActions && (
          <div className="barcode-table-icons">
            <button
              type="button"
              className="barcode-icon-ghost"
              onClick={handlePrint}
              title={`Print barcode + QR label (${clean})`}
            >
              <i className="fa-solid fa-print" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="barcode-icon-ghost"
              onClick={handleOpenOnline}
              title={`Open online tracking sheet (${clean})`}
            >
              <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  }

  const renderInlineContact = Boolean(showContactInBox && normalizedContact);

  return (
    <div
      className={`barcode-label-box ${variant === 'compact' ? 'is-compact' : ''} ${
        renderInlineContact ? 'has-contact' : ''
      } ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="barcode-top-row">
        <div className="barcode-qr-pair">
          <div
            className={`barcode-strip ${onTrack ? 'is-clickable' : ''}`}
            onClick={onTrack ? () => onTrack(clean) : undefined}
            title={onTrack ? `Track ${clean}` : clean}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${totalWidth} ${height}`}
              preserveAspectRatio="none"
              className="barcode-svg"
              role="img"
              aria-label={`Barcode ${clean}`}
            >
              <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
              {bars.map((bar, idx) => (
                <rect
                  key={`${bar.x}-${idx}`}
                  x={bar.x}
                  y={2}
                  width={bar.w}
                  height={height - 4}
                  fill="#0f172a"
                />
              ))}
            </svg>
            <div className="barcode-text">{clean}</div>
          </div>

          {(showQr || variant === 'card') && (
            <div
              ref={qrWrapRef}
              className="barcode-qr-mini"
              title="Scan QR code on smartphone to view live online details"
            >
              <QRCode value={onlineTrackUrl} size={variant === 'compact' ? 38 : 54} level="M" />
            </div>
          )}

          {!(showQr || variant === 'card') && (
            <div ref={qrWrapRef} className="barcode-qr-hidden-print" aria-hidden="true">
              <QRCode value={onlineTrackUrl} size={66} level="M" />
            </div>
          )}
        </div>

        {showActions && (
          <div className="barcode-actions">
            <button
              type="button"
              className="barcode-act-btn"
              onClick={handleCopy}
              title={`Copy ${clean}`}
            >
              <i className="fa-solid fa-copy" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="barcode-act-btn"
              onClick={handlePrint}
              title={`Print barcode + QR label ${clean}`}
            >
              <i className="fa-solid fa-print" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="barcode-act-btn"
              onClick={handleOpenOnline}
              title={`Open online tracking page for ${clean}`}
            >
              <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
            </button>
            {onTrack && (
              <button
                type="button"
                className="barcode-act-btn is-primary"
                onClick={() => onTrack(clean)}
                title={`Track ${clean}`}
              >
                <i className="fa-solid fa-crosshairs" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {renderInlineContact && (
        <div className="barcode-contact-block">
          <div className="barcode-contact-name" title={normalizedContact.name || 'Unassigned'}>
            {normalizedContact.name || 'Unassigned'}
          </div>
          <div className="barcode-contact-role" title={normalizedContact.designation || '—'}>
            {normalizedContact.designation || '—'}
          </div>
          <div className="barcode-contact-line" title={normalizedContact.phone || '—'}>
            <i className="fa-solid fa-phone" aria-hidden="true" />
            <span>{normalizedContact.phone || '—'}</span>
          </div>
          <div className="barcode-contact-line" title={normalizedContact.email || '—'}>
            <i className="fa-solid fa-envelope" aria-hidden="true" />
            <span>{normalizedContact.email || '—'}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default BarcodeBadge;
