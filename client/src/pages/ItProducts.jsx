import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getItProducts,
  createItProduct,
  updateItProduct,
  deleteItProduct,
  createItCategory,
  deleteItCategory,
  updateItCategoryTag,
  createItBrand,
  deleteItBrand,
  createItVendor,
  deleteItVendor,
} from '@/services/itProductService';
import { currentUserFromStorage, isSuperAdminUser } from '@/utils/pageAccess';
import { confirmAction } from '@/utils/confirm';
import { notify } from '@/utils/notify';
import { trackAssetOrDeskByCode } from '@/services/assetService';
import BarcodeBadge from '@/components/BarcodeBadge';
import { printBarcodeCutSheet } from '@/utils/barcodePrintSheet';
import '@styles/ItProducts.css';

const UNIT_OPTIONS = ['pcs', 'set', 'box', 'meter', 'roll', 'license'];

const STATUS_META = {
  active: { label: 'Active', badge: 'bg-success-subtle text-success border border-success-subtle' },
  out_of_stock: { label: 'Out of Stock', badge: 'bg-warning-subtle text-warning border border-warning-subtle' },
  discontinued: { label: 'Discontinued', badge: 'bg-secondary-subtle text-secondary border border-secondary-subtle' },
};

const getTodayIso = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const EMPTY_PC_SPECS = {
  processor: '',
  motherboard: '',
  ram: '',
  ssd: '',
  hdd: '',
  power_supply: '',
  gpu: '',
  casing: '',
  cooler: '',
  os: '',
  custom_parts: [],
};

const PC_SPEC_FIELDS = [
  { key: 'motherboard', label: 'Motherboard', short: 'MB', placeholder: 'e.g., MSI B660M-A PRO / ASUS H610M' },
  { key: 'processor', label: 'Processor (CPU)', short: 'CPU', placeholder: 'e.g., Intel Core i5-12400 12th Gen' },
  { key: 'ram', label: 'RAM (Memory)', short: 'RAM', placeholder: 'e.g., 16GB DDR4 3200MHz (2×8GB)' },
  { key: 'ssd', label: 'SSD (Primary Storage)', short: 'SSD', placeholder: 'e.g., Samsung 980 500GB NVMe' },
  { key: 'hdd', label: 'HDD (Secondary Storage)', short: 'HDD', placeholder: 'e.g., Seagate 1TB 7200RPM (optional)' },
  { key: 'power_supply', label: 'Power Supply (PSU)', short: 'PSU', placeholder: 'e.g., Corsair CV550 550W 80+' },
  { key: 'gpu', label: 'Graphics Card (GPU)', short: 'GPU', placeholder: 'e.g., Integrated / GTX 1650 4GB' },
  { key: 'casing', label: 'Casing / Chassis', short: 'Case', placeholder: 'e.g., Value-Top VT-M200 Mid Tower' },
  { key: 'cooler', label: 'CPU Cooler', short: 'Cooler', placeholder: 'e.g., Stock / DeepCool AK400' },
  { key: 'os', label: 'OS / Software', short: 'OS', placeholder: 'e.g., Windows 11 Pro' },
];

const EMPTY_FORM = {
  name: '',
  category: '',
  brand: '',
  model: '',
  imei_number: '',
  pc_specs: { ...EMPTY_PC_SPECS },
  specifications: '',
  unit: 'pcs',
  quantity: 1,
  min_stock: 0,
  unit_price: 0,
  vendor: '',
  purchase_date: '',
  warranty_months: '',
  status: 'active',
  notes: '',
};

const isMobileCategory = (cat) => /mobile|phone|smartphone|handset/i.test(String(cat || ''));
const isPcCategory = (cat) => /\b(pc|desktop|computer|workstation|server)\b/i.test(String(cat || ''));

const normalizePcSpecsForForm = (raw) => {
  const base = { ...EMPTY_PC_SPECS, custom_parts: [] };
  if (!raw || typeof raw !== 'object') return base;
  PC_SPEC_FIELDS.forEach(({ key }) => {
    if (raw[key]) base[key] = String(raw[key]);
  });
  if (Array.isArray(raw.custom_parts)) {
    base.custom_parts = raw.custom_parts
      .filter((p) => p && (p.label || p.value))
      .map((p) => ({ label: String(p.label || ''), value: String(p.value || '') }));
  }
  return base;
};

const hasAnyPcSpecs = (specs) => {
  if (!specs || typeof specs !== 'object') return false;
  if (PC_SPEC_FIELDS.some(({ key }) => Boolean(String(specs[key] || '').trim()))) return true;
  if (Array.isArray(specs.custom_parts) && specs.custom_parts.some((p) => p.label?.trim() || p.value?.trim())) {
    return true;
  }
  return false;
};

const getPcSpecBadges = (specs) => {
  if (!specs || typeof specs !== 'object') return [];
  const badges = [];
  PC_SPEC_FIELDS.forEach(({ key, short }) => {
    if (specs[key] && String(specs[key]).trim()) {
      badges.push({ key, label: short, value: String(specs[key]).trim() });
    }
  });
  if (Array.isArray(specs.custom_parts)) {
    specs.custom_parts.forEach((p, idx) => {
      if (p?.label?.trim() && p?.value?.trim()) {
        badges.push({ key: `custom-${idx}`, label: p.label.trim(), value: p.value.trim() });
      }
    });
  }
  return badges;
};

const EMPTY_VENDOR_FORM = {
  name: '',
  phone: '',
  email: '',
  address: '',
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
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return clean;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const normalizeVendorName = (val) =>
  String(val || '')
    .trim()
    .replace(/\s+/g, ' ');

const normalizeVendorKey = (val) => normalizeVendorName(val).toLowerCase();

const ItProducts = () => {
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

  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total_products: 0,
    active_products: 0,
    total_units: 0,
    low_stock_count: 0,
    total_value: '0.00',
  });
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [nextCode, setNextCode] = useState('ITP-0001');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [detailItem, setDetailItem] = useState(null);
  const [detailTrack, setDetailTrack] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const openDetailModal = useCallback(async (item) => {
    setDetailItem(item);
    setDetailTrack(null);
    const lookupCode = item?.public_id || item?.product_code;
    if (!lookupCode) return;
    setDetailLoading(true);
    try {
      const res = await trackAssetOrDeskByCode(lookupCode);
      setDetailTrack(res);
    } catch {
      setDetailTrack(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  // Add / Manage Category modal state
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryTag, setNewCategoryTag] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [editingCategoryTag, setEditingCategoryTag] = useState('');
  const [savingCategoryTag, setSavingCategoryTag] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);

  // Add / Manage Brand modal state
  const [showBrandModal, setShowBrandModal] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);

  // Add / Manage Vendor modal state
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [newVendorForm, setNewVendorForm] = useState(EMPTY_VENDOR_FORM);
  const [savingVendorModal, setSavingVendorModal] = useState(false);

  // Vendor autocomplete state inside Add/Edit Asset modal
  const [vendorSuggestionsOpen, setVendorSuggestionsOpen] = useState(false);
  const [vendorHighlightIdx, setVendorHighlightIdx] = useState(-1);
  const [savingNewVendor, setSavingNewVendor] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchProducts = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await getItProducts({
        search: debouncedSearch || undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        brand: brandFilter !== 'all' ? brandFilter : undefined,
        vendor: vendorFilter !== 'all' ? vendorFilter : undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        low_stock: lowStockOnly ? 'true' : undefined,
      });
      setItems(Array.isArray(data.items) ? data.items : []);
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.categories)) {
        setCategories(
          data.categories.map((c) => (typeof c === 'string' ? { id: c, name: c } : c))
        );
      }
      if (Array.isArray(data.brands)) {
        setBrands(
          data.brands.map((b) => (typeof b === 'string' ? { id: b, name: b } : b))
        );
      }
      if (Array.isArray(data.vendors)) {
        setVendors(
          data.vendors.map((v) => (typeof v === 'string' ? { id: v, name: v } : v))
        );
      }
      if (data.next_code) setNextCode(data.next_code);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load IT assets.');
    } finally {
      setLoading(false);
    }
  }, [canView, debouncedSearch, categoryFilter, brandFilter, vendorFilter, statusFilter, lowStockOnly]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    if (!showModal && !showCategoryModal && !showBrandModal && !showVendorModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (showCategoryModal && !savingCategory) {
        setShowCategoryModal(false);
      } else if (showBrandModal && !savingBrand) {
        setShowBrandModal(false);
      } else if (showVendorModal && !savingVendorModal) {
        setShowVendorModal(false);
      } else if (showModal && !submitting) {
        setShowModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showModal,
    showCategoryModal,
    showBrandModal,
    showVendorModal,
    submitting,
    savingCategory,
    savingBrand,
    savingVendorModal,
  ]);

  const categoryDropdownOptions = useMemo(() => {
    const names = categories.map((c) => c.name).filter(Boolean);
    if (form.category && !names.some((n) => n.toLowerCase() === form.category.toLowerCase())) {
      return [form.category, ...names];
    }
    return names;
  }, [categories, form.category]);

  const brandDropdownOptions = useMemo(() => {
    const names = brands.map((b) => b.name).filter(Boolean);
    if (form.brand && !names.some((n) => n.toLowerCase() === form.brand.toLowerCase())) {
      return [form.brand, ...names];
    }
    return names;
  }, [brands, form.brand]);

  const typedVendorClean = useMemo(() => normalizeVendorName(form.vendor), [form.vendor]);

  const exactVendorMatch = useMemo(() => {
    if (!typedVendorClean) return null;
    const key = typedVendorClean.toLowerCase();
    return vendors.find((v) => normalizeVendorKey(v.name) === key) || null;
  }, [vendors, typedVendorClean]);

  const filteredVendorSuggestions = useMemo(() => {
    const key = typedVendorClean.toLowerCase();
    if (!key) return vendors.slice(0, 15);
    const startsWith = [];
    const contains = [];
    vendors.forEach((v) => {
      const vKey = normalizeVendorKey(v.name);
      if (vKey.startsWith(key)) startsWith.push(v);
      else if (vKey.includes(key)) contains.push(v);
    });
    return [...startsWith, ...contains].slice(0, 15);
  }, [vendors, typedVendorClean]);

  const estimatedTotal = useMemo(() => {
    const qty = Number(form.quantity || 0);
    const price = Number(form.unit_price || 0);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0;
    return Math.max(0, qty) * Math.max(0, price);
  }, [form.quantity, form.unit_price]);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      categoryFilter !== 'all' ||
      brandFilter !== 'all' ||
      vendorFilter !== 'all' ||
      statusFilter !== 'all' ||
      lowStockOnly
  );

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCategoryFilter('all');
    setBrandFilter('all');
    setVendorFilter('all');
    setStatusFilter('all');
    setLowStockOnly(false);
  };

  const openAddModal = () => {
    setEditingItem(null);
    setVendorSuggestionsOpen(false);
    setVendorHighlightIdx(-1);
    setForm({
      ...EMPTY_FORM,
      pc_specs: { ...EMPTY_PC_SPECS, custom_parts: [] },
      category: categories[0]?.name || '',
      brand: '',
      purchase_date: getTodayIso(),
    });
    setShowModal(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setVendorSuggestionsOpen(false);
    setVendorHighlightIdx(-1);
    setForm({
      name: item.name || '',
      category: item.category || '',
      brand: item.brand || '',
      model: item.model || '',
      imei_number: item.imei_number || '',
      pc_specs: normalizePcSpecsForForm(item.pc_specs),
      specifications: item.specifications || '',
      unit: item.unit || 'pcs',
      quantity: item.quantity ?? 0,
      min_stock: item.min_stock ?? 0,
      unit_price: item.unit_price ?? 0,
      vendor: item.vendor || '',
      purchase_date: item.purchase_date ? String(item.purchase_date).slice(0, 10) : '',
      warranty_months: item.warranty_months ?? '',
      status: item.status || 'active',
      notes: item.notes || '',
    });
    setShowModal(true);
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (name === 'vendor') {
      setVendorSuggestionsOpen(true);
      setVendorHighlightIdx(-1);
    }
  };

  const handlePcSpecChange = (specKey, value) => {
    setForm((prev) => ({
      ...prev,
      pc_specs: {
        ...(prev.pc_specs || EMPTY_PC_SPECS),
        [specKey]: value,
      },
    }));
  };

  const handleAddCustomPcPart = () => {
    setForm((prev) => ({
      ...prev,
      pc_specs: {
        ...(prev.pc_specs || EMPTY_PC_SPECS),
        custom_parts: [...(prev.pc_specs?.custom_parts || []), { label: '', value: '' }],
      },
    }));
  };

  const handleCustomPcPartChange = (index, field, value) => {
    setForm((prev) => {
      const nextParts = [...(prev.pc_specs?.custom_parts || [])];
      nextParts[index] = { ...(nextParts[index] || { label: '', value: '' }), [field]: value };
      return {
        ...prev,
        pc_specs: {
          ...(prev.pc_specs || EMPTY_PC_SPECS),
          custom_parts: nextParts,
        },
      };
    });
  };

  const handleRemoveCustomPcPart = (index) => {
    setForm((prev) => ({
      ...prev,
      pc_specs: {
        ...(prev.pc_specs || EMPTY_PC_SPECS),
        custom_parts: (prev.pc_specs?.custom_parts || []).filter((_, i) => i !== index),
      },
    }));
  };

  const handleSelectVendorSuggestion = (vendorName) => {
    setForm((prev) => ({ ...prev, vendor: vendorName }));
    setVendorSuggestionsOpen(false);
    setVendorHighlightIdx(-1);
  };

  const handleQuickCreateVendor = async (rawName) => {
    const cleaned = normalizeVendorName(rawName);
    if (!cleaned) return;

    const existing = vendors.find((v) => normalizeVendorKey(v.name) === cleaned.toLowerCase());
    if (existing) {
      setForm((prev) => ({ ...prev, vendor: existing.name }));
      setVendorSuggestionsOpen(false);
      notify.info(`Vendor "${existing.name}" already exists — selected existing vendor.`);
      return;
    }

    setSavingNewVendor(true);
    try {
      const created = await createItVendor({ name: cleaned });
      setVendors((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      setForm((prev) => ({ ...prev, vendor: created.name }));
      setVendorSuggestionsOpen(false);
      setVendorHighlightIdx(-1);
      notify.success(`Vendor "${created.name}" saved`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save vendor');
    } finally {
      setSavingNewVendor(false);
    }
  };

  const handleVendorBlur = () => {
    setTimeout(() => {
      setVendorSuggestionsOpen(false);
      setVendorHighlightIdx(-1);
      setForm((prev) => {
        const cleaned = normalizeVendorName(prev.vendor);
        if (!cleaned) return { ...prev, vendor: '' };
        const matched = vendors.find((v) => normalizeVendorKey(v.name) === cleaned.toLowerCase());
        return { ...prev, vendor: matched ? matched.name : cleaned };
      });
    }, 150);
  };

  const handleVendorKeyDown = (e) => {
    const canAddNew = Boolean(typedVendorClean && !exactVendorMatch);
    const totalOptions = filteredVendorSuggestions.length + (canAddNew ? 1 : 0);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setVendorSuggestionsOpen(true);
      if (totalOptions > 0) {
        setVendorHighlightIdx((prev) => (prev + 1) % totalOptions);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setVendorSuggestionsOpen(true);
      if (totalOptions > 0) {
        setVendorHighlightIdx((prev) => (prev <= 0 ? totalOptions - 1 : prev - 1));
      }
    } else if (e.key === 'Enter' && vendorSuggestionsOpen && vendorHighlightIdx >= 0) {
      e.preventDefault();
      if (vendorHighlightIdx < filteredVendorSuggestions.length) {
        handleSelectVendorSuggestion(filteredVendorSuggestions[vendorHighlightIdx].name);
      } else if (canAddNew) {
        handleQuickCreateVendor(typedVendorClean);
      }
    } else if (e.key === 'Escape' && vendorSuggestionsOpen) {
      e.stopPropagation();
      setVendorSuggestionsOpen(false);
      setVendorHighlightIdx(-1);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify.error('Asset name is required.');
      return;
    }
    if (!form.category.trim()) {
      notify.error('Please select a category (add one via Add Category if empty).');
      return;
    }

    setSubmitting(true);
    try {
      const resolvedVendor = exactVendorMatch
        ? exactVendorMatch.name
        : normalizeVendorName(form.vendor) || null;

      const includePcSpecs = isPcCategory(form.category) || hasAnyPcSpecs(form.pc_specs);
      const payload = {
        ...form,
        name: form.name.trim(),
        category: form.category.trim(),
        brand: form.brand.trim() || null,
        model: form.model.trim() || null,
        imei_number: (isMobileCategory(form.category) || form.imei_number.trim()) ? (form.imei_number.trim() || null) : null,
        pc_specs: includePcSpecs && hasAnyPcSpecs(form.pc_specs) ? form.pc_specs : null,
        vendor: resolvedVendor,
        purchase_date: form.purchase_date || null,
        quantity: Number(form.quantity || 0),
        min_stock: Number(form.min_stock || 0),
        unit_price: Number(form.unit_price || 0),
        warranty_months: form.warranty_months === '' ? null : Number(form.warranty_months),
      };

      if (editingItem) {
        await updateItProduct(editingItem.id, payload);
        notify.success('IT asset updated successfully');
      } else {
        const created = await createItProduct(payload);
        notify.success(`IT asset added (${created?.product_code || 'Auto Code'})`);
      }
      setShowModal(false);
      setEditingItem(null);
      await fetchProducts();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to save IT asset');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item) => {
    const confirmed = await confirmAction({
      title: 'Delete IT Asset?',
      text: `Are you sure you want to delete "${item.name}" (${item.product_code || `#${item.id}`})? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteItProduct(item.id);
      notify.success('IT asset deleted');
      await fetchProducts();
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete IT asset');
    }
  };

  // ── Category Master Handlers ─────────────────────────────────
  const handleAddCategory = async (e) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    const trimmedTag = newCategoryTag.trim().toUpperCase();
    if (!trimmed) {
      notify.error('Please enter a category name.');
      return;
    }
    if (!/^[A-Z0-9]{2,10}$/.test(trimmedTag)) {
      notify.error('Please enter a tag of 2-10 letters or numbers (e.g. FAN).');
      return;
    }
    setSavingCategory(true);
    try {
      const created = await createItCategory(trimmed, trimmedTag);
      setCategories((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      if (showModal) {
        setForm((prev) => ({ ...prev, category: created.name }));
      }
      setNewCategoryName('');
      setNewCategoryTag('');
      notify.success(`Category "${created.name}" added (tag ${created.tag})`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to add category');
    } finally {
      setSavingCategory(false);
    }
  };

  const startEditCategoryTag = (cat) => {
    setEditingCategoryId(cat.id);
    setEditingCategoryTag(cat.tag || '');
  };

  const cancelEditCategoryTag = () => {
    setEditingCategoryId(null);
    setEditingCategoryTag('');
  };

  const handleSaveCategoryTag = async (cat) => {
    const tag = editingCategoryTag.trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(tag)) {
      notify.error('Tag must be 2-10 letters or numbers (e.g. FAN).');
      return;
    }
    setSavingCategoryTag(true);
    try {
      const updated = await updateItCategoryTag(cat.id, tag);
      setCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, tag: updated.tag } : c))
      );
      cancelEditCategoryTag();
      notify.success(`Tag for "${cat.name}" set to ${updated.tag}`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to update tag');
    } finally {
      setSavingCategoryTag(false);
    }
  };

  const handleRemoveCategory = async (cat) => {
    const confirmed = await confirmAction({
      title: 'Delete Category?',
      text: `Remove "${cat.name}" from categories?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteItCategory(cat.id);
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      if (categoryFilter === cat.name) setCategoryFilter('all');
      if (form.category === cat.name) setForm((prev) => ({ ...prev, category: '' }));
      notify.success(`Category "${cat.name}" deleted`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete category');
    }
  };

  // ── Brand Master Handlers ────────────────────────────────────
  const handleAddBrand = async (e) => {
    e.preventDefault();
    const trimmed = newBrandName.trim();
    if (!trimmed) {
      notify.error('Please enter a brand name.');
      return;
    }
    setSavingBrand(true);
    try {
      const created = await createItBrand(trimmed);
      setBrands((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      if (showModal) {
        setForm((prev) => ({ ...prev, brand: created.name }));
      }
      setNewBrandName('');
      notify.success(`Brand "${created.name}" added`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to add brand');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleRemoveBrand = async (b) => {
    const confirmed = await confirmAction({
      title: 'Delete Brand?',
      text: `Remove "${b.name}" from brands?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteItBrand(b.id);
      setBrands((prev) => prev.filter((item) => item.id !== b.id));
      if (brandFilter === b.name) setBrandFilter('all');
      if (form.brand === b.name) setForm((prev) => ({ ...prev, brand: '' }));
      notify.success(`Brand "${b.name}" deleted`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete brand');
    }
  };

  // ── Vendor Master Modal Handlers ─────────────────────────────
  const handleAddVendorFromModal = async (e) => {
    e.preventDefault();
    const cleaned = normalizeVendorName(newVendorForm.name);
    if (!cleaned) {
      notify.error('Please enter a vendor / supplier name.');
      return;
    }
    setSavingVendorModal(true);
    try {
      const created = await createItVendor({
        name: cleaned,
        phone: newVendorForm.phone.trim() || null,
        email: newVendorForm.email.trim() || null,
        address: newVendorForm.address.trim() || null,
      });
      setVendors((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      if (showModal) {
        setForm((prev) => ({ ...prev, vendor: created.name }));
      }
      setNewVendorForm(EMPTY_VENDOR_FORM);
      notify.success(`Vendor "${created.name}" added`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to add vendor');
    } finally {
      setSavingVendorModal(false);
    }
  };

  const handleRemoveVendorFromModal = async (v) => {
    const confirmed = await confirmAction({
      title: 'Delete Vendor?',
      text: `Remove "${v.name}" from vendors?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteItVendor(v.id);
      setVendors((prev) => prev.filter((item) => item.id !== v.id));
      if (vendorFilter === v.name) setVendorFilter('all');
      if (normalizeVendorKey(form.vendor) === normalizeVendorKey(v.name)) {
        setForm((prev) => ({ ...prev, vendor: '' }));
      }
      notify.success(`Vendor "${v.name}" deleted`);
    } catch (err) {
      notify.error(err?.response?.data?.message || 'Failed to delete vendor');
    }
  };

  if (!canView) {
    return (
      <div className="it-products-page container-fluid py-4">
        <div className="alert alert-danger" role="alert">
          <i className="fa-solid fa-lock me-2" aria-hidden="true" />
          You do not have permission to view IT Assets.
        </div>
      </div>
    );
  }

  return (
    <div className="it-products-page container-fluid py-3">
      <div className="page-header d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div className="d-flex align-items-center gap-2">
          <span className="metric-icon-box bg-primary-subtle text-primary" style={{ width: 38, height: 38, fontSize: '1rem' }}>
            <i className="fa-solid fa-microchip" aria-hidden="true" />
          </span>
          <div>
            <h1>IT Asset</h1>
            <small className="text-muted">IT hardware, devices &amp; stock SKUs</small>
          </div>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() =>
              printBarcodeCutSheet({
                sheetTitle: 'IT Asset Catalog — All Barcode Tags',
                sheetSubtitle: '1-page cut-out sheet · Cut along dashed lines to affix on each hardware box/item',
                items: items.map((item) => ({
                  code: item.product_code || `ITP-${String(item.id).padStart(4, '0')}`,
                  publicId: item.public_id,
                  title: item.name,
                  category: item.category || 'IT Asset',
                  subtitle: [item.brand, item.model].filter(Boolean).join(' · '),
                })),
              })
            }
            disabled={loading || items.length === 0}
            title="Print all listed IT Asset barcodes on 1 cut-out A4 sheet"
          >
            <i className="fa-solid fa-print me-1" aria-hidden="true" />
            Print All ({items.length})
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={fetchProducts}
            disabled={loading}
            title="Refresh list"
          >
            <i className={`fa-solid fa-rotate ${loading ? 'fa-spin' : ''} me-1`} aria-hidden="true" />
            Refresh
          </button>
          {canManage && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setShowCategoryModal(true)}
              >
                <i className="fa-solid fa-tags me-1" aria-hidden="true" />
                Categories ({categories.length})
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setShowBrandModal(true)}
              >
                <i className="fa-solid fa-copyright me-1" aria-hidden="true" />
                Brands ({brands.length})
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setShowVendorModal(true)}
              >
                <i className="fa-solid fa-building me-1" aria-hidden="true" />
                Vendors ({vendors.length})
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={openAddModal}>
                <i className="fa-solid fa-plus me-1" aria-hidden="true" />
                Add IT Asset
              </button>
            </>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="row g-3 mb-3">
        {[
          {
            label: 'Total IT Assets',
            value: summary.total_products ?? 0,
            icon: 'fa-microchip',
            color: 'primary',
            hint: 'Registered SKUs',
          },
          {
            label: 'Active Assets',
            value: summary.active_products ?? 0,
            icon: 'fa-circle-check',
            color: 'success',
            hint: 'In catalog',
          },
          {
            label: 'Total Stock Units',
            value: summary.total_units ?? 0,
            icon: 'fa-boxes-stacked',
            color: 'info',
            hint: `Value ${formatCurrency(summary.total_value)}`,
          },
          {
            label: 'Low / Out of Stock',
            value: summary.low_stock_count ?? 0,
            icon: 'fa-triangle-exclamation',
            color: Number(summary.low_stock_count) > 0 ? 'danger' : 'secondary',
            hint: 'Needs restock',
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
            <div className="col-lg-3">
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-transparent">
                  <i className="fa-solid fa-magnifying-glass text-muted" aria-hidden="true" />
                </span>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Search name, code, brand, model..."
                  aria-label="Search IT assets"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
            </div>

            <div className="col-sm-6 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-sm-6 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by brand"
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
              >
                <option value="all">All Brands</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-sm-6 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by vendor"
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
              >
                <option value="all">All Vendors</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-sm-6 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="discontinued">Discontinued</option>
              </select>
            </div>

            <div className="col-lg-1 d-flex align-items-center justify-content-between gap-2">
              <div className="form-check mb-0">
                <input
                  id="lowStockFilterCheck"
                  type="checkbox"
                  className="form-check-input"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                />
                <label htmlFor="lowStockFilterCheck" className="form-check-label small">
                  Low
                </label>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={resetFilters}
                  title="Clear filters"
                >
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              )}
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

      {/* Assets Table */}
      <div className="card table-card">
        <div className="table-responsive">
          <table className="table table-hover mb-0">
            <thead>
              <tr>
                <th>Code</th>
                <th>Asset Details</th>
                <th>Category</th>
                <th>Stock</th>
                <th>Unit Price</th>
                <th>Vendor / Date</th>
                <th>Status</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center py-5 text-muted">
                    <div className="spinner-border spinner-border-sm text-primary me-2" role="status" />
                    Loading IT assets...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-5 text-muted">
                    <i className="fa-solid fa-box-open fa-2x mb-2 d-block opacity-50" aria-hidden="true" />
                    {hasActiveFilters
                      ? 'No IT assets match your current search/filter.'
                      : 'No IT assets registered yet.'}
                    {canManage && !hasActiveFilters && (
                      <div className="mt-3">
                        <button type="button" className="btn btn-sm btn-primary" onClick={openAddModal}>
                          <i className="fa-solid fa-plus me-1" aria-hidden="true" />
                          Add First IT Asset
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const isLowStock =
                    item.status !== 'discontinued' && Number(item.quantity) <= Number(item.min_stock);
                  const statusMeta = STATUS_META[item.status] || STATUS_META.active;
                  const purchaseDateText = formatDisplayDate(item.purchase_date);
                  const pcBadges = getPcSpecBadges(item.pc_specs);
                  const quickSummaryText = [
                    [item.brand, item.model].filter(Boolean).join(' · '),
                    item.specifications,
                  ]
                    .filter(Boolean)
                    .join(' — ');

                  return (
                    <tr
                      key={item.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => openDetailModal(item)}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <BarcodeBadge
                          code={item.product_code || `ITP-${String(item.id).padStart(4, '0')}`}
                          publicId={item.public_id}
                          title={item.name}
                          subtitle={[item.category, item.brand, item.model].filter(Boolean).join(' • ')}
                          variant="table"
                          height={15}
                        />
                      </td>
                      <td>
                        <div className="d-flex align-items-center flex-wrap gap-2">
                          <span className="fw-semibold">{item.name}</span>
                          {item.imei_number && (
                            <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                              <i className="fa-solid fa-mobile-screen-button me-1" aria-hidden="true" />
                              IMEI: {item.imei_number}
                            </span>
                          )}
                          {pcBadges.length > 0 && (
                            <button
                              type="button"
                              className="specs-chip-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDetailModal(item);
                              }}
                              title="Open full overall details & hardware specs popup"
                            >
                              <i className="fa-solid fa-microchip" aria-hidden="true" />
                              {pcBadges.length} Specs
                            </button>
                          )}
                        </div>
                        {quickSummaryText && (
                          <div className="text-muted small specs-preview" title={quickSummaryText}>
                            {quickSummaryText}
                          </div>
                        )}
                      </td>
                      <td className="text-nowrap">
                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                          {item.category}
                        </span>
                      </td>
                      <td className="text-nowrap">
                        <div className="fw-semibold">
                          {item.quantity} <span className="text-muted fw-normal small">{item.unit || 'pcs'}</span>
                        </div>
                        {isLowStock ? (
                          <span className="badge bg-danger-subtle text-danger border border-danger-subtle mt-1">
                            Low (min {item.min_stock})
                          </span>
                        ) : (
                          <div className="text-muted small">Min {item.min_stock}</div>
                        )}
                      </td>
                      <td className="text-nowrap">
                        <div className="fw-semibold">{formatCurrency(item.unit_price)}</div>
                        <div className="text-muted small">
                          Total {formatCurrency(Number(item.quantity || 0) * Number(item.unit_price || 0))}
                        </div>
                      </td>
                      <td className="text-nowrap">
                        <div className="fw-medium">
                          {item.vendor ? (
                            <span>
                              <i className="fa-solid fa-building text-muted me-1" aria-hidden="true" />
                              {item.vendor}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </div>
                        {(purchaseDateText || item.warranty_months != null) && (
                          <div className="text-muted small">
                            {purchaseDateText || '—'}
                            {item.warranty_months != null ? ` · ${item.warranty_months}m warranty` : ''}
                          </div>
                        )}
                      </td>
                      <td className="text-nowrap">
                        <span className={`badge ${statusMeta.badge}`}>{statusMeta.label}</span>
                      </td>
                      <td className="text-end text-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-info"
                            onClick={() => openDetailModal(item)}
                            title="View overall details popup"
                          >
                            <i className="fa-solid fa-eye" aria-hidden="true" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="btn btn-outline-primary"
                                onClick={() => openEditModal(item)}
                                title="Edit asset"
                              >
                                <i className="fa-solid fa-pen" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-danger"
                                onClick={() => handleDelete(item)}
                                title="Delete asset"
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

      {/* Overall IT Asset Details Popup */}
      {detailItem && (
        <div
          className="it-product-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="itProductDetailTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailItem(null);
          }}
        >
          <div className="it-product-modal-dialog vendor-detail-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <span className="it-modal-icon-badge">
                  <i className="fa-solid fa-cube" aria-hidden="true" />
                </span>
                <div>
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span className="product-code-pill">
                      {detailItem.product_code || `ITP-${String(detailItem.id).padStart(4, '0')}`}
                    </span>
                    <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                      {detailItem.category}
                    </span>
                    <span className={`badge ${(STATUS_META[detailItem.status] || STATUS_META.active).badge}`}>
                      {(STATUS_META[detailItem.status] || STATUS_META.active).label}
                    </span>
                    {detailItem.status !== 'discontinued' && Number(detailItem.quantity) <= Number(detailItem.min_stock) && (
                      <span className="badge bg-danger-subtle text-danger border border-danger-subtle">
                        Low Stock Alert
                      </span>
                    )}
                  </div>
                  <h5 id="itProductDetailTitle" className="mb-0 mt-1 fw-bold">
                    {detailItem.name}
                  </h5>
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close details popup"
                onClick={() => setDetailItem(null)}
              />
            </div>

            <div className="it-product-modal-body">
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 p-3 rounded-3 border bg-body-tertiary">
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div className="small text-muted mb-1">
                    <strong>Brand &amp; Model:</strong>{' '}
                    {[detailItem.brand, detailItem.model].filter(Boolean).join(' • ') || 'Not specified'}
                  </div>
                  {detailItem.imei_number && (
                    <div className="small mb-2">
                      <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                        <i className="fa-solid fa-mobile-screen-button me-1" aria-hidden="true" />
                        IMEI / Serial: {detailItem.imei_number}
                      </span>
                    </div>
                  )}
                  <div className="row g-2 mt-1">
                    <div className="col-6 col-sm-3">
                      <div className="p-2 rounded border bg-body">
                        <div className="text-muted text-uppercase fw-bold" style={{ fontSize: '0.65rem' }}>
                          Stock
                        </div>
                        <div className="fw-bold">
                          {detailItem.quantity} {detailItem.unit || 'pcs'}
                        </div>
                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                          Min: {detailItem.min_stock}
                        </div>
                      </div>
                    </div>
                    <div className="col-6 col-sm-3">
                      <div className="p-2 rounded border bg-body">
                        <div className="text-muted text-uppercase fw-bold" style={{ fontSize: '0.65rem' }}>
                          Unit Price
                        </div>
                        <div className="fw-bold">{formatCurrency(detailItem.unit_price)}</div>
                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                          Per {detailItem.unit || 'unit'}
                        </div>
                      </div>
                    </div>
                    <div className="col-6 col-sm-3">
                      <div className="p-2 rounded border bg-body">
                        <div className="text-muted text-uppercase fw-bold" style={{ fontSize: '0.65rem' }}>
                          Total Value
                        </div>
                        <div className="fw-bold">
                          {formatCurrency(Number(detailItem.quantity || 0) * Number(detailItem.unit_price || 0))}
                        </div>
                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                          Current stock
                        </div>
                      </div>
                    </div>
                    <div className="col-6 col-sm-3">
                      <div className="p-2 rounded border bg-body">
                        <div className="text-muted text-uppercase fw-bold" style={{ fontSize: '0.65rem' }}>
                          Purchase &amp; Warranty
                        </div>
                        <div className="fw-bold text-truncate">
                          {formatDisplayDate(detailItem.purchase_date) || '—'}
                        </div>
                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                          {detailItem.warranty_months != null ? `${detailItem.warranty_months} months` : 'No warranty'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex-shrink-0">
                  <BarcodeBadge
                    code={detailItem.product_code || `ITP-${String(detailItem.id).padStart(4, '0')}`}
                    publicId={detailItem.public_id}
                    title={detailItem.name}
                    subtitle={[detailItem.category, detailItem.brand, detailItem.model].filter(Boolean).join(' • ')}
                    variant="card"
                    showQr
                    height={36}
                  />
                </div>
              </div>

              <div className="row g-3">
                <div className="col-md-6">
                  <div className="border rounded-3 p-3 h-100 bg-body">
                    <div className="text-uppercase text-muted fw-bold small mb-2">
                      <i className="fa-solid fa-building me-1 text-primary" aria-hidden="true" />
                      Vendor &amp; Audit Info
                    </div>
                    <div className="small mb-1">
                      <strong>Vendor / Supplier:</strong> {detailItem.vendor || '—'}
                    </div>
                    <div className="small mb-1">
                      <strong>Created By:</strong> {detailItem.created_by_name || 'System'}
                    </div>
                    <div className="small text-muted">
                      <strong>Last Updated:</strong>{' '}
                      {detailItem.updated_at ? new Date(detailItem.updated_at).toLocaleString() : '—'}
                      {detailItem.updated_by_name ? ` (${detailItem.updated_by_name})` : ''}
                    </div>
                  </div>
                </div>
                <div className="col-md-6">
                  <div className="border rounded-3 p-3 h-100 bg-body">
                    <div className="text-uppercase text-muted fw-bold small mb-2">
                      <i className="fa-solid fa-file-lines me-1 text-primary" aria-hidden="true" />
                      Specifications &amp; Notes
                    </div>
                    <div className="small mb-1">
                      <strong>Specifications:</strong> {detailItem.specifications || 'No summary added'}
                    </div>
                    <div className="small text-muted">
                      <strong>Remarks / Notes:</strong> {detailItem.notes || 'None'}
                    </div>
                  </div>
                </div>
              </div>

              {getPcSpecBadges(detailItem.pc_specs).length > 0 && (
                <div className="border rounded-3 p-3 bg-body">
                  <div className="text-uppercase text-muted fw-bold small mb-2">
                    <i className="fa-solid fa-microchip me-1 text-primary" aria-hidden="true" />
                    Full PC Hardware Configuration ({getPcSpecBadges(detailItem.pc_specs).length} Components)
                  </div>
                  <div className="row g-2">
                    {getPcSpecBadges(detailItem.pc_specs).map((spec) => (
                      <div key={spec.key} className="col-sm-6 col-lg-4">
                        <div className="p-2 rounded border bg-body-tertiary h-100">
                          <div className="text-muted fw-bold text-uppercase" style={{ fontSize: '0.65rem' }}>
                            {spec.label}
                          </div>
                          <div className="small fw-semibold">{spec.value}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border rounded-3 p-3 bg-body">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <div className="text-uppercase text-muted fw-bold small">
                    <i className="fa-solid fa-share-nodes me-1 text-primary" aria-hidden="true" />
                    Allocated / Assigned Desk Units
                  </div>
                  {detailLoading && <div className="spinner-border spinner-border-sm text-primary" />}
                </div>
                {!detailLoading && Array.isArray(detailTrack?.allocated_assets) && detailTrack.allocated_assets.length > 0 ? (
                  <div className="row g-2">
                    {detailTrack.allocated_assets.map((unit) => (
                      <div key={unit.id} className="col-sm-6">
                        <div className="p-2 rounded border bg-body-tertiary d-flex justify-content-between align-items-center gap-2">
                          <div>
                            <div className="small fw-bold">
                              {unit.desk_no ? `Desk ${unit.desk_no}` : unit.office_name || 'Unassigned'}
                              {unit.desk_code ? ` (${unit.desk_code})` : ''}
                            </div>
                            <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                              {unit.employee_name || 'Open Desk'} · {unit.status}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary py-0 px-2"
                            onClick={() =>
                              window.open(
                                `/asset-track/${encodeURIComponent(unit.public_id || unit.tracking_code || unit.asset_tag)}`,
                                '_blank',
                                'noopener,noreferrer'
                              )
                            }
                          >
                            {unit.tracking_code || unit.asset_tag}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : !detailLoading ? (
                  <div className="text-muted small">
                    No units have been assigned from this SKU to desks yet — all {detailItem.quantity} units are in stock.
                  </div>
                ) : null}
              </div>
            </div>

            <div className="it-product-modal-footer justify-content-between flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-outline-primary btn-sm"
                onClick={() =>
                  window.open(
                    `/asset-track/${encodeURIComponent(
                      detailItem.public_id || detailItem.product_code || `ITP-${String(detailItem.id).padStart(4, '0')}`
                    )}`,
                    '_blank',
                    'noopener,noreferrer'
                  )
                }
              >
                <i className="fa-solid fa-arrow-up-right-from-square me-1" aria-hidden="true" />
                Open Online Tracking Page
              </button>
              <div className="d-flex gap-2">
                {canManage && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const target = detailItem;
                      setDetailItem(null);
                      openEditModal(target);
                    }}
                  >
                    <i className="fa-solid fa-pen me-1" aria-hidden="true" />
                    Edit Asset
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDetailItem(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit IT Asset Modal (Structured & Polished) */}
      {showModal && canManage && (
        <div
          className="it-product-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="itProductModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setShowModal(false);
          }}
        >
          <div className="it-product-modal-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-microchip" aria-hidden="true" />
                </div>
                <div>
                  <h5 id="itProductModalTitle" className="mb-0 fw-bold">
                    {editingItem ? 'Edit IT Asset' : 'Add New IT Asset'}
                  </h5>
                  <div className="text-muted small">
                    Enter product details, stock & pricing, vendor, and purchase date
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                disabled={submitting}
                onClick={() => setShowModal(false)}
              />
            </div>

            <form onSubmit={handleSave} className="d-flex flex-column flex-grow-1 overflow-hidden">
              <div className="it-product-modal-body">
                {/* Section 1: Asset Identification */}
                <div className="it-form-section">
                  <div className="it-form-section-header">
                    <span className="it-form-section-title">
                      <i className="fa-solid fa-tag" aria-hidden="true" />
                      Asset Identification
                    </span>
                    <span className="product-code-pill">
                      {editingItem
                        ? editingItem.product_code || `ITP-${String(editingItem.id).padStart(4, '0')}`
                        : `${nextCode} (Auto)`}
                    </span>
                  </div>

                  <div className="row g-3">
                    <div className="col-md-8">
                      <label htmlFor="itProdName" className="form-label fw-medium small mb-1">
                        Asset Name <span className="text-danger">*</span>
                      </label>
                      <input
                        id="itProdName"
                        name="name"
                        type="text"
                        className="form-control"
                        required
                        maxLength={255}
                        placeholder="e.g., MikroTik Gigabit Core Router"
                        value={form.name}
                        onChange={handleFormChange}
                        autoFocus
                      />
                    </div>

                    <div className="col-md-4">
                      <label htmlFor="itProdCode" className="form-label fw-medium small mb-1">
                        Asset Code <span className="text-muted fw-normal">(Auto)</span>
                      </label>
                      <input
                        id="itProdCode"
                        type="text"
                        className="form-control auto-code-input"
                        readOnly
                        tabIndex={-1}
                        value={
                          editingItem
                            ? editingItem.product_code || `ITP-${String(editingItem.id).padStart(4, '0')}`
                            : `${nextCode} (Auto)`
                        }
                        title="Asset code is generated automatically"
                      />
                    </div>

                    <div className="col-md-4">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <label htmlFor="itProdCategory" className="form-label fw-medium small mb-0">
                          Category <span className="text-danger">*</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-link it-inline-add-btn"
                          onClick={() => setShowCategoryModal(true)}
                        >
                          + Add Category
                        </button>
                      </div>
                      <select
                        id="itProdCategory"
                        name="category"
                        className="form-select"
                        required
                        value={form.category}
                        onChange={handleFormChange}
                      >
                        <option value="">
                          {categoryDropdownOptions.length === 0
                            ? 'Add Category first...'
                            : 'Select Category'}
                        </option>
                        {categoryDropdownOptions.map((catName) => (
                          <option key={catName} value={catName}>
                            {catName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-md-4">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <label htmlFor="itProdBrand" className="form-label fw-medium small mb-0">
                          Brand
                        </label>
                        <button
                          type="button"
                          className="btn btn-link it-inline-add-btn"
                          onClick={() => setShowBrandModal(true)}
                        >
                          + Add Brand
                        </button>
                      </div>
                      <select
                        id="itProdBrand"
                        name="brand"
                        className="form-select"
                        value={form.brand}
                        onChange={handleFormChange}
                      >
                        <option value="">
                          {brandDropdownOptions.length === 0
                            ? 'Add Brand first...'
                            : 'Select Brand'}
                        </option>
                        {brandDropdownOptions.map((brandName) => (
                          <option key={brandName} value={brandName}>
                            {brandName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-md-4">
                      <label htmlFor="itProdModel" className="form-label fw-medium small mb-1">
                        Model
                      </label>
                      <input
                        id="itProdModel"
                        name="model"
                        type="text"
                        className="form-control"
                        maxLength={150}
                        placeholder="e.g., RB750Gr3"
                        value={form.model}
                        onChange={handleFormChange}
                      />
                    </div>

                    {(isMobileCategory(form.category) || Boolean(form.imei_number)) && (
                      <div className="col-12">
                        <label htmlFor="itProdImei" className="form-label fw-medium small mb-1">
                          <i className="fa-solid fa-mobile-screen-button text-primary me-1" aria-hidden="true" />
                          IMEI Number
                          <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-2">
                            Mobile IMEI
                          </span>
                        </label>
                        <input
                          id="itProdImei"
                          name="imei_number"
                          type="text"
                          className="form-control"
                          maxLength={120}
                          placeholder="Enter IMEI 1 / IMEI 2 (e.g., 356938035643809)"
                          value={form.imei_number}
                          onChange={handleFormChange}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Conditional Section: PC Full Configuration */}
                {(isPcCategory(form.category) || hasAnyPcSpecs(form.pc_specs)) && (
                  <div className="it-form-section">
                    <div className="it-form-section-header">
                      <span className="it-form-section-title">
                        <i className="fa-solid fa-computer" aria-hidden="true" />
                        PC Full Hardware Configuration
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline-primary btn-sm py-0 px-2"
                        onClick={handleAddCustomPcPart}
                      >
                        <i className="fa-solid fa-plus me-1" aria-hidden="true" />
                        Add Extra Part
                      </button>
                    </div>

                    <div className="row g-2">
                      {PC_SPEC_FIELDS.map((field) => (
                        <div key={field.key} className="col-md-6">
                          <label htmlFor={`pcSpec_${field.key}`} className="form-label fw-medium small mb-1">
                            {field.label}
                          </label>
                          <input
                            id={`pcSpec_${field.key}`}
                            type="text"
                            className="form-control form-control-sm"
                            maxLength={240}
                            placeholder={field.placeholder}
                            value={form.pc_specs?.[field.key] || ''}
                            onChange={(e) => handlePcSpecChange(field.key, e.target.value)}
                          />
                        </div>
                      ))}

                      {(form.pc_specs?.custom_parts || []).map((part, idx) => (
                        <div key={`custom-part-${idx}`} className="col-12">
                          <div className="row g-2 align-items-center">
                            <div className="col-sm-4">
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                maxLength={80}
                                placeholder="Part Name (e.g., WiFi Card, UPS)"
                                value={part.label || ''}
                                onChange={(e) => handleCustomPcPartChange(idx, 'label', e.target.value)}
                              />
                            </div>
                            <div className="col-sm-7">
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                maxLength={240}
                                placeholder="Specification / Model"
                                value={part.value || ''}
                                onChange={(e) => handleCustomPcPartChange(idx, 'value', e.target.value)}
                              />
                            </div>
                            <div className="col-sm-1 text-end">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger py-1 px-2"
                                title="Remove part"
                                onClick={() => handleRemoveCustomPcPart(idx)}
                              >
                                <i className="fa-solid fa-trash fa-xs" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Section 2: Stock, Pricing & Purchase Details */}
                <div className="it-form-section">
                  <div className="it-form-section-header">
                    <span className="it-form-section-title">
                      <i className="fa-solid fa-cart-shopping" aria-hidden="true" />
                      Stock, Pricing &amp; Purchase Details
                    </span>
                    <span className="it-form-total-pill">
                      Total: {formatCurrency(estimatedTotal)}
                    </span>
                  </div>

                  <div className="row g-3">
                    <div className="col-6 col-md-3">
                      <label htmlFor="itProdQty" className="form-label fw-medium small mb-1">
                        Quantity
                      </label>
                      <input
                        id="itProdQty"
                        name="quantity"
                        type="number"
                        min="0"
                        step="1"
                        className="form-control"
                        value={form.quantity}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-6 col-md-3">
                      <label htmlFor="itProdUnit" className="form-label fw-medium small mb-1">
                        Unit
                      </label>
                      <select
                        id="itProdUnit"
                        name="unit"
                        className="form-select"
                        value={form.unit}
                        onChange={handleFormChange}
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-6 col-md-3">
                      <label htmlFor="itProdMinStock" className="form-label fw-medium small mb-1">
                        Min Stock Alert
                      </label>
                      <input
                        id="itProdMinStock"
                        name="min_stock"
                        type="number"
                        min="0"
                        step="1"
                        className="form-control"
                        value={form.min_stock}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-6 col-md-3">
                      <label htmlFor="itProdPrice" className="form-label fw-medium small mb-1">
                        Unit Price (BDT)
                      </label>
                      <input
                        id="itProdPrice"
                        name="unit_price"
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control"
                        value={form.unit_price}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-md-5">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <label htmlFor="itProdVendor" className="form-label fw-medium small mb-0">
                          Vendor / Supplier
                        </label>
                        <button
                          type="button"
                          className="btn btn-link it-inline-add-btn"
                          onClick={() => setShowVendorModal(true)}
                        >
                          + Add Vendor
                        </button>
                      </div>
                      <div className="it-vendor-autocomplete">
                        <input
                          id="itProdVendor"
                          name="vendor"
                          type="text"
                          autoComplete="off"
                          className="form-control"
                          maxLength={200}
                          placeholder="Type or select vendor..."
                          value={form.vendor}
                          onFocus={() => setVendorSuggestionsOpen(true)}
                          onBlur={handleVendorBlur}
                          onKeyDown={handleVendorKeyDown}
                          onChange={handleFormChange}
                        />
                        {vendorSuggestionsOpen &&
                          (filteredVendorSuggestions.length > 0 ||
                            (typedVendorClean && !exactVendorMatch)) && (
                            <div className="it-vendor-suggestions" role="listbox" aria-label="Vendor suggestions">
                              {filteredVendorSuggestions.map((v, idx) => {
                                const isExact = exactVendorMatch && exactVendorMatch.id === v.id;
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    className={`it-vendor-suggestion-item ${
                                      vendorHighlightIdx === idx ? 'is-highlighted' : ''
                                    }`}
                                    onMouseDown={(ev) => {
                                      ev.preventDefault();
                                      handleSelectVendorSuggestion(v.name);
                                    }}
                                  >
                                    <span>
                                      <i className="fa-solid fa-building text-muted me-2" aria-hidden="true" />
                                      {v.name}
                                    </span>
                                    {isExact && (
                                      <span className="badge bg-success-subtle text-success border border-success-subtle">
                                        Existing
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                              {typedVendorClean && !exactVendorMatch && (
                                <button
                                  type="button"
                                  disabled={savingNewVendor}
                                  className={`it-vendor-suggestion-item is-create-new ${
                                    vendorHighlightIdx === filteredVendorSuggestions.length
                                      ? 'is-highlighted'
                                      : ''
                                  }`}
                                  onMouseDown={(ev) => {
                                    ev.preventDefault();
                                    handleQuickCreateVendor(typedVendorClean);
                                  }}
                                >
                                  <span>
                                    <i className="fa-solid fa-plus me-2" aria-hidden="true" />
                                    {savingNewVendor
                                      ? 'Saving vendor...'
                                      : `Add "${typedVendorClean}" as new vendor`}
                                  </span>
                                  <span className="badge bg-primary-subtle text-primary">New</span>
                                </button>
                              )}
                            </div>
                          )}
                      </div>
                      {exactVendorMatch &&
                        form.vendor.trim() !== exactVendorMatch.name && (
                          <div className="form-text text-success small mt-1">
                            Matches existing vendor <strong>{exactVendorMatch.name}</strong> (duplicate prevented).
                          </div>
                        )}
                    </div>

                    <div className="col-6 col-md-3">
                      <label htmlFor="itProdPurchaseDate" className="form-label fw-medium small mb-1">
                        Purchase Date
                      </label>
                      <input
                        id="itProdPurchaseDate"
                        name="purchase_date"
                        type="date"
                        className="form-control"
                        value={form.purchase_date}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-6 col-md-2">
                      <label htmlFor="itProdWarranty" className="form-label fw-medium small mb-1">
                        Warranty (Mo)
                      </label>
                      <input
                        id="itProdWarranty"
                        name="warranty_months"
                        type="number"
                        min="0"
                        step="1"
                        className="form-control"
                        placeholder="12"
                        value={form.warranty_months}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-12 col-md-2">
                      <label htmlFor="itProdStatus" className="form-label fw-medium small mb-1">
                        Status
                      </label>
                      <select
                        id="itProdStatus"
                        name="status"
                        className="form-select"
                        value={form.status}
                        onChange={handleFormChange}
                      >
                        <option value="active">Active</option>
                        <option value="out_of_stock">Out of Stock</option>
                        <option value="discontinued">Discontinued</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 3: Technical Specs & Notes */}
                <div className="it-form-section">
                  <div className="it-form-section-header">
                    <span className="it-form-section-title">
                      <i className="fa-solid fa-sliders" aria-hidden="true" />
                      Specifications &amp; Notes
                    </span>
                  </div>

                  <div className="row g-3">
                    <div className="col-md-6">
                      <label htmlFor="itProdSpecs" className="form-label fw-medium small mb-1">
                        Technical Specifications
                      </label>
                      <textarea
                        id="itProdSpecs"
                        name="specifications"
                        rows={2}
                        className="form-control"
                        maxLength={4000}
                        placeholder="CPU, RAM, ports, capacity, or license details..."
                        value={form.specifications}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="col-md-6">
                      <label htmlFor="itProdNotes" className="form-label fw-medium small mb-1">
                        Remarks / Notes
                      </label>
                      <textarea
                        id="itProdNotes"
                        name="notes"
                        rows={2}
                        className="form-control"
                        maxLength={2000}
                        placeholder="Optional invoice ref or internal notes..."
                        value={form.notes}
                        onChange={handleFormChange}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="it-product-modal-footer">
                <span className="text-muted small">
                  Fields marked <span className="text-danger">*</span> are required
                </span>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    disabled={submitting}
                    onClick={() => setShowModal(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary px-4" disabled={submitting}>
                    {submitting ? (
                      <>
                        <span className="spinner-border spinner-border-sm me-2" role="status" />
                        Saving...
                      </>
                    ) : editingItem ? (
                      <>
                        <i className="fa-solid fa-check me-1" aria-hidden="true" />
                        Update Asset
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-check me-1" aria-hidden="true" />
                        Save Asset
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Manage Category Modal */}
      {showCategoryModal && canManage && (
        <div
          className="it-product-modal-backdrop master-modal-layer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="itCategoryModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingCategory) setShowCategoryModal(false);
          }}
        >
          <div className="it-product-modal-dialog master-modal-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-tags" aria-hidden="true" />
                </div>
                <h5 id="itCategoryModalTitle" className="mb-0 fw-semibold">
                  Add / Manage Categories
                </h5>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                disabled={savingCategory}
                onClick={() => setShowCategoryModal(false)}
              />
            </div>
            <div className="it-product-modal-body">
              <form onSubmit={handleAddCategory}>
                <label htmlFor="newItCategoryInput" className="form-label fw-medium small">
                  New Category Name &amp; Tag
                </label>
                <div className="input-group">
                  <input
                    id="newItCategoryInput"
                    type="text"
                    className="form-control"
                    maxLength={100}
                    placeholder="e.g., Fan, Router, Laptop..."
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    autoFocus
                  />
                  <input
                    type="text"
                    className="form-control text-uppercase"
                    style={{ maxWidth: '120px' }}
                    maxLength={10}
                    placeholder="Tag e.g. FAN"
                    value={newCategoryTag}
                    onChange={(e) => setNewCategoryTag(e.target.value.toUpperCase())}
                    title="Used in barcodes: SN-I-<TAG>-0001"
                  />
                  <button type="submit" className="btn btn-primary" disabled={savingCategory}>
                    {savingCategory ? 'Adding...' : 'Add Category'}
                  </button>
                </div>
                <div className="form-text small">Tag is used in barcodes, e.g. SN-I-FAN-0103.</div>
              </form>

              <div>
                <div className="small text-muted fw-medium mb-2">
                  Saved Categories ({categories.length})
                </div>
                {categories.length === 0 ? (
                  <div className="text-center text-muted small py-4 border rounded">
                    No categories added yet. Add your first category above to show it in the dropdown.
                  </div>
                ) : (
                  <div className="it-master-list">
                    {categories.map((cat) => (
                      <div key={cat.id} className="it-master-item">
                        <span className="fw-medium">{cat.name}</span>
                        {editingCategoryId === cat.id ? (
                          <div className="d-flex align-items-center gap-2 ms-auto">
                            <span className="small text-muted">Tag</span>
                            <input
                              type="text"
                              className="form-control form-control-sm text-uppercase"
                              style={{ maxWidth: '110px' }}
                              maxLength={10}
                              value={editingCategoryTag}
                              onChange={(e) => setEditingCategoryTag(e.target.value.toUpperCase())}
                              autoFocus
                              aria-label={`Tag for ${cat.name}`}
                            />
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={savingCategoryTag}
                              onClick={() => handleSaveCategoryTag(cat)}
                            >
                              {savingCategoryTag ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary"
                              disabled={savingCategoryTag}
                              onClick={cancelEditCategoryTag}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="d-flex align-items-center gap-2 ms-auto">
                            <span
                              className={`badge ${cat.tag ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-warning-subtle text-warning border border-warning-subtle'}`}
                              title="Barcode tag: SN-I-<TAG>-0001"
                            >
                              {cat.tag ? `Tag: ${cat.tag}` : 'No tag'}
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary"
                              onClick={() => startEditCategoryTag(cat)}
                              title={`Edit tag for ${cat.name}`}
                            >
                              <i className="fa-solid fa-pen" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() => handleRemoveCategory(cat)}
                              title={`Delete ${cat.name}`}
                            >
                              <i className="fa-solid fa-trash" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="it-product-modal-footer justify-content-end">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCategoryModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Manage Brand Modal */}
      {showBrandModal && canManage && (
        <div
          className="it-product-modal-backdrop master-modal-layer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="itBrandModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingBrand) setShowBrandModal(false);
          }}
        >
          <div className="it-product-modal-dialog master-modal-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-copyright" aria-hidden="true" />
                </div>
                <h5 id="itBrandModalTitle" className="mb-0 fw-semibold">
                  Add / Manage Brands
                </h5>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                disabled={savingBrand}
                onClick={() => setShowBrandModal(false)}
              />
            </div>
            <div className="it-product-modal-body">
              <form onSubmit={handleAddBrand}>
                <label htmlFor="newItBrandInput" className="form-label fw-medium small">
                  New Brand Name
                </label>
                <div className="input-group">
                  <input
                    id="newItBrandInput"
                    type="text"
                    className="form-control"
                    maxLength={120}
                    placeholder="e.g., MikroTik, Dell, TP-Link, Cisco..."
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="btn btn-primary" disabled={savingBrand}>
                    {savingBrand ? 'Adding...' : 'Add Brand'}
                  </button>
                </div>
              </form>

              <div>
                <div className="small text-muted fw-medium mb-2">
                  Saved Brands ({brands.length})
                </div>
                {brands.length === 0 ? (
                  <div className="text-center text-muted small py-4 border rounded">
                    No brands added yet. Add your first brand above to show it in the dropdown.
                  </div>
                ) : (
                  <div className="it-master-list">
                    {brands.map((b) => (
                      <div key={b.id} className="it-master-item">
                        <span className="fw-medium">{b.name}</span>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => handleRemoveBrand(b)}
                          title={`Delete ${b.name}`}
                        >
                          <i className="fa-solid fa-trash" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="it-product-modal-footer justify-content-end">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowBrandModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Manage Vendor Modal */}
      {showVendorModal && canManage && (
        <div
          className="it-product-modal-backdrop master-modal-layer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="itVendorModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingVendorModal) setShowVendorModal(false);
          }}
        >
          <div className="it-product-modal-dialog master-modal-dialog">
            <div className="it-product-modal-header">
              <div className="it-modal-title-wrap">
                <div className="it-modal-icon-badge">
                  <i className="fa-solid fa-building" aria-hidden="true" />
                </div>
                <div>
                  <h5 id="itVendorModalTitle" className="mb-0 fw-semibold">
                    Add / Manage Vendors
                  </h5>
                  <div className="text-muted small">Duplicate vendor names are blocked automatically</div>
                </div>
              </div>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                disabled={savingVendorModal}
                onClick={() => setShowVendorModal(false)}
              />
            </div>
            <div className="it-product-modal-body">
              <form onSubmit={handleAddVendorFromModal} className="it-form-section">
                <div className="row g-2">
                  <div className="col-12">
                    <label htmlFor="newItVendorName" className="form-label fw-medium small mb-1">
                      Vendor / Supplier Name <span className="text-danger">*</span>
                    </label>
                    <input
                      id="newItVendorName"
                      type="text"
                      className="form-control"
                      maxLength={200}
                      required
                      placeholder="e.g., Ryans Computers, Star Tech..."
                      value={newVendorForm.name}
                      onChange={(e) =>
                        setNewVendorForm((prev) => ({ ...prev, name: e.target.value }))
                      }
                      autoFocus
                    />
                  </div>
                  <div className="col-sm-6">
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      maxLength={60}
                      placeholder="Phone (optional)"
                      value={newVendorForm.phone}
                      onChange={(e) =>
                        setNewVendorForm((prev) => ({ ...prev, phone: e.target.value }))
                      }
                    />
                  </div>
                  <div className="col-sm-6">
                    <input
                      type="email"
                      className="form-control form-control-sm"
                      maxLength={150}
                      placeholder="Email (optional)"
                      value={newVendorForm.email}
                      onChange={(e) =>
                        setNewVendorForm((prev) => ({ ...prev, email: e.target.value }))
                      }
                    />
                  </div>
                  <div className="col-12">
                    <div className="input-group input-group-sm">
                      <input
                        type="text"
                        className="form-control"
                        maxLength={255}
                        placeholder="Address (optional)"
                        value={newVendorForm.address}
                        onChange={(e) =>
                          setNewVendorForm((prev) => ({ ...prev, address: e.target.value }))
                        }
                      />
                      <button type="submit" className="btn btn-primary" disabled={savingVendorModal}>
                        {savingVendorModal ? 'Adding...' : 'Add Vendor'}
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              <div>
                <div className="small text-muted fw-medium mb-2">
                  Saved Vendors ({vendors.length})
                </div>
                {vendors.length === 0 ? (
                  <div className="text-center text-muted small py-4 border rounded">
                    No vendors added yet. Add a vendor above to see suggestions in the asset form.
                  </div>
                ) : (
                  <div className="it-master-list">
                    {vendors.map((v) => (
                      <div key={v.id} className="it-master-item">
                        <div>
                          <div className="fw-medium">{v.name}</div>
                          {(v.phone || v.email) && (
                            <div className="text-muted small">
                              {[v.phone, v.email].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => handleRemoveVendorFromModal(v)}
                          title={`Delete ${v.name}`}
                        >
                          <i className="fa-solid fa-trash" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="it-product-modal-footer justify-content-end">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowVendorModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ItProducts;
