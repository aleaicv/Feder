import React, { useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  BookOpen,
  Columns2,
  Eye,
  Cpu,
  Maximize2,
  CheckCircle2,
  CircleDot,
} from 'lucide-react';
import { QUALITY_PRESETS } from '../engine/pdfRuntime.js';

export function StatusBar({
  currentPageIndex,
  totalPages,
  onJumpToPage,
  zoom,
  onZoomChange,
  onFitWidth,
  viewMode,
  onCycleViewMode,
  splitView,
  onToggleSplitView,
  paperFilter,
  onCyclePaperFilter,
  qualityPreset,
  onCycleQualityPreset,
  cacheStats,
  annotationsCount,
  isDirty,
}) {
  const [draftPageInput, setDraftPageInput] = useState(null);
  const displayPageValue = draftPageInput ?? String(currentPageIndex + 1);

  const commitPageJump = () => {
    const raw = draftPageInput;
    setDraftPageInput(null);
    if (raw === null) return;
    const n = parseInt(raw, 10);
    if (!Number.isNaN(n) && n >= 1 && n <= totalPages) {
      onJumpToPage?.(n - 1);
    }
  };

  const filterLabel = paperFilter === 'sepia' ? 'Sepia' : paperFilter === 'smart-dark' ? 'Dark' : 'Paper';

  return (
    <footer className="status-bar">
      <div className="status-group">
        <div className="status-item">
          <input
            type="text"
            value={displayPageValue}
            onFocus={() => setDraftPageInput(String(currentPageIndex + 1))}
            onChange={(e) => setDraftPageInput(e.target.value)}
            onBlur={commitPageJump}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitPageJump();
                e.target.blur();
              } else if (e.key === 'Escape') {
                setDraftPageInput(null);
                e.target.blur();
              }
            }}
            style={{
              width: 32,
              height: 17,
              textAlign: 'center',
              border: '1px solid var(--border-color)',
              borderRadius: 4,
              background: 'var(--bg-app)',
              color: 'var(--text-primary)',
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
            }}
          />
          <span>/ {totalPages}</span>
        </div>

        <div className="status-item clickable" onClick={onCycleViewMode} title="Layout">
          <BookOpen size={11} color={viewMode === 'spread' ? 'var(--accent-color)' : 'currentColor'} />
          <span>{viewMode === 'spread' ? 'Spread' : 'Single'}</span>
        </div>

        <div className="status-item clickable" onClick={onToggleSplitView} title="Split View">
          <Columns2 size={11} color={splitView ? 'var(--accent-color)' : 'currentColor'} />
          <span>Split</span>
        </div>

        <div className="status-item clickable" onClick={onCyclePaperFilter} title="Paper Filter">
          <Eye size={11} color={paperFilter !== 'original' ? 'var(--accent-color)' : 'currentColor'} />
          <span>{filterLabel}</span>
        </div>
      </div>

      <div className="status-group">
        <div className="status-item">
          <span>{annotationsCount} notes</span>
        </div>

        <div className="status-item clickable" onClick={onCycleQualityPreset} title="Render quality / cache">
          <Cpu size={11} />
          <span>
            {QUALITY_PRESETS[qualityPreset]?.label || 'Balanced'} · {cacheStats?.estimatedMB || 0}MB
          </span>
        </div>

        <div className="status-item" style={{ gap: 2 }}>
          <button
            className="btn-icon small"
            style={{ padding: 2 }}
            onClick={() => onZoomChange?.(Math.max(0.4, Math.round((zoom - 0.15) * 100) / 100))}
            title="Zoom Out"
          >
            <ZoomOut size={12} />
          </button>
          <span style={{ minWidth: 36, textAlign: 'center', cursor: 'pointer' }} onClick={() => onZoomChange?.(1)} title="Reset 100%">
            {Math.round(zoom * 100)}%
          </span>
          <button
            className="btn-icon small"
            style={{ padding: 2 }}
            onClick={() => onZoomChange?.(Math.min(3.0, Math.round((zoom + 0.15) * 100) / 100))}
            title="Zoom In"
          >
            <ZoomIn size={12} />
          </button>
          <button className="btn-icon small" style={{ padding: 2 }} onClick={onFitWidth} title="Fit Width">
            <Maximize2 size={11} />
          </button>
        </div>

        <div className="status-item" title={isDirty ? 'Unsaved' : 'Saved'}>
          {isDirty ? <CircleDot size={11} color="var(--accent-color)" /> : <CheckCircle2 size={11} color="#20c997" />}
        </div>
      </div>
    </footer>
  );
}
