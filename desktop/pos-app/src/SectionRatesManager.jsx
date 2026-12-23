import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Download, FileSpreadsheet, RotateCcw, Save, Search, Upload } from 'lucide-react';

function cloneRatesMap(products = []) {
  const map = {};
  (products || []).forEach((p) => {
    const src = p?.section_rates && typeof p.section_rates === 'object' ? p.section_rates : {};
    const copySec = {};
    Object.entries(src).forEach(([sec, vals]) => {
      if (vals && typeof vals === 'object') {
        copySec[sec] = { ...vals };
      }
    });
    map[p.id] = copySec;
  });
  return map;
}

function cleanEntry(entry = {}) {
  const out = {};
  if (Number(entry.rate_full) > 0) out.rate_full = Number(entry.rate_full);
  if (Number(entry.rate_half) > 0) out.rate_half = Number(entry.rate_half);
  if (Number(entry.custom1_rate) > 0) out.custom1_rate = Number(entry.custom1_rate);
  if (Number(entry.custom2_rate) > 0) out.custom2_rate = Number(entry.custom2_rate);
  return out;
}

export default function SectionRatesManager({
  products = [],
  sections = [],
  departments = [],
  onSaveSectionRatesBatch,
  onDownloadTemplate,
  onExportExcel,
  onImportExcelClick,
}) {
  const rateSections = useMemo(() => {
    const set = new Set();
    const list = [];
    const push = (name) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!set.has(key)) {
        set.add(key);
        list.push(clean);
      }
    };
    (sections || []).forEach(push);
    push('Parcel');
    push('Takeaway');
    (products || []).forEach((p) => {
      if (p?.section_rates && typeof p.section_rates === 'object') {
        Object.keys(p.section_rates).forEach(push);
      }
    });
    return list;
  }, [sections, products]);

  const [viewMode, setViewMode] = useState('single'); // 'single' | 'matrix'
  const [selectedSection, setSelectedSection] = useState(() => rateSections[0] || 'FAM');
  const [copySourceSection, setCopySourceSection] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [draftRates, setDraftRates] = useState(() => cloneRatesMap(products));
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isDirty) {
      setDraftRates(cloneRatesMap(products));
    }
  }, [products, isDirty]);

  useEffect(() => {
    if (rateSections.length > 0 && !rateSections.includes(selectedSection)) {
      setSelectedSection(rateSections[0]);
    }
  }, [rateSections, selectedSection]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...(products || [])]
      .filter((p) => {
        if (categoryFilter !== 'All' && (p.department || 'General') !== categoryFilter) return false;
        if (!q) return true;
        return (
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.serial_number || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(a.serial_number || 0) - Number(b.serial_number || 0));
  }, [products, searchQuery, categoryFilter]);

  const setCellValue = (productId, sectionName, field, rawValue) => {
    const cleanVal = rawValue === '' ? '' : Number(rawValue);
    setIsDirty(true);
    setDraftRates((prev) => {
      const prodMap = { ...(prev[productId] || {}) };
      const secObj = { ...(prodMap[sectionName] || {}) };
      if (cleanVal === '' || !Number.isFinite(cleanVal) || cleanVal <= 0) {
        delete secObj[field];
      } else {
        secObj[field] = cleanVal;
      }
      if (Object.keys(secObj).length === 0) {
        delete prodMap[sectionName];
      } else {
        prodMap[sectionName] = secObj;
      }
      return { ...prev, [productId]: prodMap };
    });
  };

  const handleCopyFromSection = () => {
    if (!copySourceSection || copySourceSection === selectedSection) return;
    setIsDirty(true);
    setDraftRates((prev) => {
      const next = { ...prev };
      products.forEach((p) => {
        const prodMap = { ...(next[p.id] || {}) };
        if (copySourceSection === '__BASE__') {
          const baseCopy = { rate_full: Number(p.rate_full) };
          if (Number(p.rate_half) > 0) baseCopy.rate_half = Number(p.rate_half);
          if (p.custom1_label && Number(p.custom1_rate) > 0) baseCopy.custom1_rate = Number(p.custom1_rate);
          if (p.custom2_label && Number(p.custom2_rate) > 0) baseCopy.custom2_rate = Number(p.custom2_rate);
          prodMap[selectedSection] = baseCopy;
        } else {
          const srcObj = prodMap[copySourceSection];
          if (srcObj && Object.keys(srcObj).length > 0) {
            prodMap[selectedSection] = { ...srcObj };
          } else {
            delete prodMap[selectedSection];
          }
        }
        next[p.id] = prodMap;
      });
      return next;
    });
  };

  const handleClearSection = () => {
    setIsDirty(true);
    setDraftRates((prev) => {
      const next = { ...prev };
      products.forEach((p) => {
        const prodMap = { ...(next[p.id] || {}) };
        delete prodMap[selectedSection];
        next[p.id] = prodMap;
      });
      return next;
    });
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const updates = products.map((p) => {
        const rawSecMap = draftRates[p.id] || {};
        const cleanedMap = {};
        Object.entries(rawSecMap).forEach(([sec, vals]) => {
          const c = cleanEntry(vals);
          if (Object.keys(c).length > 0) cleanedMap[sec] = c;
        });
        return { id: p.id, section_rates: cleanedMap };
      });
      await onSaveSectionRatesBatch(updates);
      setIsDirty(false);
    } finally {
      setIsSaving(false);
    }
  };

  const overrideCountForSection = (secName) =>
    products.reduce((cnt, p) => {
      const vals = draftRates[p.id]?.[secName];
      return cnt + (vals && Object.keys(vals).length > 0 ? 1 : 0);
    }, 0);

  return (
    <div className="settings-box" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Top Header & Mode Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.08rem' }}>Section-Wise Dish Rates</h3>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            Set different rates for dining halls (e.g. COM vs FAM), Parcel &amp; Takeaway. Blank cells inherit the Base Rate.
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="segmented-group">
            <button
              type="button"
              className={`segmented-btn ${viewMode === 'single' ? 'active' : ''}`}
              onClick={() => setViewMode('single')}
            >
              Single Section
            </button>
            <button
              type="button"
              className={`segmented-btn ${viewMode === 'matrix' ? 'active' : ''}`}
              onClick={() => setViewMode('matrix')}
            >
              All Sections Matrix
            </button>
          </div>

          {onDownloadTemplate && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onDownloadTemplate} title="Download multi-sheet Excel template with all Section columns">
              <FileSpreadsheet size={14} /> Template
            </button>
          )}
          {onExportExcel && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onExportExcel} title="Export current dishes + Section Rates to Excel">
              <Download size={14} /> Export
            </button>
          )}
          {onImportExcelClick && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onImportExcelClick} title="Import / update Section Rates from Excel">
              <Upload size={14} /> Import
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!isDirty || isSaving}
            onClick={handleSaveAll}
          >
            <Save size={14} /> {isSaving ? 'Saving...' : isDirty ? 'Save Rate Changes' : 'All Saved'}
          </button>
        </div>
      </div>

      {/* Section Pills & Copy Tools (in Single View) */}
      {viewMode === 'single' && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {rateSections.map((sec) => {
              const cnt = overrideCountForSection(sec);
              const active = selectedSection === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSelectedSection(sec)}
                  className={`filter-pill-btn ${active ? 'active' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <span>{sec}</span>
                  {cnt > 0 && (
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 5px', borderRadius: '999px', background: active ? 'rgba(255,255,255,0.25)' : '#e2e8f0', color: active ? '#fff' : '#0f172a' }}>
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="input-field"
              value={copySourceSection}
              onChange={(e) => setCopySourceSection(e.target.value)}
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.78rem' }}
            >
              <option value="">Copy rates from...</option>
              <option value="__BASE__">Base Default Rates</option>
              {rateSections
                .filter((s) => s !== selectedSection)
                .map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={!copySourceSection}
              onClick={handleCopyFromSection}
            >
              <Copy size={12} /> Copy to {selectedSection}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={handleClearSection}
              title={`Clear all custom overrides for ${selectedSection} (inherit base rates)`}
            >
              <RotateCcw size={12} /> Reset {selectedSection}
            </button>
          </div>
        </div>
      )}

      {/* Search & Category Filter Bar */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-input-wrapper" style={{ flex: '1 1 240px', maxWidth: '320px' }}>
          <Search className="search-input-icon" size={14} />
          <input
            type="text"
            className="input-field search-input"
            placeholder="Filter dish name or serial #..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingTop: '6px', paddingBottom: '6px', fontSize: '0.84rem' }}
          />
        </div>
        <select
          className="input-field"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
        >
          <option value="All">All Categories</option>
          {(departments || []).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        {isDirty && (
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#b45309', background: '#fef3c7', padding: '4px 10px', borderRadius: '6px' }}>
            Unsaved edits — click &ldquo;Save Rate Changes&rdquo; above
          </span>
        )}
      </div>

      {/* Table Area */}
      {viewMode === 'single' ? (
        <div className="table-container" style={{ maxHeight: '520px', overflowY: 'auto' }}>
          <table className="app-table">
            <thead>
              <tr>
                <th>Dish (#Serial)</th>
                <th>Base Default</th>
                <th>{selectedSection} Full (₹)</th>
                <th>{selectedSection} Half (₹)</th>
                <th>Extra Portions ({selectedSection})</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => {
                const ov = draftRates[p.id]?.[selectedSection] || {};
                const hasCustom = Object.keys(ov).length > 0;
                const hasHalf = Number(p.rate_half) > 0;
                const hasC1 = Boolean(p.custom1_label && Number(p.custom1_rate) > 0);
                const hasC2 = Boolean(p.custom2_label && Number(p.custom2_rate) > 0);
                return (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        <span style={{ color: 'var(--text-muted)', marginRight: '6px' }}>{p.serial_number}</span>
                        {p.name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{p.department || 'General'}</div>
                    </td>
                    <td className="tabular-nums" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      <div>Full ₹{p.rate_full}{hasHalf ? ` · Half ₹${p.rate_half}` : ''}</div>
                      {(hasC1 || hasC2) && (
                        <div style={{ fontSize: '0.72rem' }}>
                          {[
                            hasC1 ? `${p.custom1_label} ₹${p.custom1_rate}` : null,
                            hasC2 ? `${p.custom2_label} ₹${p.custom2_rate}` : null,
                          ].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="input-field tabular-nums"
                        placeholder={String(p.rate_full)}
                        value={ov.rate_full ?? ''}
                        onChange={(e) => setCellValue(p.id, selectedSection, 'rate_full', e.target.value)}
                        style={{ width: '96px', padding: '5px 8px', fontSize: '0.84rem', margin: 0, borderColor: ov.rate_full ? 'var(--accent)' : undefined }}
                      />
                    </td>
                    <td>
                      {hasHalf ? (
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="input-field tabular-nums"
                          placeholder={String(p.rate_half)}
                          value={ov.rate_half ?? ''}
                          onChange={(e) => setCellValue(p.id, selectedSection, 'rate_half', e.target.value)}
                          style={{ width: '96px', padding: '5px 8px', fontSize: '0.84rem', margin: 0, borderColor: ov.rate_half ? 'var(--accent)' : undefined }}
                        />
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>
                    <td>
                      {hasC1 || hasC2 ? (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {hasC1 && (
                            <input
                              type="number"
                              min="1"
                              className="input-field tabular-nums"
                              placeholder={`${p.custom1_label} ₹${p.custom1_rate}`}
                              title={`${p.custom1_label} in ${selectedSection}`}
                              value={ov.custom1_rate ?? ''}
                              onChange={(e) => setCellValue(p.id, selectedSection, 'custom1_rate', e.target.value)}
                              style={{ width: '105px', padding: '5px 7px', fontSize: '0.78rem', margin: 0 }}
                            />
                          )}
                          {hasC2 && (
                            <input
                              type="number"
                              min="1"
                              className="input-field tabular-nums"
                              placeholder={`${p.custom2_label} ₹${p.custom2_rate}`}
                              title={`${p.custom2_label} in ${selectedSection}`}
                              value={ov.custom2_rate ?? ''}
                              onChange={(e) => setCellValue(p.id, selectedSection, 'custom2_rate', e.target.value)}
                              style={{ width: '105px', padding: '5px 7px', fontSize: '0.78rem', margin: 0 }}
                            />
                          )}
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>
                    <td>
                      {hasCustom ? (
                        <span className="badge badge-blue" style={{ fontSize: '0.7rem' }}>{selectedSection} Rate</span>
                      ) : (
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Base Rate</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-container" style={{ maxHeight: '520px', overflow: 'auto' }}>
          <table className="app-table">
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, background: '#f8fafc', zIndex: 2 }}>Dish (#)</th>
                <th>Base (₹)</th>
                {rateSections.map((sec) => (
                  <th key={sec}>{sec} (Full / Half ₹)</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => (
                <tr key={p.id}>
                  <td style={{ position: 'sticky', left: 0, background: '#fff', zIndex: 1, minWidth: '175px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{p.serial_number} · {p.name}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{p.department || 'General'}</div>
                  </td>
                  <td className="tabular-nums" style={{ fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    ₹{p.rate_full}{Number(p.rate_half) > 0 ? ` / ₹${p.rate_half}` : ''}
                  </td>
                  {rateSections.map((sec) => {
                    const ov = draftRates[p.id]?.[sec] || {};
                    const hasHalf = Number(p.rate_half) > 0;
                    return (
                      <td key={sec} style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                          <input
                            type="number"
                            min="1"
                            className="input-field tabular-nums"
                            placeholder={String(p.rate_full)}
                            value={ov.rate_full ?? ''}
                            onChange={(e) => setCellValue(p.id, sec, 'rate_full', e.target.value)}
                            style={{ width: '68px', padding: '4px 6px', fontSize: '0.78rem', margin: 0, borderColor: ov.rate_full ? 'var(--accent)' : undefined }}
                          />
                          {hasHalf && (
                            <input
                              type="number"
                              min="1"
                              className="input-field tabular-nums"
                              placeholder={String(p.rate_half)}
                              value={ov.rate_half ?? ''}
                              onChange={(e) => setCellValue(p.id, sec, 'rate_half', e.target.value)}
                              style={{ width: '62px', padding: '4px 6px', fontSize: '0.78rem', margin: 0, borderColor: ov.rate_half ? 'var(--accent)' : undefined }}
                            />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
