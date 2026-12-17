import React, { useState, useEffect } from 'react';

const WARRANTY_TYPES = [
  'Manufacturer Warranty',
  'Vendor Replacement',
  'Service & Parts',
  'Extended Warranty',
  'On-Site Support',
];

const DURATION_PRESETS = [
  { label: '6 Months', months: 6 },
  { label: '1 Year', months: 12 },
  { label: '2 Years', months: 24 },
  { label: '3 Years', months: 36 },
  { label: '5 Years', months: 60 },
];

const toYmd = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const addMonthsToYmd = (startYmd, months) => {
  const base = startYmd ? new Date(`${startYmd}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  const target = new Date(base.getFullYear(), base.getMonth() + months, base.getDate());
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const WarrantyFormModal = ({
  initialRow = null,
  assets = [],
  vendors = [],
  submitting = false,
  onSave,
  onClose,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  const [assetId, setAssetId] = useState(initialRow?.asset_id ? String(initialRow.asset_id) : '');
  const [vendorId, setVendorId] = useState(initialRow?.vendor_id ? String(initialRow.vendor_id) : '');
  const [warrantyType, setWarrantyType] = useState(initialRow?.warranty_type || 'Manufacturer Warranty');
  const [startDate, setStartDate] = useState(
    toYmd(initialRow?.warranty_start_date) || toYmd(initialRow?.purchase_date) || today
  );
  const [endDate, setEndDate] = useState(toYmd(initialRow?.warranty_end_date) || '');
  const [coverageNotes, setCoverageNotes] = useState(initialRow?.coverage_notes || '');
  const [notes, setNotes] = useState(initialRow?.notes || '');
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const handleSelectAsset = (nextId) => {
    setAssetId(nextId);
    const found = assets.find((a) => String(a.id) === String(nextId));
    if (found) {
      if (found.vendor_id) setVendorId(String(found.vendor_id));
      if (found.warranty_start_date) setStartDate(toYmd(found.warranty_start_date));
      else if (found.purchase_date) setStartDate(toYmd(found.purchase_date));
      if (found.warranty_end_date) setEndDate(toYmd(found.warranty_end_date));
    }
  };

  const applyPreset = (months) => {
    const base = startDate || today;
    if (!startDate) setStartDate(base);
    setEndDate(addMonthsToYmd(base, months));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!assetId) {
      setError('Please select an asset.');
      return;
    }
    if (!endDate) {
      setError('Please set a warranty end date (or pick a duration preset).');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError('Warranty end date cannot be earlier than start date.');
      return;
    }

    const selectedVendor = vendors.find((v) => String(v.id) === String(vendorId));
    await onSave({
      asset_id: Number(assetId),
      vendor_id: vendorId ? Number(vendorId) : null,
      warranty_provider: selectedVendor?.name || initialRow?.vendor_name || null,
      warranty_type: warrantyType || null,
      warranty_start_date: startDate || null,
      warranty_end_date: endDate,
      coverage_notes: coverageNotes.trim() || null,
      notes: notes.trim() || null,
    });
  };

  const lockedAsset = Boolean(initialRow?.asset_id);

  return (
    <div className="v2-modal-backdrop" onClick={onClose}>
      <div
        className="v2-modal-card"
        style={{ maxWidth: '620px', width: '95%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="v2-modal-header">
          <div>
            <h5 className="mb-0">
              <i className="fa-solid fa-shield-halved text-primary me-2" />
              {initialRow?.warranty_end_date ? 'Update Asset Warranty' : 'Add Asset Warranty'}
            </h5>
            <small className="text-muted">
              Track coverage period, vendor support details, and expiry alerts
            </small>
          </div>
          <button type="button" className="v2-close-btn" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="v2-modal-body">
            {error && (
              <div className="alert alert-danger py-2 small mb-3">
                <i className="fa-solid fa-circle-exclamation me-1" />
                {error}
              </div>
            )}

            <div className="row g-3">
              <div className="col-12">
                <label className="form-label small fw-semibold mb-1">
                  Asset <span className="text-danger">*</span>
                </label>
                {lockedAsset ? (
                  <div className="form-control form-control-sm bg-body-tertiary d-flex justify-content-between align-items-center">
                    <span className="fw-semibold text-truncate">{initialRow.asset_name}</span>
                    <span className="badge bg-primary-subtle text-primary ms-2" style={{ fontFamily: 'monospace' }}>
                      {initialRow.code}
                    </span>
                  </div>
                ) : (
                  <select
                    className="form-select form-select-sm"
                    value={assetId}
                    onChange={(e) => handleSelectAsset(e.target.value)}
                    required
                  >
                    <option value="">-- Select Registered Asset --</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.tracking_code || a.asset_tag} — {a.asset_name}
                        {a.desk_no ? ` (Desk ${a.desk_no})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold mb-1">Vendor / Warranty Provider</label>
                <select
                  className="form-select form-select-sm"
                  value={vendorId}
                  onChange={(e) => setVendorId(e.target.value)}
                >
                  <option value="">-- Select Vendor --</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold mb-1">Warranty Type</label>
                <select
                  className="form-select form-select-sm"
                  value={warrantyType}
                  onChange={(e) => setWarrantyType(e.target.value)}
                >
                  {WARRANTY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold mb-1">Warranty Start Date</label>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold mb-1">
                  Warranty End Date <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>

              <div className="col-12">
                <div className="d-flex flex-wrap align-items-center gap-1">
                  <span className="small text-muted me-1">Quick Duration:</span>
                  {DURATION_PRESETS.map((p) => (
                    <button
                      key={p.months}
                      type="button"
                      className="btn btn-outline-primary btn-sm py-0 px-2"
                      style={{ fontSize: '0.73rem' }}
                      onClick={() => applyPreset(p.months)}
                    >
                      +{p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="col-12">
                <label className="form-label small fw-semibold mb-1">Coverage Terms</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="e.g., Full parts & replacement warranty (excluding physical/burn damage)"
                  value={coverageNotes}
                  onChange={(e) => setCoverageNotes(e.target.value)}
                />
              </div>

              <div className="col-12">
                <label className="form-label small fw-semibold mb-1">Invoice / Warranty Card Notes</label>
                <textarea
                  rows={2}
                  className="form-control form-control-sm"
                  placeholder="Invoice #, vendor hotline, or RMA instructions..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="v2-modal-footer">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
              <i className="fa-solid fa-check me-1" />
              {submitting ? 'Saving...' : 'Save Warranty'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default WarrantyFormModal;
