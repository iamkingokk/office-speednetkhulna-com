import React, { useState, useMemo, useCallback } from 'react';
import { useAssets, isAssetBooked, isAssetInStock } from '../../../../hooks/useAssetData';
import { confirmAction } from '../../../../utils/confirm';
import { notify } from '../../../../utils/notify';
import AssetFormModal from '../modals/AssetFormModal';
import PcConfigModal from '../modals/PcConfigModal';
import BarcodeBadge from '@/components/BarcodeBadge';
import { printBarcodeCutSheet } from '@/utils/barcodePrintSheet';

const isPcAsset = (asset) => {
  const hay = `${asset.category_name || ''} ${asset.asset_name || ''} ${asset.asset_tag || ''}`.toLowerCase();
  return /\b(pc|desktop|laptop|workstation|computer|server)\b/.test(hay) || hay.startsWith('pc-');
};

const formatCurrency = (val) => {
  const num = Number(val || 0);
  if (!num) return '—';
  return `৳ ${num.toLocaleString('en-BD', { maximumFractionDigits: 2 })}`;
};

const formatDateShort = (val) => {
  if (!val) return null;
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const AssetsTab = ({ onTrackCode = null }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [configPcAsset, setConfigPcAsset] = useState(null);

  const {
    items: assets,
    allItems,
    categories: masterCategories,
    offices: masterOffices,
    desks,
    vendors,
    users,
    loading,
    refetch,
    create,
    update,
    remove,
  } = useAssets(search, {
    status: statusFilter,
    office_id: officeFilter,
    category_id: categoryFilter,
  });

  const summaryStats = useMemo(() => {
    const total = allItems.length;
    const booked = allItems.filter(isAssetBooked).length;
    const inStock = allItems.filter(isAssetInStock).length;
    const totalValue = allItems.reduce((sum, a) => sum + Number(a.purchase_price || 0), 0);
    return { total, booked, inStock, totalValue };
  }, [allItems]);

  const statuses = useMemo(() => {
    const byStatus = new Set();
    allItems.forEach((a) => {
      if (a.status) byStatus.add(a.status);
    });
    return Array.from(byStatus).sort();
  }, [allItems]);

  const handleSubmit = useCallback(async (formData, keepOpen) => {
    setSubmitting(true);
    try {
      if (editingAsset) {
        await update(editingAsset.id, formData);
        notify.success('Asset updated successfully');
      } else {
        await create(formData);
        notify.success('Asset created successfully');
      }
      if (!keepOpen) {
        setShowModal(false);
        setEditingAsset(null);
      }
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save asset');
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, [editingAsset, create, update]);

  const handleEdit = (asset) => {
    setEditingAsset(asset);
    setShowModal(true);
  };

  const handleAdd = () => {
    setEditingAsset(null);
    setShowModal(true);
  };

  const handleDelete = useCallback(async (asset) => {
    const ok = await confirmAction({
      title: `Delete asset "${asset.asset_name}"?`,
      text: `${asset.asset_tag} — This will remove the asset from inventory.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await remove(asset.id, 'Removed via UI');
      await refetch();
      notify.success('Asset deleted successfully');
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete asset');
    }
  }, [remove, refetch]);

  const handleClose = useCallback(() => {
    setShowModal(false);
    setEditingAsset(null);
  }, []);

  const getAvailabilityBadge = (asset) => {
    if (isAssetBooked(asset)) {
      return <span className="badge bg-info-subtle text-info-emphasis">Booked</span>;
    }
    if (isAssetInStock(asset)) {
      return <span className="badge bg-success-subtle text-success-emphasis">In Stock</span>;
    }
    const colors = {
      maintenance: 'warning',
      repair: 'warning',
      broken: 'danger',
      retired: 'dark',
      replaced: 'dark',
      disposed: 'secondary',
      lost: 'danger',
    };
    const st = String(asset.status || 'unknown');
    return (
      <span className={`badge bg-${colors[st] || 'secondary'}-subtle text-${colors[st] || 'secondary'}-emphasis`}>
        {st.replace('_', ' ')}
      </span>
    );
  };

  const getWarrantyBadge = (endDate) => {
    if (!endDate) return <span className="text-muted">—</span>;
    const end = new Date(endDate);
    const now = new Date();
    const diff = (end - now) / (1000 * 60 * 60 * 24);
    if (diff < 0) return <span className="badge bg-danger-subtle text-danger-emphasis">Expired</span>;
    if (diff <= 30) return <span className="badge bg-warning-subtle text-warning-emphasis">{Math.ceil(diff)} days</span>;
    return <span className="badge bg-success-subtle text-success-emphasis">{Math.ceil(diff)} days</span>;
  };

  const hasFilters = Boolean(search.trim() || statusFilter !== 'all' || officeFilter !== 'all' || categoryFilter !== 'all');

  return (
    <div className="asset-management-v2">
      <div className="row g-3 mb-3">
        {[
          { label: 'All Products', value: summaryStats.total, icon: 'fa-laptop', color: 'primary' },
          { label: 'In Stock (Free)', value: summaryStats.inStock, icon: 'fa-box-open', color: 'success' },
          { label: 'Booked (In Use)', value: summaryStats.booked, icon: 'fa-user-check', color: 'info' },
          { label: 'Total Asset Value', value: `৳ ${summaryStats.totalValue.toLocaleString()}`, icon: 'fa-coins', color: 'warning' },
        ].map((s) => (
          <div key={s.label} className="col-sm-6 col-md-3">
            <div className="card metric-card h-100">
              <div className="card-body d-flex align-items-center gap-3 py-3">
                <div className={`metric-icon-box bg-${s.color}-subtle text-${s.color}`}>
                  <i className={`fa-solid ${s.icon}`} />
                </div>
                <div>
                  <div className="metric-value fs-4 fw-bold">{s.value}</div>
                  <div className="metric-label text-muted small">{s.label}</div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div className="d-flex align-items-center gap-2">
            <h5 className="mb-0">All Assets</h5>
            <span className="badge bg-secondary-subtle text-secondary-emphasis">
              {assets.length} / {allItems.length}
            </span>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              disabled={assets.length === 0}
              onClick={() =>
                printBarcodeCutSheet({
                  sheetTitle: hasFilters ? 'Filtered Assets — Barcode Print Sheet' : 'All Assets — Barcode Print Sheet',
                  sheetSubtitle: '1-page cut-out sheet · Switch 2 / 3 / 4 per row and cut along dashed borders',
                  items: assets.map((a) => ({
                    code: a.tracking_code || a.asset_tag,
                    publicId: a.public_id,
                    title: a.asset_name,
                    category: a.category_name || 'Asset',
                    subtitle: [a.desk_no ? `Desk ${a.desk_no}` : 'In Stock', a.brand, a.model]
                      .filter(Boolean)
                      .join(' · '),
                  })),
                })
              }
              title="Print all listed asset barcodes on 1 cut-out A4 sheet"
            >
              <i className="fa-solid fa-print me-1" /> Print All Assets ({assets.length})
            </button>
            <button className="btn btn-outline-secondary btn-sm" onClick={refetch} disabled={loading}>
              <i className="fa-solid fa-arrow-rotate-right me-1" /> Refresh
            </button>
            <button className="btn btn-primary btn-sm" onClick={handleAdd}>
              <i className="fa-solid fa-plus me-1" /> Add Asset
            </button>
          </div>
        </div>
        <div className="card-body border-bottom">
          <div className="row g-2 align-items-end">
            <div className="col-md-4">
              <label className="form-label small text-muted mb-1">Search</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Tag, name, brand, model, serial, IMEI, employee..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="col-md-2">
              <label className="form-label small text-muted mb-1">Status</label>
              <select className="form-select form-select-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {s.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <label className="form-label small text-muted mb-1">Office</label>
              <select className="form-select form-select-sm" value={officeFilter} onChange={(e) => setOfficeFilter(e.target.value)}>
                <option value="all">All</option>
                {masterOffices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <label className="form-label small text-muted mb-1">Category</label>
              <select className="form-select form-select-sm" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">All</option>
                {masterCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              {hasFilters && (
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm w-100"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                    setOfficeFilter('all');
                    setCategoryFilter('all');
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="table-responsive">
          <table className="table table-hover mb-0">
            <thead>
              <tr>
                <th>Code</th>
                <th>Product</th>
                <th>Category</th>
                <th>Assigned To</th>
                <th>Purchase</th>
                <th>Warranty</th>
                <th>Availability</th>
                <th>Condition</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="9" className="loading-state">
                    <div className="spinner-border spinner-border-sm" />
                    <span>Loading...</span>
                  </td>
                </tr>
              )}
              {!loading && assets.length === 0 && (
                <tr>
                  <td colSpan="9" className="empty-state">
                    <i className="fa-solid fa-laptop" />
                    <p>No assets found</p>
                  </td>
                </tr>
              )}
              {assets.map((asset) => {
                const holder = asset.assigned_user_name || asset.desk_occupant_name || asset.desk_label || null;
                const comps = Array.isArray(asset.components) ? asset.components : [];
                return (
                  <tr
                    key={asset.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => (onTrackCode ? onTrackCode(asset.tracking_code || asset.asset_tag) : handleEdit(asset))}
                  >
                    <td>
                      <BarcodeBadge
                        code={asset.tracking_code || asset.asset_tag}
                        publicId={asset.public_id}
                        title={asset.asset_name}
                        subtitle={asset.desk_no ? `Desk ${asset.desk_no}` : 'In Stock'}
                        variant="table"
                        height={15}
                        onTrack={onTrackCode}
                      />
                    </td>
                    <td>
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold">{asset.asset_name}</span>
                        {asset.imei_number && (
                          <span className="badge bg-info-subtle text-info-emphasis">
                            <i className="fa-solid fa-mobile-screen-button me-1" />
                            IMEI: {asset.imei_number}
                          </span>
                        )}
                        {comps.length > 0 && (
                          <button
                            type="button"
                            className="badge bg-primary-subtle text-primary border-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfigPcAsset(asset);
                            }}
                            title="View PC Configuration"
                          >
                            <i className="fa-solid fa-microchip me-1" />
                            {comps.length} Parts
                          </button>
                        )}
                      </div>
                      <div className="small text-muted">
                        {[
                          asset.asset_tag,
                          asset.brand,
                          asset.model,
                          asset.serial_number ? `S/N: ${asset.serial_number}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>
                    <td>
                      <span className="badge bg-primary-subtle text-primary-emphasis">
                        {asset.category_name || '—'}
                      </span>
                    </td>
                    <td>
                      <div className="fw-medium">{holder || <span className="text-muted">Unassigned (Store)</span>}</div>
                      <div className="small text-muted">
                        {asset.office_name || '—'}
                        {asset.desk_no ? ` · Desk ${asset.desk_no}` : ''}
                      </div>
                      {asset.desk_code && (
                        <div className="mt-1">
                          <BarcodeBadge
                            code={asset.desk_code}
                            variant="pill"
                            onTrack={onTrackCode}
                          />
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="fw-medium text-nowrap">{asset.vendor_name || '—'}</div>
                      <div className="small text-muted text-nowrap">
                        {formatDateShort(asset.purchase_date) || 'No date'} · {formatCurrency(asset.purchase_price)}
                      </div>
                    </td>
                    <td className="text-nowrap">{getWarrantyBadge(asset.warranty_end_date)}</td>
                    <td className="text-nowrap">{getAvailabilityBadge(asset)}</td>
                    <td className="text-nowrap">
                      <span className={`badge bg-${asset.condition === 'good' || asset.condition === 'new' ? 'success' : asset.condition === 'fair' ? 'warning' : 'danger'}-subtle text-${asset.condition === 'good' || asset.condition === 'new' ? 'success' : asset.condition === 'fair' ? 'warning' : 'danger'}-emphasis`}>
                        {asset.condition || 'good'}
                      </span>
                    </td>
                    <td className="text-end text-nowrap" onClick={(e) => e.stopPropagation()}>
                      {onTrackCode && (
                        <button
                          className="btn btn-sm btn-outline-secondary me-1"
                          onClick={() => onTrackCode(asset.tracking_code || asset.asset_tag)}
                          title="View overall details popup"
                        >
                          <i className="fa-solid fa-eye" />
                        </button>
                      )}
                      {isPcAsset(asset) && (
                        <button className="btn btn-sm btn-outline-info me-1" onClick={() => setConfigPcAsset(asset)} title="PC Configuration">
                          <i className="fa-solid fa-microchip" />
                        </button>
                      )}
                      <button className="btn btn-sm btn-outline-primary me-1" onClick={() => handleEdit(asset)} title="Edit">
                        <i className="fa-solid fa-pen" />
                      </button>
                      <button className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(asset)} title="Delete">
                        <i className="fa-solid fa-trash" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <AssetFormModal
          asset={editingAsset}
          categories={masterCategories}
          offices={masterOffices}
          desks={desks}
          vendors={vendors}
          users={users}
          onClose={handleClose}
          onSubmit={handleSubmit}
          submitting={submitting}
        />
      )}

      {configPcAsset && (
        <PcConfigModal
          asset={configPcAsset}
          onClose={() => setConfigPcAsset(null)}
          onSaved={refetch}
        />
      )}
    </div>
  );
};

export default AssetsTab;
