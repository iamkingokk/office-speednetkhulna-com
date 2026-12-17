import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useAssets, useDesks } from '../../../../hooks/useAssetData';
import { assignAssetsToDesk, moveAsset } from '../../../../services/assetService';
import DeskFormModal from '../modals/DeskFormModal';
import AssetFormModal from '../modals/AssetFormModal';
import DeskAssignProductsModal from '../modals/DeskAssignProductsModal';
import PcConfigModal from '../modals/PcConfigModal';
import BarcodeBadge from '@/components/BarcodeBadge';
import { printBarcodeCutSheet } from '@/utils/barcodePrintSheet';
import { confirmAction } from '../../../../utils/confirm';
import { notify } from '../../../../utils/notify';

const isPcAsset = (asset) => {
  const hay = `${asset.category_name || ''} ${asset.asset_name || ''} ${asset.asset_tag || ''}`.toLowerCase();
  return /\b(pc|desktop|laptop|workstation|computer|server)\b/.test(hay) || hay.startsWith('pc-');
};

const isComponentAsset = (asset) => {
  const cat = String(asset.category_name || '').toLowerCase();
  return ['processor', 'ram', 'motherboard', 'storage'].includes(cat);
};

const getAssetVisual = (asset) => {
  const haystack = `${asset.asset_name || ''} ${asset.category_name || ''}`.toLowerCase();
  if (haystack.includes('mobile') || haystack.includes('phone')) {
    return { icon: 'fa-mobile-screen-button', label: asset.category_name || 'Mobile', tone: 'info' };
  }
  if (haystack.includes('monitor') || haystack.includes('display') || haystack.includes('screen')) {
    return { icon: 'fa-display', label: asset.category_name || 'Monitor', tone: 'primary' };
  }
  if (haystack.includes('ssd') || haystack.includes('hard drive') || haystack.includes('storage')) {
    return { icon: 'fa-hdd', label: asset.category_name || 'Storage', tone: 'info' };
  }
  if (haystack.includes('processor') || haystack.includes('cpu') || haystack.includes('microchip')) {
    return { icon: 'fa-microchip', label: asset.category_name || 'Processor', tone: 'warning' };
  }
  if (haystack.includes('motherboard')) {
    return { icon: 'fa-server', label: asset.category_name || 'Motherboard', tone: 'secondary' };
  }
  if (haystack.includes('laptop') || haystack.includes('notebook')) {
    return { icon: 'fa-laptop', label: asset.category_name || 'Laptop', tone: 'success' };
  }
  if (haystack.includes('printer')) {
    return { icon: 'fa-print', label: asset.category_name || 'Printer', tone: 'secondary' };
  }
  if (haystack.includes('keyboard')) {
    return { icon: 'fa-keyboard', label: asset.category_name || 'Keyboard', tone: 'purple' };
  }
  if (haystack.includes('mouse')) {
    return { icon: 'fa-computer-mouse', label: asset.category_name || 'Mouse', tone: 'danger' };
  }
  if (haystack.includes('router') || haystack.includes('switch') || haystack.includes('network')) {
    return { icon: 'fa-network-wired', label: asset.category_name || 'Network', tone: 'indigo' };
  }
  return { icon: 'fa-box-archive', label: asset.category_name || 'Asset', tone: 'primary' };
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

const parseDeskSortTuple = (deskNo) => {
  const raw = String(deskNo || '').trim();
  const m = raw.match(/^(\d+)(.*)$/);
  if (!m) return [Number.MAX_SAFE_INTEGER, raw];
  return [parseInt(m[1], 10), m[2] || ''];
};

const getInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const DesksTab = ({ focusedDeskId = null, onTrackCode = null }) => {
  const [search, setSearch] = useState('');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [floorFilter, setFloorFilter] = useState('all');
  const [occupancyFilter, setOccupancyFilter] = useState('all');
  const [selectedDeskId, setSelectedDeskId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editingDesk, setEditingDesk] = useState(null);

  const [editingAsset, setEditingAsset] = useState(null);
  const [submittingAsset, setSubmittingAsset] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [configPcAsset, setConfigPcAsset] = useState(null);

  const {
    allItems: allAssets,
    categories,
    vendors,
    update: updateAssetItem,
    refetch: refetchAssets,
  } = useAssets('', {});
  const { items: desks, offices, users, update, create, refetch: refetchDesks } = useDesks();

  // Strict serial desk order starting from Desk 1 (1, 2, 3, ..., 13, 13N, ..., 26, 27, 28, 29, 30)
  const sortedDesks = useMemo(() => {
    return [...desks].sort((a, b) => {
      const [aNum, aSuf] = parseDeskSortTuple(a.desk_no);
      const [bNum, bSuf] = parseDeskSortTuple(b.desk_no);
      if (aNum !== bNum) return aNum - bNum;
      const sufCmp = aSuf.localeCompare(bSuf);
      if (sufCmp !== 0) return sufCmp;
      return String(a.office_name || '').localeCompare(String(b.office_name || ''));
    });
  }, [desks]);

  const getAssetsForDesk = useCallback((desk) => {
    if (!desk) return [];
    return allAssets.filter(
      (a) =>
        String(a.desk_id) === String(desk.id) ||
        (!a.desk_id && desk.assigned_user_id && String(a.assigned_user_id) === String(desk.assigned_user_id))
    );
  }, [allAssets]);

  const filteredDesks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sortedDesks.filter((desk) => {
      if (officeFilter !== 'all' && String(desk.office_id) !== String(officeFilter)) return false;
      const floor = desk.floor_label || 'Main Area';
      if (floorFilter !== 'all' && floor !== floorFilter) return false;
      const hasOccupant = Boolean(desk.assigned_user_id);
      if (occupancyFilter === 'assigned' && !hasOccupant) return false;
      if (occupancyFilter === 'open' && hasOccupant) return false;

      if (query) {
        const deskItems = getAssetsForDesk(desk);
        const haystack = [
          desk.desk_no,
          desk.desk_code,
          desk.desk_label,
          desk.office_name,
          desk.assigned_user_name,
          desk.assigned_user_designation,
          desk.assigned_user_department,
          desk.official_email,
          desk.floor_label,
          ...deskItems.map((a) => `${a.tracking_code || ''} ${a.asset_tag} ${a.asset_name} ${a.brand} ${a.model} ${a.serial_number} ${a.imei_number}`),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [sortedDesks, search, officeFilter, floorFilter, occupancyFilter, getAssetsForDesk]);

  useEffect(() => {
    if (focusedDeskId) {
      setSelectedDeskId(focusedDeskId);
    }
  }, [focusedDeskId]);

  useEffect(() => {
    if (!filteredDesks.length) {
      setSelectedDeskId(null);
      return;
    }
    if (!selectedDeskId || !filteredDesks.some((d) => String(d.id) === String(selectedDeskId))) {
      setSelectedDeskId(filteredDesks[0].id);
    }
  }, [filteredDesks, selectedDeskId]);

  const selectedDesk = useMemo(
    () => filteredDesks.find((d) => String(d.id) === String(selectedDeskId)) || null,
    [filteredDesks, selectedDeskId]
  );

  const floorOptions = useMemo(() => {
    const set = new Set();
    desks.forEach((d) => set.add(d.floor_label || 'Main Area'));
    return Array.from(set).sort();
  }, [desks]);

  const deskAssets = useMemo(() => getAssetsForDesk(selectedDesk), [getAssetsForDesk, selectedDesk]);

  // Sibling hardware component assets on the same desk (for desks where CPU/MB/RAM/SSD are stored as separate assets)
  const deskComponentAssets = useMemo(
    () => deskAssets.filter(isComponentAsset),
    [deskAssets]
  );

  const stats = useMemo(
    () => ({
      total: filteredDesks.length,
      assigned: filteredDesks.filter((d) => d.assigned_user_id).length,
      open: filteredDesks.filter((d) => !d.assigned_user_id).length,
    }),
    [filteredDesks]
  );

  const handleEditDesk = (desk) => {
    setEditingDesk(desk);
    setShowModal(true);
  };

  const handleAddDesk = () => {
    setEditingDesk(null);
    setShowModal(true);
  };

  const handleSubmit = async (formData) => {
    if (editingDesk) {
      await update(editingDesk.id, formData);
      notify.success('Desk updated');
    } else {
      await create(formData);
      notify.success('Desk created');
    }
    setShowModal(false);
    setEditingDesk(null);
    refetchAssets();
  };

  const handleSaveEditedAsset = async (formData) => {
    if (!editingAsset) return;
    setSubmittingAsset(true);
    try {
      await updateAssetItem(editingAsset.id, formData);
      await refetchDesks();
      notify.success('Asset updated');
      setEditingAsset(null);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to update asset');
    } finally {
      setSubmittingAsset(false);
    }
  };

  const handleBulkAssignProducts = async (payload) => {
    if (!selectedDesk) return;
    try {
      const res = await assignAssetsToDesk(selectedDesk.id, payload);
      await Promise.all([refetchAssets(), refetchDesks()]);
      notify.success(`${res.assigned_count || 1} product(s) assigned to Desk ${selectedDesk.desk_no}`);
      setShowAssignModal(false);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to assign products to desk');
    }
  };

  const handleReleaseFromDesk = async (asset) => {
    const ok = await confirmAction({
      title: 'Release Product from Desk?',
      text: `Unassign "${asset.asset_name}" (${asset.asset_tag}) from Desk ${selectedDesk?.desk_no} and return it to In Stock?`,
      confirmText: 'Release to Stock',
    });
    if (!ok) return;
    try {
      await moveAsset(asset.id, {
        to_office_id: selectedDesk?.office_id || null,
        to_desk_id: null,
        assigned_user_id: null,
        reason: `Released from Desk ${selectedDesk?.desk_no} back to Stock`,
      });
      await Promise.all([refetchAssets(), refetchDesks()]);
      notify.success(`${asset.asset_name} returned to In Stock`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to release asset');
    }
  };

  return (
    <div className="asset-management-v2">
      <div className="row g-3">
        <div className="col-xl-7">
          <div className="card h-100 desk-map-panel">
            <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div className="d-flex align-items-center gap-2">
                <h5 className="mb-0">Desks</h5>
                <span className="badge bg-success-subtle text-success-emphasis">{stats.assigned} assigned</span>
                <span className="badge bg-secondary-subtle text-secondary-emphasis">{stats.open} open</span>
              </div>
              <button className="btn btn-primary btn-sm" onClick={handleAddDesk}>
                <i className="fa-solid fa-plus me-1" /> Add Desk
              </button>
            </div>
            <div className="card-body border-bottom">
              <div className="row g-2 align-items-end">
                <div className="col-md-4">
                  <label className="form-label small text-muted mb-1">Search</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Desk, employee, or asset..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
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
                <div className="col-md-3">
                  <label className="form-label small text-muted mb-1">Floor</label>
                  <select className="form-select form-select-sm" value={floorFilter} onChange={(e) => setFloorFilter(e.target.value)}>
                    <option value="all">All Floors</option>
                    {floorOptions.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-md-2">
                  <label className="form-label small text-muted mb-1">Status</label>
                  <select className="form-select form-select-sm" value={occupancyFilter} onChange={(e) => setOccupancyFilter(e.target.value)}>
                    <option value="all">All</option>
                    <option value="assigned">Assigned</option>
                    <option value="open">Open</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="card-body p-0">
              {filteredDesks.length === 0 ? (
                <div className="empty-state p-4">
                  <i className="fa-solid fa-table-cells-large" />
                  <p>No desks found</p>
                </div>
              ) : (
                <div className="desk-grid p-3">
                  {filteredDesks.map((desk) => {
                    const hasOccupant = Boolean(desk.assigned_user_id);
                    const isSelected = selectedDesk && String(selectedDesk.id) === String(desk.id);
                    const liveAssetList = getAssetsForDesk(desk);
                    const liveCount = liveAssetList.length || desk.asset_count || 0;
                    const deskCode = desk.desk_code || `SN-DSK-${String(desk.id).padStart(3, '0')}`;
                    const initials = getInitials(desk.assigned_user_name);

                    return (
                      <button
                        key={desk.id}
                        type="button"
                        className={`desk-card ${hasOccupant ? 'is-assigned' : 'is-open'} ${isSelected ? 'selected' : ''}`}
                        onClick={() => setSelectedDeskId(desk.id)}
                      >
                        <div>
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <span className="desk-number">Desk {desk.desk_no}</span>
                            <span className={`desk-status ${hasOccupant ? 'assigned' : 'open'}`}>
                              {hasOccupant ? 'Assigned' : 'Open'}
                            </span>
                          </div>
                          <div className="desk-occupant">
                            <span className={`desk-avatar-dot ${hasOccupant ? '' : 'is-open'}`}>
                              {initials || <i className="fa-solid fa-chair" />}
                            </span>
                            <span className="text-truncate">{desk.assigned_user_name || desk.desk_label || 'Unassigned'}</span>
                          </div>
                          <div className="desk-meta">
                            {[
                              desk.assigned_user_designation || (hasOccupant ? null : 'Available Desk'),
                              desk.office_name,
                              desk.floor_label,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <div className="desk-stats">
                          <span className="desk-code-mini">{deskCode}</span>
                          <div className="d-flex align-items-center gap-1">
                            <span>
                              <i className="fa-solid fa-laptop me-1" />
                              {liveCount}
                            </span>
                            <span>{desk.stock_count || 0} stock</span>
                            {Number(desk.issue_count || 0) > 0 && (
                              <span className="text-danger">{desk.issue_count}!</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="col-xl-5">
          <div className="card desk-detail-panel">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
              <h5 className="mb-0 text-nowrap">Desk Details</h5>
              {selectedDesk && (
                <div className="d-flex gap-1 flex-nowrap">
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => setShowAssignModal(true)}
                    title="Assign one or multiple products to this desk"
                  >
                    <i className="fa-solid fa-plus me-1" /> Assign Products
                  </button>
                  <button className="btn btn-outline-primary btn-sm" onClick={() => handleEditDesk(selectedDesk)}>
                    <i className="fa-solid fa-pen me-1" /> Edit
                  </button>
                </div>
              )}
            </div>
            <div className="card-body">
              {selectedDesk ? (
                <div className="desk-detail-shell">
                  <div className="desk-detail-hero desk-detail-hero-strong">
                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start gap-3">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                          <span className="desk-detail-kicker mb-0">
                            {selectedDesk.office_name} · {selectedDesk.floor_label || 'Main Area'}
                          </span>
                          <span className={`badge ${selectedDesk.assigned_user_id ? 'bg-success-subtle text-success-emphasis' : 'bg-secondary-subtle text-secondary-emphasis'}`}>
                            {selectedDesk.assigned_user_id ? 'Assigned' : 'Open Desk'}
                          </span>
                        </div>
                        <div className="desk-detail-title mb-2">
                          Desk {selectedDesk.desk_no}
                          {selectedDesk.desk_label ? ` · ${selectedDesk.desk_label}` : ''}
                        </div>
                        <div className="desk-summary-meta mt-0">
                          <div className="desk-summary-meta-item">
                            <i className="fa-solid fa-user" />
                            <span>
                              <strong>{selectedDesk.assigned_user_name || 'Unassigned'}</strong>
                              {selectedDesk.assigned_user_designation ? ` · ${selectedDesk.assigned_user_designation}` : ''}
                            </span>
                          </div>
                          {selectedDesk.assigned_user_department && (
                            <div className="desk-summary-meta-item">
                              <i className="fa-solid fa-sitemap" />
                              <span>{selectedDesk.assigned_user_department}</span>
                            </div>
                          )}
                          <div className="desk-summary-meta-item">
                            <i className="fa-solid fa-envelope" />
                            <span>{selectedDesk.official_email || selectedDesk.assigned_user_email || 'No official email'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex-shrink-0">
                        <BarcodeBadge
                          code={selectedDesk.desk_code || `SN-DSK-${String(selectedDesk.id).padStart(3, '0')}`}
                          publicId={selectedDesk.public_id}
                          title={`Desk ${selectedDesk.desk_no}`}
                          subtitle={selectedDesk.office_name}
                          contactInfo={{
                            name: selectedDesk.assigned_user_name || 'Unassigned',
                            designation: selectedDesk.assigned_user_designation || '',
                            phone: selectedDesk.assigned_user_phone || '',
                            email: selectedDesk.official_email || selectedDesk.assigned_user_email || '',
                          }}
                          variant="compact"
                          height={28}
                          onTrack={onTrackCode}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="desk-summary-card">
                    <div className="desk-summary-row">
                      <div>
                        <div className="desk-summary-value">{deskAssets.length}</div>
                        <div className="desk-summary-label">Assets</div>
                      </div>
                      <div>
                        <div className="desk-summary-value">{selectedDesk.stock_count || 0}</div>
                        <div className="desk-summary-label">Stock</div>
                      </div>
                      <div>
                        <div className="desk-summary-value text-danger">{selectedDesk.issue_count || 0}</div>
                        <div className="desk-summary-label">Issues</div>
                      </div>
                    </div>
                  </div>

                  <div className="desk-assets-panel">
                    <div className="desk-assets-panel-header d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                      <h6 className="mb-0">
                        <i className="fa-solid fa-laptop text-primary me-1" />
                        Assigned Products ({deskAssets.length})
                      </h6>
                      <div className="d-flex align-items-center gap-2">
                        {deskAssets.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                            onClick={() =>
                              printBarcodeCutSheet({
                                sheetTitle: `Desk ${selectedDesk.desk_no} — All Asset Barcodes`,
                                sheetSubtitle: `${selectedDesk.office_name || 'Office'} · Cut along dashed lines to label each item`,
                                items: deskAssets.map((a) => ({
                                  code: a.tracking_code || a.asset_tag,
                                  publicId: a.public_id,
                                  title: a.asset_name,
                                  category: a.category_name || 'Asset',
                                  subtitle: `Desk ${selectedDesk.desk_no}${a.brand ? ` · ${a.brand}` : ''}`,
                                })),
                              })
                            }
                            title="Print all assigned asset barcodes on 1 cut-out A4 page"
                          >
                            <i className="fa-solid fa-print me-1" />
                            Print All Assets
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm py-0 px-2"
                          onClick={() => setShowAssignModal(true)}
                        >
                          + Assign from Stock
                        </button>
                      </div>
                    </div>

                    {deskAssets.length > 0 ? (
                      <div className="d-flex flex-column gap-2">
                        {deskAssets.map((asset) => {
                          const visual = getAssetVisual(asset);
                          const pcFlag = isPcAsset(asset);
                          const activeComponents = Array.isArray(asset.components) ? asset.components : [];
                          const fallbackSiblingParts =
                            pcFlag && activeComponents.length === 0 ? deskComponentAssets : [];

                          return (
                            <div key={asset.id} className="desk-asset-detail-card">
                              <div className="d-flex justify-content-between align-items-start gap-2">
                                <div className="d-flex align-items-start gap-2">
                                  <div className={`bg-${visual.tone === 'purple' || visual.tone === 'indigo' ? 'primary' : visual.tone}-subtle text-${visual.tone === 'purple' || visual.tone === 'indigo' ? 'primary' : visual.tone} rounded-2 p-2`}>
                                    <i className={`fa-solid ${visual.icon}`} />
                                  </div>
                                  <div>
                                    <div className="fw-semibold">{asset.asset_name || 'Unnamed Asset'}</div>
                                    <div className="small text-muted mb-1">
                                      <span className="fw-medium">{asset.asset_tag}</span>
                                      {asset.category_name ? ` · ${asset.category_name}` : ''}
                                    </div>
                                    <BarcodeBadge
                                      code={asset.tracking_code || asset.asset_tag}
                                      publicId={asset.public_id}
                                      title={asset.asset_name}
                                      subtitle={`Desk ${selectedDesk.desk_no} • ${selectedDesk.office_name}`}
                                      variant="compact"
                                      height={20}
                                      onTrack={onTrackCode}
                                    />
                                  </div>
                                </div>
                                <div className="d-flex align-items-center gap-1 flex-wrap justify-content-end">
                                  <span className="badge bg-info-subtle text-info-emphasis">Booked</span>
                                  {pcFlag && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-primary py-0 px-2"
                                      title="View or edit PC Configuration (CPU, RAM, Storage, Motherboard)"
                                      onClick={() => setConfigPcAsset(asset)}
                                    >
                                      <i className="fa-solid fa-microchip fa-xs me-1" />
                                      PC Config
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                                    title="Edit asset"
                                    onClick={() => setEditingAsset(asset)}
                                  >
                                    <i className="fa-solid fa-pen fa-xs" />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-danger py-0 px-2"
                                    title="Release back to In Stock"
                                    onClick={() => handleReleaseFromDesk(asset)}
                                  >
                                    <i className="fa-solid fa-rotate-left fa-xs" />
                                  </button>
                                </div>
                              </div>

                              <div className="desk-asset-kv">
                                {(asset.brand || asset.model) && (
                                  <span>
                                    <strong>Model:</strong> {[asset.brand, asset.model].filter(Boolean).join(' ')}
                                  </span>
                                )}
                                {asset.serial_number && (
                                  <span>
                                    <strong>S/N:</strong> {asset.serial_number}
                                  </span>
                                )}
                                {asset.imei_number && (
                                  <span>
                                    <strong>IMEI:</strong> {asset.imei_number}
                                  </span>
                                )}
                                {asset.purchase_date && (
                                  <span>
                                    <strong>Purchased:</strong> {formatDateShort(asset.purchase_date)}
                                  </span>
                                )}
                                <span>
                                  <strong>Condition:</strong> {asset.condition || 'good'}
                                </span>
                              </div>

                              {/* PC Configuration Block */}
                              {pcFlag && (activeComponents.length > 0 || fallbackSiblingParts.length > 0) && (
                                <div className="mt-2 pt-2 border-top">
                                  <div className="small fw-semibold text-primary mb-1">
                                    <i className="fa-solid fa-microchip me-1" />
                                    PC Configuration:
                                  </div>
                                  <div className="d-flex flex-wrap gap-1">
                                    {activeComponents.map((comp) => (
                                      <span
                                        key={comp.id}
                                        className="badge bg-body border text-body fw-normal"
                                        title={comp.specification || ''}
                                      >
                                        <strong>{comp.component_type}:</strong> {comp.component_name}
                                      </span>
                                    ))}
                                    {fallbackSiblingParts.map((part) => (
                                      <span
                                        key={part.id}
                                        className="badge bg-body border text-body fw-normal"
                                      >
                                        <strong>{part.category_name}:</strong> {part.asset_name}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="empty-state compact">
                        <i className="fa-solid fa-box-open" />
                        <p className="mb-2">No assets assigned to this desk yet</p>
                        <button className="btn btn-primary btn-sm" onClick={() => setShowAssignModal(true)}>
                          <i className="fa-solid fa-plus me-1" /> Assign Products
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center text-muted py-5">
                  <i className="fa-solid fa-mouse-pointer fa-2x mb-2" />
                  <p>Select a desk to inspect employee &amp; asset details</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showModal && (
        <DeskFormModal
          desk={editingDesk}
          offices={offices}
          users={users}
          onClose={() => {
            setShowModal(false);
            setEditingDesk(null);
          }}
          onSubmit={handleSubmit}
        />
      )}

      {showAssignModal && selectedDesk && (
        <DeskAssignProductsModal
          desk={selectedDesk}
          allAssets={allAssets}
          categories={categories}
          onClose={() => setShowAssignModal(false)}
          onAssign={handleBulkAssignProducts}
        />
      )}

      {editingAsset && (
        <AssetFormModal
          asset={editingAsset}
          categories={categories}
          offices={offices}
          desks={desks}
          vendors={vendors}
          users={users}
          onClose={() => setEditingAsset(null)}
          onSubmit={handleSaveEditedAsset}
          submitting={submittingAsset}
        />
      )}

      {configPcAsset && (
        <PcConfigModal
          asset={configPcAsset}
          onClose={() => setConfigPcAsset(null)}
          onSaved={() => {
            refetchAssets();
          }}
        />
      )}
    </div>
  );
};

export default DesksTab;
