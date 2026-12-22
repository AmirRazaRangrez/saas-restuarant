import React, { useMemo, useState } from 'react';
import { Download, Printer, BarChart2, Filter, FileSpreadsheet } from 'lucide-react';
import {
  REPORT_DEFINITIONS,
  buildReportData,
  exportSingleReportToExcel,
} from './reportEngine';

function getTodayIst() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export default function ReportsPanel({
  orders = [],
  expenses = [],
  products = [],
  settings = {},
  restaurantName = 'Dominal Restaurant',
}) {
  const today = getTodayIst();
  const [selectedReportId, setSelectedReportId] = useState('daily_item_sales');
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

  const activeDef = useMemo(
    () => REPORT_DEFINITIONS.find((r) => r.id === selectedReportId) || REPORT_DEFINITIONS[0],
    [selectedReportId]
  );

  const reportData = useMemo(() => {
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
    const start = new Date(startMs).toISOString().slice(0, 10);
    setDateStart(start);
    setDateEnd(end);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top 14 Reports Navigator Pills */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart2 size={18} color="var(--accent)" />
            <h3 style={{ margin: 0, fontSize: '1.05rem' }}>14-Report Analytics &amp; CA Suite</h3>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyQuickPreset(0)}>
              Today
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyQuickPreset(6)}>
              Last 7 Days
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyQuickPreset(29)}>
              Last 30 Days
            </button>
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
              style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
            >
              <Download size={14} /> Export Excel (.xlsx)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => window.print()}
              style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
            >
              <Printer size={14} /> Print
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))',
            gap: '8px',
          }}
        >
          {REPORT_DEFINITIONS.map((def) => {
            const active = def.id === selectedReportId;
            return (
              <button
                key={def.id}
                type="button"
                onClick={() => setSelectedReportId(def.id)}
                style={{
                  textAlign: 'left',
                  padding: '9px 11px',
                  borderRadius: '10px',
                  border: active ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                  background: active ? 'linear-gradient(135deg, rgba(184,124,20,0.16), rgba(184,124,20,0.06))' : 'var(--bg-card)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                }}
              >
                <span style={{ fontSize: '0.78rem', fontWeight: active ? 800 : 600 }}>
                  {def.num}) {def.title}
                </span>
                <span
                  style={{
                    fontSize: '0.65rem',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '10px',
                    background: active ? 'var(--accent)' : 'var(--bg-input)',
                    color: active ? '#fff' : 'var(--text-muted)',
                    flexShrink: 0,
                  }}
                >
                  {def.category}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters Row */}
      <div
        className="filters-row"
        style={{
          background: 'var(--bg-panel)',
          padding: '14px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px',
          alignItems: 'end',
        }}
      >
        <div>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Start Date</label>
          <input type="date" className="input-field" value={dateStart} onChange={(e) => setDateStart(e.target.value)} />
        </div>
        <div>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>End Date</label>
          <input type="date" className="input-field" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} />
        </div>
        <div>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Hall / Section</label>
          <select className="input-field" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
            <option value="all">All Halls</option>
            {sections.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Department</label>
          <select className="input-field" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)}>
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Order Type</label>
          <select className="input-field" value={orderTypeFilter} onChange={(e) => setOrderTypeFilter(e.target.value)}>
            <option value="all">All (Dine-In + Parcel)</option>
            <option value="dine-in">Dine-In Only</option>
            <option value="parcel">Parcel Only</option>
          </select>
        </div>

        {selectedReportId === 'periodic_sales' && (
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem' }}>Group By</label>
            <select className="input-field" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
              <option value="day">Day Wise</option>
              <option value="week">Week Wise</option>
              <option value="month">Month Wise</option>
            </select>
          </div>
        )}

        {selectedReportId === 'popular_items' && (
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem' }}>Sort By</label>
            <select className="input-field" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="qty">Most Qty Sold</option>
              <option value="revenue">Highest Revenue</option>
            </select>
          </div>
        )}

        {selectedReportId === 'expense_summary' && (
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem' }}>Expense Pay Mode</label>
            <select className="input-field" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
              <option value="all">All Modes</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
            </select>
          </div>
        )}

        {(selectedReportId === 'daily_item_sales' || selectedReportId === 'hourly_items') && (
          <div style={{ minWidth: '170px', flex: 1 }}>
            <label className="form-label" style={{ fontSize: '0.75rem' }}>Dish Filter</label>
            <input
              type="text"
              className="input-field"
              placeholder="Search dish..."
              value={dishQuery}
              onChange={(e) => setDishQuery(e.target.value)}
            />
          </div>
        )}

        {selectedReportId === 'gst_ca_report' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', paddingBottom: '8px' }}>
            <input
              type="checkbox"
              checked={onlyTaxedGst}
              onChange={(e) => setOnlyTaxedGst(e.target.checked)}
            />
            Taxed Invoices Only
          </label>
        )}
      </div>

      {/* KPI Summary Strip */}
      {reportData.summaryCards?.length > 0 && (
        <div className="analytics-grid" style={{ marginBottom: 0 }}>
          {reportData.summaryCards.map((card, i) => (
            <div key={i} className="analytic-card">
              <span className="analytic-label">{card.label}</span>
              <span className="analytic-value" style={{ fontSize: '1.25rem', color: 'var(--accent)' }}>
                {card.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Optional Hourly / Periodic Visual Chart */}
      {reportData.chartSeries && reportData.chartSeries.length > 0 && (
        <div className="chart-container-box">
          <h4 style={{ margin: '0 0 12px 0' }}>
            {activeDef.num}) {activeDef.title} — Trend Bar View
          </h4>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '140px', overflowX: 'auto', paddingBottom: '8px' }}>
            {(() => {
              const maxVal = Math.max(...reportData.chartSeries.map((c) => Number(c.sales || 0)), 1);
              return reportData.chartSeries.map((bar, idx) => {
                const hPct = Math.max(6, Math.round((Number(bar.sales || 0) / maxVal) * 100));
                return (
                  <div key={idx} style={{ flex: '1 0 36px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%', justifyContent: 'flex-end' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)' }}>₹{bar.sales}</span>
                    <div
                      style={{
                        width: '100%',
                        maxWidth: '38px',
                        height: `${hPct}%`,
                        background: 'linear-gradient(180deg, #b87c14, #d99b26)',
                        borderRadius: '6px 6px 2px 2px',
                      }}
                    />
                    <span style={{ fontSize: '0.68rem', fontWeight: 600 }}>{bar.label}</span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* Main Structured Data Table */}
      <div className="table-container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 800, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FileSpreadsheet size={16} color="var(--accent)" />
            <span>
              {activeDef.num}) {activeDef.title} ({reportData.rows.length} rows)
            </span>
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {dateStart} to {dateEnd}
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
                <td colSpan={Math.max(1, reportData.columns.length)} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                  <Filter size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} />
                  No matching records found for {dateStart} – {dateEnd}.
                </td>
              </tr>
            ) : (
              reportData.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} style={cIdx === 0 ? { fontWeight: 700 } : undefined}>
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
