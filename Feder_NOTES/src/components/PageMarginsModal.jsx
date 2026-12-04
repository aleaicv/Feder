import React from 'react';
import {
  X,
  RotateCw,
  RotateCcw,
  Check,
  Bookmark,
  FilePlus,
  Copy,
  Trash2,
} from 'lucide-react';
import { MARGIN_PRESETS, NOTE_PAGE_TEMPLATES, DEFAULT_STUDY_TAGS } from '../engine/sceneGraph.js';

export function PageMarginsModal({
  workspace,
  currentPage,
  currentPageIndex,
  studyTags = DEFAULT_STUDY_TAGS,
  onUpdatePageMargins,
  onApplyMarginsAll,
  onUpdatePage,
  onRotatePage,
  onToggleBookmarkPage,
  onInsertNotePage,
  onDuplicatePage,
  onDeletePage,
  onClose,
}) {
  if (!currentPage) return null;
  const margins = currentPage.margins || { top: 0, right: 0, bottom: 0, left: 0 };
  const crop = currentPage.crop || { top: 0, right: 0, bottom: 0, left: 0 };
  const totalPages = workspace.pages.length;

  const togglePageTag = (tagId) => {
    const cur = currentPage.tags || [];
    const next = cur.includes(tagId) ? cur.filter((id) => id !== tagId) : [...cur, tagId];
    onUpdatePage(currentPage.id, { tags: next });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Page {currentPageIndex + 1}</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Quick Page Actions */}
          <div className="settings-card">
            <span className="setting-name">Page Actions</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary-compact"
                style={{
                  color: currentPage.bookmarked ? '#f59e0b' : undefined,
                  borderColor: currentPage.bookmarked ? '#f59e0b' : undefined,
                }}
                onClick={() => onToggleBookmarkPage?.(currentPage.id)}
              >
                <Bookmark size={13} fill={currentPage.bookmarked ? 'currentColor' : 'none'} />
                <span>{currentPage.bookmarked ? 'Starred' : 'Star'}</span>
              </button>

              <button
                type="button"
                className="btn-secondary-compact"
                onClick={() => {
                  onInsertNotePage?.(currentPageIndex, {
                    template: 'lined',
                    width: currentPage.width || 612,
                    height: currentPage.height || 792,
                  });
                  onClose();
                }}
              >
                <FilePlus size={13} />
                <span>Note Before</span>
              </button>

              <button
                type="button"
                className="btn-secondary-compact"
                onClick={() => {
                  onInsertNotePage?.(currentPageIndex + 1, {
                    template: 'lined',
                    width: currentPage.width || 612,
                    height: currentPage.height || 792,
                  });
                  onClose();
                }}
              >
                <FilePlus size={13} />
                <span>Note After</span>
              </button>

              <button
                type="button"
                className="btn-secondary-compact"
                onClick={() => {
                  onDuplicatePage?.(currentPageIndex);
                  onClose();
                }}
              >
                <Copy size={13} />
                <span>Duplicate</span>
              </button>

              <button
                type="button"
                className="btn-secondary-compact"
                disabled={totalPages <= 1}
                style={{ color: totalPages > 1 ? '#ef4444' : undefined }}
                onClick={() => {
                  onDeletePage?.(currentPageIndex);
                  onClose();
                }}
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {/* 4-Sided Extended Margins */}
          <div className="settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="setting-name">Margins</span>
              <div className="segmented-control">
                {[
                  { id: 'subtle', label: 'Clean' },
                  { id: 'lined', label: 'Lined' },
                  { id: 'dot', label: 'Dot' },
                ].map((r) => (
                  <button
                    key={r.id}
                    className={(currentPage.marginRule || 'subtle') === r.id ? 'active' : ''}
                    onClick={() => onUpdatePage(currentPage.id, { marginRule: r.id })}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {MARGIN_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="btn-secondary-compact"
                  style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                  onClick={() => onUpdatePageMargins(currentPage.id, { ...p.margins })}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="margin-grid-4">
              {['top', 'right', 'bottom', 'left'].map((side) => (
                <div key={side} className="margin-input-box">
                  <label>
                    <span style={{ textTransform: 'capitalize' }}>{side}</span>
                    <span>{margins[side] || 0}pt</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={420}
                    step={10}
                    value={margins[side] || 0}
                    onChange={(e) =>
                      onUpdatePageMargins(currentPage.id, { ...margins, [side]: Number(e.target.value) })
                    }
                    style={{ accentColor: 'var(--accent-color)' }}
                  />
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn-secondary-compact"
              style={{ justifyContent: 'center' }}
              onClick={() => onApplyMarginsAll(margins, currentPage.marginRule || 'subtle')}
            >
              <Check size={14} /> Apply to all {totalPages} pages
            </button>
          </div>

          {/* Page Summary & Tags */}
          <div className="settings-card">
            <span className="setting-name">Summary & Tags</span>
            <textarea
              rows={2}
              className="form-input"
              placeholder="Page summary..."
              value={currentPage.summary || ''}
              onChange={(e) => onUpdatePage(currentPage.id, { summary: e.target.value })}
            />
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {studyTags.map((t) => {
                const active = (currentPage.tags || []).includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`tag-pill ${active ? 'active' : ''}`}
                    style={{ color: active ? t.color : undefined }}
                    onClick={() => togglePageTag(t.id)}
                  >
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: t.color }} />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rotate & Crop */}
          <div className="settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="setting-name">Rotate & Crop</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn-secondary-compact" onClick={() => onRotatePage(currentPage.id, -90)}>
                  <RotateCcw size={13} /> -90°
                </button>
                <button type="button" className="btn-secondary-compact" onClick={() => onRotatePage(currentPage.id, 90)}>
                  <RotateCw size={13} /> +90°
                </button>
              </div>
            </div>

            {currentPage.kind === 'note' ? (
              <select
                className="form-input"
                value={currentPage.template || 'lined'}
                onChange={(e) => onUpdatePage(currentPage.id, { template: e.target.value })}
              >
                {NOTE_PAGE_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="margin-grid-4">
                {['top', 'right', 'bottom', 'left'].map((side) => (
                  <div key={side} className="margin-input-box">
                    <label>
                      <span style={{ textTransform: 'capitalize' }}>Crop {side}</span>
                      <span>{crop[side] || 0}pt</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={160}
                      step={4}
                      value={crop[side] || 0}
                      onChange={(e) =>
                        onUpdatePage(currentPage.id, {
                          crop: { ...crop, [side]: Number(e.target.value) },
                        })
                      }
                      style={{ accentColor: 'var(--accent-color)' }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
