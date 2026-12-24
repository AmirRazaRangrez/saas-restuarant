import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  Calendar,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Flame,
  Layers,
  Percent,
  Printer,
  Receipt,
  RotateCcw,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  REPORT_DEFINITIONS,
  buildReportData,
  exportSingleReportToExcel,
} from './reportEngine';

function getTodayIst() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function formatReadableDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const REPORT_ICONS = {
  daily_item_sales: Layers,
  periodic_sales: Calendar,
  hall_day_wise: BarChart2,
  payment_wise: CreditCard,
  expense_summary: Wallet,
  cancelled_orders: XCircle,
  popular_items: Flame,
  hourly_items: Clock,
  no_charge: Receipt,
  gst_ca_report: FileSpreadsheet,
  discounted_bills: Percent,
  modified_reprints: RotateCcw,
  department_wise: Layers,
  occupancy_analysis: Users,
};

const REPORT_GROUPS = [
  {
    title: 'Sales & Channels',
    ids: ['daily_item_sales', 'periodic_sales', 'hall_day_wise', 'department_wise'],
  },
  {
    title: 'Payments, Tax & Expenses',
    ids: ['payment_wise', 'gst_ca_report', 'expense_summary'],
  },
  {
    title: 'Menu & Operations',
    ids: ['popular_items', 'hourly_items', 'occupancy_analysis'],
  },
  {
    title: 'Audit & Control',
    ids: ['cancelled_orders', 'no_charge', 'discounted_bills', 'modified_reprints'],
  },
];

export default function ReportsPanel({
  orders = [],
  expenses = [],
  products = [],
  settings = {},
  restaurantName = 'Dominal Restaurant',
  resetNonce = 0,
}) {
  const today = getTodayIst();
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [activePresetDays, setActivePresetDays] = useState(0);
  const [dateStart, setDateStart] = useState(today);
  const [dateEnd, setDateEnd] = useState(today);
  const [sectionFilter, setSectionFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [orderTypeFilter, setOrderTypeFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [dishQuery, setDishQuery] = useState('');
  const [groupBy, setGroupBy] = useState('day');
  const [sortBy, setSortBy] = useState('qty');
  const [onlyTaxedGst, setOnlyTaxedGst] = useState(false);
  const [focusedHubIdx, setFocusedHubIdx] = useState(0);

  useEffect(() => {
    setSelectedReportId(null);
    if (activePresetDays !== null) {
      const end = getTodayIst();
      const startMs = Date.now() + 330 * 60 * 1000 - activePresetDays * 86400000;
      setDateStart(new Date(startMs).toISOString().slice(0, 10));
      setDateEnd(end);
    }
  }, [resetNonce]);

  useEffect(() => {
    const onReportKeys = (e) => {
      const tag = document.activeElement?.tagName;
      const isTyping = ['INPUT', 'SELECT', 'TEXTAREA'].includes(tag);

      if (selectedReportId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setSelectedReportId(null);
          return;
        }
        if (e.ctrlKey && e.key.toLowerCase() === 'e') {
          e.preventDefault();
          const def = REPORT_DEFINITIONS.find((r) => r.id === selectedReportId) || REPORT_DEFINITIONS[0];
          const data = buildReportData({
            reportId: def.id,
            orders,
            expenses,
            products,
            settings,
            filters: { dateStart, dateEnd, section: sectionFilter, department: departmentFilter, orderType: orderTypeFilter, paymentMode: paymentFilter, dishQuery, groupBy, sortBy, onlyTaxedGst },
          });
          exportSingleReportToExcel(`${def.num}_${def.title}`, data.columns, data.rows, restaurantName);
          return;
        }
        if (e.ctrlKey && e.key.toLowerCase() === 'p') {
          e.preventDefault();
          window.print();
          return;
        }
        return;
      }

      if (isTyping) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedHubIdx((prev) => (prev + 1) % REPORT_DEFINITIONS.length);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedHubIdx((prev) => (prev - 1 + REPORT_DEFINITIONS.length) % REPORT_DEFINITIONS.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = REPORT_DEFINITIONS[focusedHubIdx];
        if (target) setSelectedReportId(target.id);
      } else if (e.key >= '1' && e.key <= '9' && !e.altKey && !e.ctrlKey) {
        const idx = parseInt(e.key, 10) - 1;
        if (REPORT_DEFINITIONS[idx]) {
          e.preventDefault();
          setSelectedReportId(REPORT_DEFINITIONS[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onReportKeys);
    return () => window.removeEventListener('keydown', onReportKeys);
  }, [selectedReportId, focusedHubIdx, orders, expenses, products, settings, dateStart, dateEnd, sectionFilter, departmentFilter, orderTypeFilter, paymentFilter, dishQuery, groupBy, sortBy, onlyTaxedGst, restaurantName]);

  const sections = useMemo(() => {
    const raw = Array.isArray(settings.sections) ? settings.sections : ['FAM', 'COM'];
    return Array.from(new Set([...raw, 'Parcel']));
  }, [settings]);

  const departments = useMemo(() => {
    const set = new Set(Array.isArray(settings.departments) ? settings.departments : ['General']);
    products.forEach((p) => {
      if (p.department) set.add(p.department);
    });
    return Array.from(set);
  }, [settings, products]);

  const hubPreviews = useMemo(() => {
    const map = {};
    if (selectedReportId !== null) return map;
    for (const def of REPORT_DEFINITIONS) {
      const res = buildReportData({
        reportId: def.id,
        orders,
        expenses,
        products,
        settings,
        filters: { dateStart: today, dateEnd: today },
      });
      const firstKpi = res.summaryCards?.[0];
      map[def.id] = {
        rows: res.rows?.length || 0,
        kpiValue: firstKpi ? String(firstKpi.value) : '0',
      };
    }
    return map;
  }, [selectedReportId, orders, expenses, products, settings, today]);

  const activeDef = useMemo(
    () => REPORT_DEFINITIONS.find((r) => r.id === selectedReportId) || REPORT_DEFINITIONS[0],
    [selectedReportId]
  );

  const reportData = useMemo(() => {
    if (!selectedReportId) return { summaryCards: [], columns: [], rows: [] };
    return buildReportData({
      reportId: selectedReportId,
      orders,
      expenses,
      products,
      settings,
      filters: {
        dateStart,
        dateEnd,
        section: sectionFilter,
        department: departmentFilter,
        orderType: orderTypeFilter,
        paymentMode: paymentFilter,
        dishQuery,
        groupBy,
        sortBy,
        onlyTaxedGst,
      },
    });
  }, [
    selectedReportId,
    orders,
    expenses,
    products,
    settings,
    dateStart,
    dateEnd,
    sectionFilter,
    departmentFilter,
    orderTypeFilter,
    paymentFilter,
    dishQuery,
    groupBy,
    sortBy,
    onlyTaxedGst,
  ]);

  const applyQuickPreset = (daysBack) => {
    const end = getTodayIst();
    const startMs = Date.now() + 330 * 60 * 1000 - daysBack * 86400000;
    setDateStart(new Date(startMs).toISOString().slice(0, 10));
    setDateEnd(end);
    setActivePresetDays(daysBack);
  };

  // ==================== VIEW 1: CLEAN 14-REPORT DIRECTORY ====================
  if (!selectedReportId) {
    return (
      <div className="reports-hub">
        {REPORT_GROUPS.map((group) => {
          const groupDefs = group.ids
            .map((id) => REPORT_DEFINITIONS.find((r) => r.id === id))
            .filter(Boolean);

          return (
            <section key={group.title} className="reports-group-section">
              <h3 className="reports-group-heading">{group.title}</h3>
              <div className="reports-hub-grid">
                {groupDefs.map((def) => {
                  const IconComp = REPORT_ICONS[def.id] || BarChart2;
                  const preview = hubPreviews[def.id] || { rows: 0, kpiValue: '0' };
                  const globalIdx = REPORT_DEFINITIONS.findIndex((r) => r.id === def.id);
                  const isKbFocused = globalIdx === focusedHubIdx;

                  return (
                    <button
                      key={def.id}
                      type="button"
                      className={`report-dir-card ${isKbFocused ? 'keyboard-selected-card' : ''}`}
                      onClick={() => setSelectedReportId(def.id)}
                    >
                      <div className="report-dir-top">
                        <span className="report-dir-code">
                          <IconComp size={15} strokeWidth={2} />
                          <span>{String(def.num).padStart(2, '0')}</span>
                        </span>
                        <ChevronRight size={15} style={{ color: 'var(--text-muted)' }} />
                      </div>

                      <div className="report-dir-title">{def.title}</div>

                      <div className="report-dir-foot">
                        <span className="report-dir-metric">{preview.kpiValue}</span>
                        <span className="report-dir-sub">
                          {preview.rows} {preview.rows === 1 ? 'record' : 'records'} · Today
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  // ==================== VIEW 2: DEDICATED SINGLE REPORT INTERFACE ====================
  return (
    <div className="report-detail-shell">
      {/* Toolbar */}
      <div className="report-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-dark btn-sm"
            onClick={() => setSelectedReportId(null)}
          >
            <ArrowLeft size={14} /> Reports
          </button>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
            <span className="tabular-nums" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              #{String(activeDef.num).padStart(2, '0')}
            </span>
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
              {activeDef.title}
            </h2>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="segmented-group">
            {[
              { days: 0, label: 'Today' },
              { days: 6, label: '7 Days' },
              { days: 29, label: '30 Days' },
            ].map((p) => (
              <button
                key={p.days}
                type="button"
                className={`segmented-btn ${activePresetDays === p.days ? 'active' : ''}`}
                onClick={() => applyQuickPreset(p.days)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              exportSingleReportToExcel(
                `${activeDef.num}_${activeDef.title}`,
                reportData.columns,
                reportData.rows,
                restaurantName
              )
            }
          >
            <Download size={14} /> Export Excel
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => window.print()}
          >
            <Printer size={14} /> Print
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="report-filter-bar">
        <div>
          <label className="form-label">From</label>
          <input
            type="date"
            className="input-field"
            value={dateStart}
            onChange={(e) => {
              setDateStart(e.target.value);
              setActivePresetDays(null);
            }}
          />
        </div>
        <div>
          <label className="form-label">To</label>
          <input
            type="date"
            className="input-field"
            value={dateEnd}
            onChange={(e) => {
              setDateEnd(e.target.value);
              setActivePresetDays(null);
            }}
          />
        </div>
        <div>
          <label className="form-label">Hall</label>
          <select className="input-field" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
            <option value="all">All Halls</option>
            {sections.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label">Department</label>
          <select className="input-field" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)}>
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label">Order Type</label>
          <select className="input-field" value={orderTypeFilter} onChange={(e) => setOrderTypeFilter(e.target.value)}>
            <option value="all">Dine-In &amp; Parcel</option>
            <option value="dine-in">Dine-In</option>
            <option value="parcel">Parcel</option>
          </select>
        </div>

        {selectedReportId === 'periodic_sales' && (
          <div>
            <label className="form-label">Period</label>
            <select className="input-field" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </div>
        )}

        {selectedReportId === 'popular_items' && (
          <div>
            <label className="form-label">Sort</label>
            <select className="input-field" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="qty">Highest Qty</option>
              <option value="revenue">Highest Revenue</option>
            </select>
          </div>
        )}

        {selectedReportId === 'expense_summary' && (
          <div>
            <label className="form-label">Mode</label>
            <select className="input-field" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
              <option value="all">All Modes</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
            </select>
          </div>
        )}

        {(selectedReportId === 'daily_item_sales' || selectedReportId === 'hourly_items') && (
          <div style={{ minWidth: '180px', flex: 1 }}>
            <label className="form-label">Item Search</label>
            <input
              type="text"
              className="input-field"
              placeholder="Filter item name..."
              value={dishQuery}
              onChange={(e) => setDishQuery(e.target.value)}
            />
          </div>
        )}

        {selectedReportId === 'gst_ca_report' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', paddingBottom: '9px' }}>
            <input
              type="checkbox"
              checked={onlyTaxedGst}
              onChange={(e) => setOnlyTaxedGst(e.target.checked)}
            />
            Taxed invoices only
          </label>
        )}
      </div>

      {/* KPI Summary Cards */}
      {reportData.summaryCards?.length > 0 && (
        <div className="analytics-grid" style={{ marginBottom: 0 }}>
          {reportData.summaryCards.map((card, i) => (
            <div key={i} className="analytic-card">
              <span className="analytic-label">{card.label}</span>
              <span className="analytic-value tabular-nums">{card.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Optional Hourly / Periodic Chart */}
      {reportData.chartSeries && reportData.chartSeries.length > 0 && (
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: '16px',
          }}
        >
          <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-main)' }}>
            Sales Distribution
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', height: '132px', overflowX: 'auto', paddingBottom: '4px' }}>
            {(() => {
              const maxVal = Math.max(...reportData.chartSeries.map((c) => Number(c.sales || 0)), 1);
              return reportData.chartSeries.map((bar, idx) => {
                const hPct = Math.max(4, Math.round((Number(bar.sales || 0) / maxVal) * 100));
                return (
                  <div key={idx} style={{ flex: '1 0 38px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%', justifyContent: 'flex-end' }}>
                    <span className="tabular-nums" style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)' }}>₹{bar.sales}</span>
                    <div
                      style={{
                        width: '100%',
                        maxWidth: '34px',
                        height: `${hPct}%`,
                        background: 'var(--text-main)',
                        borderRadius: '4px 4px 0 0',
                      }}
                    />
                    <span className="tabular-nums" style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)' }}>{bar.label}</span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* Report Data Table */}
      <div className="table-container" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
          <span className="tabular-nums" style={{ fontWeight: 600, fontSize: '0.84rem', color: 'var(--text-main)' }}>
            {reportData.rows.length} {reportData.rows.length === 1 ? 'record' : 'records'}
          </span>
          <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {formatReadableDate(dateStart)} – {formatReadableDate(dateEnd)}
          </span>
        </div>

        <table className="app-table">
          <thead>
            <tr>
              {reportData.columns.map((col, idx) => (
                <th key={idx}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reportData.rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(1, reportData.columns.length)} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                  No records match the selected dates or filters.
                </td>
              </tr>
            ) : (
              reportData.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} style={cIdx === 0 ? { fontWeight: 600 } : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
