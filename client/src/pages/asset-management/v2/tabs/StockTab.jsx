import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useStock, useAssets, isAssetBooked, isAssetInStock } from '../../../../hooks/useAssetData';
import { moveAsset, assignAssetsToDesk } from '../../../../services/assetService';
import { getItProducts } from '../../../../services/itProductService';
import StockItemModal from '../modals/StockItemModal';
import BarcodeBadge from '@/components/BarcodeBadge';
import { printBarcodeCutSheet } from '@/utils/barcodePrintSheet';
import { notify } from '../../../../utils/notify';
import { confirmAction } from '../../../../utils/confirm';

const StockTab = ({ onTrackCode = null }) => {
  const [search, setSearch] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('all'); // 'all' | 'in_stock' | 'booked' | 'other'
  const [officeFilter, setOfficeFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  const [itCatalogItems, setItCatalogItems] = useState([]);
  const [itLoading, setItLoading] = useState(false);

  // Quick Assign (Book) modal for an in_stock asset or IT Asset pool item
  const [assigningTarget, setAssigningTarget] = useState(null); // { mode: 'asset' | 'it_product', item, maxQty }
  const [assignOfficeId, setAssignOfficeId] = useState('');
  const [assignDeskId, setAssignDeskId] = useState('');
  const [assignQty, setAssignQty] = useState(1);
  const [assignReason, setAssignReason] = useState('');
  const [moving, setMoving] = useState(false);

  const {
    items: spareStockItems,
    categories,
    offices,
    desks,
    vendors,
    loading: stockLoading,
    createItem,
    updateItem,
    refetch: refetchStock,
  } = useStock();

  const {
    allItems: allAssets,
    loading: assetsLoading,
    refetch: refetchAssets,
  } = useAssets('', {});

  const fetchItCatalog = useCallback(async () => {
    setItLoading(true);
    try {
      const res = await getItProducts();
      setItCatalogItems(Array.isArray(res?.items) ? res.items : []);
    } catch {
      setItCatalogItems([]);
    } finally {
      setItLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItCatalog();
  }, [fetchItCatalog]);

  const loading = stockLoading || assetsLoading || itLoading;

  // Unified Stock List:
  // 1) Registered Assets -> Free ('In Stock') vs Assigned ('Booked')
  // 2) Free IT Asset Pool (it_products with qty > 0) -> 'In Stock'
  // 3) Spare/Consumable Stock Items -> Free ('In Stock') vs Reserved/Desk ('Booked')
  const unifiedRows = useMemo(() => {
    const assetRows = allAssets.map((a) => {
      const booked = isAssetBooked(a);
      const inStock = isAssetInStock(a);
      const stateKey = booked ? 'booked' : inStock ? 'in_stock' : 'other';
      const holderName = a.assigned_user_name || a.desk_occupant_name || a.desk_label || null;
      const locationText = [a.office_name, a.desk_no ? `Desk ${a.desk_no}` : null].filter(Boolean).join(' · ') || 'Free in Store';

      return {
        uid: `asset-${a.id}`,
        sourceType: 'asset',
        raw: a,
        name: a.asset_name,
        code: a.tracking_code || a.asset_tag,
        deskCode: a.desk_code || null,
        category: a.category_name || '—',
        specs: [a.brand, a.model, a.serial_number ? `S/N: ${a.serial_number}` : null, a.imei_number ? `IMEI: ${a.imei_number}` : null]
          .filter(Boolean)
          .join(' · '),
        office_id: a.office_id,
        office_name: a.office_name || '—',
        bookedBy: booked ? (holderName ? `${holderName} (${locationText})` : locationText) : 'Free / Ready to Assign',
        qty: 1,
        unit: 'pcs',
        value: Number(a.purchase_price || 0),
        stateKey,
        stateLabel: booked ? 'Booked' : inStock ? 'In Stock' : String(a.status || 'other').replace('_', ' '),
      };
    });

    const itPoolRows = itCatalogItems
      .filter((p) => Number(p.quantity || 0) > 0 && p.status !== 'discontinued')
      .map((p) => {
        const pcSummary = p.pc_specs && typeof p.pc_specs === 'object'
          ? [p.pc_specs.processor, p.pc_specs.motherboard, p.pc_specs.ram, p.pc_specs.ssd, p.pc_specs.power_supply]
              .filter(Boolean)
              .join(' / ')
          : null;
        return {
          uid: `itprod-${p.id}`,
          sourceType: 'it_product',
          raw: p,
          name: p.name,
          code: p.product_code || `ITP-${p.id}`,
          category: p.category || 'IT Asset',
          specs: [
            p.brand,
            p.model,
            p.imei_number ? `IMEI: ${p.imei_number}` : null,
            pcSummary,
            p.vendor ? `Vendor: ${p.vendor}` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          office_id: null,
          office_name: 'IT Asset Store',
          bookedBy: 'Free in IT Asset Stock',
          qty: Number(p.quantity || 0),
          unit: p.unit || 'pcs',
          value: Number(p.quantity || 0) * Number(p.unit_price || 0),
          stateKey: 'in_stock',
          stateLabel: 'In Stock',
        };
      });

    const stockRows = spareStockItems.map((s) => {
      const qty = Number(s.quantity_on_hand || 0);
      const isReserved = s.status === 'reserved' || Boolean(s.desk_id);
      const stateKey = qty <= 0 ? 'other' : isReserved ? 'booked' : 'in_stock';
      const locationText = [s.office_name, s.desk_no ? `Desk ${s.desk_no}` : null].filter(Boolean).join(' · ') || 'Store';

      return {
        uid: `stock-${s.id}`,
        sourceType: 'spare',
        raw: s,
        name: s.item_name,
        code: s.item_code,
        category: s.category_name || 'Spare / Consumable',
        specs: [s.vendor_name, s.serial_number ? `S/N: ${s.serial_number}` : null].filter(Boolean).join(' · '),
        office_id: s.office_id,
        office_name: s.office_name || '—',
        bookedBy: isReserved ? locationText : qty > 0 ? `Free in ${locationText}` : 'Out of Stock',
        qty,
        unit: 'pcs',
        value: qty * Number(s.unit_price || 0),
        stateKey,
        stateLabel: qty <= 0 ? 'Out of Stock' : isReserved ? 'Booked' : 'In Stock',
      };
    });

    return [...itPoolRows, ...assetRows, ...stockRows];
  }, [allAssets, itCatalogItems, spareStockItems]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedRows.filter((row) => {
      if (availabilityFilter !== 'all' && row.stateKey !== availabilityFilter) return false;
      if (officeFilter !== 'all' && String(row.office_id || '') !== String(officeFilter)) return false;
      if (q) {
        const hay = `${row.name} ${row.code} ${row.deskCode || ''} ${row.category} ${row.specs} ${row.bookedBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedRows, availabilityFilter, officeFilter, search]);

  const stats = useMemo(() => {
    const total = unifiedRows.length;
    const inStock = unifiedRows.filter((r) => r.stateKey === 'in_stock').length;
    const booked = unifiedRows.filter((r) => r.stateKey === 'booked').length;
    const totalValue = unifiedRows.reduce((sum, r) => sum + r.value, 0);
    return { total, inStock, booked, totalValue };
  }, [unifiedRows]);

  const handleSubmitStockModal = async (formData) => {
    if (editingItem) await updateItem(editingItem.id, formData);
    else await createItem(formData);
    setShowModal(false);
    setEditingItem(null);
    notify.success(editingItem ? 'Stock item updated' : 'Stock item added');
  };

  const openBookAssetModal = (asset) => {
    setAssigningTarget({ mode: 'asset', item: asset, maxQty: 1 });
    setAssignOfficeId(asset.office_id || (offices[0]?.id ?? ''));
    setAssignDeskId('');
    setAssignQty(1);
    setAssignReason('Assigned from Stock');
  };

  const openBookItProductModal = (prod) => {
    setAssigningTarget({ mode: 'it_product', item: prod, maxQty: Number(prod.quantity || 1) });
    setAssignOfficeId(offices[0]?.id ?? '');
    setAssignDeskId('');
    setAssignQty(1);
    setAssignReason('Assigned from IT Asset Stock');
  };

  const handleConfirmBook = async (e) => {
    e.preventDefault();
    if (!assigningTarget || !assignDeskId) {
      notify.error('Please select a target desk to book this item.');
      return;
    }
    setMoving(true);
    try {
      if (assigningTarget.mode === 'asset') {
        await moveAsset(assigningTarget.item.id, {
          to_office_id: assignOfficeId || null,
          to_desk_id: assignDeskId,
          reason: assignReason || 'Assigned from Stock',
        });
        notify.success(`${assigningTarget.item.asset_name} marked as Booked`);
      } else {
        await assignAssetsToDesk(assignDeskId, {
          it_product_assignments: [
            { it_product_id: assigningTarget.item.id, quantity: assignQty },
          ],
          reason: assignReason || 'Assigned from IT Asset Stock',
        });
        notify.success(`${assignQty} × ${assigningTarget.item.name} booked to desk`);
      }
      await Promise.all([refetchAssets(), refetchStock(), fetchItCatalog()]);
      setAssigningTarget(null);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to assign item');
    } finally {
      setMoving(false);
    }
  };

  const handleReturnToStock = async (asset) => {
    const ok = await confirmAction({
      title: 'Return Asset to Stock?',
      text: `Unassign "${asset.asset_name}" (${asset.asset_tag}) and mark it as free In Stock?`,
      confirmText: 'Return to Stock',
    });
    if (!ok) return;
    try {
      await moveAsset(asset.id, {
        to_office_id: asset.office_id || null,
        to_desk_id: null,
        assigned_user_id: null,
        reason: 'Returned to Store (In Stock)',
      });
      await Promise.all([refetchAssets(), refetchStock(), fetchItCatalog()]);
      notify.success(`${asset.asset_name} is now In Stock`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to return asset');
    }
  };

  const renderAvailabilityBadge = (row) => {
    if (row.stateKey === 'in_stock') {
      return (
        <span className="badge bg-success-subtle text-success-emphasis">
          <i className="fa-solid fa-circle-check me-1" />
          In Stock
        </span>
      );
    }
    if (row.stateKey === 'booked') {
      return (
        <span className="badge bg-warning-subtle text-warning-emphasis">
          <i className="fa-solid fa-lock me-1" />
          Booked
        </span>
      );
    }
    return <span className="badge bg-secondary-subtle text-secondary-emphasis">{row.stateLabel}</span>;
  };

  const desksForAssignOffice = useMemo(() => {
    if (!assignOfficeId) return desks;
    return desks.filter((d) => String(d.office_id) === String(assignOfficeId));
  }, [desks, assignOfficeId]);

  return (
    <div className="asset-management-v2">
      <div className="row g-3 mb-3">
        {[
          { label: 'Total Stock', value: stats.total, icon: 'fa-boxes-stacked', color: 'primary' },
          { label: 'In Stock', value: stats.inStock, icon: 'fa-box-open', color: 'success' },
          { label: 'Booked', value: stats.booked, icon: 'fa-user-lock', color: 'warning' },
          { label: 'Stock Value', value: `৳${stats.totalValue.toLocaleString()}`, icon: 'fa-taka-sign', color: 'info' },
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
            <h5 className="mb-0">Stock Inventory</h5>
            <span className="badge bg-success-subtle text-success-emphasis">{stats.inStock} In Stock</span>
            <span className="badge bg-primary-subtle text-primary-emphasis">{stats.booked} Booked</span>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              disabled={filteredRows.filter((r) => Boolean(r.code)).length === 0}
              onClick={() => {
                const printable = filteredRows.filter((r) => Boolean(r.code));
                printBarcodeCutSheet({
                  sheetTitle: 'Stock Inventory — All Asset Barcodes',
                  sheetSubtitle: '1-page cut-out sheet · Cut along dashed lines to stick on each product',
                  items: printable.map((r) => ({
                    code: r.code,
                    publicId: r.raw?.public_id,
                    title: r.name,
                    category: r.category,
                    subtitle: r.availabilityLabel || 'Stock',
                  })),
                });
              }}
              title="Print all listed stock barcodes on 1 cut-out A4 sheet"
            >
              <i className="fa-solid fa-print me-1" /> Print All Barcodes ({filteredRows.filter((r) => Boolean(r.code)).length})
            </button>
            <button
              className="btn btn-outline-secondary btn-sm"
              onClick={() => {
                refetchAssets();
                refetchStock();
                fetchItCatalog();
              }}
              disabled={loading}
            >
              <i className="fa-solid fa-arrow-rotate-right me-1" /> Refresh
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingItem(null);
                setShowModal(true);
              }}
            >
              <i className="fa-solid fa-plus me-1" /> Add Spare Stock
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
                placeholder="Item name, tag, employee, serial, IMEI..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="col-md-5">
              <label className="form-label small text-muted mb-1">Availability</label>
              <div className="d-flex flex-wrap gap-1">
                {[
                  { key: 'all', label: `All (${stats.total})` },
                  { key: 'in_stock', label: `In Stock (${stats.inStock})` },
                  { key: 'booked', label: `Booked (${stats.booked})` },
                  { key: 'other', label: 'Other / Retired' },
                ].map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className={`btn btn-sm ${availabilityFilter === pill.key ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setAvailabilityFilter(pill.key)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="col-md-3">
              <label className="form-label small text-muted mb-1">Office</label>
              <select className="form-select form-select-sm" value={officeFilter} onChange={(e) => setOfficeFilter(e.target.value)}>
                <option value="all">All Offices</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="table-responsive">
          <table className="table table-hover mb-0">
            <thead>
              <tr>
                <th>Product</th>
                <th>Code</th>
                <th>Category</th>
                <th>Status</th>
                <th>Location</th>
                <th>Qty</th>
                <th>Value</th>
                <th className="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="8" className="loading-state">
                    <div className="spinner-border spinner-border-sm" />
                    <span>Loading stock list...</span>
                  </td>
                </tr>
              )}
              {!loading && filteredRows.length === 0 && (
                <tr>
                  <td colSpan="8" className="empty-state">
                    <i className="fa-solid fa-box" />
                    <p>No stock items found</p>
                  </td>
                </tr>
              )}
              {filteredRows.map((row) => (
                <tr
                  key={row.uid}
                  style={{ cursor: row.sourceType !== 'spare' && row.code && onTrackCode ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (row.sourceType !== 'spare' && row.code && onTrackCode) {
                      onTrackCode(row.code);
                    }
                  }}
                >
                  <td>
                    <div className="fw-medium">{row.name}</div>
                    {row.specs && <div className="small text-muted">{row.specs}</div>}
                  </td>
                  <td>
                    {row.code ? (
                      <BarcodeBadge
                        code={row.code}
                        publicId={row.raw?.public_id}
                        title={row.name}
                        subtitle={row.category}
                        variant="table"
                        height={15}
                        onTrack={row.sourceType === 'spare' ? null : onTrackCode}
                      />
                    ) : (
                      <span className="text-muted small">—</span>
                    )}
                  </td>
                  <td>
                    <span className="badge bg-primary-subtle text-primary-emphasis">{row.category}</span>
                  </td>
                  <td>{renderAvailabilityBadge(row)}</td>
                  <td className="small">
                    <div>{row.bookedBy}</div>
                    {row.deskCode && (
                      <div className="mt-1">
                        <BarcodeBadge code={row.deskCode} variant="pill" onTrack={onTrackCode} />
                      </div>
                    )}
                  </td>
                  <td className="text-nowrap">
                    <strong>{row.qty}</strong> <span className="text-muted small">{row.unit}</span>
                  </td>
                  <td className="text-nowrap">৳{row.value.toLocaleString()}</td>
                  <td className="text-end text-nowrap" onClick={(e) => e.stopPropagation()}>
                    {row.sourceType !== 'spare' && row.code && onTrackCode && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-info me-1"
                        onClick={() => onTrackCode(row.code)}
                        title="View overall details popup"
                      >
                        <i className="fa-solid fa-eye" />
                      </button>
                    )}
                    {row.sourceType === 'spare' ? (
                      <button
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => {
                          setEditingItem(row.raw);
                          setShowModal(true);
                        }}
                      >
                        <i className="fa-solid fa-pen me-1" /> Edit
                      </button>
                    ) : row.sourceType === 'it_product' ? (
                      <button className="btn btn-sm btn-outline-success" onClick={() => openBookItProductModal(row.raw)}>
                        <i className="fa-solid fa-user-plus me-1" /> Assign
                      </button>
                    ) : row.stateKey === 'in_stock' ? (
                      <button className="btn btn-sm btn-outline-success" onClick={() => openBookAssetModal(row.raw)}>
                        <i className="fa-solid fa-user-plus me-1" /> Assign
                      </button>
                    ) : row.stateKey === 'booked' ? (
                      <button className="btn btn-sm btn-outline-secondary" onClick={() => handleReturnToStock(row.raw)}>
                        <i className="fa-solid fa-rotate-left me-1" /> Release
                      </button>
                    ) : (
                      <span className="text-muted small">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <StockItemModal
          item={editingItem}
          categories={categories}
          offices={offices}
          desks={desks}
          vendors={vendors}
          onClose={() => {
            setShowModal(false);
            setEditingItem(null);
          }}
          onSubmit={handleSubmitStockModal}
        />
      )}

      {assigningTarget && (
        <div className="modal-overlay" onClick={() => !moving && setAssigningTarget(null)}>
          <div className="modal-dialog" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h5 className="mb-0">Book / Assign Stock to Desk</h5>
              <button type="button" className="btn-close" disabled={moving} onClick={() => setAssigningTarget(null)} />
            </div>
            <form onSubmit={handleConfirmBook}>
              <div className="modal-body">
                <p className="small text-muted mb-3">
                  Assigning{' '}
                  <strong>
                    {assigningTarget.mode === 'asset'
                      ? assigningTarget.item.asset_name
                      : assigningTarget.item.name}
                  </strong>{' '}
                  will mark it as <strong>Booked</strong>.
                </p>
                <div className="mb-3">
                  <label className="form-label small text-muted">Office</label>
                  <select
                    className="form-select form-select-sm"
                    value={assignOfficeId}
                    onChange={(e) => {
                      setAssignOfficeId(e.target.value);
                      setAssignDeskId('');
                    }}
                  >
                    <option value="">All Offices</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label small text-muted">Target Desk &amp; Employee *</label>
                  <select className="form-select form-select-sm" required value={assignDeskId} onChange={(e) => setAssignDeskId(e.target.value)}>
                    <option value="">Select Desk</option>
                    {desksForAssignOffice.map((d) => (
                      <option key={d.id} value={d.id}>
                        Desk {d.desk_no}
                        {d.assigned_user_name ? ` — ${d.assigned_user_name}` : d.desk_label ? ` — ${d.desk_label}` : ' (Open)'}
                      </option>
                    ))}
                  </select>
                </div>
                {assigningTarget.mode === 'it_product' && (
                  <div className="mb-3">
                    <label className="form-label small text-muted">
                      Quantity (Available: {assigningTarget.maxQty})
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={assigningTarget.maxQty}
                      className="form-control form-control-sm"
                      required
                      value={assignQty}
                      onChange={(e) =>
                        setAssignQty(
                          Math.max(1, Math.min(assigningTarget.maxQty, parseInt(e.target.value, 10) || 1))
                        )
                      }
                    />
                  </div>
                )}
                <div className="mb-2">
                  <label className="form-label small text-muted">Reason / Notes</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={assignReason}
                    onChange={(e) => setAssignReason(e.target.value)}
                    placeholder="e.g., Issued to employee"
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary btn-sm" disabled={moving} onClick={() => setAssigningTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={moving}>
                  {moving ? 'Booking...' : 'Confirm Book'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockTab;
