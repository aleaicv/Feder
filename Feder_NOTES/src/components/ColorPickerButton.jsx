import React, { useState, useRef, useEffect } from 'react';
import { ANNOTATION_COLORS } from '../engine/sceneGraph.js';

/**
 * Compact single Color button that opens a popover containing
 * all pre-defined swatches plus a native Custom Color picker.
 */
export function ColorPickerButton({ color = '#0984e3', onChange, size = 22, align = 'right' }) {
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

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className="color-picker-trigger"
        style={{ width: size, height: size, background: color }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title="Color"
      />

      {open && (
        <div
          className="color-picker-popover"
          style={align === 'left' ? { left: 0, right: 'auto' } : { right: 0, left: 'auto' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="color-picker-grid">
            {ANNOTATION_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch-dot ${color?.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                style={{ width: 20, height: 20, background: c }}
                onClick={() => {
                  onChange?.(c);
                  setOpen(false);
                }}
                title={c}
              />
            ))}
          </div>
          <label className="color-picker-custom-row">
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(color || '') ? color : '#0984e3'}
              onChange={(e) => onChange?.(e.target.value)}
              style={{
                width: 22,
                height: 22,
                border: '1px solid var(--border-color)',
                borderRadius: 6,
                padding: 0,
                background: 'transparent',
                cursor: 'pointer',
              }}
            />
            <span>Custom</span>
          </label>
        </div>
      )}
    </div>
  );
}
