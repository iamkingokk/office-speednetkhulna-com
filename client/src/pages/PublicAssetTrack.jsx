import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import BarcodeBadge from '@/components/BarcodeBadge';
import ScanBarcodeModal from './asset-management/v2/modals/ScanBarcodeModal';
import { trackAssetOrDeskByCode } from '@/services/assetService';
import { currentUserFromStorage } from '@/utils/pageAccess';
import { notify } from '@/utils/notify';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const formatDateOnly = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const summarizeComponents = (components) => {
  if (!Array.isArray(components) || components.length === 0) return '';
  return components
    .slice(0, 5)
    .map((c) => c.component_name || c.specification || c.brand)
    .filter(Boolean)
    .join(' · ');
};

const summarizePcSpecs = (pcSpecs) => {
  if (!pcSpecs || typeof pcSpecs !== 'object') return '';
  return ['processor', 'motherboard', 'ram', 'ssd', 'power_supply']
    .map((k) => pcSpecs[k])
    .filter(Boolean)
    .join(' · ');
};

const getInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'SN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const PublicAssetTrack = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const decodedToken = token ? decodeURIComponent(token).trim() : '';

  const [lookupInput, setLookupInput] = useState(decodedToken);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(decodedToken));
  const [error, setError] = useState('');
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  const hasLocalUser = Boolean(currentUserFromStorage());

  const loadRecord = useCallback(async (target) => {
    const query = String(target || '').trim();
    if (!query) {
      setLoading(false);
      setData(null);
      setError('');
      setRequiresAuth(false);
      return;
    }

    setLoading(true);
    setError('');
    setRequiresAuth(false);
    setData(null);
    setPhotoFailed(false);

    const isUuid = UUID_RE.test(query);

    if (hasLocalUser || !isUuid) {
      try {
        const resData = await trackAssetOrDeskByCode(query);
        setData(resData);
        setLoading(false);
        return;
      } catch (err) {
        const status = err?.response?.status;
        if ((status === 401 || status === 403) && !isUuid) {
          setRequiresAuth(true);
          setLoading(false);
          return;
        }
        if (status === 404 && !isUuid) {
          setError(err?.response?.data?.message || `No Desk or Product found matching "${query}".`);
          setLoading(false);
          return;
        }
        if (!isUuid && status && status !== 401 && status !== 403) {
          setError(err?.response?.data?.message || 'Unable to track code right now.');
          setLoading(false);
          return;
        }
      }
    }

    if (isUuid) {
      try {
        const resp = await fetch(`/api/public/assets/track/${encodeURIComponent(query)}`);
        if (!resp.ok) {
          const errJson = await resp.json().catch(() => ({}));
          setError(errJson?.message || (resp.status === 404 ? 'Scanned record not found.' : 'Verification lookup failed.'));
        } else {
          const json = await resp.json();
          setData(json);
        }
      } catch {
        setError('Unable to reach server. Check your connection.');
      } finally {
        setLoading(false);
      }
    } else {
      setRequiresAuth(true);
      setLoading(false);
    }
  }, [hasLocalUser]);

  useEffect(() => {
    setLookupInput(decodedToken);
    loadRecord(decodedToken);
  }, [decodedToken, loadRecord]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleaned = lookupInput.trim();
    if (!cleaned) return;
    navigate(`/asset-track/${encodeURIComponent(cleaned)}`);
  };

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify.success('Online verification link copied');
    } catch {
      notify.error('Could not copy link');
    }
  };

  const handleScanDetected = (code) => {
    setScannerOpen(false);
    if (code) {
      navigate(`/asset-track/${encodeURIComponent(code)}`);
    }
  };

  // Resolve custodian identity fields uniformly for Desk or Asset
  const custodian = (() => {
    if (data?.match_type === 'desk' && data.desk) {
      const d = data.desk;
      const customDeskLabel =
        d.desk_label &&
        String(d.desk_label).trim().toLowerCase() !== String(d.assigned_user_name || '').trim().toLowerCase()
          ? ` — ${d.desk_label}`
          : '';
      return {
        name: d.assigned_user_name || 'Unassigned (Open Desk)',
        designation: d.assigned_user_designation || d.assigned_user_department || '',
        employeeId: d.assigned_user_employee_id || '',
        deskNo: `Desk ${d.desk_no}${customDeskLabel}`,
        location: [d.office_name, d.floor_label].filter(Boolean).join(' · '),
        email: d.official_email || d.assigned_user_email || '—',
        phone: d.assigned_user_phone || '—',
        photo: d.assigned_user_photo && d.assigned_user_photo !== 'default.png' ? `/uploads/${d.assigned_user_photo}` : null,
      };
    }
    if (data?.match_type === 'asset' && data.asset) {
      const a = data.asset;
      const holderName = a.assigned_user_name || a.desk_occupant_name || '';
      const customDeskLabel =
        a.desk_label &&
        String(a.desk_label).trim().toLowerCase() !== String(holderName).trim().toLowerCase()
          ? ` — ${a.desk_label}`
          : '';
      return {
        name: holderName || 'In Stock (Unassigned)',
        designation: a.assigned_user_designation || a.desk_occupant_designation || '',
        employeeId: a.assigned_user_employee_id || a.desk_occupant_employee_id || '',
        deskNo: a.desk_no ? `Desk ${a.desk_no}${customDeskLabel}` : 'Central Store',
        location: [a.office_name, a.desk_floor_label].filter(Boolean).join(' · '),
        email: a.desk_official_email || a.assigned_user_email || a.desk_occupant_email || '—',
        phone: a.assigned_user_phone || a.desk_occupant_phone || '—',
        photo:
          (a.assigned_user_photo && a.assigned_user_photo !== 'default.png' && `/uploads/${a.assigned_user_photo}`) ||
          (a.desk_occupant_photo && a.desk_occupant_photo !== 'default.png' && `/uploads/${a.desk_occupant_photo}`) ||
          null,
      };
    }
    return null;
  })();

  const loginRedirectUrl = `/login?redirect=${encodeURIComponent(
    decodedToken ? `/asset-track/${encodeURIComponent(decodedToken)}` : '/asset-track'
  )}`;

  return (
    <div className="verify-print-page">
      <style>{`
        .verify-print-page {
          min-height: 100vh;
          background: #f1f5f9;
          color: #0f172a;
          padding: 1rem 0.75rem 2.5rem;
          font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        }
        .verify-sheet {
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 12px;
          box-shadow: 0 6px 24px rgba(15, 23, 42, 0.06);
          padding: 1.5rem 1.75rem;
          color: #0f172a;
        }
        .verify-toolbar {
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          padding: 0.6rem 0.85rem;
          margin-bottom: 1rem;
        }
        .verify-identity-strip {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 1.15rem;
          padding: 1rem 1.15rem;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          background: #f8fafc;
          margin-top: 1rem;
        }
        .verify-avatar-box {
          width: 72px;
          height: 72px;
          border-radius: 10px;
          overflow: hidden;
          border: 1px solid #cbd5e1;
          background: linear-gradient(135deg, #1e293b, #334155);
          color: #ffffff;
          font-weight: 800;
          font-size: 1.25rem;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .verify-avatar-box img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .verify-meta-grid {
          flex: 1;
          min-width: 240px;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0.7rem 1.4rem;
        }
        @media (max-width: 575.98px) {
          .verify-meta-grid {
            grid-template-columns: 1fr;
          }
        }
        .verify-field-label {
          font-size: 0.65rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #64748b;
        }
        .verify-field-val {
          font-size: 0.85rem;
          font-weight: 700;
          color: #0f172a;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .verify-note-box {
          margin-top: 1rem;
          padding: 0.75rem 1rem;
          border: 1px solid #e2e8f0;
          border-left: 3.5px solid #dc2626;
          border-radius: 8px;
          background: #fffafa;
          font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', system-ui, sans-serif;
        }
        .verify-note-title {
          font-size: 0.78rem;
          font-weight: 700;
          color: #991b1b;
          margin-bottom: 0.35rem;
        }
        .verify-note-list {
          margin: 0;
          padding-left: 1.15rem;
          font-size: 0.76rem;
          line-height: 1.55;
          color: #334155;
        }
        .verify-note-list li + li {
          margin-top: 0.2rem;
        }
        .verify-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 0.5rem;
          font-size: 0.84rem;
        }
        .verify-table th {
          background: #f1f5f9;
          color: #475569;
          font-size: 0.68rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          padding: 0.55rem 0.7rem;
          border: 1px solid #cbd5e1;
          text-align: left;
          white-space: nowrap;
        }
        .verify-table td {
          padding: 0.55rem 0.7rem;
          border: 1px solid #cbd5e1;
          vertical-align: middle;
        }
        .verify-sign-row {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 2rem;
          margin-top: 1.75rem;
          padding-top: 1rem;
          border-top: 1px dashed #cbd5e1;
          font-size: 0.76rem;
          color: #64748b;
        }
        .verify-sign-line {
          width: 190px;
          border-top: 1px solid #94a3b8;
          padding-top: 0.3rem;
          text-align: center;
          font-weight: 600;
          color: #334155;
        }
        @media print {
          body { background: #ffffff !important; }
          .verify-print-page { background: #ffffff !important; padding: 0 !important; }
          .print-hide { display: none !important; }
          .verify-sheet {
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            border-radius: 0 !important;
          }
        }
      `}</style>

      <div className="container" style={{ maxWidth: '860px' }}>
        {/* Minimal Screen-Only Toolbar (Hidden on Print) */}
        <div className="verify-toolbar print-hide d-flex flex-wrap justify-content-between align-items-center gap-2">
          <form onSubmit={handleSubmit} className="d-flex align-items-center gap-2 flex-grow-1" style={{ maxWidth: 460 }}>
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-light">
                <i className="fa-solid fa-barcode text-primary" />
              </span>
              <input
                type="text"
                className="form-control form-control-sm"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Scan or enter code..."
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!lookupInput.trim()}>
                Track
              </button>
            </div>
            <button
              type="button"
              className="btn btn-outline-primary btn-sm text-nowrap"
              onClick={() => setScannerOpen(true)}
            >
              <i className="fa-solid fa-camera me-1" /> Scan
            </button>
          </form>

          <div className="d-flex align-items-center gap-2">
            {data && (
              <>
                <button type="button" className="btn btn-outline-secondary btn-sm text-nowrap" onClick={handleCopyShareUrl}>
                  <i className="fa-solid fa-link me-1" /> Copy Link
                </button>
                <button type="button" className="btn btn-dark btn-sm text-nowrap" onClick={() => window.print()}>
                  <i className="fa-solid fa-print me-1" /> Print Form
                </button>
              </>
            )}
            {hasLocalUser ? (
              <Link to="/asset-management" className="btn btn-outline-secondary btn-sm text-nowrap">
                <i className="fa-solid fa-arrow-left me-1" /> Portal
              </Link>
            ) : (
              <Link to={loginRedirectUrl} className="btn btn-outline-secondary btn-sm text-nowrap">
                <i className="fa-solid fa-right-to-bracket me-1" /> Login
              </Link>
            )}
          </div>
        </div>

        {/* Empty State */}
        {!decodedToken && !loading && (
          <div className="verify-sheet text-center py-5">
            <i className="fa-solid fa-qrcode fa-2x text-primary mb-2" />
            <h5 className="fw-bold">Asset Verification Form</h5>
            <p className="text-muted small mb-3">
              Scan any QR sticker or 1D barcode to generate its verification sheet.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setScannerOpen(true)}>
              <i className="fa-solid fa-camera me-1" /> Launch Scanner
            </button>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="verify-sheet text-center py-5">
            <div className="spinner-border text-primary spinner-border-sm me-2" role="status" />
            <span className="small text-muted fw-semibold">Generating verification form...</span>
          </div>
        )}

        {/* Auth Required for raw internal short codes */}
        {!loading && requiresAuth && (
          <div className="verify-sheet text-center py-5">
            <i className="fa-solid fa-lock fa-2x text-warning mb-2" />
            <h5 className="fw-bold">Staff Sign-In Required</h5>
            <p className="text-muted small mb-3">
              Internal tag <code>{decodedToken}</code> requires login. Scanning QR labels opens directly.
            </p>
            <Link to={loginRedirectUrl} className="btn btn-primary btn-sm">
              Sign In to Continue
            </Link>
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div className="verify-sheet text-center py-5">
            <i className="fa-solid fa-triangle-exclamation fa-2x text-danger mb-2" />
            <h5 className="fw-bold">Record Not Found</h5>
            <p className="text-muted small mb-0">{error}</p>
          </div>
        )}

        {/* MINIMALIST PRINTABLE VERIFICATION FORM */}
        {!loading && !error && data && (
          <div className="verify-sheet">
            {/* Top Sheet Header + Dual Barcode/QR */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 pb-3 border-bottom">
              <div>
                <div className="text-uppercase fw-bold" style={{ fontSize: '0.68rem', letterSpacing: '0.08em', color: '#2563eb' }}>
                  SpeedNet Khulna · Official Asset Verification Form
                </div>
                <h2 className="h4 fw-bold mb-1 mt-1" style={{ color: '#0f172a' }}>
                  {data.match_type === 'desk'
                    ? `Desk ${data.desk?.desk_no || ''} Asset Form`
                    : data.match_type === 'asset'
                      ? data.asset?.asset_name
                      : data.it_product?.name}
                </h2>
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <span className="badge bg-light text-dark border" style={{ fontFamily: 'monospace' }}>
                    {data.code}
                  </span>
                  <span
                    className={`badge ${
                      data.match_type === 'desk'
                        ? data.desk?.assigned_user_name
                          ? 'bg-success-subtle text-success'
                          : 'bg-secondary-subtle text-secondary'
                        : data.availability === 'in_stock'
                          ? 'bg-success-subtle text-success'
                          : 'bg-primary-subtle text-primary'
                    }`}
                  >
                    {data.match_type === 'desk'
                      ? data.desk?.assigned_user_name
                        ? 'Assigned Desk'
                        : 'Open Desk'
                      : data.match_type === 'it_product'
                        ? `${data.it_product?.quantity ?? 0} ${data.it_product?.unit || 'pcs'} In Stock`
                        : data.availability === 'in_stock'
                          ? 'In Stock'
                          : 'Booked / Assigned'}
                  </span>
                </div>
              </div>

              <BarcodeBadge
                code={data.code}
                publicId={
                  data.desk?.public_id || data.asset?.public_id || data.it_product?.public_id
                }
                title={
                  data.match_type === 'desk'
                    ? `Desk ${data.desk?.desk_no}`
                    : data.asset?.asset_name || data.it_product?.name
                }
                variant="card"
                showQr
                showActions={false}
                height={32}
              />
            </div>

            {/* Minimalist User Identity & Office Contact Strip */}
            {custodian && (
              <div className="verify-identity-strip">
                <div className="verify-avatar-box">
                  {custodian.photo && !photoFailed ? (
                    <img
                      src={custodian.photo}
                      alt={custodian.name}
                      onError={() => setPhotoFailed(true)}
                    />
                  ) : (
                    <span>{getInitials(custodian.name)}</span>
                  )}
                </div>

                <div className="verify-meta-grid">
                  <div>
                    <div className="verify-field-label">Assigned User</div>
                    <div className="verify-field-val" title={custodian.name}>{custodian.name}</div>
                    {custodian.designation && (
                      <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                        {custodian.designation}
                      </div>
                    )}
                    {custodian.employeeId && (
                      <div style={{ fontSize: '0.73rem', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 700, color: '#334155', marginTop: '2px' }}>
                        ID: {custodian.employeeId}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="verify-field-label">Desk Number</div>
                    <div className="verify-field-val" title={custodian.deskNo}>{custodian.deskNo}</div>
                    {custodian.location && (
                      <div style={{ fontSize: '0.73rem', color: '#64748b', whiteSpace: 'nowrap' }}>{custodian.location}</div>
                    )}
                  </div>
                  <div>
                    <div className="verify-field-label">Office Mail</div>
                    <div className="verify-field-val" title={custodian.email}>{custodian.email}</div>
                  </div>
                  <div>
                    <div className="verify-field-label">Office Number</div>
                    <div className="verify-field-val" title={custodian.phone}>{custodian.phone}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Minimalist Asset Details Table */}
            <div className="mt-3">
              <div className="d-flex justify-content-between align-items-center mb-1">
                <div className="verify-field-label">
                  {data.match_type === 'desk'
                    ? `Assigned Asset Details (${data.assigned_assets?.length || 0})`
                    : data.match_type === 'asset'
                      ? 'Asset Details'
                      : `Issued Units (${data.allocated_assets?.length || 0})`}
                </div>
              </div>

              {data.match_type === 'desk' && (
                data.assigned_assets?.length ? (
                  <div className="table-responsive">
                    <table className="verify-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Code</th>
                          <th>Asset / Product</th>
                          <th>Category</th>
                          <th>Specs / Identifier</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.assigned_assets.map((item, idx) => {
                          const specLine = [
                            [item.brand, item.model].filter(Boolean).join(' '),
                            item.serial_number ? `S/N: ${item.serial_number}` : null,
                            item.imei_number ? `IMEI: ${item.imei_number}` : null,
                            summarizeComponents(item.components),
                          ]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <tr key={item.public_id || item.tracking_code || idx}>
                              <td>{idx + 1}</td>
                              <td style={{ fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {item.tracking_code || item.asset_tag}
                              </td>
                              <td className="fw-semibold" style={{ minWidth: '175px' }}>{item.asset_name}</td>
                              <td style={{ whiteSpace: 'nowrap' }}>{item.category_name || '—'}</td>
                              <td style={{ fontSize: '0.76rem', color: '#475569' }}>{specLine || '—'}</td>
                              <td style={{ textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
                                {item.condition || item.status || 'Active'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-muted small border rounded p-3">
                    No hardware assets assigned to this desk yet.
                  </div>
                )
              )}

              {data.match_type === 'asset' && data.asset && (
                <div className="table-responsive">
                  <table className="verify-table">
                    <thead>
                      <tr>
                        <th>Code / Tag</th>
                        <th>Asset / Product</th>
                        <th>Category</th>
                        <th>Brand &amp; Model</th>
                        <th>Specs / S/N / IMEI</th>
                        <th>Warranty</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {data.asset.tracking_code || data.asset.asset_tag}
                        </td>
                        <td className="fw-semibold">{data.asset.asset_name}</td>
                        <td>{data.asset.category_name || '—'}</td>
                        <td>{[data.asset.brand, data.asset.model].filter(Boolean).join(' · ') || '—'}</td>
                        <td style={{ fontSize: '0.76rem', color: '#475569' }}>
                          {[
                            data.asset.serial_number ? `S/N: ${data.asset.serial_number}` : null,
                            data.asset.imei_number ? `IMEI: ${data.asset.imei_number}` : null,
                            summarizeComponents(data.asset.components),
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateOnly(data.asset.warranty_end_date)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {data.match_type === 'it_product' && data.it_product && (
                <>
                  <div className="border rounded p-2 mb-2 bg-light small">
                    <strong>SKU:</strong> {data.it_product.product_code} ·{' '}
                    <strong>Category:</strong> {data.it_product.category} ·{' '}
                    <strong>Model:</strong> {[data.it_product.brand, data.it_product.model].filter(Boolean).join(' ') || '—'}
                    {data.it_product.imei_number ? ` · IMEI: ${data.it_product.imei_number}` : ''}
                    {summarizePcSpecs(data.it_product.pc_specs) ? ` · ${summarizePcSpecs(data.it_product.pc_specs)}` : ''}
                  </div>
                  {data.allocated_assets?.length > 0 && (
                    <table className="verify-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Product Code</th>
                          <th>Desk Number</th>
                          <th>Assigned Employee</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.allocated_assets.map((u, idx) => (
                          <tr key={u.public_id || u.tracking_code || idx}>
                            <td>{idx + 1}</td>
                            <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{u.tracking_code || u.asset_tag}</td>
                            <td>{u.desk_no ? `Desk ${u.desk_no}` : u.office_name || '—'}</td>
                            <td>{u.employee_name || 'Open Desk'}</td>
                            <td>{u.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              )}
            </div>

            {/* Formal Bengali Additional Note (Mandatory Instructions) */}
            <div className="verify-note-box">
              <div className="verify-note-title">
                <i className="fa-solid fa-circle-exclamation me-1" aria-hidden="true" />
                জরুরি নির্দেশনা ও শর্তাবলী (Additional Note):
              </div>
              <ol className="verify-note-list">
                <li>
                  বরাদ্দকৃত ডেস্কের কোনো অ্যাসেট বা পণ্য অন্য কোনো ডেস্ক কিংবা অন্য কোনো কর্মচারীর নিকট পাওয়া গেলে কর্তৃপক্ষ (Management) এ বিষয়ে কঠোর প্রশাসনিক সিদ্ধান্ত গ্রহণ করবে।
                </li>
                <li>
                  বরাদ্দকৃত কোনো পণ্য হারিয়ে গেলে সংশ্লিষ্ট কর্মচারী সম্পূর্ণরূপে দায়বদ্ধ (Responsible) থাকবেন।
                </li>
                <li>
                  কোনো পণ্য ক্ষতিগ্রস্ত বা নষ্ট (Damage) হলে কারণ উল্লেখপূর্বক লিখিত নোটসহ দ্রুত IT ডিপার্টমেন্টে প্রেরণ করতে হবে।
                </li>
              </ol>
            </div>

            {/* Minimalist Verification & Signature Footer */}
            <div className="verify-sign-row">
              <div>
                <div>Verified Date: <strong>{formatDateOnly(new Date().toISOString())}</strong></div>
                <div style={{ fontSize: '0.7rem' }}>
                  Scan Barcode or QR code above for live assignment &amp; product history online.
                </div>
              </div>
              <div className="d-flex gap-4">
                <div className="verify-sign-line">Employee Signature</div>
                <div className="verify-sign-line">IT Admin Signature</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {scannerOpen && (
        <ScanBarcodeModal
          onDetected={handleScanDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
};

export default PublicAssetTrack;
