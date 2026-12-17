import React, { useState, useCallback } from 'react';
import { useAssetOverview } from '@/hooks/useAssetData';
import { trackAssetOrDeskByCode } from '@/services/assetService';
import { DashboardTab, AssetsTab, DesksTab, StockTab, WarrantyTab, HistoryTab } from './asset-management/v2/tabs';
import { TrackCodeModal, ScanBarcodeModal } from './asset-management/v2/modals';
import '@styles/AssetManagementV2.css';

const AssetManagementV2 = () => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [focusedDeskId, setFocusedDeskId] = useState(null);
  const [trackInput, setTrackInput] = useState('');
  const [trackModalOpen, setTrackModalOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResult, setTrackResult] = useState(null);
  const [trackLastCode, setTrackLastCode] = useState('');

  const {
    masters,
    summary,
    reports,
    loading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useAssetOverview();

  const handleTrackCode = useCallback(async (rawCode) => {
    const code = String(rawCode ?? trackInput).trim();
    if (!code) return;
    setTrackInput(code);
    setTrackLastCode(code);
    setTrackModalOpen(true);
    setTrackLoading(true);
    setTrackError('');
    try {
      const data = await trackAssetOrDeskByCode(code);
      setTrackResult(data);
    } catch (err) {
      setTrackResult(null);
      setTrackError(err?.response?.data?.message || `No Desk or Product found matching "${code}".`);
    } finally {
      setTrackLoading(false);
    }
  }, [trackInput]);

  const handleTrackSubmit = (e) => {
    e.preventDefault();
    handleTrackCode(trackInput);
  };

  const handleOpenDeskFromTracker = useCallback((deskId) => {
    setTrackModalOpen(false);
    setFocusedDeskId(deskId);
    setActiveTab('desks');
  }, []);

  const tabs = [
    { key: 'dashboard', label: 'Dashboard', icon: 'fa-chart-pie' },
    { key: 'desks', label: 'Desks', icon: 'fa-table-cells-large' },
    { key: 'assets', label: 'Assets', icon: 'fa-laptop' },
    { key: 'stock', label: 'Stock', icon: 'fa-boxes-stacked' },
    { key: 'warranty', label: 'Warranty', icon: 'fa-shield-halved', badge: summary?.warranty_soon || 0 },
    { key: 'history', label: 'History', icon: 'fa-clock-rotate-left' },
  ];

  if (overviewError) {
    return (
      <div className="asset-management-v2 container-fluid py-4">
        <div className="alert alert-warning">{overviewError}</div>
      </div>
    );
  }

  return (
    <div className="asset-management-v2 container-fluid py-3">
      <div className="page-header d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div>
          <h1>Asset Management</h1>
          {summary && (
            <div className="header-kpi-pills">
              <span className="header-kpi-chip">
                <i className="fa-solid fa-building text-primary" />
                <strong>{summary.offices ?? 0}</strong> Offices
              </span>
              <span className="header-kpi-chip">
                <i className="fa-solid fa-laptop text-warning" />
                <strong>{summary.assets ?? 0}</strong> Assets
              </span>
              <span
                className="header-kpi-chip"
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                onClick={() => setActiveTab('warranty')}
                onKeyDown={(e) => e.key === 'Enter' && setActiveTab('warranty')}
                title="Open Warranty Tracker"
              >
                <i className="fa-solid fa-shield-halved text-danger" />
                <strong>{summary.warranty_soon ?? 0}</strong> Expiring
              </span>
              <span className="header-kpi-chip">
                <i className="fa-solid fa-box-open text-info" />
                <strong>{summary.low_stock_items ?? 0}</strong> Low Stock
              </span>
            </div>
          )}
        </div>

        <div className="header-track-actions">
          <form className="track-header-bar" onSubmit={handleTrackSubmit}>
            <i className="fa-solid fa-barcode" aria-hidden="true" />
            <input
              type="text"
              value={trackInput}
              onChange={(e) => setTrackInput(e.target.value)}
              placeholder="Track Code / Barcode (SN-DSK-001)..."
              aria-label="Track by Desk or Product Code"
            />
            <button type="submit" className="btn btn-primary btn-sm px-3" disabled={!trackInput.trim()}>
              <i className="fa-solid fa-crosshairs me-1" />
              Track
            </button>
          </form>
          <button
            type="button"
            className="btn btn-outline-primary btn-sm header-scan-btn"
            onClick={() => setScanModalOpen(true)}
            title="Scan Barcode or QR with Camera, Photo, or USB Scanner"
          >
            <i className="fa-solid fa-camera" />
            <span>Scan</span>
          </button>
        </div>
      </div>

      {overviewLoading && (
        <div className="loading-state py-2 mb-3">
          <div className="spinner-border spinner-border-sm" />
          <span>Loading asset overview...</span>
        </div>
      )}

      <div className="tab-nav mb-3">
        {tabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            className={`tab-btn ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            <i className={`fa-solid ${tab.icon} me-1`} />
            {tab.label}
            {tab.badge > 0 && (
              <span className="badge bg-warning text-dark ms-1">{tab.badge}</span>
            )}
          </button>
        ))}
      </div>

      {activeTab === 'dashboard' && (
        <DashboardTab
          setActiveTab={setActiveTab}
          summary={summary}
          reports={reports}
          masters={masters}
          onTrackCode={handleTrackCode}
          onOpenDesk={handleOpenDeskFromTracker}
          onOpenScanner={() => setScanModalOpen(true)}
        />
      )}
      {activeTab === 'assets' && (
        <AssetsTab masters={masters} onTrackCode={handleTrackCode} />
      )}
      {activeTab === 'desks' && (
        <DesksTab focusedDeskId={focusedDeskId} onTrackCode={handleTrackCode} />
      )}
      {activeTab === 'stock' && (
        <StockTab onTrackCode={handleTrackCode} />
      )}
      {activeTab === 'warranty' && (
        <WarrantyTab
          masters={masters}
          onTrackCode={handleTrackCode}
          onWarrantyChanged={refetchOverview}
        />
      )}
      {activeTab === 'history' && (
        <HistoryTab onTrackCode={handleTrackCode} />
      )}

      {trackModalOpen && (
        <TrackCodeModal
          result={trackResult}
          loading={trackLoading}
          error={trackError}
          initialCode={trackLastCode}
          onSearchCode={handleTrackCode}
          onOpenScanner={() => {
            setTrackModalOpen(false);
            setScanModalOpen(true);
          }}
          onOpenDesk={handleOpenDeskFromTracker}
          onClose={() => setTrackModalOpen(false)}
        />
      )}

      {scanModalOpen && (
        <ScanBarcodeModal
          onDetected={(code, openOnlinePage) => {
            setScanModalOpen(false);
            if (openOnlinePage) {
              window.open(`/asset-track/${encodeURIComponent(code)}`, '_blank', 'noopener,noreferrer');
            } else {
              handleTrackCode(code);
            }
          }}
          onClose={() => setScanModalOpen(false)}
        />
      )}

    </div>
  );
};

export default AssetManagementV2;