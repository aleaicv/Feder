import React, { useState } from 'react';
import { X, FilePlus, Merge, Scissors, Layers } from 'lucide-react';
import { NOTE_PAGE_TEMPLATES, PAGE_SIZES, MARGIN_PRESETS } from '../engine/sceneGraph.js';

export function PageOpsModal({
  workspace,
  currentPageIndex,
  onInsertNotePage,
  onMergePdf,
  onSplitExtractPages,
  onApplyMarginsAll,
  onClose,
}) {
  const [tab, setTab] = useState('insert');
  const [template, setTemplate] = useState('lined');
  const [insertPos, setInsertPos] = useState('after');
  const [sizeChoice, setSizeChoice] = useState('match');
  const [splitRangeText, setSplitRangeText] = useState(`1-${Math.min(2, workspace.pages.length)}`);
  const [splitError, setSplitError] = useState('');

  const handleInsert = () => {
    const cur = workspace.pages[currentPageIndex] || { width: 612, height: 792 };
    const dims = sizeChoice === 'match' ? { width: cur.width, height: cur.height } : PAGE_SIZES[sizeChoice] || PAGE_SIZES.letter;
    const targetIdx = insertPos === 'before' ? currentPageIndex : insertPos === 'end' ? workspace.pages.length : currentPageIndex + 1;
    onInsertNotePage(targetIdx, { template, width: dims.width, height: dims.height });
    onClose();
  };

  const handleSplit = async () => {
    setSplitError('');
    const indices = parsePageRanges(splitRangeText, workspace.pages.length);
    if (!indices.length) {
      setSplitError(`Invalid range (1–${workspace.pages.length})`);
      return;
    }
    await onSplitExtractPages(indices);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Pages</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-tab-strip" style={{ padding: '6px 18px' }}>
          {[
            { id: 'insert', label: 'Insert Note', icon: <FilePlus size={14} /> },
            { id: 'merge', label: 'Merge', icon: <Merge size={14} /> },
            { id: 'split', label: 'Split', icon: <Scissors size={14} /> },
            { id: 'margins', label: 'Batch Margins', icon: <Layers size={14} /> },
          ].map((t) => (
            <button key={t.id} type="button" className={`sidebar-tab-btn ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'insert' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                {NOTE_PAGE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplate(tpl.id)}
                    style={{
                      padding: '10px 6px',
                      borderRadius: 10,
                      border: template === tpl.id ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                      background: template === tpl.id ? 'rgba(var(--accent-color-rgb), 0.08)' : 'var(--bg-app)',
                      color: 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <select className="form-input" value={insertPos} onChange={(e) => setInsertPos(e.target.value)}>
                  <option value="after">After p.{currentPageIndex + 1}</option>
                  <option value="before">Before p.{currentPageIndex + 1}</option>
                  <option value="end">At end</option>
                </select>
                <select className="form-input" value={sizeChoice} onChange={(e) => setSizeChoice(e.target.value)}>
                  <option value="match">Match current page</option>
                  <option value="letter">{PAGE_SIZES.letter.label}</option>
                  <option value="a4">{PAGE_SIZES.a4.label}</option>
                  <option value="legal">{PAGE_SIZES.legal.label}</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-primary-compact" onClick={handleInsert}>
                  <FilePlus size={15} /> Insert
                </button>
              </div>
            </>
          )}

          {tab === 'merge' && (
            <div className="settings-card" style={{ alignItems: 'flex-start' }}>
              <span className="setting-name">Append pages from another PDF</span>
              <button
                className="btn-primary-compact"
                onClick={async () => {
                  await onMergePdf();
                  onClose();
                }}
              >
                <Merge size={15} /> Choose PDF…
              </button>
            </div>
          )}

          {tab === 'split' && (
            <div className="settings-card">
              <span className="setting-name">Page range (1–{workspace.pages.length})</span>
              <input className="form-input" value={splitRangeText} onChange={(e) => setSplitRangeText(e.target.value)} placeholder="1-3, 5" />
              {splitError && <span style={{ color: '#ef4444', fontSize: '0.78rem' }}>{splitError}</span>}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-primary-compact" onClick={handleSplit}>
                  <Scissors size={15} /> Extract PDF
                </button>
              </div>
            </div>
          )}

          {tab === 'margins' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {MARGIN_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="btn-secondary-compact"
                  style={{ justifyContent: 'center', padding: '10px 8px' }}
                  onClick={() => {
                    onApplyMarginsAll(p.margins, 'subtle');
                    onClose();
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function parsePageRanges(rangeStr, totalPages) {
  const out = [];
  const seen = new Set();
  for (const tok of String(rangeStr || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (tok.includes('-')) {
      const [aStr, bStr] = tok.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (!Number.isNaN(a) && !Number.isNaN(b) && a >= 1 && b >= a) {
        for (let p = a; p <= Math.min(b, totalPages); p++) {
          if (!seen.has(p - 1)) {
            seen.add(p - 1);
            out.push(p - 1);
          }
        }
      }
    } else {
      const p = parseInt(tok, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1);
        out.push(p - 1);
      }
    }
  }
  return out;
}
