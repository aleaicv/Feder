import React, { useState, useRef, useEffect } from 'react';
import {
  MousePointer2,
  Hand,
  Highlighter,
  Underline,
  Strikethrough,
  Waves,
  Pen,
  Brush,
  Eraser,
  Minus,
  ArrowUpRight,
  Square,
  Circle,
  Type,
  FileEdit,
  StickyNote,
  MessageSquareShare,
  ShieldAlert,
  Image as ImageIcon,
  PenTool,
  Link2,
  Undo2,
  Redo2,
  Maximize2,
  ChevronDown,
} from 'lucide-react';
import { MARGIN_PRESETS } from '../engine/sceneGraph.js';
import { ColorPickerButton } from './ColorPickerButton.jsx';

const TOOL_DEFS = [
  { id: 'select', label: 'Select (V)', icon: MousePointer2, group: 'nav' },
  { id: 'pan', label: 'Pan (H)', icon: Hand, group: 'nav' },

  { id: 'highlight', label: 'Highlight (1)', icon: Highlighter, group: 'markup' },
  { id: 'underline', label: 'Underline (2)', icon: Underline, group: 'markup' },
  { id: 'strike', label: 'Strikethrough (3)', icon: Strikethrough, group: 'markup' },
  { id: 'squiggly', label: 'Squiggly (4)', icon: Waves, group: 'markup' },

  { id: 'pen', label: 'Pen · Grouped (P)', icon: Pen, group: 'draw' },
  { id: 'brush', label: 'Brush · Grouped (B)', icon: Brush, group: 'draw' },
  { id: 'eraser', label: 'Eraser (E)', icon: Eraser, group: 'draw' },

  { id: 'line', label: 'Line', icon: Minus, group: 'shape' },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight, group: 'shape' },
  { id: 'rect', label: 'Rectangle', icon: Square, group: 'shape' },
  { id: 'ellipse', label: 'Ellipse', icon: Circle, group: 'shape' },

  { id: 'textbox', label: 'Text / LaTeX (T)', icon: Type, group: 'note' },
  { id: 'patch', label: 'Cover & Edit Text', icon: FileEdit, group: 'note' },
  { id: 'sticky', label: 'Sticky Note (N)', icon: StickyNote, group: 'note' },
  { id: 'callout', label: 'Side Note (C)', icon: MessageSquareShare, group: 'note' },

  { id: 'redaction', label: 'Redact', icon: ShieldAlert, group: 'media' },
  { id: 'link', label: 'Hyperlink', icon: Link2, group: 'media' },
];

export function AnnotationToolbar({
  activeTool,
  onSelectTool,
  toolStyle,
  onUpdateToolStyle,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onInsertImage,
  onOpenSignatureModal,
  onApplyMarginPreset,
  onOpenMarginsModal,
  currentPageMargins,
}) {
  const [marginMenuOpen, setMarginMenuOpen] = useState(false);
  const [applyAllPages, setApplyAllPages] = useState(false);
  const marginMenuRef = useRef(null);

  useEffect(() => {
    if (!marginMenuOpen) return;
    const onDown = (e) => {
      if (marginMenuRef.current && !marginMenuRef.current.contains(e.target)) {
        setMarginMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [marginMenuOpen]);

  const groups = ['nav', 'markup', 'draw', 'shape', 'note', 'media'];
  const hasMargins =
    (currentPageMargins?.top || 0) > 0 ||
    (currentPageMargins?.right || 0) > 0 ||
    (currentPageMargins?.bottom || 0) > 0 ||
    (currentPageMargins?.left || 0) > 0;

  return (
    <div className="annotation-toolbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        {groups.map((grp) => (
          <div className="tool-group" key={grp}>
            {TOOL_DEFS.filter((t) => t.group === grp).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`tool-btn ${activeTool === t.id ? 'active' : ''}`}
                  onClick={() => onSelectTool(t.id)}
                  title={t.label}
                >
                  <Icon size={15} />
                </button>
              );
            })}
            {grp === 'media' && (
              <>
                <button type="button" className="tool-btn" onClick={onInsertImage} title="Insert Image">
                  <ImageIcon size={15} />
                </button>
                <button type="button" className="tool-btn" onClick={onOpenSignatureModal} title="Signature">
                  <PenTool size={15} />
                </button>
              </>
            )}
          </div>
        ))}

        {/* Quick Margins Preset Dropdown */}
        <div className="tool-group" style={{ position: 'relative' }} ref={marginMenuRef}>
          <button
            type="button"
            className={`tool-btn ${hasMargins ? 'active' : ''}`}
            onClick={() => setMarginMenuOpen((v) => !v)}
            title="Extended Margins"
          >
            <Maximize2 size={14} />
            <ChevronDown size={11} />
          </button>

          {marginMenuOpen && (
            <div className="file-menu-dropdown" style={{ left: 0, right: 'auto', minWidth: 195 }}>
              {MARGIN_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="file-menu-item"
                  onClick={() => {
                    onApplyMarginPreset?.(preset.margins, applyAllPages);
                    setMarginMenuOpen(false);
                  }}
                >
                  <span>{preset.label}</span>
                  <span className="file-menu-shortcut">
                    {preset.margins.left}/{preset.margins.right}
                  </span>
                </button>
              ))}
              <div className="file-menu-divider" />
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 10px',
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={applyAllPages}
                  onChange={(e) => setApplyAllPages(e.target.checked)}
                />
                <span>All pages</span>
              </label>
              <button
                type="button"
                className="file-menu-item"
                style={{ color: 'var(--accent-color)' }}
                onClick={() => {
                  setMarginMenuOpen(false);
                  onOpenMarginsModal?.();
                }}
              >
                <span>Custom…</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <ColorPickerButton
          color={toolStyle.color || '#0984e3'}
          onChange={(c) => onUpdateToolStyle({ color: c })}
          size={22}
          align="right"
        />

        {['textbox', 'patch', 'callout'].includes(activeTool) ? (
          <select
            value={toolStyle.fontSize || 12}
            onChange={(e) => onUpdateToolStyle({ fontSize: Number(e.target.value) })}
            className="form-input"
            style={{ width: 58, padding: '2px 4px', fontSize: '0.75rem' }}
            title="Font Size"
          >
            {[9, 10, 11, 12, 14, 16, 18, 22].map((sz) => (
              <option key={sz} value={sz}>
                {sz}pt
              </option>
            ))}
          </select>
        ) : (
          <input
            type="range"
            min={1}
            max={activeTool === 'brush' ? 28 : 12}
            step={0.5}
            value={activeTool === 'brush' ? toolStyle.brushWidth || 14 : toolStyle.strokeWidth || 2.2}
            onChange={(e) =>
              onUpdateToolStyle(
                activeTool === 'brush'
                  ? { brushWidth: Number(e.target.value) }
                  : { strokeWidth: Number(e.target.value) }
              )
            }
            style={{ width: 60, accentColor: 'var(--accent-color)' }}
            title="Stroke Width"
          />
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button type="button" className="tool-btn" onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">
            <Undo2 size={15} />
          </button>
          <button type="button" className="tool-btn" onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Y)">
            <Redo2 size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
