import React, { useState, useRef, useEffect } from 'react';
import { Tag, Check } from 'lucide-react';
import { DEFAULT_STUDY_TAGS } from '../engine/sceneGraph.js';

/**
 * Compact Tag icon button that opens a clean popover list of user-defined tags.
 */
export function TagPickerButton({ tagId, studyTags = DEFAULT_STUDY_TAGS, onChange, align = 'left' }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const activeTag = studyTags.find((t) => t.id === tagId) || null;

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className={`tool-btn ${activeTag ? 'active' : ''}`}
        style={{
          height: 24,
          padding: '0 6px',
          color: activeTag ? activeTag.color : 'var(--text-secondary)',
          borderColor: activeTag ? `${activeTag.color}55` : 'transparent',
          background: activeTag ? `${activeTag.color}18` : 'transparent',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={activeTag ? `Tag: ${activeTag.label}` : 'Tag'}
      >
        <Tag size={13} />
      </button>

      {open && (
        <div
          className="tag-picker-popover"
          style={align === 'right' ? { right: 0, left: 'auto' } : { left: 0, right: 'auto' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {studyTags.map((t) => {
            const isSel = t.id === tagId;
            return (
              <button
                key={t.id}
                type="button"
                className={`tag-picker-item ${isSel ? 'active' : ''}`}
                onClick={() => {
                  onChange?.(isSel ? null : t.id);
                  setOpen(false);
                }}
              >
                <span className="tag-color-dot" style={{ background: t.color }} />
                <span style={{ flex: 1, textAlign: 'left' }}>{t.label}</span>
                {isSel && <Check size={12} color={t.color} />}
              </button>
            );
          })}
          {tagId && (
            <button
              type="button"
              className="tag-picker-item"
              style={{ borderTop: '1px solid var(--border-color)', marginTop: 2, paddingTop: 6, color: 'var(--text-secondary)' }}
              onClick={() => {
                onChange?.(null);
                setOpen(false);
              }}
            >
              <span>Clear tag</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
