import React, { useState } from 'react';
import { X, Stamp, FileText, Hash, AlignCenter } from 'lucide-react';
import { DEFAULT_PAGE_FORMATTING } from '../engine/sceneGraph.js';

export function PageFormatModal({ workspace, onUpdateFormatting, onUpdateMetadata, onClose }) {
  const [tab, setTab] = useState('header-footer');
  const [fmt, setFmt] = useState(() => ({
    ...structuredClone(DEFAULT_PAGE_FORMATTING),
    ...(workspace.formatting ? structuredClone(workspace.formatting) : {}),
  }));
  const [meta, setMeta] = useState(() => ({ ...(workspace.metadata || {}) }));

  const patchFmt = (section, patch) => {
    setFmt((prev) => ({ ...prev, [section]: { ...(prev[section] || {}), ...patch } }));
  };

  const handleApply = () => {
    onUpdateFormatting(fmt);
    onUpdateMetadata(meta);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Format & Metadata</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-tab-strip" style={{ padding: '6px 18px' }}>
          {[
            { id: 'header-footer', label: 'Header / Footer', icon: <AlignCenter size={14} /> },
            { id: 'numbers', label: 'Numbers', icon: <Hash size={14} /> },
            { id: 'watermark', label: 'Watermark', icon: <Stamp size={14} /> },
            { id: 'metadata', label: 'Metadata', icon: <FileText size={14} /> },
          ].map((t) => (
            <button key={t.id} type="button" className={`sidebar-tab-btn ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'header-footer' && (
            <>
              {['header', 'footer'].map((sec) => (
                <div className="settings-card" key={sec}>
                  <div className="setting-row">
                    <span className="setting-name" style={{ textTransform: 'capitalize' }}>
                      {sec}
                    </span>
                    <label className="switch">
                      <input type="checkbox" checked={fmt[sec].enabled} onChange={(e) => patchFmt(sec, { enabled: e.target.checked })} />
                      <span className="slider" />
                    </label>
                  </div>
                  {fmt[sec].enabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                      <input className="form-input" placeholder="Left" value={fmt[sec].left} onChange={(e) => patchFmt(sec, { left: e.target.value })} />
                      <input className="form-input" placeholder="Center" value={fmt[sec].center} onChange={(e) => patchFmt(sec, { center: e.target.value })} />
                      <input className="form-input" placeholder="Right ({n}/{total})" value={fmt[sec].right} onChange={(e) => patchFmt(sec, { right: e.target.value })} />
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {tab === 'numbers' && (
            <div className="settings-card">
              <div className="setting-row">
                <span className="setting-name">Page Numbers</span>
                <label className="switch">
                  <input type="checkbox" checked={fmt.pageNumbers.enabled} onChange={(e) => patchFmt('pageNumbers', { enabled: e.target.checked })} />
                  <span className="slider" />
                </label>
              </div>
              {fmt.pageNumbers.enabled && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px', gap: 8 }}>
                  <select className="form-input" value={fmt.pageNumbers.position} onChange={(e) => patchFmt('pageNumbers', { position: e.target.value })}>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="bottom-center">Bottom Center</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="top-right">Top Right</option>
                    <option value="top-center">Top Center</option>
                    <option value="top-left">Top Left</option>
                  </select>
                  <input className="form-input" value={fmt.pageNumbers.format} onChange={(e) => patchFmt('pageNumbers', { format: e.target.value })} />
                  <input
                    type="number"
                    min={1}
                    className="form-input"
                    value={fmt.pageNumbers.startAt}
                    onChange={(e) => patchFmt('pageNumbers', { startAt: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'watermark' && (
            <div className="settings-card">
              <div className="setting-row">
                <span className="setting-name">Watermark</span>
                <label className="switch">
                  <input type="checkbox" checked={fmt.watermark.enabled} onChange={(e) => patchFmt('watermark', { enabled: e.target.checked })} />
                  <span className="slider" />
                </label>
              </div>
              {fmt.watermark.enabled && (
                <>
                  <input className="form-input" placeholder="Text" value={fmt.watermark.text} onChange={(e) => patchFmt('watermark', { text: e.target.value })} />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: '0.72rem' }}>Opacity {Math.round(fmt.watermark.opacity * 100)}%</label>
                      <input
                        type="range"
                        min={0.04}
                        max={0.5}
                        step={0.02}
                        value={fmt.watermark.opacity}
                        onChange={(e) => patchFmt('watermark', { opacity: Number(e.target.value) })}
                        style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.72rem' }}>Angle {fmt.watermark.angle}°</label>
                      <input
                        type="range"
                        min={-60}
                        max={60}
                        step={5}
                        value={fmt.watermark.angle}
                        onChange={(e) => patchFmt('watermark', { angle: Number(e.target.value) })}
                        style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                      />
                    </div>
                    <input
                      type="number"
                      min={16}
                      max={110}
                      className="form-input"
                      value={fmt.watermark.fontSize}
                      onChange={(e) => patchFmt('watermark', { fontSize: Number(e.target.value) || 48 })}
                    />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={Boolean(fmt.watermark.tiled)} onChange={(e) => patchFmt('watermark', { tiled: e.target.checked })} />
                    <span>Tiled</span>
                  </label>
                </>
              )}
            </div>
          )}

          {tab === 'metadata' && (
            <div className="settings-card">
              {[
                { key: 'title', label: 'Title' },
                { key: 'author', label: 'Author' },
                { key: 'subject', label: 'Subject' },
                { key: 'keywords', label: 'Keywords' },
              ].map((f) => (
                <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{f.label}</label>
                  <input className="form-input" value={meta[f.key] || ''} onChange={(e) => setMeta((prev) => ({ ...prev, [f.key]: e.target.value }))} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary-compact" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary-compact" onClick={handleApply}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
