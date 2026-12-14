import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getAssetSummary,
  getAssetReports,
  getAssetMasters,
  getAssets,
  saveAsset,
  updateAsset,
  deleteAsset,
  getAssetWarranties,
  getAssetIssues,
  getAssetRepairs,
  getAssetReplacements,
  getAssetMovements,
  getAssetStockItems,
  getAssetStockMovements,
  saveAssetStockItem,
  updateAssetStockItem,
  saveAssetStockMovement,
  saveAssetDesk,
  updateAssetDesk,
  getAssetDeskHistory,
} from '../services/assetService';

export const isAssetBooked = (asset) => {
  if (!asset) return false;
  const st = String(asset.status || '').toLowerCase();
  if (['retired', 'broken', 'disposed', 'lost', 'replaced'].includes(st)) return false;
  return Boolean(
    asset.desk_id ||
    asset.assigned_user_id ||
    ['active', 'in_use', 'assigned'].includes(st)
  );
};

export const isAssetInStock = (asset) => {
  if (!asset) return false;
  const st = String(asset.status || '').toLowerCase();
  return !asset.desk_id && !asset.assigned_user_id && st === 'in_stock';
};

export const useAssetOverview = () => {
  const [summary, setSummary] = useState(null);
  const [reports, setReports] = useState({});
  const [masters, setMasters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, reportsRes, mastersRes] = await Promise.allSettled([
        getAssetSummary(),
        getAssetReports(),
        getAssetMasters(),
      ]);
      if (summaryRes.status === 'fulfilled') setSummary(summaryRes.value);
      if (reportsRes.status === 'fulfilled') setReports(reportsRes.value);
      if (mastersRes.status === 'fulfilled') setMasters(mastersRes.value);
      const failed = [summaryRes, reportsRes, mastersRes].filter(r => r.status === 'rejected');
      if (failed.length) setError('Some dashboard data could not be loaded');
    } catch {
      setError('Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return { summary, reports, masters, loading, error, refetch: load };
};

export const useAssets = (search = '', filters = {}) => {
  const [allItems, setAllItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [offices, setOffices] = useState([]);
  const [desks, setDesks] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemsRes, mastersRes] = await Promise.allSettled([
        getAssets({ limit: 500 }),
        getAssetMasters(),
      ]);
      if (itemsRes.status === 'fulfilled') setAllItems(itemsRes.value || []);
      if (mastersRes.status === 'fulfilled') {
        setCategories(mastersRes.value?.categories || []);
        setOffices(mastersRes.value?.offices || []);
        setDesks(mastersRes.value?.desks || []);
        setVendors(mastersRes.value?.vendors || []);
        setUsers(mastersRes.value?.users || []);
      }
      const failed = [itemsRes, mastersRes].filter(r => r.status === 'rejected');
      if (failed.length) setError('Failed to load assets');
    } catch {
      setError('Failed to load assets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const statusFilter = filters?.status || 'all';
  const officeFilter = filters?.office_id || 'all';
  const categoryFilter = filters?.category_id || 'all';
  const availabilityFilter = filters?.availability || 'all';

  const items = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    return allItems.filter((a) => {
      if (statusFilter !== 'all' && String(a.status || '') !== String(statusFilter)) return false;
      if (officeFilter !== 'all' && String(a.office_id || '') !== String(officeFilter)) return false;
      if (categoryFilter !== 'all' && String(a.category_id || '') !== String(categoryFilter)) return false;
      if (availabilityFilter === 'in_stock' && !isAssetInStock(a)) return false;
      if (availabilityFilter === 'booked' && !isAssetBooked(a)) return false;
      if (q) {
        const hay = [
          a.asset_tag,
          a.tracking_code,
          a.asset_name,
          a.brand,
          a.model,
          a.serial_number,
          a.imei_number,
          a.category_name,
          a.vendor_name,
          a.office_name,
          a.desk_no ? `desk ${a.desk_no}` : '',
          a.desk_code,
          a.desk_label,
          a.assigned_user_name,
          a.desk_occupant_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, search, statusFilter, officeFilter, categoryFilter, availabilityFilter]);

  const create = async (payload) => {
    await saveAsset(payload);
    await load();
  };

  const update = async (id, payload) => {
    await updateAsset(id, payload);
    await load();
  };

  const remove = async (id, reason) => {
    await deleteAsset(id, reason);
    await load();
  };

  return {
    items,
    allItems,
    categories,
    offices,
    desks,
    vendors,
    users,
    loading,
    error,
    refetch: load,
    create,
    update,
    remove,
  };
};

export const useDesks = () => {
  const [items, setItems] = useState([]);
  const [offices, setOffices] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAssetMasters();
      setItems(res?.desks || []);
      setOffices(res?.offices || []);
      setUsers(res?.users || []);
    } catch {
      setError('Failed to load desks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const update = async (id, payload) => {
    await updateAssetDesk(id, payload);
    await load();
  };

  const create = async (payload) => {
    await saveAssetDesk(payload);
    await load();
  };

  const getHistory = async (id) => getAssetDeskHistory(id);

  return { items, offices, users, loading, error, refetch: load, create, update, getHistory };
};

export const useStock = () => {
  const [items, setItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [categories, setCategories] = useState([]);
  const [offices, setOffices] = useState([]);
  const [desks, setDesks] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemsRes, movementsRes, mastersRes] = await Promise.allSettled([
        getAssetStockItems(),
        getAssetStockMovements(),
        getAssetMasters(),
      ]);
      if (itemsRes.status === 'fulfilled') setItems(itemsRes.value || []);
      if (movementsRes.status === 'fulfilled') setMovements(movementsRes.value || []);
      if (mastersRes.status === 'fulfilled') {
        setCategories(mastersRes.value?.categories || []);
        setOffices(mastersRes.value?.offices || []);
        setDesks(mastersRes.value?.desks || []);
        setVendors(mastersRes.value?.vendors || []);
      }
      const failed = [itemsRes, movementsRes, mastersRes].filter(r => r.status === 'rejected');
      if (failed.length) setError('Failed to load stock');
    } catch {
      setError('Failed to load stock');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const createItem = async (payload) => {
    await saveAssetStockItem(payload);
    await load();
  };

  const updateItem = async (id, payload) => {
    await updateAssetStockItem(id, payload);
    await load();
  };

  const createMovement = async (payload) => {
    await saveAssetStockMovement(payload);
    await load();
  };

  return { items, movements, categories, offices, desks, vendors, loading, error, refetch: load, createItem, updateItem, createMovement };
};

export const useHistory = () => {
  const [items, setItems] = useState([]);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [movementsRes, warrantiesRes, issuesRes, repairsRes, replacementsRes] = await Promise.allSettled([
        getAssetMovements(),
        getAssetWarranties(),
        getAssetIssues(),
        getAssetRepairs(),
        getAssetReplacements(),
      ]);

      const allItems = [];

      if (movementsRes.status === 'fulfilled') {
        allItems.push(...(movementsRes.value || []).map(m => {
          const toLoc = [m.to_office_name, m.to_desk_no ? `Desk ${m.to_desk_no}` : null].filter(Boolean).join(' · ') || 'Store / Unassigned';
          const fromLoc = [m.from_office_name, m.from_desk_no ? `Desk ${m.from_desk_no}` : null].filter(Boolean).join(' · ') || 'Store';
          const givenTo = m.to_employee_name
            ? `${m.to_employee_name} (${toLoc})`
            : toLoc;
          return {
            id: `move-${m.id}`,
            type: 'movement',
            date: m.moved_at,
            title: m.reason || (m.to_desk_no || m.to_employee_name ? 'Assigned / Moved' : 'Returned to Store'),
            details: `${fromLoc} → ${givenTo}`,
            asset: `${m.tracking_code || m.asset_tag || ''} · ${m.asset_name || ''}`.trim(),
            asset_tag: m.asset_tag || '',
            tracking_code: m.tracking_code || '',
            asset_name: m.asset_name || '',
            brand: m.brand || '',
            model: m.model || '',
            serial_number: m.serial_number || '',
            imei_number: m.imei_number || '',
            category_name: m.category_name || '',
            from_employee_name: m.from_employee_name || '',
            from_location: fromLoc,
            from_desk_code: m.from_desk_code || '',
            to_employee_name: m.to_employee_name || '',
            to_employee_designation: m.to_employee_designation || '',
            to_location: toLoc,
            to_desk_no: m.to_desk_no || '',
            to_desk_code: m.to_desk_code || '',
            moved_by_name: m.moved_by_name || '',
            reason: m.reason || '',
          };
        }));
      }

      if (warrantiesRes.status === 'fulfilled') {
        allItems.push(...(warrantiesRes.value || []).map(w => ({
          id: `warr-${w.id}`,
          type: 'warranty',
          date: w.warranty_end_date,
          title: `Warranty ${w.status}`,
          details: w.warranty_type || 'Warranty',
          asset: `${w.asset_tag || ''}${w.asset_name ? ` · ${w.asset_name}` : ''}`.trim(),
          asset_tag: w.asset_tag || '',
          asset_name: w.asset_name || '',
          to_employee_name: '',
          to_location: '',
        })));
      }

      if (issuesRes.status === 'fulfilled') {
        setIssues(issuesRes.value || []);
        allItems.push(...(issuesRes.value || []).filter(i => i.status !== 'resolved').map(i => ({
          id: `issue-${i.id}`,
          type: 'issue',
          date: i.reported_at,
          title: i.issue_title,
          details: `Severity: ${i.severity}, Status: ${i.status}`,
          asset: `${i.asset_tag || ''}${i.asset_name ? ` · ${i.asset_name}` : ''}`.trim(),
          asset_tag: i.asset_tag || '',
          asset_name: i.asset_name || '',
          to_employee_name: '',
          to_location: '',
        })));
      }

      if (repairsRes.status === 'fulfilled') {
        allItems.push(...(repairsRes.value || []).map(r => ({
          id: `repair-${r.id}`,
          type: 'repair',
          date: r.completed_at || r.started_at,
          title: 'Repair completed',
          details: r.repair_action || 'Repair',
          asset: `${r.asset_tag || ''}${r.asset_name ? ` · ${r.asset_name}` : ''}`.trim(),
          asset_tag: r.asset_tag || '',
          asset_name: r.asset_name || '',
          to_employee_name: '',
          to_location: '',
        })));
      }

      if (replacementsRes.status === 'fulfilled') {
        allItems.push(...(replacementsRes.value || []).map(r => ({
          id: `repl-${r.id}`,
          type: 'replacement',
          date: r.replaced_at,
          title: 'Asset replaced',
          details: r.replacement_reason || 'Replacement',
          asset: r.old_asset_tag || '',
          asset_tag: r.old_asset_tag || '',
          asset_name: '',
          to_employee_name: '',
          to_location: '',
        })));
      }

      allItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
      setItems(allItems);
    } catch {
      setError('Failed to load history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return { items, issues, loading, error, refetch: load };
};
