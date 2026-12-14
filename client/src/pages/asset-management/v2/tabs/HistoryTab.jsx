import React, { useState, useMemo } from 'react';
import { useHistory } from '../../../../hooks/useAssetData';
import { formatDateTime } from '../../../../utils/formatters';
import BarcodeBadge from '@/components/BarcodeBadge';

const HistoryTab = ({ onTrackCode = null }) => {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  const { items, issues, loading, refetch } = useHistory();

  const filteredItems = useMemo(() => {
    const s = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.type !== filter) return false;
      if (s) {
        const hay = [
          item.title,
          item.details,
          item.asset,
          item.asset_name,
          item.asset_tag,
          item.tracking_code,
          item.brand,
          item.model,
          item.serial_number,
          item.imei_number,
          item.to_employee_name,
          item.from_employee_name,
          item.to_location,
          item.from_location,
          item.to_desk_code,
          item.from_desk_code,
          item.moved_by_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
  }, [items, filter, search]);

  const typeCounts = useMemo(() => {
    const counts = { all: items.length, movement: 0, warranty: 0, issue: 0, repair: 0, replacement: 0 };
    items.forEach((i) => {
      if (counts[i.type] !== undefined) counts[i.type]++;
    });
    return counts;
  }, [items]);

  const getTypeIcon = (type) => ({
    movement: 'fa-user-check',
    warranty: 'fa-shield-halved',
    issue: 'fa-triangle-exclamation',
    repair: 'fa-screwdriver-wrench',
    replacement: 'fa-rotate',
  }[type] || 'fa-clock-rotate-left');

  const getTypeColor = (type) => ({
    movement: 'primary',
    warranty: 'warning',
    issue: 'danger',
    repair: 'info',
    replacement: 'secondary',
  }[type] || 'secondary');

  return (
    <div className="asset-management-v2">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="d-flex align-items-center gap-2">
          <h5 className="mb-0">Allocation &amp; Activity History</h5>
          <span className="badge bg-secondary-subtle text-secondary-emphasis">{filteredItems.length}</span>
        </div>
        <div className="d-flex gap-2">
          <button className="btn btn-outline-secondary btn-sm" onClick={refetch} disabled={loading}>
            <i className="fa-solid fa-arrow-rotate-right me-1" /> Refresh
          </button>
        </div>
      </div>

      <div className="card mb-3">
        <div className="card-body border-bottom">
          <div className="row g-2 align-items-end">
            <div className="col-md-5">
              <label className="form-label small text-muted mb-1">Search Product or Employee</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Search by employee name, product, tag, desk, IMEI..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="col-md-7">
              <label className="form-label small text-muted mb-1">Filter by Event Type</label>
              <div className="d-flex flex-wrap gap-1">
                {[
                  { key: 'all', label: `All (${typeCounts.all})` },
                  { key: 'movement', label: `Assigned / Moved (${typeCounts.movement})` },
                  { key: 'warranty', label: `Warranties (${typeCounts.warranty})` },
                  { key: 'issue', label: `Issues (${typeCounts.issue})` },
                  { key: 'repair', label: `Repairs (${typeCounts.repair})` },
                  { key: 'replacement', label: `Replacements (${typeCounts.replacement})` },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    className={`btn btn-sm ${filter === t.key ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setFilter(t.key)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="table-responsive">
          {loading ? (
            <div className="loading-state">
              <div className="spinner-border spinner-border-sm" />
              <span>Loading history...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="empty-state">
              <i className="fa-solid fa-clock-rotate-left" />
              <p>No history records found</p>
            </div>
          ) : (
            <table className="table table-hover mb-0">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Assigned To</th>
                  <th>From</th>
                  <th>Activity</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="fw-semibold">{item.asset_name || item.asset || '—'}</div>
                      <div className="small text-muted d-flex align-items-center flex-wrap gap-1 mt-1">
                        {(item.tracking_code || item.asset_tag) && (
                          <BarcodeBadge
                            code={item.tracking_code || item.asset_tag}
                            variant="pill"
                            onTrack={onTrackCode}
                          />
                        )}
                        {item.brand || item.model ? (
                          <span>{[item.brand, item.model].filter(Boolean).join(' ')}</span>
                        ) : null}
                      </div>
                      {item.imei_number && (
                        <div className="small text-info-emphasis mt-1">IMEI: {item.imei_number}</div>
                      )}
                    </td>
                    <td>
                      {item.type === 'movement' ? (
                        <div>
                          <div className="fw-semibold text-primary">
                            <i className="fa-solid fa-user me-1" />
                            {item.to_employee_name || (item.to_desk_no ? `Desk ${item.to_desk_no}` : 'Store (Unassigned)')}
                          </div>
                          {item.to_employee_designation && (
                            <div className="small text-muted">{item.to_employee_designation}</div>
                          )}
                          <div className="small text-muted d-flex align-items-center gap-1 flex-wrap mt-1">
                            <span>{item.to_location}</span>
                            {item.to_desk_code && (
                              <BarcodeBadge code={item.to_desk_code} variant="pill" onTrack={onTrackCode} />
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="small text-muted">{item.details}</div>
                      )}
                    </td>
                    <td>
                      {item.type === 'movement' ? (
                        <div className="small">
                          <div>{item.from_employee_name || '—'}</div>
                          <div className="text-muted">{item.from_location}</div>
                        </div>
                      ) : (
                        <span className="text-muted small">—</span>
                      )}
                    </td>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <span className={`badge bg-${getTypeColor(item.type)}-subtle text-${getTypeColor(item.type)}-emphasis`}>
                          <i className={`fa-solid ${getTypeIcon(item.type)} me-1`} />
                          {item.type === 'movement' ? 'Assigned' : item.type}
                        </span>
                        <span className="small fw-medium">{item.title}</span>
                      </div>
                      {item.moved_by_name && (
                        <div className="small text-muted mt-1">By: {item.moved_by_name}</div>
                      )}
                    </td>
                    <td className="small text-muted text-nowrap">{formatDateTime(item.date) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {issues.length > 0 && (
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <h5 className="mb-0">Open Issues</h5>
            <span className="badge bg-danger-subtle text-danger-emphasis">{issues.length} open</span>
          </div>
          <div className="table-responsive">
            <table className="table table-hover mb-0">
              <thead>
                <tr>
                  <th>Issue</th>
                  <th>Asset</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Reported</th>
                </tr>
              </thead>
              <tbody>
                {issues.map((issue) => (
                  <tr key={issue.id}>
                    <td>
                      <div className="fw-medium">{issue.issue_title}</div>
                      <div className="small text-muted">{issue.issue_description?.substring(0, 80)}...</div>
                    </td>
                    <td>
                      {issue.asset_tag} - {issue.asset_name}
                    </td>
                    <td>
                      <span className={`badge bg-${{ low: 'secondary', medium: 'info', high: 'warning', critical: 'danger' }[issue.severity]}-subtle text-${{ low: 'secondary', medium: 'info', high: 'warning', critical: 'danger' }[issue.severity]}-emphasis`}>
                        {issue.severity}
                      </span>
                    </td>
                    <td>
                      <span className={`badge bg-${issue.status === 'open' ? 'danger' : issue.status === 'in_progress' ? 'warning' : 'success'}-subtle text-${issue.status === 'open' ? 'danger' : issue.status === 'in_progress' ? 'warning' : 'success'}-emphasis`}>
                        {issue.status}
                      </span>
                    </td>
                    <td className="small text-muted">{formatDateTime(issue.reported_at) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default HistoryTab;
