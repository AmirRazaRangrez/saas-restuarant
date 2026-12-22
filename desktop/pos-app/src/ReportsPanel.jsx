import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  Calendar,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Filter,
  Flame,
  Layers,
  Percent,
  Printer,
  Receipt,
  RefreshCw,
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

const REPORT_META = {
  daily_item_sales: {
    desc: 'Every dish sold today with quantity, variant, average rate & revenue share.',
    icon: Layers,
    accent: '#b87c14',
  },
  periodic_sales: {
    desc: 'Compare gross sales, discounts, GST, expenses & net profit by day, week or month.',
    icon: Calendar,
    accent: '#0f766e',
  },
  hall_day_wise: {
    desc: 'Day-by-day sales matrix broken down across Halls (FAM, COM, Garden) & Parcel.',
    icon: BarChart2,
    accent: '#1d4ed8',
  },
  payment_wise: {
    desc: 'Cash, UPI & Card split settlements with configured payment gateway fee % deductions.',
    icon: CreditCard,
    accent: '#047857',
  },
  expense_summary: {
    desc: 'Categorized Cash/UPI/Card expenses & net physical Cash-in-Hand register check.',
    icon: Wallet,
    accent: '#b91c1c',
  },
  cancelled_orders: {
    desc: 'Audit trail of voided & cancelled tickets with reason, time, staff & item list.',
    icon: XCircle,
    accent: '#dc2626',
  },
  popular_items: {
    desc: 'Top performing dishes ranked by quantity sold or revenue across departments.',
    icon: Flame,
    accent: '#ea580c',
  },
  hourly_items: {
    desc: 'Hour-by-hour IST rush window sales chart, bill volume & top dishes per hour.',
    icon: Clock,
    accent: '#7c3aed',
  },
  no_charge: {
    desc: 'Complimentary (NC) bills given to guests/owners with waived menu value & reason.',
    icon: Receipt,
    accent: '#0284c7',
  },
  gst_ca_report: {
    desc: 'CA-ready GST register with invoice-wise taxable value, CGST, SGST & total GST.',
    icon: FileSpreadsheet,
    accent: '#0f766e',
  },
  discounted_bills: {
    desc: 'All bills with % or flat rupee discounts, effective discount % & cashier reason.',
    icon: Percent,
    accent: '#be185d',
  },
  modified_reprints: {
    desc: 'Duplicate bill reprints, KOT reprints & post-KOT item modification audit logs.',
    icon: RotateCcw,
    accent: '#9333ea',
  },
  department_wise: {
    desc: 'Kitchen department performance (Tandoor, Fast Food, Chinese, Beverages, etc.).',
    icon: RefreshCw,
    accent: '#0369a1',
  },
  occupancy_analysis: {
    desc: 'Table turns, average dining duration in minutes, covers (Pax) & revenue per turn.',
    icon: Users,
    accent: '#4f46e5',
  },
};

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

  // Return to the 14-box hub whenever the user clicks Reports in the sidebar
  useEffect(() => {
    setSelectedReportId(null);
  }, [resetNonce]);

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

  // Quick live preview badge for each of the 14 boxes on the Hub screen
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
        kpiLabel: firstKpi ? firstKpi.label : 'Today',
        kpiValue: firstKpi ? firstKpi.value : '—',
      };
    }
    return map;
  }, [selectedReportId, orders, expenses, products, settings, today]);

  const activeDef = useMemo(
    () => REPORT_DEFINITIONS.find((r) => r.id === selectedReportId) || REPORT_DEFINITIONS[0],
    [selectedReportId]
  );

  const reportData = useMemo(() => {
    if (!selectedReportId) {
      return { summaryCards: [], columns: [], rows: [] };
    }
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

  // ==================== VIEW 1: 14-BOX FULL-SCREEN HUB ====================
  if (!selectedReportId) {
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(255px, 1fr))',
          gap: '14px',
          width: '100%',
        }}
      >
        {REPORT_DEFINITIONS.map((def) => {
          const meta = REPORT_META[def.id] || {};
          const IconComp = meta.icon || BarChart2;
          const accent = meta.accent || 'var(--accent)';
          const preview = hubPreviews[def.id] || { rows: 0, kpiLabel: 'Today', kpiValue: '0' };

          return (
            <button
              key={def.id}
              type="button"
              onClick={() => setSelectedReportId(def.id)}
              style={{
                textAlign: 'left',
                padding: '18px 18px 16px',
                borderRadius: '16px',
                border: '1px solid var(--border)',
                background: 'var(--bg-panel)',
                color: 'var(--text-main)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
                boxShadow: 'var(--shadow-sm)',
                transition: 'transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease',
                minHeight: '158px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.borderColor = accent;
                e.currentTarget.style.boxShadow = '0 10px 24px rgba(15, 23, 42, 0.08)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.borderColor = 'var(--border)';
                e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: `${accent}18`,
                      color: accent,
                    }}
                  >
                    <IconComp size={18} />
                  </div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: accent }}>
                    #{String(def.num).padStart(2, '0')}
                  </span>
                </div>
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: '999px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-muted)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {def.category}
                </span>
              </div>

              <div>
                <div style={{ fontSize: '0.98rem', fontWeight: 800, lineHeight: 1.3, marginBottom: '4px' }}>
                  {def.title}
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {meta.desc}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderTop: '1px dashed var(--border)',
                  paddingTop: '10px',
                  fontSize: '0.76rem',
                }}
              >
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                  Today: <strong style={{ color: 'var(--text-main)' }}>{preview.kpiValue}</strong>
                </span>
                <span style={{ fontWeight: 700, color: accent }}>Open Report →</span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  // ==================== VIEW 2: DEDICATED SINGLE REPORT INTERFACE ====================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Dedicated Top Bar for Active Report */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          padding: '14px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedReportId(null)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}
          >
            <ArrowLeft size={15} /> All 14 Reports
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
                {activeDef.num}) {activeDef.title}
              </h2>
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: 'rgba(184,124,20,0.14)',
                  color: 'var(--accent)',
                }}
              >
                {activeDef.category}
              </span>
            </div>
          </div>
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
