import React, { useState, useEffect } from 'react';
import BarcodeBadge from '@/components/BarcodeBadge';
import { printBarcodeCutSheet } from '@/utils/barcodePrintSheet';

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatDateOnly = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
};

const TrackCodeModal = ({
  result,
  loading,
  error,
  initialCode = '',
  onSearchCode,
  onOpenScanner,
  onOpenDesk,
  onClose,
}) => {
  const [queryInput, setQueryInput] = useState(initialCode || result?.code || '');

  useEffect(() => {
    setQueryInput(initialCode || result?.code || '');
  }, [initialCode, result?.code]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleaned = queryInput.trim();
    if (cleaned && onSearchCode) {
      onSearchCode(cleaned);
    }
  };

  const renderMovements = (movements = []) => {
    if (!movements.length) {
      return (
        <div className="track-empty-sub">
          <i className="fa-solid fa-clock-rotate-left me-1" />
          No movement history recorded yet.
        </div>
      );
    }
    return (
      <div className="track-timeline">
        {movements.map((m) => {
          const fromLoc = m.from_desk_no
            ? `${m.from_office_name ? `${m.from_office_name} • ` : ''}Desk ${m.from_desk_no}${m.from_desk_code ? ` (${m.from_desk_code})` : ''}`
            : m.from_office_name || 'Main Stock';
          const toLoc = m.to_desk_no
            ? `${m.to_office_name ? `${m.to_office_name} • ` : ''}Desk ${m.to_desk_no}${m.to_desk_code ? ` (${m.to_desk_code})` : ''}`
            : m.to_office_name || 'Main Stock';
          return (
            <div key={m.id} className="track-timeline-item">
              <div className="track-timeline-dot" />
              <div className="track-timeline-body">
                <div className="track-timeline-top">
                  <span className="track-move-asset">
                    {m.asset_name} {m.tracking_code ? `(${m.tracking_code})` : ''}
                  </span>
                  <span className="track-move-date">{formatDateTime(m.moved_at)}</span>
                </div>
                <div className="track-move-flow">
                  <span>{fromLoc}{m.from_employee_name ? ` — ${m.from_employee_name}` : ''}</span>
                  <i className="fa-solid fa-arrow-right mx-2 text-primary" />
                  <strong>{toLoc}{m.to_employee_name ? ` — ${m.to_employee_name}` : ''}</strong>
                </div>
                <div className="track-move-meta">
                  {m.reason && <span>Reason: {m.reason}</span>}
                  {m.moved_by_name && <span> • By: {m.moved_by_name}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="v2-modal-backdrop" onClick={onClose}>
      <div
        className="v2-modal-card track-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '860px', width: '95%' }}
      >
        <div className="v2-modal-header track-modal-header">
          <div>
            <h5 className="mb-0">
              <i className="fa-solid fa-barcode me-2 text-primary" />
              Track Desk or Product by Code / Barcode
            </h5>
            <small className="text-muted">
              Scan or enter Desk Code (SN-DSK-001), Product Code (SNK-PRD-0001), IT SKU, Serial, or IMEI
            </small>
          </div>
          <button type="button" className="v2-close-btn" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <div className="v2-modal-body">
          <form className="track-modal-search-row" onSubmit={handleSubmit}>
            <div className="track-modal-input-wrap">
              <i className="fa-solid fa-qrcode" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="e.g. SN-DSK-001, SNK-PRD-0012, ITP-0001, or IMEI..."
                autoFocus
              />
            </div>
            <button type="submit" className="btn-primary-v2" disabled={loading || !queryInput.trim()}>
              <i className="fa-solid fa-crosshairs" />
              {loading ? 'Tracking...' : 'Track Now'}
            </button>
            {onOpenScanner && (
              <button type="button" className="btn-secondary-v2" onClick={onOpenScanner} title="Scan via Camera or USB">
                <i className="fa-solid fa-camera" /> Scan
              </button>
            )}
          </form>

          {loading && (
            <div className="track-loading-state">
              <div className="spinner-border text-primary spinner-border-sm me-2" role="status" />
              Looking up live asset & desk records...
            </div>
          )}

          {!loading && error && (
            <div className="track-error-banner">
              <i className="fa-solid fa-circle-exclamation me-2" />
              {error}
            </div>
          )}

          {!loading && !error && result?.match_type === 'desk' && result.desk && (
            <div className="track-result-wrap">
              <div className="track-hero-card">
                <div className="track-hero-top">
                  <div className="track-hero-main">
                    <div className="track-kind-pill is-desk">
                      <i className="fa-solid fa-table-cells-large me-1" /> DESK RECORD
                    </div>
                    <h4>
                      Desk {result.desk.desk_no}
                      {result.desk.desk_label ? ` — ${result.desk.desk_label}` : ''}
                    </h4>
                    <p className="track-hero-sub mb-0">
                      {result.desk.office_name}
                      {result.desk.floor_label ? ` • ${result.desk.floor_label}` : ''}
                    </p>
                  </div>
                  <div className="track-hero-barcode">
                    <BarcodeBadge
                      code={result.desk.desk_code}
                      publicId={result.desk.public_id}
                      title={`Desk ${result.desk.desk_no}`}
                      subtitle={result.desk.office_name}
                      contactInfo={{
                        name: result.desk.assigned_user_name || 'Unassigned',
                        designation: result.desk.assigned_user_designation || '',
                        phone: result.desk.assigned_user_phone || '',
                        email: result.desk.official_email || result.desk.assigned_user_email || '',
                      }}
                      variant="compact"
                      showQr
                      height={32}
                    />
                    {onOpenDesk && (
                      <button
                        type="button"
                        className="btn-secondary-v2 w-100 mt-2"
                        onClick={() => onOpenDesk(result.desk.id)}
                      >
                        <i className="fa-solid fa-arrow-up-right-from-square" /> Open in Desks Tab
                      </button>
                    )}
                  </div>
                </div>

                <div className="track-kv-grid">
                  <div>
                    <span className="tkv-label">Assigned Employee</span>
                    <strong>{result.desk.assigned_user_name || 'Unassigned (Open Desk)'}</strong>
                    {result.desk.assigned_user_designation && (
                      <small>{result.desk.assigned_user_designation}</small>
                    )}
                  </div>
                  <div>
                    <span className="tkv-label">Official Email</span>
                    <strong>{result.desk.official_email || '—'}</strong>
                  </div>
                  <div>
                    <span className="tkv-label">Assigned Products</span>
                    <strong>{result.assigned_assets?.length || 0} item(s)</strong>
                  </div>
                </div>
              </div>

              <div className="track-section-title d-flex justify-content-between align-items-center gap-2">
                <span>
                  <i className="fa-solid fa-laptop me-2" />
                  Products Currently on This Desk ({result.assigned_assets?.length || 0})
                </span>
                {result.assigned_assets?.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm py-0 px-2"
                    onClick={() =>
                      printBarcodeCutSheet({
                        sheetTitle: `Desk ${result.desk.desk_no} — All Asset Barcodes`,
                        sheetSubtitle: '1-page cut-out sheet · Cut along dashed borders to affix on each item',
                        items: result.assigned_assets.map((item) => ({
                          code: item.tracking_code || item.asset_tag,
                          publicId: item.public_id,
                          title: item.asset_name,
                          category: item.category_name || 'Asset',
                          subtitle: `Desk ${result.desk.desk_no}${item.brand ? ` · ${item.brand}` : ''}`,
                        })),
                      })
                    }
                  >
                    <i className="fa-solid fa-print me-1" />
                    Print All Assets
                  </button>
                )}
              </div>
              {result.assigned_assets?.length ? (
                <div className="track-desk-products-grid">
                  {result.assigned_assets.map((item) => (
                    <div key={item.id} className="track-mini-asset-card">
                      <div className="track-mini-top">
                        <div>
                          <div className="track-mini-name">{item.asset_name}</div>
                          <small className="text-muted">
                            {item.category_name || 'General'}
                            {item.brand ? ` • ${item.brand}` : ''}
                            {item.model ? ` ${item.model}` : ''}
                          </small>
                        </div>
                        <BarcodeBadge
                          code={item.tracking_code || item.asset_tag}
                          variant="pill"
                          onTrack={onSearchCode}
                        />
                      </div>
                      {item.imei_number && (
                        <div className="track-mini-meta">
                          <span>IMEI:</span> <code>{item.imei_number}</code>
                        </div>
                      )}
                      {Array.isArray(item.components) && item.components.length > 0 && (
                        <div className="track-mini-specs">
                          {item.components.slice(0, 6).map((c) => (
                            <span key={c.id} className="track-spec-chip">
                              <b>{c.component_type}:</b> {c.component_name || c.specification || c.brand}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="track-empty-sub mb-3">No products currently assigned to this desk.</div>
              )}

              <div className="track-section-title mt-3">
                <i className="fa-solid fa-clock-rotate-left me-2" />
                Desk Movement History
              </div>
              {renderMovements(result.movements)}
            </div>
          )}

          {!loading && !error && result?.match_type === 'asset' && result.asset && (
            <div className="track-result-wrap">
              <div className="track-hero-card">
                <div className="track-hero-top">
                  <div className="track-hero-main">
                    <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                      <span className="track-kind-pill is-asset">
                        <i className="fa-solid fa-cube me-1" /> PRODUCT TRACKER
                      </span>
                      <span
                        className={`track-avail-pill ${
                          result.availability === 'in_stock' ? 'is-free' : 'is-booked'
                        }`}
                      >
                        {result.availability === 'in_stock' ? 'In Stock (Available)' : 'Booked / In Use'}
                      </span>
                    </div>
                    <h4>{result.asset.asset_name}</h4>
                    <p className="track-hero-sub mb-0">
                      {result.asset.category_name || 'General'}
                      {result.asset.brand ? ` • ${result.asset.brand}` : ''}
                      {result.asset.model ? ` ${result.asset.model}` : ''}
                      {result.asset.asset_tag ? ` • Tag: ${result.asset.asset_tag}` : ''}
                    </p>
                  </div>
                  <div className="track-hero-barcode">
                    <BarcodeBadge
                      code={result.asset.tracking_code || result.asset.asset_tag}
                      publicId={result.asset.public_id}
                      title={result.asset.asset_name}
                      subtitle={
                        result.asset.desk_no
                          ? `Desk ${result.asset.desk_no} (${result.asset.desk_code || ''})`
                          : 'Stock Item'
                      }
                      variant="compact"
                      showQr
                      height={32}
                    />
                    {result.asset.desk_id && onOpenDesk && (
                      <button
                        type="button"
                        className="btn-secondary-v2 w-100 mt-2"
                        onClick={() => onOpenDesk(result.asset.desk_id)}
                      >
                        <i className="fa-solid fa-table-cells-large" /> View Assigned Desk
                      </button>
                    )}
                  </div>
                </div>

                <div className="track-kv-grid">
                  <div>
                    <span className="tkv-label">Current Location / Desk</span>
                    <strong>
                      {result.asset.desk_no
                        ? `${result.asset.office_name || 'Office'} • Desk ${result.asset.desk_no}`
                        : result.asset.office_name || 'Central Stock'}
                    </strong>
                    {result.asset.desk_code && (
                      <div className="mt-1">
                        <BarcodeBadge
                          code={result.asset.desk_code}
                          variant="pill"
                          onTrack={onSearchCode}
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <span className="tkv-label">Assigned Employee</span>
                    <strong>
                      {result.asset.assigned_user_name ||
                        result.asset.desk_occupant_name ||
                        'Unassigned (In Stock)'}
                    </strong>
                    {(result.asset.assigned_user_designation || result.asset.desk_occupant_designation) && (
                      <small>
                        {result.asset.assigned_user_designation || result.asset.desk_occupant_designation}
                      </small>
                    )}
                  </div>
                  <div>
                    <span className="tkv-label">Identifiers &amp; Purchase</span>
                    <strong>
                      {result.asset.serial_number ? `SN: ${result.asset.serial_number}` : 'No S/N'}
                      {result.asset.imei_number ? ` • IMEI: ${result.asset.imei_number}` : ''}
                    </strong>
                    <small>
                      Purchased: {formatDateOnly(result.asset.purchase_date)}
                      {result.asset.vendor_name ? ` • ${result.asset.vendor_name}` : ''}
                    </small>
                  </div>
                </div>
              </div>

              {Array.isArray(result.asset.components) && result.asset.components.length > 0 && (
                <>
                  <div className="track-section-title">
                    <i className="fa-solid fa-microchip me-2" />
                    Hardware / PC Configuration ({result.asset.components.length})
                  </div>
                  <div className="track-mini-specs mb-3">
                    {result.asset.components.map((c) => (
                      <span key={c.id} className="track-spec-chip">
                        <b>{c.component_type}:</b> {c.component_name}
                        {c.brand ? ` (${c.brand}${c.model ? ` ${c.model}` : ''})` : ''}
                      </span>
                    ))}
                  </div>
                </>
              )}

              <div className="track-section-title">
                <i className="fa-solid fa-clock-rotate-left me-2" />
                Product Movement & Assignment Trail
              </div>
              {renderMovements(result.movements)}
            </div>
          )}

          {!loading && !error && result?.match_type === 'it_product' && result.it_product && (
            <div className="track-result-wrap">
              <div className="track-hero-card">
                <div className="track-hero-top">
                  <div className="track-hero-main">
                    <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                      <span className="track-kind-pill is-it">
                        <i className="fa-solid fa-microchip me-1" /> IT ASSET CATALOG SKU
                      </span>
                      <span
                        className={`track-avail-pill ${
                          Number(result.it_product.quantity || 0) > 0 ? 'is-free' : 'is-booked'
                        }`}
                      >
                        {Number(result.it_product.quantity || 0) > 0
                          ? `${result.it_product.quantity} ${result.it_product.unit || 'pcs'} In Stock`
                          : 'Out of Stock (All Booked)'}
                      </span>
                    </div>
                    <h4>{result.it_product.name}</h4>
                    <p className="track-hero-sub mb-0">
                      {result.it_product.category}
                      {result.it_product.brand ? ` • ${result.it_product.brand}` : ''}
                      {result.it_product.model ? ` ${result.it_product.model}` : ''}
                    </p>
                  </div>
                  <div className="track-hero-barcode">
                    <BarcodeBadge
                      code={result.it_product.product_code}
                      publicId={result.it_product.public_id}
                      title={result.it_product.name}
                      subtitle={result.it_product.category}
                      variant="compact"
                      showQr
                      height={32}
                    />
                  </div>
                </div>

                <div className="track-kv-grid">
                  <div>
                    <span className="tkv-label">Vendor</span>
                    <strong>{result.it_product.vendor || '—'}</strong>
                  </div>
                  <div>
                    <span className="tkv-label">Purchase Date &amp; Price</span>
                    <strong>
                      {formatDateOnly(result.it_product.purchase_date)} • BDT{' '}
                      {Number(result.it_product.unit_price || 0).toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span className="tkv-label">IMEI / Serial</span>
                    <strong>{result.it_product.imei_number || '—'}</strong>
                  </div>
                </div>
              </div>

              <div className="track-section-title">
                <i className="fa-solid fa-share-nodes me-2" />
                Issued Units Tracked from This SKU ({result.allocated_assets?.length || 0})
              </div>
              {result.allocated_assets?.length ? (
                <div className="track-desk-products-grid">
                  {result.allocated_assets.map((u) => (
                    <div key={u.id} className="track-mini-asset-card">
                      <div className="track-mini-top">
                        <div>
                          <div className="track-mini-name">
                            {u.desk_no ? `Desk ${u.desk_no}` : u.office_name || 'Unassigned'}
                          </div>
                          <small className="text-muted">
                            {u.employee_name || 'Open Desk'} • {u.status}
                          </small>
                        </div>
                        <BarcodeBadge
                          code={u.tracking_code || u.asset_tag}
                          variant="pill"
                          onTrack={onSearchCode}
                        />
                      </div>
                      {u.desk_code && (
                        <div className="mt-2">
                          <BarcodeBadge
                            code={u.desk_code}
                            variant="pill"
                            onTrack={onSearchCode}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="track-empty-sub">No individual desk units issued from this SKU yet.</div>
              )}
            </div>
          )}
        </div>

        <div className="v2-modal-footer">
          {!loading && !error && result && (
            <button
              type="button"
              className="btn-primary-v2"
              onClick={() => {
                const tokenOrCode =
                  result?.desk?.public_id ||
                  result?.asset?.public_id ||
                  result?.it_product?.public_id ||
                  result?.code;
                if (tokenOrCode) {
                  window.open(`/asset-track/${encodeURIComponent(tokenOrCode)}`, '_blank', 'noopener,noreferrer');
                }
              }}
            >
              <i className="fa-solid fa-arrow-up-right-from-square" /> Open Online Details Page
            </button>
          )}
          <button type="button" className="btn-secondary-v2" onClick={onClose}>
            Close Tracker
          </button>
        </div>
      </div>
    </div>
  );
};

export default TrackCodeModal;
