import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAssets } from '@hooks/useAssetData';
import {
  getAssetWarranties,
  saveAssetWarranty,
  getAssetIssues,
  saveAssetIssue,
  updateAssetIssueStatus,
} from '@/services/assetService';
import { getItProducts } from '@/services/itProductService';
import BarcodeBadge from '@/components/BarcodeBadge';
import WarrantyFormModal from '../modals/WarrantyFormModal';
import { notify } from '@/utils/notify';

const formatShortDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatRemainingLabel = (daysLeft) => {
  if (daysLeft === null || daysLeft === undefined) return 'Not Set';
  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    if (abs >= 365) return `Expired ${Math.floor(abs / 365)}y ${Math.floor((abs % 365) / 30)}m ago`;
    if (abs >= 30) return `Expired ${Math.floor(abs / 30)}m ago`;
    return `Expired ${abs}d ago`;
  }
  if (daysLeft === 0) return 'Expires Today';
  if (daysLeft <= 60) return `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
  const years = Math.floor(daysLeft / 365);
  const months = Math.floor((daysLeft % 365) / 30);
  if (years > 0) return `${years}y ${months}m left`;
  return `${months}m ${daysLeft % 30}d left`;
};

const WarrantyTab = ({ masters = {}, onTrackCode = null, onWarrantyChanged = null }) => {
  const {
    allItems: allAssets,
    offices: fallbackOffices,
    vendors: fallbackVendors,
    loading: assetsLoading,
    refetch: refetchAssets,
  } = useAssets('', {});

  const [warrantyRows, setWarrantyRows] = useState([]);
  const [itProducts, setItProducts] = useState([]);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | expiring_soon | expiring_90 | expired | claimed | none
  const [vendorFilter, setVendorFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [savingWarranty, setSavingWarranty] = useState(false);

  const [claimTarget, setClaimTarget] = useState(null);
  const [claimTitle, setClaimTitle] = useState('');
  const [claimSeverity, setClaimSeverity] = useState('medium');
  const [claimNotes, setClaimNotes] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [resolvingId, setResolvingId] = useState(null);

  const offices = useMemo(
    () => (Array.isArray(masters?.offices) && masters.offices.length ? masters.offices : fallbackOffices || []),
    [masters, fallbackOffices]
  );

  const vendors = useMemo(
    () => (Array.isArray(masters?.vendors) && masters.vendors.length ? masters.vendors : fallbackVendors || []),
    [masters, fallbackVendors]
  );

  const loadWarrantyData = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, iRes, itRes] = await Promise.allSettled([
        getAssetWarranties(),
        getAssetIssues(),
        getItProducts(),
      ]);
      if (wRes.status === 'fulfilled') setWarrantyRows(Array.isArray(wRes.value) ? wRes.value : []);
      if (iRes.status === 'fulfilled') setIssues(Array.isArray(iRes.value) ? iRes.value : []);
      if (itRes.status === 'fulfilled') {
        setItProducts(Array.isArray(itRes.value?.items) ? itRes.value.items : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWarrantyData();
  }, [loadWarrantyData]);

  const handleRefreshAll = () => {
    loadWarrantyData();
    refetchAssets();
    if (onWarrantyChanged) onWarrantyChanged();
  };

  // Show ONLY registered assets that have warranty coverage / warranty records
  const unifiedWarranties = useMemo(() => {
    const warrantyByAssetId = new Map();
    warrantyRows.forEach((w) => {
      warrantyByAssetId.set(String(w.asset_id), w);
    });

    const openClaimsByAssetId = new Map();
    issues.forEach((iss) => {
      if (!iss.warranty_claimed) return;
      const key = String(iss.asset_id);
      const prev = openClaimsByAssetId.get(key) || { total: 0, open: 0 };
      prev.total += 1;
      if (iss.status !== 'resolved') prev.open += 1;
      openClaimsByAssetId.set(key, prev);
    });

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const registeredItems = allAssets
      .map((asset) => {
        const w = warrantyByAssetId.get(String(asset.id)) || null;
        const startDate = w?.warranty_start_date || asset.warranty_start_date || asset.purchase_date || null;
        const endDate = w?.warranty_end_date || asset.warranty_end_date || null;
        const claimInfo = openClaimsByAssetId.get(String(asset.id)) || { total: 0, open: 0 };
        const claimCount = Math.max(Number(w?.claim_count || 0), claimInfo.total);
        const underClaim = asset.status === 'warranty_claim' || claimInfo.open > 0;

        // Exclude products that do not have any warranty date/record
        if (!endDate && !w?.warranty_end_date && !underClaim && claimCount === 0) {
          return null;
        }

        let daysLeft = null;
        let progressPct = 0;
        let statusKey = 'active';

        if (endDate) {
          const end = new Date(`${String(endDate).slice(0, 10)}T00:00:00`);
          if (!Number.isNaN(end.getTime())) {
            daysLeft = Math.ceil((end - todayStart) / (1000 * 60 * 60 * 24));
            if (daysLeft < 0) statusKey = 'expired';
            else if (daysLeft <= 30) statusKey = 'expiring_soon';
            else statusKey = 'active';

            if (startDate) {
              const start = new Date(`${String(startDate).slice(0, 10)}T00:00:00`);
              const totalSpan = Math.max(1, end - start);
              const elapsed = Math.max(0, Math.min(totalSpan, todayStart - start));
              progressPct = Math.round((elapsed / totalSpan) * 100);
            } else {
              progressPct = daysLeft < 0 ? 100 : daysLeft <= 30 ? 88 : 35;
            }
          }
        }

        const vendorName = w?.vendor_name || asset.vendor_name || asset.warranty_provider || '';
        const vendorId = w?.vendor_id || asset.vendor_id || null;
        const holderName = asset.assigned_user_name || asset.desk_occupant_name || '';

        return {
          row_key: `asset-${asset.id}`,
          source_type: 'asset',
          asset_id: asset.id,
          warranty_id: w?.id || null,
          code: asset.tracking_code || asset.asset_tag,
          public_id: asset.public_id,
          asset_name: asset.asset_name,
          category_name: asset.category_name || 'General',
          brand: asset.brand || '',
          model: asset.model || '',
          serial_number: asset.serial_number || '',
          imei_number: asset.imei_number || '',
          office_id: asset.office_id,
          office_name: asset.office_name || '',
          desk_id: asset.desk_id,
          desk_no: asset.desk_no || '',
          desk_code: asset.desk_code || '',
          holder_name: holderName,
          vendor_id: vendorId,
          vendor_name: vendorName,
          vendor_phone: w?.vendor_phone || '',
          vendor_warranty_contact: w?.vendor_warranty_contact || '',
          warranty_type: w?.warranty_type || 'Standard Warranty',
          purchase_date: asset.purchase_date || null,
          warranty_start_date: startDate,
          warranty_end_date: endDate,
          coverage_notes: w?.coverage_notes || '',
          notes: w?.notes || '',
          claim_count: claimCount,
          open_claims: claimInfo.open,
          under_claim: underClaim,
          days_left: daysLeft,
          progress_pct: progressPct,
          status_key: statusKey,
          asset_status: asset.status,
          stock_qty: null,
          stock_unit: null,
        };
      })
      .filter(Boolean);

    // Also include IT Asset catalog products that have warranty_months > 0 and stock remaining
    const itStockWarrantyItems = itProducts
      .map((prod) => {
        const months = Number(prod.warranty_months || 0);
        const qty = Number(prod.quantity || 0);
        if (months <= 0 || qty <= 0) return null;

        const baseRaw = prod.purchase_date || prod.created_at;
        const startObj = baseRaw ? new Date(baseRaw) : todayStart;
        if (Number.isNaN(startObj.getTime())) return null;

        const startDate = `${startObj.getFullYear()}-${String(startObj.getMonth() + 1).padStart(2, '0')}-${String(startObj.getDate()).padStart(2, '0')}`;
        const endObj = new Date(startObj.getFullYear(), startObj.getMonth() + months, startObj.getDate());
        const endDate = `${endObj.getFullYear()}-${String(endObj.getMonth() + 1).padStart(2, '0')}-${String(endObj.getDate()).padStart(2, '0')}`;

        const daysLeft = Math.ceil((endObj - todayStart) / (1000 * 60 * 60 * 24));
        const statusKey = daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring_soon' : 'active';
        const totalSpan = Math.max(1, endObj - startObj);
        const elapsed = Math.max(0, Math.min(totalSpan, todayStart - startObj));
        const progressPct = Math.round((elapsed / totalSpan) * 100);

        return {
          row_key: `it-${prod.id}`,
          source_type: 'it_product',
          asset_id: null,
          warranty_id: null,
          code: prod.product_code || `ITP-${String(prod.id).padStart(4, '0')}`,
          public_id: prod.public_id,
          asset_name: prod.name,
          category_name: prod.category || 'IT Asset',
          brand: prod.brand || '',
          model: prod.model || '',
          serial_number: '',
          imei_number: prod.imei_number || '',
          office_id: null,
          office_name: 'IT Stock Pool',
          desk_id: null,
          desk_no: '',
          desk_code: '',
          holder_name: '',
          vendor_id: null,
          vendor_name: prod.vendor_name || '',
          vendor_phone: '',
          vendor_warranty_contact: '',
          warranty_type: `${months} Months Warranty`,
          purchase_date: prod.purchase_date || null,
          warranty_start_date: startDate,
          warranty_end_date: endDate,
          coverage_notes: '',
          notes: prod.notes || '',
          claim_count: 0,
          open_claims: 0,
          under_claim: false,
          days_left: daysLeft,
          progress_pct: progressPct,
          status_key: statusKey,
          asset_status: 'in_stock',
          stock_qty: qty,
          stock_unit: prod.unit || 'pcs',
        };
      })
      .filter(Boolean);

    return [...registeredItems, ...itStockWarrantyItems];
  }, [allAssets, warrantyRows, itProducts, issues]);

  const stats = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expiring90 = 0;
    let expired = 0;
    let claimed = 0;
    let openClaims = 0;

    unifiedWarranties.forEach((row) => {
      if (row.status_key === 'active') active += 1;
      else if (row.status_key === 'expiring_soon') expiringSoon += 1;
      else if (row.status_key === 'expired') expired += 1;

      if (row.days_left !== null && row.days_left > 30 && row.days_left <= 90) {
        expiring90 += 1;
      }
      if (row.under_claim || row.claim_count > 0) {
        claimed += 1;
      }
      if (row.under_claim) {
        openClaims += 1;
      }
    });

    return { active, expiringSoon, expiring90, expired, claimed, openClaims };
  }, [unifiedWarranties]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedVendor =
      vendorFilter !== 'all'
        ? vendors.find((v) => String(v.id) === String(vendorFilter))
        : null;
    const selectedVendorName = selectedVendor?.name ? selectedVendor.name.trim().toLowerCase() : '';

    return unifiedWarranties
      .filter((row) => {
        if (statusFilter === 'active' && row.status_key !== 'active') return false;
        if (statusFilter === 'expiring_soon' && row.status_key !== 'expiring_soon') return false;
        if (statusFilter === 'expiring_90' && !(row.days_left !== null && row.days_left >= 0 && row.days_left <= 90)) {
          return false;
        }
        if (statusFilter === 'expired' && row.status_key !== 'expired') return false;
        if (statusFilter === 'claimed' && !(row.under_claim || row.claim_count > 0)) return false;

        if (vendorFilter !== 'all') {
          const idMatch = row.vendor_id && String(row.vendor_id) === String(vendorFilter);
          const nameMatch =
            selectedVendorName &&
            String(row.vendor_name || '').trim().toLowerCase() === selectedVendorName;
          if (!idMatch && !nameMatch) {
            return false;
          }
        }
        if (officeFilter !== 'all' && String(row.office_id || '') !== String(officeFilter)) {
          return false;
        }

        if (q) {
          const hay = [
            row.code,
            row.asset_name,
            row.category_name,
            row.brand,
            row.model,
            row.serial_number,
            row.imei_number,
            row.vendor_name,
            row.office_name,
            row.desk_no ? `desk ${row.desk_no}` : '',
            row.holder_name,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Urgent expiring soon first, then active closest expiry, then expired, then no warranty
        const rank = (r) => {
          if (r.under_claim) return 0;
          if (r.status_key === 'expiring_soon') return 1;
          if (r.status_key === 'active') return 2;
          if (r.status_key === 'expired') return 3;
          return 4;
        };
        const diffRank = rank(a) - rank(b);
        if (diffRank !== 0) return diffRank;
        if (a.days_left !== null && b.days_left !== null) return a.days_left - b.days_left;
        return String(a.asset_name || '').localeCompare(String(b.asset_name || ''));
      });
  }, [unifiedWarranties, search, statusFilter, vendorFilter, officeFilter, vendors]);

  const warrantyClaims = useMemo(
    () => issues.filter((i) => Boolean(i.warranty_claimed)),
    [issues]
  );

  const handleSaveWarranty = async (payload) => {
    setSavingWarranty(true);
    try {
      await saveAssetWarranty(payload);
      notify.success('Warranty details saved');
      setFormOpen(false);
      setEditingRow(null);
      handleRefreshAll();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save warranty');
    } finally {
      setSavingWarranty(false);
    }
  };

  const openClaimModal = (row) => {
    setClaimTarget(row);
    setClaimTitle('');
    setClaimSeverity('medium');
    setClaimNotes('');
  };

  const handleSubmitClaim = async (e) => {
    e.preventDefault();
    if (!claimTarget || !claimTitle.trim()) return;
    setSubmittingClaim(true);
    try {
      await saveAssetIssue({
        asset_id: claimTarget.asset_id,
        office_id: claimTarget.office_id || null,
        desk_id: claimTarget.desk_id || null,
        issue_title: claimTitle.trim(),
        issue_description: claimNotes.trim() || null,
        severity: claimSeverity,
        status: 'open',
        warranty_claimed: true,
        notes: claimTarget.vendor_name ? `Vendor: ${claimTarget.vendor_name}` : null,
      });
      notify.success(`Warranty claim logged for ${claimTarget.code}`);
      setClaimTarget(null);
      handleRefreshAll();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to log warranty claim');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const handleResolveClaim = async (issue) => {
    setResolvingId(issue.id);
    try {
      await updateAssetIssueStatus(issue.id, {
        status: 'resolved',
        close_issue: true,
        resolution_notes: 'Warranty service completed and returned to operation',
        asset_status: issue.desk_id ? 'assigned' : 'in_stock',
      });
      notify.success('Warranty claim marked as resolved');
      handleRefreshAll();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to resolve claim');
    } finally {
      setResolvingId(null);
    }
  };

  const hasFilters = Boolean(search.trim() || statusFilter !== 'all' || vendorFilter !== 'all' || officeFilter !== 'all');
  const isLoading = loading || assetsLoading;

  return (
    <div className="asset-management-v2 am-warranty-tracker">
      {/* KPI Filter Cards */}
      <div className="row g-3 mb-3">
        {[
          {
            key: 'active',
            label: 'Active Coverage',
            value: stats.active,
            hint: `${stats.expiring90} due in 31–90 days`,
            icon: 'fa-shield-halved',
            color: 'success',
          },
          {
            key: 'expiring_soon',
            label: 'Expiring ≤ 30 Days',
            value: stats.expiringSoon,
            hint: 'Action needed soon',
            icon: 'fa-hourglass-half',
            color: 'warning',
          },
          {
            key: 'expired',
            label: 'Expired Warranty',
            value: stats.expired,
            hint: 'Out of vendor coverage',
            icon: 'fa-calendar-xmark',
            color: 'danger',
          },
          {
            key: 'claimed',
            label: 'Warranty Claims',
            value: stats.claimed,
            hint: stats.openClaims > 0 ? `${stats.openClaims} active RMA claim(s)` : 'No active RMA claims',
            icon: 'fa-file-shield',
            color: 'info',
          },
        ].map((card) => {
          const isSelected = statusFilter === card.key;
          return (
            <div key={card.key} className="col-sm-6 col-xl-3">
              <div
                className={`card metric-card h-100 ${isSelected ? 'border-primary shadow-sm' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => setStatusFilter(isSelected ? 'all' : card.key)}
                onKeyDown={(e) => e.key === 'Enter' && setStatusFilter(isSelected ? 'all' : card.key)}
                style={{ cursor: 'pointer' }}
              >
                <div className="card-body d-flex align-items-center gap-3 py-3">
                  <div className={`metric-icon-box bg-${card.color}-subtle text-${card.color}`}>
                    <i className={`fa-solid ${card.icon}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="metric-value fs-4 fw-bold">{card.value}</div>
                    <div className="metric-label text-truncate">{card.label}</div>
                    <div className="metric-hint text-truncate">{card.hint}</div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Warranty Registry Card */}
      <div className="card mb-3">
        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <h5 className="mb-0">
              <i className="fa-solid fa-shield-halved text-primary me-2" />
              Warranty Tracker
            </h5>
            <span className="badge bg-secondary-subtle text-secondary-emphasis">
              {filteredRows.length} / {unifiedWarranties.length}
            </span>
            {stats.expiringSoon > 0 && (
              <span className="badge bg-warning-subtle text-warning-emphasis">
                {stats.expiringSoon} Expiring Soon
              </span>
            )}
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={handleRefreshAll}
              disabled={isLoading}
            >
              <i className={`fa-solid fa-arrow-rotate-right ${isLoading ? 'fa-spin' : ''} me-1`} />
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingRow(null);
                setFormOpen(true);
              }}
            >
              <i className="fa-solid fa-plus me-1" />
              Add / Update Warranty
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="card-body border-bottom py-2">
          <div className="row g-2 align-items-end">
            <div className="col-md-4">
              <label className="form-label small text-muted mb-1">Search</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Code, asset name, brand, serial, vendor, desk..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="col-sm-4 col-md-3">
              <label className="form-label small text-muted mb-1">Coverage Status</label>
              <select
                className="form-select form-select-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Warranty Products ({unifiedWarranties.length})</option>
                <option value="active">Active (&gt; 30 days) ({stats.active})</option>
                <option value="expiring_soon">Expiring Soon (≤ 30d) ({stats.expiringSoon})</option>
                <option value="expiring_90">Expiring Within 90 Days ({stats.expiringSoon + stats.expiring90})</option>
                <option value="expired">Expired ({stats.expired})</option>
                <option value="claimed">Claimed / Under RMA ({stats.claimed})</option>
              </select>
            </div>
            <div className="col-sm-4 col-md-2">
              <label className="form-label small text-muted mb-1">Vendor</label>
              <select
                className="form-select form-select-sm"
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
              >
                <option value="all">All Vendors</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-sm-4 col-md-2">
              <label className="form-label small text-muted mb-1">Office</label>
              <select
                className="form-select form-select-sm"
                value={officeFilter}
                onChange={(e) => setOfficeFilter(e.target.value)}
              >
                <option value="all">All Offices</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-1">
              {hasFilters && (
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm w-100"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                    setVendorFilter('all');
                    setOfficeFilter('all');
                  }}
                  title="Clear all filters"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Warranty Table */}
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead>
              <tr>
                <th>Asset &amp; Code</th>
                <th>Location / Holder</th>
                <th>Vendor &amp; Coverage</th>
                <th>Warranty Period</th>
                <th style={{ minWidth: '175px' }}>Status &amp; Countdown</th>
                <th>Claims</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {!isLoading && filteredRows.length === 0 && (
                <tr>
                  <td colSpan="7" className="text-center py-5 text-muted">
                    <i className="fa-solid fa-shield-halved fs-4 mb-2 d-block" />
                    {unifiedWarranties.length === 0
                      ? 'No warranty products tracked yet. Click "Add / Update Warranty" to register a product warranty.'
                      : 'No warranty products match the selected filters.'}
                  </td>
                </tr>
              )}
              {filteredRows.map((row) => {
                const badgeClass =
                  row.status_key === 'active'
                    ? 'bg-success-subtle text-success-emphasis'
                    : row.status_key === 'expiring_soon'
                      ? 'bg-warning-subtle text-warning-emphasis'
                      : row.status_key === 'expired'
                        ? 'bg-danger-subtle text-danger-emphasis'
                        : 'bg-secondary-subtle text-secondary-emphasis';

                const barClass =
                  row.status_key === 'active'
                    ? 'bg-success'
                    : row.status_key === 'expiring_soon'
                      ? 'bg-warning'
                      : row.status_key === 'expired'
                        ? 'bg-danger'
                        : 'bg-secondary';

                return (
                  <tr key={row.row_key}>
                    <td>
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <BarcodeBadge code={row.code} variant="pill" onTrack={onTrackCode} />
                        <span className="badge bg-light text-dark border">{row.category_name}</span>
                        {row.source_type === 'it_product' && (
                          <span className="badge bg-info-subtle text-info-emphasis">
                            IT Stock ({row.stock_qty} {row.stock_unit})
                          </span>
                        )}
                      </div>
                      <div className="fw-semibold text-truncate" style={{ maxWidth: '250px' }} title={row.asset_name}>
                        {row.asset_name}
                      </div>
                      {(row.brand || row.model || row.serial_number) && (
                        <div className="small text-muted text-truncate" style={{ maxWidth: '250px' }}>
                          {[row.brand, row.model, row.serial_number ? `S/N: ${row.serial_number}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>

                    <td className="text-nowrap">
                      <div className="fw-medium">
                        {row.holder_name || <span className="text-muted">In Stock / Store</span>}
                      </div>
                      <div className="small text-muted">
                        {[row.office_name || 'Central Store', row.desk_no ? `Desk ${row.desk_no}` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>

                    <td>
                      <div className="fw-medium text-nowrap">{row.vendor_name || <span className="text-muted">—</span>}</div>
                      <div className="small text-muted text-nowrap">
                        {row.warranty_type || 'No coverage type'}
                      </div>
                      {(row.vendor_warranty_contact || row.vendor_phone) && (
                        <div className="small text-primary text-nowrap">
                          <i className="fa-solid fa-phone fa-xs me-1" />
                          {row.vendor_warranty_contact || row.vendor_phone}
                        </div>
                      )}
                    </td>

                    <td className="text-nowrap">
                      {row.warranty_end_date ? (
                        <>
                          <div className="small fw-semibold">
                            {formatShortDate(row.warranty_start_date)} → {formatShortDate(row.warranty_end_date)}
                          </div>
                          {row.coverage_notes && (
                            <div
                              className="small text-muted text-truncate"
                              style={{ maxWidth: '200px' }}
                              title={row.coverage_notes}
                            >
                              {row.coverage_notes}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="small text-muted">No expiry date</span>
                      )}
                    </td>

                    <td>
                      <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                        <span className={`badge ${badgeClass}`}>{formatRemainingLabel(row.days_left)}</span>
                        {row.warranty_end_date && (
                          <span className="small text-muted" style={{ fontSize: '0.7rem' }}>
                            {row.progress_pct}%
                          </span>
                        )}
                      </div>
                      {row.warranty_end_date && (
                        <div className="progress" style={{ height: '5px' }}>
                          <div
                            className={`progress-bar ${barClass}`}
                            role="progressbar"
                            style={{ width: `${Math.max(4, Math.min(100, row.progress_pct))}%` }}
                            aria-valuenow={row.progress_pct}
                            aria-valuemin="0"
                            aria-valuemax="100"
                          />
                        </div>
                      )}
                    </td>

                    <td className="text-nowrap">
                      {row.under_claim ? (
                        <span className="badge bg-warning-subtle text-warning-emphasis">
                          <i className="fa-solid fa-screwdriver-wrench me-1" />
                          Under Claim ({row.claim_count})
                        </span>
                      ) : row.claim_count > 0 ? (
                        <span className="badge bg-info-subtle text-info-emphasis">
                          {row.claim_count} Claim{row.claim_count === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="text-muted small">—</span>
                      )}
                    </td>

                    <td className="text-end text-nowrap">
                      <div className="d-inline-flex align-items-center gap-1">
                        {row.source_type === 'asset' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => {
                              setEditingRow(row);
                              setFormOpen(true);
                            }}
                            title="Edit / Renew Warranty"
                          >
                            <i className="fa-solid fa-pen me-1" />
                            Edit
                          </button>
                        )}
                        {row.source_type === 'asset' && row.warranty_end_date && row.status_key !== 'expired' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-warning"
                            onClick={() => openClaimModal(row)}
                            title="Log Warranty / RMA Claim"
                          >
                            <i className="fa-solid fa-file-shield" />
                          </button>
                        )}
                        {onTrackCode && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            onClick={() => onTrackCode(row.code)}
                            title="View Full Asset Details"
                          >
                            <i className="fa-solid fa-eye" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Warranty Claims Log Section */}
      {warrantyClaims.length > 0 && (
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <span className="fw-semibold">
              <i className="fa-solid fa-file-shield text-warning me-2" />
              Warranty Claims &amp; RMA Log ({warrantyClaims.length})
            </span>
          </div>
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Claim / Issue Title</th>
                  <th>Severity</th>
                  <th>Reported</th>
                  <th>Status</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {warrantyClaims.map((claim) => (
                  <tr key={claim.id}>
                    <td className="text-nowrap">
                      <div className="fw-semibold">{claim.asset_name}</div>
                      <div className="small text-muted">
                        <code>{claim.asset_tag}</code>
                        {claim.desk_no ? ` · Desk ${claim.desk_no}` : ''}
                      </div>
                    </td>
                    <td>
                      <div className="fw-medium">{claim.issue_title}</div>
                      {claim.issue_description && (
                        <div className="small text-muted">{claim.issue_description}</div>
                      )}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          claim.severity === 'critical' || claim.severity === 'high'
                            ? 'bg-danger-subtle text-danger-emphasis'
                            : 'bg-warning-subtle text-warning-emphasis'
                        } text-capitalize`}
                      >
                        {claim.severity || 'medium'}
                      </span>
                    </td>
                    <td className="small text-muted text-nowrap">{formatShortDate(claim.reported_at)}</td>
                    <td>
                      <span
                        className={`badge ${
                          claim.status === 'resolved'
                            ? 'bg-success-subtle text-success-emphasis'
                            : 'bg-warning-subtle text-warning-emphasis'
                        } text-capitalize`}
                      >
                        {claim.status}
                      </span>
                    </td>
                    <td className="text-end text-nowrap">
                      {claim.status !== 'resolved' ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success"
                          disabled={resolvingId === claim.id}
                          onClick={() => handleResolveClaim(claim)}
                        >
                          <i className="fa-solid fa-check me-1" />
                          {resolvingId === claim.id ? 'Updating...' : 'Mark Resolved'}
                        </button>
                      ) : (
                        <span className="small text-success fw-semibold">
                          <i className="fa-solid fa-circle-check me-1" />
                          Closed
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Warranty Modal */}
      {formOpen && (
        <WarrantyFormModal
          initialRow={editingRow}
          assets={allAssets}
          vendors={vendors}
          submitting={savingWarranty}
          onSave={handleSaveWarranty}
          onClose={() => {
            setFormOpen(false);
            setEditingRow(null);
          }}
        />
      )}

      {/* Log Warranty Claim Modal */}
      {claimTarget && (
        <div className="v2-modal-backdrop" onClick={() => setClaimTarget(null)}>
          <div
            className="v2-modal-card"
            style={{ maxWidth: '540px', width: '95%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="v2-modal-header">
              <div>
                <h5 className="mb-0">
                  <i className="fa-solid fa-file-shield text-warning me-2" />
                  Log Warranty Claim (RMA)
                </h5>
                <small className="text-muted">
                  {claimTarget.asset_name} ({claimTarget.code})
                </small>
              </div>
              <button type="button" className="v2-close-btn" onClick={() => setClaimTarget(null)} aria-label="Close">
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmitClaim}>
              <div className="v2-modal-body">
                <div className="p-2 rounded border bg-body-tertiary small mb-3">
                  <div>
                    <strong>Vendor:</strong> {claimTarget.vendor_name || 'Not assigned'}
                    {claimTarget.vendor_phone ? ` · ${claimTarget.vendor_phone}` : ''}
                  </div>
                  <div>
                    <strong>Valid Until:</strong> {formatShortDate(claimTarget.warranty_end_date)} (
                    {formatRemainingLabel(claimTarget.days_left)})
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold mb-1">
                    Fault / Claim Title <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g., Monitor backlight dead — sent to Star Tech service center"
                    value={claimTitle}
                    onChange={(e) => setClaimTitle(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold mb-1">Priority / Severity</label>
                  <select
                    className="form-select form-select-sm"
                    value={claimSeverity}
                    onChange={(e) => setClaimSeverity(e.target.value)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">RMA Receipt / Service Details</label>
                  <textarea
                    rows={3}
                    className="form-control form-control-sm"
                    placeholder="Service slip number, drop-off date, expected return date..."
                    value={claimNotes}
                    onChange={(e) => setClaimNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="v2-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={() => setClaimTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-warning btn-sm fw-semibold"
                  disabled={submittingClaim || !claimTitle.trim()}
                >
                  <i className="fa-solid fa-paper-plane me-1" />
                  {submittingClaim ? 'Logging Claim...' : 'Submit Warranty Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default WarrantyTab;
