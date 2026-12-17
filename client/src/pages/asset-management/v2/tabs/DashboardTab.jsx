import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAssets, isAssetBooked, isAssetInStock } from '@hooks/useAssetData';
import { getItProducts } from '@/services/itProductService';

const formatBdtFull = (amount) => {
  const num = Math.round(Number(amount || 0));
  return `৳ ${num.toLocaleString('en-US')}`;
};

const formatBdtCompact = (amount) => {
  const num = Number(amount || 0);
  if (num >= 10000000) return `৳ ${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `৳ ${(num / 100000).toFixed(2)} L`;
  if (num >= 10000) return `৳ ${Math.round(num).toLocaleString('en-US')}`;
  return `৳ ${Math.round(num).toLocaleString('en-US')}`;
};

const getCategoryMeta = (rawName) => {
  const name = String(rawName || 'Uncategorized').trim() || 'Uncategorized';
  const hay = name.toLowerCase();
  if (/\b(pc|desktop|workstation|computer|server)\b/.test(hay)) {
    return { icon: 'fa-desktop', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.12)' };
  }
  if (/\b(laptop|notebook)\b/.test(hay)) {
    return { icon: 'fa-laptop', color: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.12)' };
  }
  if (/\b(monitor|display|screen)\b/.test(hay)) {
    return { icon: 'fa-display', color: '#6366f1', bg: 'rgba(99, 102, 241, 0.12)' };
  }
  if (/\b(mobile|phone|smartphone|tablet)\b/.test(hay)) {
    return { icon: 'fa-mobile-screen-button', color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.12)' };
  }
  if (/\b(router|switch|onu|olt|mikrotik|network|wifi)\b/.test(hay)) {
    return { icon: 'fa-network-wired', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.12)' };
  }
  if (/\b(ups|power|inverter|battery)\b/.test(hay)) {
    return { icon: 'fa-bolt', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)' };
  }
  if (/\b(ssd|hdd|nvme|storage|ram|memory)\b/.test(hay)) {
    return { icon: 'fa-hard-drive', color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)' };
  }
  if (/\b(processor|cpu|motherboard|gpu)\b/.test(hay)) {
    return { icon: 'fa-microchip', color: '#ec4899', bg: 'rgba(236, 72, 153, 0.12)' };
  }
  if (/\b(printer|scanner)\b/.test(hay)) {
    return { icon: 'fa-print', color: '#64748b', bg: 'rgba(100, 116, 139, 0.14)' };
  }
  if (/\b(keyboard|mouse|headset|webcam|accessory)\b/.test(hay)) {
    return { icon: 'fa-keyboard', color: '#14b8a6', bg: 'rgba(20, 184, 166, 0.12)' };
  }
  return { icon: 'fa-box-archive', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.12)' };
};

const parseDeskSortNum = (val) => {
  const m = String(val || '').trim().match(/^(\d+)/);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
};

const DashboardTab = ({
  setActiveTab,
  summary = null,
  reports = {},
  masters = {},
  onTrackCode = null,
  onOpenDesk = null,
  onOpenScanner = null,
}) => {
  const navigate = useNavigate();
  const {
    allItems: assets,
    desks: fallbackDesks,
    offices: fallbackOffices,
    loading: assetsLoading,
  } = useAssets('', {});

  const [itCatalog, setItCatalog] = useState({ items: [], summary: {} });

  useEffect(() => {
    let mounted = true;
    getItProducts()
      .then((data) => {
        if (!mounted) return;
        setItCatalog({
          items: Array.isArray(data?.items) ? data.items : [],
          summary: data?.summary || {},
        });
      })
      .catch(() => {
        if (mounted) setItCatalog({ items: [], summary: {} });
      });
    return () => {
      mounted = false;
    };
  }, []);

  const desks = useMemo(
    () => (Array.isArray(masters?.desks) && masters.desks.length ? masters.desks : fallbackDesks || []),
    [masters, fallbackDesks]
  );

  const offices = useMemo(
    () => (Array.isArray(masters?.offices) && masters.offices.length ? masters.offices : fallbackOffices || []),
    [masters, fallbackOffices]
  );

  const analytics = useMemo(() => {
    const itItems = itCatalog.items || [];

    // 1. Workstation / Desk metrics
    const totalDesks = desks.length || Number(summary?.desks || 0);
    const assignedDesks = desks.filter((d) => Boolean(d.assigned_user_id)).length;
    const openDesks = Math.max(0, totalDesks - assignedDesks);
    const deskOccupancyPct = totalDesks > 0 ? Math.round((assignedDesks / totalDesks) * 100) : 0;

    // 2. Asset allocation & availability
    let bookedCount = 0;
    let freeRegistryCount = 0;
    let serviceCount = 0;
    let registeredValue = 0;

    let condOptimal = 0;
    let condFair = 0;
    let condAttention = 0;
    let pcCount = 0;
    let mobileImeiCount = 0;
    let warrantySoonCalc = 0;

    const now = new Date();
    const categoryMap = new Map();
    const vendorMap = new Map();

    const bumpCategory = (rawCat, delta) => {
      const label = String(rawCat || 'General Hardware').trim() || 'General Hardware';
      const key = label.toLowerCase();
      const prev = categoryMap.get(key) || {
        key,
        name: label,
        booked: 0,
        free: 0,
        other: 0,
        total: 0,
        value: 0,
      };
      prev.booked += delta.booked || 0;
      prev.free += delta.free || 0;
      prev.other += delta.other || 0;
      prev.total += delta.total || 0;
      prev.value += delta.value || 0;
      categoryMap.set(key, prev);
    };

    const bumpVendor = (rawVendor, value, units) => {
      const name = String(rawVendor || '').trim();
      if (!name || name.toLowerCase() === 'unassigned') return;
      const key = name.toLowerCase();
      const prev = vendorMap.get(key) || { name, spend: 0, units: 0 };
      prev.spend += Number(value || 0);
      prev.units += Number(units || 0);
      vendorMap.set(key, prev);
    };

    assets.forEach((a) => {
      const booked = isAssetBooked(a);
      const inStock = isAssetInStock(a);
      const price = Number(a.purchase_price || 0);
      registeredValue += price;

      if (booked) bookedCount += 1;
      else if (inStock) freeRegistryCount += 1;
      else serviceCount += 1;

      const st = String(a.status || '').toLowerCase();
      const cond = String(a.condition || '').toLowerCase();
      if (['broken', 'repair', 'maintenance'].includes(st) || ['poor', 'damaged', 'broken', 'defective'].includes(cond)) {
        condAttention += 1;
      } else if (['fair', 'used', 'moderate'].includes(cond)) {
        condFair += 1;
      } else {
        condOptimal += 1;
      }

      const hay = `${a.category_name || ''} ${a.asset_name || ''}`.toLowerCase();
      if (/\b(pc|desktop|laptop|workstation|computer)\b/.test(hay)) pcCount += 1;
      if (a.imei_number) mobileImeiCount += 1;

      if (a.warranty_end_date) {
        const diffDays = (new Date(a.warranty_end_date) - now) / (1000 * 60 * 60 * 24);
        if (diffDays >= 0 && diffDays <= 30) warrantySoonCalc += 1;
      }

      bumpCategory(a.category_name || 'General Hardware', {
        booked: booked ? 1 : 0,
        free: inStock ? 1 : 0,
        other: !booked && !inStock ? 1 : 0,
        total: 1,
        value: price,
      });

      if (a.vendor_name) {
        bumpVendor(a.vendor_name, price, 1);
      }
    });

    // 3. IT Asset Catalog free stock pool
    let itFreeUnits = 0;
    let itStockValue = 0;
    let itLowStockSkus = 0;

    itItems.forEach((item) => {
      const qty = Math.max(0, Number(item.quantity || 0));
      const minQty = Math.max(0, Number(item.min_stock_alert || 0));
      const unitPrice = Number(item.unit_price || 0);
      const val = qty * unitPrice;

      if (String(item.status || 'active').toLowerCase() === 'active' && qty <= minQty && minQty > 0) {
        itLowStockSkus += 1;
      } else if (String(item.status || 'active').toLowerCase() === 'active' && qty === 0) {
        itLowStockSkus += 1;
      }

      if (qty > 0) {
        itFreeUnits += qty;
        itStockValue += val;
        bumpCategory(item.category || 'IT Stock', {
          booked: 0,
          free: qty,
          other: 0,
          total: qty,
          value: val,
        });
      }
      if (item.vendor_name && val > 0) {
        bumpVendor(item.vendor_name, val, qty || 1);
      }
    });

    // Merge vendor spend from reports if vendorMap was sparse
    if (vendorMap.size === 0 && Array.isArray(reports?.vendor_spend)) {
      reports.vendor_spend.forEach((v) => {
        bumpVendor(v.vendor_name, v.total_spend, v.asset_count);
      });
    }

    const totalFreePool = freeRegistryCount + itFreeUnits;
    const totalFleetUnits = assets.length + itFreeUnits;
    const totalPortfolioValue = registeredValue + itStockValue;
    const deploymentRatePct = totalFleetUnits > 0 ? Math.round((bookedCount / totalFleetUnits) * 100) : 0;

    // 4. Health & alerts
    const warrantySoon = Number(summary?.warranty_soon ?? warrantySoonCalc);
    const openIssues = Number(summary?.open_issues ?? (reports?.open_issues?.length || 0));
    const underService = Number(summary?.broken_or_under_service ?? serviceCount);
    const lowStockTotal = Number(summary?.low_stock_items || 0) + itLowStockSkus;
    const totalAlerts = warrantySoon + openIssues + lowStockTotal;
    const healthScorePct = assets.length > 0
      ? Math.max(0, Math.min(100, Math.round(((assets.length - condAttention) / assets.length) * 100)))
      : 100;

    // 5. Category breakdown sorted
    const sortedCategories = Array.from(categoryMap.values()).sort(
      (a, b) => b.total - a.total || b.value - a.value
    );
    const maxCategoryUnits = sortedCategories[0]?.total || 1;

    // 6. Office utilization matrix
    const deskById = new Map(desks.map((d) => [String(d.id), d]));
    const officeStatsMap = new Map();

    offices.forEach((o) => {
      officeStatsMap.set(String(o.id), {
        id: o.id,
        name: o.name,
        totalDesks: 0,
        assignedDesks: 0,
        openDesks: 0,
        floors: new Set(),
        assetCount: 0,
        bookedAssets: 0,
        value: 0,
      });
    });

    desks.forEach((d) => {
      const key = String(d.office_id);
      if (!officeStatsMap.has(key)) {
        officeStatsMap.set(key, {
          id: d.office_id,
          name: d.office_name || 'Office',
          totalDesks: 0,
          assignedDesks: 0,
          openDesks: 0,
          floors: new Set(),
          assetCount: 0,
          bookedAssets: 0,
          value: 0,
        });
      }
      const entry = officeStatsMap.get(key);
      entry.totalDesks += 1;
      if (d.assigned_user_id) entry.assignedDesks += 1;
      else entry.openDesks += 1;
      if (d.floor_label) entry.floors.add(d.floor_label);
    });

    const deskAssetCounts = new Map();
    assets.forEach((a) => {
      let offKey = a.office_id ? String(a.office_id) : null;
      if (!offKey && a.desk_id && deskById.has(String(a.desk_id))) {
        offKey = String(deskById.get(String(a.desk_id)).office_id);
      }
      if (offKey && officeStatsMap.has(offKey)) {
        const entry = officeStatsMap.get(offKey);
        entry.assetCount += 1;
        if (isAssetBooked(a)) entry.bookedAssets += 1;
        entry.value += Number(a.purchase_price || 0);
      }

      if (a.desk_id) {
        const dKey = String(a.desk_id);
        deskAssetCounts.set(dKey, (deskAssetCounts.get(dKey) || 0) + 1);
      }
    });

    const officeMatrix = Array.from(officeStatsMap.values()).map((o) => ({
      ...o,
      floorCount: o.floors.size,
      occupancyPct: o.totalDesks > 0 ? Math.round((o.assignedDesks / o.totalDesks) * 100) : 0,
    }));

    // 7. Top equipped workstations spotlight
    const topWorkstations = [...desks]
      .map((d) => ({
        ...d,
        itemCount: deskAssetCounts.get(String(d.id)) || 0,
      }))
      .sort((a, b) => {
        if (b.itemCount !== a.itemCount) return b.itemCount - a.itemCount;
        if (Boolean(b.assigned_user_id) !== Boolean(a.assigned_user_id)) {
          return b.assigned_user_id ? 1 : -1;
        }
        return parseDeskSortNum(a.desk_no) - parseDeskSortNum(b.desk_no);
      })
      .slice(0, 4);

    // 8. Top vendors by procurement spend
    const topVendors = Array.from(vendorMap.values())
      .sort((a, b) => b.spend - a.spend || b.units - a.units)
      .slice(0, 4);
    const maxVendorSpend = topVendors[0]?.spend || 1;

    return {
      totalDesks,
      assignedDesks,
      openDesks,
      deskOccupancyPct,
      bookedCount,
      freeRegistryCount,
      itFreeUnits,
      serviceCount,
      totalFreePool,
      totalFleetUnits,
      registeredValue,
      itStockValue,
      totalPortfolioValue,
      deploymentRatePct,
      condOptimal,
      condFair,
      condAttention,
      pcCount,
      mobileImeiCount,
      warrantySoon,
      openIssues,
      underService,
      lowStockTotal,
      totalAlerts,
      healthScorePct,
      sortedCategories,
      maxCategoryUnits,
      officeMatrix,
      topWorkstations,
      topVendors,
      maxVendorSpend,
      itSkuCount: itItems.length,
    };
  }, [assets, desks, offices, itCatalog, summary, reports]);

  // SVG Donut geometry
  const donutSegments = useMemo(() => {
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    const raw = [
      { key: 'booked', label: 'Booked on Desks', count: analytics.bookedCount, color: '#2563eb' },
      { key: 'registry_free', label: 'Free Asset Stock', count: analytics.freeRegistryCount, color: '#10b981' },
      { key: 'it_pool', label: 'IT Catalog Pool', count: analytics.itFreeUnits, color: '#06b6d4' },
      { key: 'service', label: 'Service / Inactive', count: analytics.serviceCount, color: '#f59e0b' },
    ];
    const total = raw.reduce((s, seg) => s + seg.count, 0);
    if (total <= 0) {
      return { radius, circumference, total: 0, arcs: [], legend: raw.map((r) => ({ ...r, pct: 0 })) };
    }

    const activeSegs = raw.filter((r) => r.count > 0);
    const gapPx = activeSegs.length > 1 ? 2.5 : 0;
    let cumulativeFraction = 0;

    const arcs = activeSegs.map((seg) => {
      const fraction = seg.count / total;
      const segLen = Math.max(2, fraction * circumference - gapPx);
      const dashArray = `${segLen} ${circumference - segLen}`;
      const dashOffset = -cumulativeFraction * circumference;
      cumulativeFraction += fraction;
      return {
        ...seg,
        dashArray,
        dashOffset,
      };
    });

    const legend = raw.map((r) => ({
      ...r,
      pct: Math.round((r.count / total) * 100),
    }));

    return { radius, circumference, total, arcs, legend };
  }, [analytics]);

  const totalCondCount = Math.max(1, analytics.condOptimal + analytics.condFair + analytics.condAttention);

  return (
    <div className="am-exec-dashboard">
      {/* Row 1: 4 Unique Executive KPI Cards */}
      <div className="row g-3 mb-3">
        <div className="col-sm-6 col-xl-3">
          <div
            className="card metric-card am-kpi-interactive h-100"
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab('desks')}
            onKeyDown={(e) => e.key === 'Enter' && setActiveTab('desks')}
          >
            <div className="card-body py-3 px-3">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <span className="metric-label">Workstation Occupancy</span>
                <span className="am-kpi-pill am-kpi-pill-primary">{analytics.deskOccupancyPct}% Active</span>
              </div>
              <div className="d-flex align-items-center gap-3">
                <div className="metric-icon-box bg-primary-subtle text-primary">
                  <i className="fa-solid fa-table-cells-large" />
                </div>
                <div className="min-w-0">
                  <div className="metric-value">
                    {analytics.assignedDesks}
                    <span className="am-kpi-denom"> / {analytics.totalDesks}</span>
                  </div>
                  <div className="am-kpi-sub text-truncate">
                    {analytics.openDesks} open desk{analytics.openDesks === 1 ? '' : 's'} ready to assign
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div
            className="card metric-card am-kpi-interactive h-100"
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab('stock')}
            onKeyDown={(e) => e.key === 'Enter' && setActiveTab('stock')}
          >
            <div className="card-body py-3 px-3">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <span className="metric-label">Deployment Split</span>
                <span className="am-kpi-pill am-kpi-pill-success">+{analytics.totalFreePool} Free</span>
              </div>
              <div className="d-flex align-items-center gap-3">
                <div className="metric-icon-box bg-success-subtle text-success">
                  <i className="fa-solid fa-boxes-stacked" />
                </div>
                <div className="min-w-0">
                  <div className="metric-value">
                    {analytics.bookedCount}
                    <span className="am-kpi-unit"> Booked</span>
                  </div>
                  <div className="am-kpi-sub text-truncate">
                    {analytics.deploymentRatePct}% deployed · {analytics.totalFleetUnits} total units
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div
            className="card metric-card am-kpi-interactive h-100"
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab('assets')}
            onKeyDown={(e) => e.key === 'Enter' && setActiveTab('assets')}
            title={`Total Portfolio Value: ${formatBdtFull(analytics.totalPortfolioValue)}`}
          >
            <div className="card-body py-3 px-3">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <span className="metric-label">Portfolio Valuation</span>
                <span className="am-kpi-pill am-kpi-pill-info">{analytics.itSkuCount} IT SKUs</span>
              </div>
              <div className="d-flex align-items-center gap-3">
                <div className="metric-icon-box bg-info-subtle text-info">
                  <i className="fa-solid fa-sack-dollar" />
                </div>
                <div className="min-w-0">
                  <div className="metric-value">{formatBdtCompact(analytics.totalPortfolioValue)}</div>
                  <div className="am-kpi-sub text-truncate">
                    Assets {formatBdtCompact(analytics.registeredValue)} · Pool {formatBdtCompact(analytics.itStockValue)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="col-sm-6 col-xl-3">
          <div
            className="card metric-card am-kpi-interactive h-100"
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab('warranty')}
            onKeyDown={(e) => e.key === 'Enter' && setActiveTab('warranty')}
          >
            <div className="card-body py-3 px-3">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <span className="metric-label">Fleet Health & Alerts</span>
                <span
                  className={`am-kpi-pill ${
                    analytics.totalAlerts === 0 ? 'am-kpi-pill-success' : 'am-kpi-pill-warning'
                  }`}
                >
                  {analytics.totalAlerts === 0 ? 'All Clear' : `${analytics.totalAlerts} Alert${analytics.totalAlerts > 1 ? 's' : ''}`}
                </span>
              </div>
              <div className="d-flex align-items-center gap-3">
                <div
                  className={`metric-icon-box ${
                    analytics.totalAlerts === 0
                      ? 'bg-success-subtle text-success'
                      : 'bg-warning-subtle text-warning'
                  }`}
                >
                  <i className="fa-solid fa-heart-pulse" />
                </div>
                <div className="min-w-0">
                  <div className="metric-value">{analytics.healthScorePct}%</div>
                  <div className="am-kpi-sub text-truncate">
                    {analytics.warrantySoon} expiring · {analytics.openIssues} issues · {analytics.lowStockTotal} low
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Asset Allocation Donut + Hardware Category Distribution */}
      <div className="row g-3 mb-3">
        <div className="col-lg-5">
          <div className="card am-dash-card h-100">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
              <div>
                <div className="am-dash-title">
                  <i className="fa-solid fa-chart-pie text-primary me-2" />
                  Asset Allocation & Condition
                </div>
                <div className="am-dash-subtitle">Live availability across workstations & stock pool</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setActiveTab('stock')}
              >
                Stock Pool
              </button>
            </div>

            <div className="card-body d-flex flex-column justify-content-between">
              <div className="am-donut-layout">
                <div className="am-donut-wrap">
                  <svg viewBox="0 0 148 148" className="am-donut-svg" aria-label="Asset allocation chart">
                    <circle
                      cx="74"
                      cy="74"
                      r={donutSegments.radius}
                      fill="none"
                      stroke="var(--bs-tertiary-bg)"
                      strokeWidth="16"
                    />
                    <g transform="rotate(-90 74 74)">
                      {donutSegments.arcs.map((arc) => (
                        <circle
                          key={arc.key}
                          cx="74"
                          cy="74"
                          r={donutSegments.radius}
                          fill="none"
                          stroke={arc.color}
                          strokeWidth="16"
                          strokeDasharray={arc.dashArray}
                          strokeDashoffset={arc.dashOffset}
                          strokeLinecap="butt"
                        />
                      ))}
                    </g>
                  </svg>
                  <div className="am-donut-center">
                    <span className="am-donut-total">{donutSegments.total}</span>
                    <span className="am-donut-caption">Total Units</span>
                  </div>
                </div>

                <div className="am-donut-legend">
                  {donutSegments.legend.map((seg) => (
                    <div key={seg.key} className="am-legend-row">
                      <div className="d-flex align-items-center gap-2 min-w-0">
                        <span className="am-legend-dot" style={{ backgroundColor: seg.color }} />
                        <span className="am-legend-label text-truncate">{seg.label}</span>
                      </div>
                      <div className="am-legend-metrics">
                        <strong>{seg.count}</strong>
                        <span className="am-legend-pct">{seg.pct}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="am-condition-box mt-3">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <span className="am-section-micro">Physical Condition & Telemetry</span>
                  <span className="am-micro-stat">
                    {assets.length} Registered Item{assets.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="am-stacked-bar mb-2" role="img" aria-label="Hardware condition ratio">
                  <div
                    className="am-stacked-seg bg-success"
                    style={{ width: `${(analytics.condOptimal / totalCondCount) * 100}%` }}
                    title={`Optimal / Good: ${analytics.condOptimal}`}
                  />
                  <div
                    className="am-stacked-seg bg-info"
                    style={{ width: `${(analytics.condFair / totalCondCount) * 100}%` }}
                    title={`Fair / Used: ${analytics.condFair}`}
                  />
                  <div
                    className="am-stacked-seg bg-warning"
                    style={{ width: `${(analytics.condAttention / totalCondCount) * 100}%` }}
                    title={`Needs Care / Service: ${analytics.condAttention}`}
                  />
                </div>
                <div className="am-telemetry-chips">
                  <span className="am-telemetry-chip">
                    <span className="am-dot bg-success" />
                    Good/New: <strong>{analytics.condOptimal}</strong>
                  </span>
                  <span className="am-telemetry-chip">
                    <span className="am-dot bg-info" />
                    Fair: <strong>{analytics.condFair}</strong>
                  </span>
                  <span className="am-telemetry-chip">
                    <span className="am-dot bg-warning" />
                    Service: <strong>{analytics.condAttention}</strong>
                  </span>
                  <span className="am-telemetry-chip">
                    <i className="fa-solid fa-desktop text-primary" />
                    PCs: <strong>{analytics.pcCount}</strong>
                  </span>
                  {analytics.mobileImeiCount > 0 && (
                    <span className="am-telemetry-chip">
                      <i className="fa-solid fa-mobile-screen-button text-info" />
                      IMEI: <strong>{analytics.mobileImeiCount}</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-7">
          <div className="card am-dash-card h-100">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
              <div>
                <div className="am-dash-title">
                  <i className="fa-solid fa-layer-group text-primary me-2" />
                  Hardware Category & Investment Breakdown
                </div>
                <div className="am-dash-subtitle">Booked vs free stock units and valuation by hardware class</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setActiveTab('assets')}
              >
                All Assets
              </button>
            </div>

            <div className="card-body">
              {assetsLoading && analytics.sortedCategories.length === 0 ? (
                <div className="text-center text-muted py-4 small">Loading hardware categories...</div>
              ) : analytics.sortedCategories.length === 0 ? (
                <div className="empty-state py-4 text-center text-muted">
                  <i className="fa-solid fa-laptop fs-4 mb-2 d-block" />
                  <p className="mb-0 small">No hardware categories recorded yet.</p>
                </div>
              ) : (
                <div className="am-cat-list">
                  {analytics.sortedCategories.slice(0, 6).map((cat) => {
                    const meta = getCategoryMeta(cat.name);
                    const widthPct = Math.max(6, Math.round((cat.total / analytics.maxCategoryUnits) * 100));
                    const bookedShare = cat.total > 0 ? (cat.booked / cat.total) * 100 : 0;
                    const freeShare = cat.total > 0 ? (cat.free / cat.total) * 100 : 0;

                    return (
                      <div key={cat.key} className="am-cat-row">
                        <div className="am-cat-top">
                          <div className="d-flex align-items-center gap-2 min-w-0">
                            <span
                              className="am-cat-icon"
                              style={{ backgroundColor: meta.bg, color: meta.color }}
                            >
                              <i className={`fa-solid ${meta.icon}`} />
                            </span>
                            <span className="am-cat-name text-truncate">{cat.name}</span>
                            <span className="am-cat-total-badge">{cat.total} pcs</span>
                          </div>
                          <div className="am-cat-stats">
                            <span className="am-cat-tag am-cat-tag-booked">{cat.booked} Booked</span>
                            <span className="am-cat-tag am-cat-tag-free">{cat.free} Free</span>
                            <span className="am-cat-val">{formatBdtCompact(cat.value)}</span>
                          </div>
                        </div>
                        <div className="am-cat-track">
                          <div className="am-cat-fill-group" style={{ width: `${widthPct}%` }}>
                            {cat.booked > 0 && (
                              <span
                                className="am-cat-seg-booked"
                                style={{ width: `${bookedShare}%` }}
                                title={`${cat.booked} Booked`}
                              />
                            )}
                            {cat.free > 0 && (
                              <span
                                className="am-cat-seg-free"
                                style={{ width: `${freeShare}%` }}
                                title={`${cat.free} Free`}
                              />
                            )}
                            {cat.other > 0 && (
                              <span
                                className="am-cat-seg-other"
                                style={{ width: `${Math.max(0, 100 - bookedShare - freeShare)}%` }}
                                title={`${cat.other} Other`}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {analytics.sortedCategories.length > 6 && (
                    <div className="am-cat-more">
                      <span>
                        +{analytics.sortedCategories.length - 6} additional hardware categories in registry
                      </span>
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                        onClick={() => setActiveTab('assets')}
                      >
                        View full breakdown →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Office Workstation Matrix + Top Workstations | Watchlist, Vendors & Command Hub */}
      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card am-dash-card h-100">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
              <div>
                <div className="am-dash-title">
                  <i className="fa-solid fa-building-user text-primary me-2" />
                  Office & Branch Workstation Matrix
                </div>
                <div className="am-dash-subtitle">Desk occupancy, open seats, and deployed hardware per location</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setActiveTab('desks')}
              >
                Open Desk Map
              </button>
            </div>

            <div className="card-body">
              {analytics.officeMatrix.length === 0 ? (
                <div className="text-muted small py-3 text-center">No active offices configured.</div>
              ) : (
                <div className="row g-2 mb-3">
                  {analytics.officeMatrix.map((off) => (
                    <div key={off.id} className="col-md-6">
                      <div
                        className="am-office-tile"
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveTab('desks')}
                        onKeyDown={(e) => e.key === 'Enter' && setActiveTab('desks')}
                      >
                        <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                          <div className="am-office-name text-truncate">
                            <i className="fa-solid fa-location-dot text-primary me-1" />
                            {off.name}
                          </div>
                          <span className="am-office-pct">{off.occupancyPct}% Occupied</span>
                        </div>

                        <div className="am-office-progress mb-2">
                          <div
                            className="am-office-progress-bar"
                            style={{ width: `${off.occupancyPct}%` }}
                          />
                        </div>

                        <div className="am-office-meta">
                          <span>
                            <strong>{off.assignedDesks}</strong>/{off.totalDesks} Desks
                          </span>
                          <span className="text-success fw-semibold">{off.openDesks} Open</span>
                          <span>
                            <strong>{off.assetCount}</strong> Assets
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Top Equipped Workstations Spotlight */}
              <div className="am-spotlight-section">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="am-section-micro">
                    <i className="fa-solid fa-bolt text-warning me-1" />
                    Equipped Workstations Spotlight
                  </span>
                  <span className="am-micro-stat">Click any desk to inspect or verify barcode</span>
                </div>

                {analytics.topWorkstations.length === 0 ? (
                  <div className="text-muted small">No workstations created yet.</div>
                ) : (
                  <div className="am-desk-spotlight-grid">
                    {analytics.topWorkstations.map((desk) => (
                      <div key={desk.id} className="am-spotlight-row">
                        <div
                          className="am-spotlight-main"
                          role="button"
                          tabIndex={0}
                          onClick={() => (onOpenDesk ? onOpenDesk(desk.id) : setActiveTab('desks'))}
                          onKeyDown={(e) =>
                            e.key === 'Enter' && (onOpenDesk ? onOpenDesk(desk.id) : setActiveTab('desks'))
                          }
                        >
                          <span className="am-desk-badge">Desk {desk.desk_no}</span>
                          <div className="min-w-0 flex-grow-1">
                            <div className="am-spotlight-emp text-truncate">
                              {desk.assigned_user_name || 'Open Workstation'}
                            </div>
                            <div className="am-spotlight-loc text-truncate">
                              {[desk.office_name, desk.floor_label].filter(Boolean).join(' · ')}
                              {desk.desk_code ? ` · ${desk.desk_code}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                          <span className="am-spotlight-count">
                            {desk.itemCount} item{desk.itemCount === 1 ? '' : 's'}
                          </span>
                          {desk.desk_code && onTrackCode && (
                            <button
                              type="button"
                              className="btn btn-sm btn-light am-icon-action"
                              title={`Verify ${desk.desk_code} Barcode`}
                              onClick={() => onTrackCode(desk.desk_code)}
                            >
                              <i className="fa-solid fa-barcode" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-5">
          <div className="card am-dash-card h-100">
            <div className="card-header d-flex justify-content-between align-items-center gap-2">
              <div>
                <div className="am-dash-title">
                  <i className="fa-solid fa-compass text-primary me-2" />
                  Operational Radar & Command Hub
                </div>
                <div className="am-dash-subtitle">Compliance status, top suppliers & workspace shortcuts</div>
              </div>
              {onOpenScanner && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={onOpenScanner}
                >
                  <i className="fa-solid fa-qrcode me-1" />
                  Scan
                </button>
              )}
            </div>

            <div className="card-body d-flex flex-column justify-content-between gap-3">
              {/* 1. Compliance & Operational Health Radar */}
              <div className="am-radar-list">
                <div
                  className="am-radar-item"
                  role="button"
                  tabIndex={0}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setActiveTab('warranty')}
                  onKeyDown={(e) => e.key === 'Enter' && setActiveTab('warranty')}
                  title="Open Warranty Tracker"
                >
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <span
                      className={`am-radar-icon ${
                        analytics.warrantySoon === 0
                          ? 'bg-success-subtle text-success'
                          : 'bg-warning-subtle text-warning'
                      }`}
                    >
                      <i className="fa-solid fa-shield-halved" />
                    </span>
                    <div className="min-w-0">
                      <div className="am-radar-label">30-Day Warranty Radar</div>
                      <div className="am-radar-sub text-truncate">
                        {analytics.warrantySoon === 0
                          ? 'No hardware warranties expiring soon'
                          : `${analytics.warrantySoon} item(s) expiring within 30 days`}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`am-status-chip ${
                      analytics.warrantySoon === 0 ? 'am-chip-ok' : 'am-chip-warn'
                    }`}
                  >
                    {analytics.warrantySoon === 0 ? 'Healthy' : `${analytics.warrantySoon} Due`}
                  </span>
                </div>

                <div className="am-radar-item">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <span
                      className={`am-radar-icon ${
                        analytics.lowStockTotal === 0
                          ? 'bg-success-subtle text-success'
                          : 'bg-info-subtle text-info'
                      }`}
                    >
                      <i className="fa-solid fa-box-open" />
                    </span>
                    <div className="min-w-0">
                      <div className="am-radar-label">Stock Replenishment</div>
                      <div className="am-radar-sub text-truncate">
                        {analytics.lowStockTotal === 0
                          ? 'All stock & IT SKUs above minimum threshold'
                          : `${analytics.lowStockTotal} SKU(s) at or below reorder alert`}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`am-status-chip ${
                      analytics.lowStockTotal === 0 ? 'am-chip-ok' : 'am-chip-info'
                    }`}
                  >
                    {analytics.lowStockTotal === 0 ? 'Optimal' : `${analytics.lowStockTotal} Low`}
                  </span>
                </div>

                <div className="am-radar-item">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <span
                      className={`am-radar-icon ${
                        analytics.openIssues + analytics.underService === 0
                          ? 'bg-success-subtle text-success'
                          : 'bg-danger-subtle text-danger'
                      }`}
                    >
                      <i className="fa-solid fa-screwdriver-wrench" />
                    </span>
                    <div className="min-w-0">
                      <div className="am-radar-label">Hardware Incidents & Service</div>
                      <div className="am-radar-sub text-truncate">
                        {analytics.openIssues + analytics.underService === 0
                          ? 'Zero open issues or broken units reported'
                          : `${analytics.openIssues} open issue(s) · ${analytics.underService} in service`}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`am-status-chip ${
                      analytics.openIssues + analytics.underService === 0 ? 'am-chip-ok' : 'am-chip-danger'
                    }`}
                  >
                    {analytics.openIssues + analytics.underService === 0
                      ? '0 Issues'
                      : `${analytics.openIssues + analytics.underService} Active`}
                  </span>
                </div>
              </div>

              {/* 2. Top Procurement Vendors */}
              <div className="am-vendor-box">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="am-section-micro">Top Hardware Suppliers</span>
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none am-micro-link"
                    onClick={() => navigate('/vendor-list')}
                  >
                    Vendor List →
                  </button>
                </div>
                {analytics.topVendors.length === 0 ? (
                  <div className="text-muted small">Supplier purchase totals appear as vendor prices are logged.</div>
                ) : (
                  <div className="am-vendor-list">
                    {analytics.topVendors.slice(0, 3).map((v) => {
                      const pct = Math.max(8, Math.round((v.spend / analytics.maxVendorSpend) * 100));
                      return (
                        <div key={v.name} className="am-vendor-row">
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <span className="am-vendor-name text-truncate">{v.name}</span>
                            <span className="am-vendor-meta">
                              {v.units} pcs · <strong>{formatBdtCompact(v.spend)}</strong>
                            </span>
                          </div>
                          <div className="am-vendor-bar">
                            <div className="am-vendor-bar-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Compact 2x2 Command Hub */}
              <div>
                <div className="am-section-micro mb-2">Workspace Modules</div>
                <div className="am-cmd-grid">
                  <button
                    type="button"
                    className="am-cmd-tile"
                    onClick={() => setActiveTab('desks')}
                  >
                    <i className="fa-solid fa-table-cells-large text-primary" />
                    <span>Manage Desks</span>
                  </button>
                  <button
                    type="button"
                    className="am-cmd-tile"
                    onClick={() => setActiveTab('assets')}
                  >
                    <i className="fa-solid fa-laptop text-indigo" />
                    <span>Asset Registry</span>
                  </button>
                  <button
                    type="button"
                    className="am-cmd-tile"
                    onClick={() => navigate('/it-assets')}
                  >
                    <i className="fa-solid fa-microchip text-info" />
                    <span>IT Asset Catalog</span>
                  </button>
                  <button
                    type="button"
                    className="am-cmd-tile"
                    onClick={() => setActiveTab('history')}
                  >
                    <i className="fa-solid fa-clock-rotate-left text-secondary" />
                    <span>Audit Trail</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DashboardTab;
