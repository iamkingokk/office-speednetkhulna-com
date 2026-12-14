import React, { useState, useEffect, useCallback } from 'react';
import {
  getAssetComponents,
  addAssetComponent,
  updateAssetComponent,
} from '../../../../services/assetService';
import { notify } from '../../../../utils/notify';

const COMPONENT_TYPES = [
  'Processor',
  'RAM',
  'Motherboard',
  'Storage',
  'Graphics Card (GPU)',
  'Power Supply (PSU)',
  'Cooling / Fan',
  'Network Card',
  'Other',
];

const EMPTY_COMP = {
  component_type: 'Processor',
  component_name: '',
  brand: '',
  model: '',
  serial_number: '',
  specification: '',
};

const PcConfigModal = ({ asset, onClose, onSaved }) => {
  const [components, setComponents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_COMP);
  const [editingCompId, setEditingCompId] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const loadComponents = useCallback(async () => {
    if (!asset?.id) return;
    setLoading(true);
    try {
      const list = await getAssetComponents(asset.id);
      setComponents(Array.isArray(list) ? list : []);
    } catch {
      setComponents([]);
    } finally {
      setLoading(false);
    }
  }, [asset?.id]);

  useEffect(() => {
    loadComponents();
  }, [loadComponents]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.component_name.trim()) {
      notify.error('Component name / value is required (e.g., 16GB DDR4 or Core i5-12400).');
      return;
    }
    setSaving(true);
    try {
      if (editingCompId) {
        await updateAssetComponent(editingCompId, form);
        notify.success('PC component updated');
      } else {
        await addAssetComponent(asset.id, form);
        notify.success('PC component added');
      }
      setForm(EMPTY_COMP);
      setEditingCompId(null);
      await loadComponents();
      if (onSaved) onSaved();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save component');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (comp) => {
    setEditingCompId(comp.id);
    setForm({
      component_type: comp.component_type || 'Processor',
      component_name: comp.component_name || '',
      brand: comp.brand || '',
      model: comp.model || '',
      serial_number: comp.serial_number || '',
      specification: comp.specification || '',
    });
  };

  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="modal-dialog" style={{ maxWidth: '760px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header d-flex justify-content-between align-items-center">
          <div>
            <h5 className="mb-0">
              <i className="fa-solid fa-microchip text-primary me-2" />
              PC Configuration — {asset?.asset_name}
            </h5>
            <small className="text-muted">
              {asset?.asset_tag}
              {asset?.brand || asset?.model ? ` · ${[asset.brand, asset.model].filter(Boolean).join(' ')}` : ''}
            </small>
          </div>
          <button type="button" className="btn-close" disabled={saving} onClick={onClose} />
        </div>

        <div className="modal-body">
          <form onSubmit={handleSave} className="border rounded p-3 mb-3 bg-body-tertiary">
            <div className="small fw-bold text-primary text-uppercase mb-2">
              {editingCompId ? 'Edit Component' : 'Add Hardware Component'}
            </div>
            <div className="row g-2">
              <div className="col-md-4">
                <label className="form-label small text-muted mb-1">Type *</label>
                <select
                  className="form-select form-select-sm"
                  value={form.component_type}
                  onChange={(e) => setForm((p) => ({ ...p, component_type: e.target.value }))}
                >
                  {COMPONENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-8">
                <label className="form-label small text-muted mb-1">Component Name / Capacity *</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  placeholder="e.g., Intel Core i5-12400 / 16GB DDR4 / 512GB NVMe SSD"
                  value={form.component_name}
                  onChange={(e) => setForm((p) => ({ ...p, component_name: e.target.value }))}
                />
              </div>
              <div className="col-md-4">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Brand (e.g., Intel, Kingston)"
                  value={form.brand}
                  onChange={(e) => setForm((p) => ({ ...p, brand: e.target.value }))}
                />
              </div>
              <div className="col-md-4">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Model"
                  value={form.model}
                  onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                />
              </div>
              <div className="col-md-4">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Serial Number (optional)"
                  value={form.serial_number}
                  onChange={(e) => setForm((p) => ({ ...p, serial_number: e.target.value }))}
                />
              </div>
              <div className="col-md-9">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Specification (e.g., 3200MHz Dual Channel, 6 Cores / 12 Threads)"
                  value={form.specification}
                  onChange={(e) => setForm((p) => ({ ...p, specification: e.target.value }))}
                />
              </div>
              <div className="col-md-3 d-flex gap-1">
                <button type="submit" className="btn btn-primary btn-sm flex-grow-1" disabled={saving}>
                  {saving ? 'Saving...' : editingCompId ? 'Update' : '+ Add'}
                </button>
                {editingCompId && (
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => {
                      setEditingCompId(null);
                      setForm(EMPTY_COMP);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </form>

          <div className="small fw-semibold text-muted mb-2">
            Installed Configuration ({components.filter((c) => c.status === 'active').length} active parts)
          </div>
          {loading ? (
            <div className="text-center text-muted py-3 small">Loading configuration...</div>
          ) : components.length === 0 ? (
            <div className="text-center text-muted py-4 border rounded small">
              No hardware specs recorded for this PC yet. Add Processor, RAM, Motherboard, Storage above.
            </div>
          ) : (
            <div className="table-responsive border rounded">
              <table className="table table-sm table-hover mb-0">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Part / Name</th>
                    <th>Brand / Model</th>
                    <th>Specification</th>
                    <th>Status</th>
                    <th className="text-end">Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {components.map((c) => (
                    <tr key={c.id}>
                      <td className="fw-semibold">{c.component_type}</td>
                      <td>{c.component_name}</td>
                      <td className="small text-muted">
                        {[c.brand, c.model].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="small text-muted">{c.specification || '—'}</td>
                      <td>
                        <span className={`badge bg-${c.status === 'active' ? 'success' : 'secondary'}-subtle text-${c.status === 'active' ? 'success' : 'secondary'}-emphasis`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="text-end">
                        <button type="button" className="btn btn-sm btn-outline-primary py-0 px-2" onClick={() => startEdit(c)}>
                          <i className="fa-solid fa-pen fa-xs" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default PcConfigModal;
