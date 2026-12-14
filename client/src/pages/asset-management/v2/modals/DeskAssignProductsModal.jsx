import React, { useState, useEffect, useMemo } from 'react';
import { getItProducts } from '../../../../services/itProductService';
import { isAssetInStock } from '../../../../hooks/useAssetData';
import { notify } from '../../../../utils/notify';

const DeskAssignProductsModal = ({
  desk,
  allAssets = [],
  categories = [],
  onClose,
  onAssign,
}) => {
  const [sourceTab, setSourceTab] = useState('stock'); // 'stock' | 'it_catalog'
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedAssetIds, setSelectedAssetIds] = useState(() => new Set());

  const [itProducts, setItProducts] = useState([]);
  const [loadingIt, setLoadingIt] = useState(false);
  const [itQuantities, setItQuantities] = useState({});

  const [reason, setReason] = useState(`Assigned to Desk ${desk?.desk_no || ''}`.trim());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingIt(true);
    getItProducts()
      .then((res) => {
        if (!active) return;
        const available = (res?.items || []).filter(
          (p) => Number(p.quantity || 0) > 0 && p.status !== 'discontinued'
        );
        setItProducts(available);
      })
      .catch(() => {
        if (active) setItProducts([]);
      })
      .finally(() => {
        if (active) setLoadingIt(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const freeStockAssets = useMemo(
    () => allAssets.filter(isAssetInStock),
    [allAssets]
  );

  // If no free assets exist in `assets` but IT Asset catalog has stock, default to IT Asset Stock tab
  useEffect(() => {
    if (freeStockAssets.length === 0 && itProducts.length > 0) {
      setSourceTab('it_catalog');
    }
  }, [freeStockAssets.length, itProducts.length]);

  const availableStockAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return freeStockAssets.filter((a) => {
      if (categoryFilter !== 'all' && String(a.category_id || '') !== String(categoryFilter)) return false;
      if (q) {
        const hay = [
          a.asset_tag,
          a.asset_name,
          a.brand,
          a.model,
          a.serial_number,
          a.imei_number,
          a.category_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [freeStockAssets, search, categoryFilter]);

  const filteredItProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return itProducts.filter((p) => {
      if (!q) return true;
      const hay = [p.product_code, p.name, p.category, p.brand, p.model, p.imei_number]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [itProducts, search]);

  const toggleAsset = (assetId) => {
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  const setItProductQty = (prodId, maxQty, nextQtyRaw) => {
    const parsed = Math.max(0, Math.min(maxQty, parseInt(nextQtyRaw, 10) || 0));
    setItQuantities((prev) => {
      const next = { ...prev };
      if (parsed <= 0) delete next[prodId];
      else next[prodId] = parsed;
      return next;
    });
  };

  const itSelectedTotal = useMemo(
    () => Object.values(itQuantities).reduce((sum, q) => sum + Number(q || 0), 0),
    [itQuantities]
  );

  const totalSelectedCount = selectedAssetIds.size + itSelectedTotal;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (totalSelectedCount === 0) {
      notify.error('Please select at least one free stock product to assign.');
      return;
    }

    const asset_ids = Array.from(selectedAssetIds);
    const it_product_assignments = Object.entries(itQuantities)
      .filter(([, qty]) => qty > 0)
      .map(([id, quantity]) => ({ it_product_id: Number(id), quantity }));

    setSubmitting(true);
    try {
      await onAssign({ asset_ids, it_product_assignments, reason });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !submitting && onClose()}>
      <div
        className="modal-dialog"
        style={{ maxWidth: '840px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header d-flex justify-content-between align-items-center">
          <div>
            <h5 className="mb-0">
              <i className="fa-solid fa-boxes-packing text-primary me-2" />
              Assign Free Stock Products to Desk {desk?.desk_no}
            </h5>
            <small className="text-muted">
              {desk?.assigned_user_name
                ? `Employee: ${desk.assigned_user_name} (${desk.office_name})`
                : desk?.office_name}
              {' · '}Select one or multiple free items from stock (e.g., Monitor + Mobile + PC)
            </small>
          </div>
          <button type="button" className="btn-close" disabled={submitting} onClick={onClose} />
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <div className="btn-group btn-group-sm">
                <button
                  type="button"
                  className={`btn ${sourceTab === 'stock' ? 'btn-primary' : 'btn-outline-secondary'}`}
                  onClick={() => setSourceTab('stock')}
                >
                  <i className="fa-solid fa-box-open me-1" />
                  Free In-Stock Assets ({freeStockAssets.length})
                </button>
                <button
                  type="button"
                  className={`btn ${sourceTab === 'it_catalog' ? 'btn-primary' : 'btn-outline-secondary'}`}
                  onClick={() => setSourceTab('it_catalog')}
                >
                  <i className="fa-solid fa-microchip me-1" />
                  IT Asset Free Stock ({itProducts.length})
                </button>
              </div>
              <span className="badge bg-primary-subtle text-primary-emphasis fs-6">
                Selected: {totalSelectedCount}
              </span>
            </div>

            <div className="row g-2 mb-3">
              <div className={sourceTab === 'stock' ? 'col-md-7' : 'col-12'}>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Search free stock by name, tag, brand, model, serial, IMEI..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {sourceTab === 'stock' && (
                <div className="col-md-5">
                  <select
                    className="form-select form-select-sm"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                  >
                    <option value="all">All Categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {sourceTab === 'stock' ? (
              <div className="border rounded" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                {availableStockAssets.length === 0 ? (
                  <div className="text-center text-muted py-4 small">
                    No free In-Stock assets available right now. Check the &ldquo;IT Asset Free Stock&rdquo; tab or add stock first.
                  </div>
                ) : (
                  <table className="table table-hover table-sm mb-0">
                    <thead className="sticky-top bg-body">
                      <tr>
                        <th style={{ width: '38px' }}></th>
                        <th>Free Product</th>
                        <th>Tag</th>
                        <th>Category</th>
                        <th>Model / Serial / IMEI</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {availableStockAssets.map((a) => {
                        const checked = selectedAssetIds.has(a.id);
                        return (
                          <tr
                            key={a.id}
                            style={{ cursor: 'pointer' }}
                            className={checked ? 'table-primary' : ''}
                            onClick={() => toggleAsset(a.id)}
                          >
                            <td>
                              <input
                                type="checkbox"
                                className="form-check-input"
                                checked={checked}
                                onChange={() => toggleAsset(a.id)}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </td>
                            <td className="fw-medium">{a.asset_name}</td>
                            <td className="small text-muted">{a.asset_tag}</td>
                            <td>
                              <span className="badge bg-primary-subtle text-primary-emphasis">
                                {a.category_name || '—'}
                              </span>
                            </td>
                            <td className="small text-muted">
                              {[a.brand, a.model, a.serial_number, a.imei_number ? `IMEI: ${a.imei_number}` : null]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                            <td>
                              <span className="badge bg-success-subtle text-success-emphasis">In Stock</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            ) : (
              <div className="border rounded" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                {loadingIt ? (
                  <div className="text-center text-muted py-4 small">Loading IT Asset free stock...</div>
                ) : filteredItProducts.length === 0 ? (
                  <div className="text-center text-muted py-4 small">
                    No free stock available in IT Asset. Add products in the IT Asset page first.
                  </div>
                ) : (
                  <table className="table table-hover table-sm mb-0">
                    <thead className="sticky-top bg-body">
                      <tr>
                        <th>IT Asset</th>
                        <th>Category</th>
                        <th>Free Stock</th>
                        <th style={{ width: '130px' }}>Assign Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItProducts.map((p) => {
                        const qtyChosen = itQuantities[p.id] || 0;
                        return (
                          <tr key={p.id} className={qtyChosen > 0 ? 'table-primary' : ''}>
                            <td>
                              <div className="fw-medium">{p.name}</div>
                              <div className="small text-muted">
                                {p.product_code}
                                {p.brand || p.model ? ` · ${[p.brand, p.model].filter(Boolean).join(' ')}` : ''}
                                {p.imei_number ? ` · IMEI: ${p.imei_number}` : ''}
                              </div>
                              {p.pc_specs && typeof p.pc_specs === 'object' && (
                                <div className="small text-muted">
                                  {[p.pc_specs.motherboard, p.pc_specs.processor, p.pc_specs.ram, p.pc_specs.ssd, p.pc_specs.power_supply]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className="badge bg-primary-subtle text-primary-emphasis">{p.category}</span>
                            </td>
                            <td>
                              <span className="badge bg-success-subtle text-success-emphasis me-1">In Stock</span>
                              <strong>{p.quantity}</strong> {p.unit || 'pcs'}
                            </td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                max={p.quantity}
                                className="form-control form-control-sm"
                                value={qtyChosen}
                                onChange={(e) => setItProductQty(p.id, p.quantity, e.target.value)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            <div className="mt-3">
              <label className="form-label small text-muted mb-1">Assignment Note / Reason</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Workstation setup (Monitor + Mobile)"
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline-secondary btn-sm" disabled={submitting} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting || totalSelectedCount === 0}>
              {submitting ? 'Assigning...' : `Assign Selected (${totalSelectedCount})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default DeskAssignProductsModal;
