import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'react-qr-code';
import { notify } from '@/utils/notify';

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

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const sanitizeCode39 = (raw) => {
  const upper = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '-');
  return upper || 'N-A';
};

export const buildCode39SvgMarkup = (rawCode, height = 34) => {
  const clean = sanitizeCode39(rawCode);
  const full = `*${clean}*`;
  const rects = [];
  let cursor = 6;

  for (let i = 0; i < full.length; i += 1) {
    const pattern = CODE39_MAP[full[i]] || CODE39_MAP['-'];
    for (let j = 0; j < pattern.length; j += 1) {
      const width = pattern[j] === 'w' ? 3 : 1;
      if (j % 2 === 0) {
        rects.push(`<rect x="${cursor}" y="1" width="${width}" height="${height - 2}" fill="#0f172a"/>`);
      }
      cursor += width;
    }
    cursor += 1;
  }
  cursor += 5;

  return {
    clean,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cursor} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${escapeHtml(clean)}"><rect x="0" y="0" width="${cursor}" height="${height}" fill="#ffffff"/>${rects.join('')}</svg>`,
  };
};

export const buildQrSvgMarkup = (url, size = 52) => {
  try {
    return renderToStaticMarkup(
      React.createElement(QRCode, { value: url, size, level: 'M' })
    );
  } catch {
    return '';
  }
};

const cleanContactField = (val) => {
  const s = String(val ?? '').trim();
  return s && s !== '—' && s !== '-' ? s : '';
};

/**
 * Opens a print-ready A4 cut-out sheet containing multiple (or single) asset barcodes + QR codes
 * with dashed scissor cut lines and 2/3/4 column layout controls so users can print all tags on
 * 1 page and cut them individually for physical labeling.
 *
 * NOTE: Individual asset items should NOT pass `contactInfo` (only Desk tags include employee
 * Name, Designation, Office Phone, and Office Mail).
 */
export const printBarcodeCutSheet = ({
  sheetTitle = 'Asset Barcode Print Sheet',
  sheetSubtitle = 'Cut along the dashed lines and affix each tag to the corresponding hardware item',
  items = [],
  defaultColumns = null,
}) => {
  const validItems = (Array.isArray(items) ? items : []).filter((item) => item && item.code);
  if (validItems.length === 0) {
    notify.error('No barcode items available to print');
    return;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const initialCols =
    defaultColumns ||
    (validItems.length === 1 ? 2 : validItems.length > 21 ? 4 : 3);

  const cardsHtml = validItems
    .map((item) => {
      const { clean, svg: barcodeSvg } = buildCode39SvgMarkup(item.code, 34);
      const lookupSegment = item.publicId || clean;
      const trackUrl = `${origin}/asset-track/${encodeURIComponent(lookupSegment)}`;
      const qrSvg = buildQrSvgMarkup(trackUrl, 52);

      const categoryLabel = String(item.category || '').trim();
      const titleText = String(item.title || '').trim();
      const subText = String(item.subtitle || '').trim();

      let contactHtml = '';
      if (item.contactInfo && typeof item.contactInfo === 'object') {
        const name = cleanContactField(item.contactInfo.name);
        const designation = cleanContactField(item.contactInfo.designation);
        const phone = cleanContactField(item.contactInfo.phone);
        const email = cleanContactField(item.contactInfo.email);
        if (name || designation || phone || email) {
          contactHtml = `
            <div class="tag-contact">
              <div class="tc-name">${escapeHtml(name || 'Unassigned')}</div>
              <div class="tc-role">${escapeHtml(designation || '—')}</div>
              <div class="tc-line"><b>Phone:</b> ${escapeHtml(phone || '—')}</div>
              <div class="tc-line"><b>Mail:</b> ${escapeHtml(email || '—')}</div>
            </div>`;
        }
      }

      return `
        <div class="tag-card">
          <div class="tag-top">
            <span class="tag-brand">Speed Net Khulna</span>
            ${categoryLabel ? `<span class="tag-cat">${escapeHtml(categoryLabel)}</span>` : ''}
          </div>
          ${titleText ? `<div class="tag-title" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</div>` : ''}
          ${subText ? `<div class="tag-sub" title="${escapeHtml(subText)}">${escapeHtml(subText)}</div>` : ''}
          <div class="tag-codes">
            <div class="tag-bar-box">
              ${barcodeSvg}
              <div class="tag-code-txt">${escapeHtml(clean)}</div>
            </div>
            ${qrSvg ? `<div class="tag-qr-box">${qrSvg}</div>` : ''}
          </div>
          ${contactHtml}
        </div>`;
    })
    .join('');

  const win = window.open('', '_blank', 'width=980,height=760');
  if (!win) {
    notify.error('Please allow popups to open the barcode print sheet');
    return;
  }

  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(sheetTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 7mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
      color: #0f172a;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 18px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.25);
    }
    .tb-title {
      font-size: 14px;
      font-weight: 700;
      line-height: 1.25;
    }
    .tb-sub {
      font-size: 11px;
      color: #94a3b8;
      margin-top: 2px;
    }
    .tb-controls {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .seg-group {
      display: inline-flex;
      border: 1px solid #334155;
      border-radius: 7px;
      overflow: hidden;
      background: #1e293b;
    }
    .seg-btn {
      border: none;
      background: transparent;
      color: #cbd5e1;
      padding: 6px 10px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .seg-btn.active {
      background: #2563eb;
      color: #ffffff;
    }
    .btn {
      border: 1px solid transparent;
      border-radius: 7px;
      padding: 6px 13px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-primary {
      background: #2563eb;
      color: #ffffff;
    }
    .btn-primary:hover {
      background: #1d4ed8;
    }
    .btn-ghost {
      background: #1e293b;
      border-color: #334155;
      color: #e2e8f0;
    }
    .btn-ghost:hover {
      background: #334155;
    }
    .sheet-page {
      width: 210mm;
      min-height: 297mm;
      margin: 14px auto 28px;
      background: #ffffff;
      padding: 8mm;
      border-radius: 6px;
      box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14);
    }
    .sheet-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-bottom: 1.5px solid #e2e8f0;
      padding-bottom: 5px;
      margin-bottom: 8px;
    }
    .sheet-head-title {
      font-size: 12px;
      font-weight: 800;
      color: #0f172a;
    }
    .sheet-head-meta {
      font-size: 10px;
      color: #64748b;
      font-weight: 600;
    }
    .sheet-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4.5mm;
    }
    .sheet-grid.cols-2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6mm;
    }
    .sheet-grid.cols-3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4.2mm;
    }
    .sheet-grid.cols-4 {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 3mm;
    }
    .tag-card {
      border: 1.2px dashed #94a3b8;
      border-radius: 5px;
      padding: 6px 7px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .no-cut-lines .tag-card {
      border-style: solid;
      border-color: #cbd5e1;
    }
    .tag-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      margin-bottom: 3px;
    }
    .tag-brand {
      font-size: 7.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #2563eb;
      white-space: nowrap;
    }
    .tag-cat {
      font-size: 7.5px;
      font-weight: 700;
      color: #475569;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      padding: 1px 5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 52%;
    }
    .tag-title {
      font-size: 9.5px;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.25;
    }
    .tag-sub {
      font-size: 8px;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-bottom: 4px;
    }
    .tag-codes {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 3px;
    }
    .tag-bar-box {
      flex: 1;
      min-width: 0;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 3px 4px 2px;
      text-align: center;
      background: #ffffff;
    }
    .tag-bar-box svg {
      width: 100%;
      height: 28px;
      display: block;
    }
    .tag-code-txt {
      margin-top: 2px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tag-qr-box {
      width: 44px;
      height: 44px;
      padding: 2px;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      background: #ffffff;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tag-qr-box svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    /* Column density overrides */
    .cols-2 .tag-card { padding: 9px 10px; }
    .cols-2 .tag-title { font-size: 11px; }
    .cols-2 .tag-sub { font-size: 9px; }
    .cols-2 .tag-bar-box svg { height: 36px; }
    .cols-2 .tag-code-txt { font-size: 10px; }
    .cols-2 .tag-qr-box { width: 56px; height: 56px; }

    .cols-4 .tag-card { padding: 4.5px 5px; }
    .cols-4 .tag-brand { font-size: 6.5px; }
    .cols-4 .tag-cat { font-size: 6.5px; padding: 0 4px; }
    .cols-4 .tag-title { font-size: 8px; }
    .cols-4 .tag-sub { font-size: 7px; margin-bottom: 2px; }
    .cols-4 .tag-bar-box svg { height: 22px; }
    .cols-4 .tag-code-txt { font-size: 7.2px; }
    .cols-4 .tag-qr-box { width: 34px; height: 34px; }

    .tag-contact {
      margin-top: 5px;
      padding-top: 4px;
      border-top: 1px dashed #cbd5e1;
      font-size: 8px;
      line-height: 1.3;
    }
    .tc-name { font-weight: 800; color: #0f172a; font-size: 9px; }
    .tc-role { font-weight: 600; color: #475569; margin-bottom: 2px; }
    .tc-line { color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tc-line b { color: #64748b; }

    @media print {
      body { background: #ffffff !important; }
      .toolbar { display: none !important; }
      .sheet-page {
        width: auto !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border-radius: 0 !important;
        box-shadow: none !important;
      }
      .sheet-head {
        margin-bottom: 5px;
        padding-bottom: 3px;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <div class="tb-title">${escapeHtml(sheetTitle)} (${validItems.length} Tags)</div>
      <div class="tb-sub">${escapeHtml(sheetSubtitle)}</div>
    </div>
    <div class="tb-controls">
      <div class="seg-group" role="group" aria-label="Columns per row">
        <button type="button" class="seg-btn ${initialCols === 2 ? 'active' : ''}" onclick="setCols(2, this)">2 / Row</button>
        <button type="button" class="seg-btn ${initialCols === 3 ? 'active' : ''}" onclick="setCols(3, this)">3 / Row</button>
        <button type="button" class="seg-btn ${initialCols === 4 ? 'active' : ''}" onclick="setCols(4, this)">4 / Row (Compact)</button>
      </div>
      <button type="button" class="btn btn-ghost" id="cutToggle" onclick="toggleCutLines()">✂ Cut Lines: ON</button>
      <button type="button" class="btn btn-primary" onclick="window.print()">🖨 Print Sheet</button>
    </div>
  </div>

  <div class="sheet-page" id="sheetPage">
    <div class="sheet-head">
      <div class="sheet-head-title">${escapeHtml(sheetTitle)}</div>
      <div class="sheet-head-meta">${validItems.length} Barcode Label${validItems.length === 1 ? '' : 's'} · ✂ Cut along dashed borders</div>
    </div>
    <div class="sheet-grid cols-${initialCols}" id="sheetGrid">
      ${cardsHtml}
    </div>
  </div>

  <script>
    function setCols(n, btn) {
      var grid = document.getElementById('sheetGrid');
      grid.className = 'sheet-grid cols-' + n;
      document.querySelectorAll('.seg-btn').forEach(function(b) { b.classList.remove('active'); });
      if (btn) btn.classList.add('active');
    }
    var cutOn = true;
    function toggleCutLines() {
      cutOn = !cutOn;
      var page = document.getElementById('sheetPage');
      var btn = document.getElementById('cutToggle');
      page.classList.toggle('no-cut-lines', !cutOn);
      btn.textContent = cutOn ? '✂ Cut Lines: ON' : '✂ Cut Lines: OFF';
    }
  </script>
</body>
</html>`);
  win.document.close();
};
