import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  getVendorPurchaseList,
  createItVendor,
  updateItVendor,
  deleteItVendor,
} from '@/services/itProductService';
import { currentUserFromStorage, isSuperAdminUser } from '@/utils/pageAccess';
import { confirmAction } from '@/utils/confirm';
import { notify } from '@/utils/notify';
import '@styles/ItProducts.css';

const STATUS_META = {
  active: { label: 'Active', badge: 'bg-success-subtle text-success border border-success-subtle' },
  out_of_stock: { label: 'Out of Stock', badge: 'bg-warning-subtle text-warning border border-warning-subtle' },
  discontinued: { label: 'Discontinued', badge: 'bg-secondary-subtle text-secondary border border-secondary-subtle' },
};

const EMPTY_VENDOR_FORM = {
  name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

const formatCurrency = (val) => {
  const num = Number(val || 0);
  const hasDecimals = Math.abs(num % 1) > 0.001;
  return `৳ ${num.toLocaleString('en-BD', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatDisplayDate = (dateStr) => {
  if (!dateStr) return '—';
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return clean;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const VendorList = () => {
  const user = useMemo(() => currentUserFromStorage(), []);
  const permissions = useMemo(() => user?.permissions || {}, [user]);

  const isPower = useMemo(
    () => Boolean(isSuperAdminUser(user) || user?.all_access || permissions.all_access || permissions['system.all_access']),
    [user, permissions]
  );
  const canView = useMemo(
    () => Boolean(isPower || permissions['assets.view'] || permissions['assets.manage'] || permissions.p_assets_view || permissions.p_assets_manage),
    [isPower, permissions]
  );
  const canManage = useMemo(
    () => Boolean(isPower || permissions['assets.manage'] || permissions.p_assets_manage),
    [isPower, permissions]
  );

  const [vendors, setVendors] = useState([]);
  const [summary, setSummary] = useState({
    total_vendors: 0,
    active_vendors_with_purchases: 0,
    total_purchased_items: 0,
    total_purchased_units: 0,
    total_spend: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [purchaseFilter, setPurchaseFilter] = useState('all');

  // Purchase detail modal state
  const [selectedVendor, setSelectedVendor] = useState(null);

  // Add / Edit Vendor modal state
  const [showVendorFormModal, setShowVendorFormModal] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [vendorForm, setVendorForm] = useState(EMPTY_VENDOR_FORM);
  const [savingVendor, setSavingVendor] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchVendors = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await getVendorPurchaseList({
        search: debouncedSearch || undefined,
      });
      const list = Array.isArray(data.vendors) ? data.vendors : [];
      setVendors(list);
      if (data.summary) setSummary(data.summary);

      setSelectedVendor((prev) => {
        if (!prev) return null;
        return list.find((v) => v.id === prev.id) || null;
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load vendor list.');
    } finally {
      setLoading(false);
    }
  }, [canView, debouncedSearch]);

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  useEffect(() => {
    if (!selectedVendor && !showVendorFormModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (showVendorFormModal && !savingVendor) {
        setShowVendorFormModal(false);
      } else if (selectedVendor) {
        setSelectedVendor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedVendor, showVendorFormModal, savingVendor]);

  const displayedVendors = useMemo(() => {
    if (purchaseFilter === 'with_purchases') {
      return vendors.filter((v) => Number(v.asset_count || 0) > 0);
    }
    if (purchaseFilter === 'no_purchases') {
      return vendors.filter((v) => Number(v.asset_count || 0) === 0);
    }
    return vendors;
  }, [vendors, purchaseFilter]);

  const openAddVendorModal = () => {
    setEditingVendor(null);
    setVendorForm(EMPTY_VENDOR_FORM);
    setShowVendorFormModal(true);
  };

  const openEditVendorModal = (vendor, e) => {
    if (e) e.stopPropagation();
    setEditingVendor(vendor);
    setVendorForm({
      name: vendor.name || '',
      phone: vendor.phone || '',
      email: vendor.email || '',
      address: vendor.address || '',
      notes: vendor.notes || '',
    });
    setShowVendorFormModal(true);
  };

  const handleSaveVendor = async (e) => {
    e.preventDefault();
    const cleanedName = vendorForm.name.trim().replace(/\s+/g, ' ');
    if (!cleanedName) {
      notify.error('Vendor / Supplier name is required.');
      return;
    }

    setSavingVendor(true);
    try {
      const payload = {
        name: cleanedName,
        phone: vendorForm.phone.trim() || null,
        email: vendorForm.email.trim() || null,
        address: vendorForm.address.trim() || null,
        notes: vendorForm.notes.trim() || null,
      };
      if (editingVendor) {
        await updateItVendor(editingVendor.id, payload);
        notify.success('Vendor updated successfully');
      } else {
        await createItVendor(payload);
        notify.success('Vendor added successfully');
      }
      setShowVendorFormModal(false);
      setEditingVendor(null);
      await fetchVendors();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save vendor');
    } finally {
      setSavingVendor(false);
    }
  };

  const handleDeleteVendor = async (vendor, e) => {
    if (e) e.stopPropagation();
    const confirmed = await confirmAction({
      title: 'Delete Vendor?',
      text: `Are you sure you want to delete vendor "${vendor.name}"?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteItVendor(vendor.id);
      notify.success(`Vendor "${vendor.name}" deleted`);
      if (selectedVendor?.id === vendor.id) setSelectedVendor(null);
      await fetchVendors();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete vendor');
    }
  };

  if (!canView) {
    return (
      <div className="it-products-page container-fluid py-4">
        <div className="alert alert-danger" role="alert">
          <i className="fa-solid fa-lock me-2" aria-hidden="true" />
          You do not have permission to view Vendor List.
        </div>
      </div>
    );
  }

  return (
    <div className="it-products-page container-fluid py-3">
      <div className="page-header d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div className="d-flex align-items-center gap-2">
          <span className="metric-icon-box bg-primary-subtle text-primary" style={{ width: 38, height: 38, fontSize: '1rem' }}>
            <i className="fa-solid fa-building" aria-hidden="true" />
          </span>
          <div>
            <h1>Vendor List</h1>
            <small className="text-muted">Registered suppliers &amp; IT purchase history</small>
          </div>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          <Link to="/it-assets" className="btn btn-sm btn-outline-secondary">
            <i className="fa-solid fa-microchip me-1" aria-hidden="true" />
            IT Asset
          </Link>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={fetchVendors}
            disabled={loading}
          >
            <i className={`fa-solid fa-rotate ${loading ? 'fa-spin' : ''} me-1`} aria-hidden="true" />
            Refresh
          </button>
          {canManage && (
            <button type="button" className="btn btn-sm btn-primary" onClick={openAddVendorModal}>
              <i className="fa-solid fa-plus me-1" aria-hidden="true" />
              Add Vendor
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="row g-3 mb-3">
        {[
          {
            label: 'Total Vendors',
            value: summary.total_vendors ?? 0,
            icon: 'fa-building',
            color: 'primary',
            hint: 'Registered suppliers',
          },
          {
            label: 'Active Suppliers',
            value: summary.active_vendors_with_purchases ?? 0,
            icon: 'fa-handshake',
            color: 'success',
            hint: 'With IT purchases',
          },
          {
            label: 'Purchased Items',
            value: summary.total_purchased_items ?? 0,
            icon: 'fa-boxes-stacked',
            color: 'info',
            hint: `${summary.total_purchased_units ?? 0} total units`,
          },
          {
            label: 'Total Spend',
            value: formatCurrency(summary.total_spend),
            icon: 'fa-coins',
            color: 'warning',
            hint: 'Cumulative value',
          },
        ].map((stat) => (
          <div key={stat.label} className="col-sm-6 col-xl-3">
            <div className="card metric-card h-100">
              <div className="card-body d-flex align-items-center gap-3 py-3">
                <div className={`metric-icon-box bg-${stat.color}-subtle text-${stat.color}`}>
                  <i className={`fa-solid ${stat.icon}`} aria-hidden="true" />
                </div>
                <div>
                  <div className="metric-value">{stat.value}</div>
                  <div className="metric-label">{stat.label}</div>
                  <div className="metric-hint">{stat.hint}</div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card filter-card mb-3">
        <div className="card-body py-2 px-3">
          <div className="row g-2 align-items-center">
            <div className="col-md-6">
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-transparent">
                  <i className="fa-solid fa-magnifying-glass text-muted" aria-hidden="true" />
                </span>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Search vendor name, phone, email, or purchased item..."
                  aria-label="Search vendors and purchases"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
            </div>

            <div className="col-md-3">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by purchase activity"
                value={purchaseFilter}
                onChange={(e) => setPurchaseFilter(e.target.value)}
              >
                <option value="all">All Vendors</option>
                <option value="with_purchases">With Purchases</option>
                <option value="no_purchases">No Purchases Yet</option>
              </select>
            </div>

            <div className="col-md-3 text-md-end text-muted small">
              Click any vendor row for purchase breakdown
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger mb-4" role="alert">
          <i className="fa-solid fa-circle-exclamation me-2" aria-hidden="true" />
          {error}
        </div>
      )}

      {/* Vendors Table */}
      <div className="card table-card">
        <div className="table-responsive">
          <table className="table table-hover mb-0">
            <thead>
              <tr>
                <th>Vendor / Supplier</th>
                <th>Contact Details</th>
                <th>Purchased Products</th>
                <th>Total Units</th>
                <th>Total Purchase Value</th>
                <th>Last Purchase</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-5 text-muted">
                    <div className="spinner-border spinner-border-sm text-primary me-2" role="status" />
                    Loading vendor list...
                  </td>
                </tr>
              ) : displayedVendors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-5 text-muted">
                    <i className="fa-solid fa-building fa-2x mb-2 d-block opacity-50" aria-hidden="true" />
                    {searchInput.trim() || purchaseFilter !== 'all'
                      ? 'No vendors match your search or filter.'
                      : 'No vendors registered yet.'}
                    {canManage && !searchInput.trim() && purchaseFilter === 'all' && (
                      <div className="mt-3">
                        <button type="button" className="btn btn-sm btn-primary" onClick={openAddVendorModal}>
                          <i className="fa-solid fa-plus me-1" aria-hidden="true" />
                          Add First Vendor
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                displayedVendors.map((v) => {
                  const previewItems = (v.purchases || []).slice(0, 2);
                  const extraCount = Math.max(0, (v.purchases || []).length - previewItems.length);

                  return (
                    <tr
                      key={v.id}
                      className="vendor-row-clickable"
                      onClick={() => setSelectedVendor(v)}
                    >
                      <td>
                        <div className="fw-semibold">
                          <i className="fa-solid fa-building text-primary me-2" aria-hidden="true" />
                          {v.name}
                        </div>
                        {v.address && (
                          <div className="text-muted small">
                            <i className="fa-solid fa-location-dot me-1" aria-hidden="true" />
                            {v.address}
                          </div>
                        )}
                      </td>
                      <td>
                        {v.phone || v.email ? (
                          <>
                            {v.phone && (
                              <div className="small">
                                <i className="fa-solid fa-phone text-muted me-1" aria-hidden="true" />
                                {v.phone}
                              </div>
                            )}
                            {v.email && (
                              <div className="small text-muted">
                                <i className="fa-regular fa-envelope me-1" aria-hidden="true" />
                                {v.email}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                      <td>
                        {v.asset_count > 0 ? (
                          <div>
                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                              {v.asset_count} item{v.asset_count > 1 ? 's' : ''}
                            </span>
                            <div className="text-muted small specs-preview mt-1" title={(v.purchases || []).map((p) => p.name).join(', ')}>
                              {previewItems.map((p) => p.name).join(', ')}
                              {extraCount > 0 ? ` (+${extraCount} more)` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted small">No purchases</span>
                        )}
                      </td>
                      <td className="text-nowrap">
                        <span className="fw-semibold">{v.total_units ?? 0}</span>
                      </td>
                      <td className="text-nowrap">
                        <span className="fw-semibold">{formatCurrency(v.total_spent)}</span>
                      </td>
                      <td className="text-nowrap">{formatDisplayDate(v.last_purchase_date)}</td>
                      <td className="text-end text-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-primary"
                            onClick={() => setSelectedVendor(v)}
                            title="View purchased items"
                          >
                            <i className="fa-solid fa-list me-1" aria-hidden="true" />
                            Purchases
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="btn btn-outline-secondary"
                                onClick={(e) => openEditVendorModal(v, e)}
                                title="Edit vendor"
                              >
                                <i className="fa-solid fa-pen" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-danger"
                                onClick={(e) => handleDeleteVendor(v, e)}
                                title="Delete vendor"
                              >
                                <i className="fa-solid fa-trash" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor Purchase History Detail Modal */}
      {selectedVendor && (
        <div
          className="it-product-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vendorPurchaseDetailTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedVendor(null);
          }}
        >
          <div className="it-product-modal-dialog vendor-detail-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-building" aria-hidden="true" />
                </div>
                <div>
                  <h5 id="vendorPurchaseDetailTitle" className="mb-0 fw-bold">
                    {selectedVendor.name} — Purchased Items
                  </h5>
                  <div className="text-muted small">
                    {[selectedVendor.phone, selectedVendor.email, selectedVendor.address]
                      .filter(Boolean)
                      .join(' • ') || 'All IT assets purchased from this vendor'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                onClick={() => setSelectedVendor(null)}
              />
            </div>

            <div className="it-product-modal-body">
              <div className="row g-2">
                <div className="col-6 col-md-3">
                  <div className="it-form-section py-2 px-3">
                    <div className="small text-muted">Items Purchased</div>
                    <div className="fw-bold fs-5">{selectedVendor.asset_count ?? 0}</div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="it-form-section py-2 px-3">
                    <div className="small text-muted">Total Units</div>
                    <div className="fw-bold fs-5">{selectedVendor.total_units ?? 0}</div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="it-form-section py-2 px-3">
                    <div className="small text-muted">Total Spend</div>
                    <div className="fw-bold fs-5 text-success">
                      {formatCurrency(selectedVendor.total_spent)}
                    </div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="it-form-section py-2 px-3">
                    <div className="small text-muted">Last Purchase</div>
                    <div className="fw-bold fs-6 mt-1">
                      {formatDisplayDate(selectedVendor.last_purchase_date)}
                    </div>
                  </div>
                </div>
              </div>

              {(selectedVendor.purchases || []).length === 0 ? (
                <div className="text-center text-muted py-5 border rounded">
                  <i className="fa-solid fa-box-open fa-2x mb-2 d-block opacity-50" aria-hidden="true" />
                  No IT assets have been purchased from <strong>{selectedVendor.name}</strong> yet.
                </div>
              ) : (
                <div className="table-responsive border rounded">
                  <table className="table table-hover mb-0">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Product / Asset</th>
                        <th>Category</th>
                        <th>Purchase Date</th>
                        <th>Qty</th>
                        <th>Unit Price</th>
                        <th>Total Value</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedVendor.purchases.map((p) => {
                        const statusMeta = STATUS_META[p.status] || STATUS_META.active;
                        return (
                          <tr key={p.id}>
                            <td>
                              <span className="product-code-pill">{p.product_code || `ITP-${p.id}`}</span>
                            </td>
                            <td>
                              <div className="fw-semibold">{p.name}</div>
                              {(p.brand || p.model) && (
                                <div className="text-muted small">
                                  {[p.brand, p.model].filter(Boolean).join(' • ')}
                                </div>
                              )}
                              {p.imei_number && (
                                <div className="small text-info-emphasis">
                                  <i className="fa-solid fa-mobile-screen-button me-1" aria-hidden="true" />
                                  IMEI: {p.imei_number}
                                </div>
                              )}
                              {p.pc_specs && typeof p.pc_specs === 'object' && (
                                <div className="d-flex flex-wrap gap-1 mt-1">
                                  {[
                                    ['MB', p.pc_specs.motherboard],
                                    ['CPU', p.pc_specs.processor],
                                    ['RAM', p.pc_specs.ram],
                                    ['SSD', p.pc_specs.ssd],
                                    ['HDD', p.pc_specs.hdd],
                                    ['PSU', p.pc_specs.power_supply],
                                    ['GPU', p.pc_specs.gpu],
                                    ['Case', p.pc_specs.casing],
                                  ]
                                    .filter(([, val]) => Boolean(val))
                                    .map(([lbl, val]) => (
                                      <span key={lbl} className="badge bg-body-secondary text-body border fw-normal">
                                        {lbl}: {val}
                                      </span>
                                    ))}
                                </div>
                              )}
                              {p.warranty_months != null && (
                                <div className="text-muted small">
                                  <i className="fa-solid fa-shield-halved me-1" aria-hidden="true" />
                                  {p.warranty_months} mo warranty
                                </div>
                              )}
                            </td>
                            <td>
                              <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                {p.category}
                              </span>
                            </td>
                            <td>{formatDisplayDate(p.purchase_date)}</td>
                            <td className="fw-semibold">
                              {p.quantity} <span className="text-muted fw-normal small">{p.unit || 'pcs'}</span>
                            </td>
                            <td>{formatCurrency(p.unit_price)}</td>
                            <td className="fw-semibold">{formatCurrency(p.total_price)}</td>
                            <td>
                              <span className={`badge ${statusMeta.badge}`}>{statusMeta.label}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="it-product-modal-footer justify-content-between">
              <Link to="/it-assets" className="btn btn-outline-primary">
                <i className="fa-solid fa-microchip me-1" aria-hidden="true" />
                Go to IT Asset
              </Link>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedVendor(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Vendor Modal */}
      {showVendorFormModal && canManage && (
        <div
          className="it-product-modal-backdrop master-modal-layer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vendorFormModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingVendor) setShowVendorFormModal(false);
          }}
        >
          <div className="it-product-modal-dialog master-modal-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-building" aria-hidden="true" />
                </div>
                <div>
                  <h5 id="vendorFormModalTitle" className="mb-0 fw-semibold">
                    {editingVendor ? 'Edit Vendor' : 'Add New Vendor'}
                  </h5>
                  <div className="text-muted small">Duplicate vendor names are automatically blocked</div>
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                disabled={savingVendor}
                onClick={() => setShowVendorFormModal(false)}
              />
            </div>

            <form onSubmit={handleSaveVendor} className="d-flex flex-column flex-grow-1 overflow-hidden">
              <div className="it-product-modal-body">
                <div className="row g-3">
                  <div className="col-12">
                    <label htmlFor="vendorListName" className="form-label fw-medium small mb-1">
                      Vendor / Supplier Name <span className="text-danger">*</span>
                    </label>
                    <input
                      id="vendorListName"
                      type="text"
                      className="form-control"
                      required
                      maxLength={200}
                      placeholder="e.g., Ryans Computers, Star Tech..."
                      value={vendorForm.name}
                      onChange={(e) =>
                        setVendorForm((prev) => ({ ...prev, name: e.target.value }))
                      }
                      autoFocus
                    />
                  </div>
                  <div className="col-sm-6">
                    <label htmlFor="vendorListPhone" className="form-label fw-medium small mb-1">
                      Phone
                    </label>
                    <input
                      id="vendorListPhone"
                      type="text"
                      className="form-control"
                      maxLength={60}
                      placeholder="01XXXXXXXXX"
                      value={vendorForm.phone}
                      onChange={(e) =>
                        setVendorForm((prev) => ({ ...prev, phone: e.target.value }))
                      }
                    />
                  </div>
                  <div className="col-sm-6">
                    <label htmlFor="vendorListEmail" className="form-label fw-medium small mb-1">
                      Email
                    </label>
                    <input
                      id="vendorListEmail"
                      type="email"
                      className="form-control"
                      maxLength={150}
                      placeholder="vendor@example.com"
                      value={vendorForm.email}
                      onChange={(e) =>
                        setVendorForm((prev) => ({ ...prev, email: e.target.value }))
                      }
                    />
                  </div>
                  <div className="col-12">
                    <label htmlFor="vendorListAddress" className="form-label fw-medium small mb-1">
                      Address
                    </label>
                    <input
                      id="vendorListAddress"
                      type="text"
                      className="form-control"
                      maxLength={255}
                      placeholder="Office / showroom address"
                      value={vendorForm.address}
                      onChange={(e) =>
                        setVendorForm((prev) => ({ ...prev, address: e.target.value }))
                      }
                    />
                  </div>
                  <div className="col-12">
                    <label htmlFor="vendorListNotes" className="form-label fw-medium small mb-1">
                      Notes
                    </label>
                    <textarea
                      id="vendorListNotes"
                      rows={2}
                      className="form-control"
                      maxLength={1000}
                      placeholder="Optional supplier notes..."
                      value={vendorForm.notes}
                      onChange={(e) =>
                        setVendorForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="it-product-modal-footer justify-content-end">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  disabled={savingVendor}
                  onClick={() => setShowVendorFormModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingVendor}>
                  {savingVendor ? 'Saving...' : editingVendor ? 'Update Vendor' : 'Save Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorList;
