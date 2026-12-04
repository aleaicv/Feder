import React, { useState } from 'react';
import {
  X,
  PanelLeft,
  Palette,
  Layers,
  Stamp,
  Maximize2,
  Tag,
  Cpu,
  User,
  Trash2,
  Plus,
  Merge,
  Scissors,
  FilePlus,
  AlignCenter,
  Hash,
  FileText,
} from 'lucide-react';
import { QUALITY_PRESETS } from '../engine/pdfRuntime.js';
import {
  MARGIN_PRESETS,
  NOTE_PAGE_TEMPLATES,
  PAGE_SIZES,
  DEFAULT_PAGE_FORMATTING,
} from '../engine/sceneGraph.js';

const ACCENT_PRESETS = ['#0984e3', '#58a6ff', '#06b6d4', '#20c997', '#845ef7', '#f06595', '#ff6b6b', '#ff922b', '#8d6e63'];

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

export function SettingsModal({
  settings,
  onUpdateSettings,
  workspace = null,
  currentPageIndex = 0,
  splitView = false,
  onToggleSplitView,
  onInsertNotePage,
  onMergePdf,
  onSplitExtractPages,
  onApplyMarginsAll,
  onUpdateFormatting,
  onUpdateMetadata,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState('workspace');
  const [formatSubTab, setFormatSubTab] = useState('header-footer');
  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagColor, setNewTagColor] = useState('#0984e3');

  // Document ops state
  const [noteTemplate, setNoteTemplate] = useState('lined');
  const [insertPos, setInsertPos] = useState('after');
  const [sizeChoice, setSizeChoice] = useState('match');
  const [splitRangeText, setSplitRangeText] = useState(() =>
    workspace ? `1-${Math.min(2, workspace.pages.length)}` : '1-2'
  );
  const [splitError, setSplitError] = useState('');

  const features = {
    leftPanel: true,
    leftPanelPages: true,
    leftPanelOutline: true,
    leftPanelNotes: true,
    leftPanelSearch: true,
    ...(settings.features || {}),
  };

  const fmt = {
    ...DEFAULT_PAGE_FORMATTING,
    ...(workspace?.formatting || {}),
    header: { ...DEFAULT_PAGE_FORMATTING.header, ...(workspace?.formatting?.header || {}) },
    footer: { ...DEFAULT_PAGE_FORMATTING.footer, ...(workspace?.formatting?.footer || {}) },
    pageNumbers: { ...DEFAULT_PAGE_FORMATTING.pageNumbers, ...(workspace?.formatting?.pageNumbers || {}) },
    watermark: { ...DEFAULT_PAGE_FORMATTING.watermark, ...(workspace?.formatting?.watermark || {}) },
  };
  const meta = workspace?.metadata || {};

  const update = (patch) => onUpdateSettings({ ...settings, ...patch });
  const updateFeature = (key, value) => update({ features: { ...features, [key]: value } });

  const patchFormatting = (section, patch) => {
    if (!onUpdateFormatting) return;
    onUpdateFormatting({
      ...fmt,
      [section]: { ...fmt[section], ...patch },
    });
  };

  const patchMetadata = (key, value) => {
    if (!onUpdateMetadata) return;
    onUpdateMetadata({ ...meta, [key]: value });
  };

  const addStudyTag = () => {
    const label = newTagLabel.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36).slice(-3);
    update({ studyTags: [...(settings.studyTags || []), { id, label, color: newTagColor }] });
    setNewTagLabel('');
  };

  const removeStudyTag = (id) => {
    update({ studyTags: (settings.studyTags || []).filter((t) => t.id !== id) });
  };

  const updateStudyTag = (id, patch) => {
    update({
      studyTags: (settings.studyTags || []).map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const handleInsertNote = () => {
    if (!workspace || !onInsertNotePage) return;
    const cur = workspace.pages[currentPageIndex] || { width: 612, height: 792 };
    const dims =
      sizeChoice === 'match'
        ? { width: cur.width, height: cur.height }
        : PAGE_SIZES[sizeChoice] || PAGE_SIZES.letter;
    const targetIdx =
      insertPos === 'before'
        ? currentPageIndex
        : insertPos === 'end'
          ? workspace.pages.length
          : currentPageIndex + 1;
    onInsertNotePage(targetIdx, { template: noteTemplate, width: dims.width, height: dims.height });
    onClose();
  };

  const handleSplit = async () => {
    if (!workspace || !onSplitExtractPages) return;
    setSplitError('');
    const indices = parsePageRanges(splitRangeText, workspace.pages.length);
    if (!indices.length) {
      setSplitError(`Invalid range (1–${workspace.pages.length})`);
      return;
    }
    await onSplitExtractPages(indices);
    onClose();
  };

  const tabs = [
    { id: 'workspace', label: 'Workspace', icon: <PanelLeft size={15} /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette size={15} /> },
    ...(workspace
      ? [
          { id: 'document', label: 'Document', icon: <Layers size={15} /> },
          { id: 'format', label: 'Format & Metadata', icon: <Stamp size={15} /> },
        ]
      : []),
    { id: 'margins', label: 'Default Margins', icon: <Maximize2 size={15} /> },
    { id: 'tags', label: 'Tags', icon: <Tag size={15} /> },
    { id: 'performance', label: 'Performance', icon: <Cpu size={15} /> },
    { id: 'profile', label: 'Profile', icon: <User size={15} /> },
  ];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Settings</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body settings-flex-body">
          <div className="settings-nav-sidebar">
            {tabs.map((t) => (
              <button
                key={t.id}
                className={`sidebar-nav-btn ${activeTab === t.id ? 'active' : ''}`}
                onClick={() => setActiveTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="settings-main-content">
            {/* WORKSPACE & FEATURE TOGGLES */}
            {activeTab === 'workspace' && (
              <>
                <div className="settings-card">
                  <div className="setting-row">
                    <div>
                      <span className="setting-name">Left Panel</span>
                      <span className="setting-desc">Show the collapsible navigation rail and sidebar</span>
                    </div>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={features.leftPanel}
                        onChange={(e) => updateFeature('leftPanel', e.target.checked)}
                      />
                      <span className="slider" />
                    </label>
                  </div>

                  <div className={`settings-sub-list ${!features.leftPanel ? 'disabled' : ''}`}>
                    {[
                      { key: 'leftPanelPages', label: 'Pages' },
                      { key: 'leftPanelOutline', label: 'Outline' },
                      { key: 'leftPanelNotes', label: 'Notes' },
                      { key: 'leftPanelSearch', label: 'Search' },
                    ].map((item) => (
                      <div className="setting-row" key={item.key}>
                        <span className="setting-name" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                          {item.label}
                        </span>
                        <label className="switch">
                          <input
                            type="checkbox"
                            disabled={!features.leftPanel}
                            checked={features[item.key]}
                            onChange={(e) => updateFeature(item.key, e.target.checked)}
                          />
                          <span className="slider" />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                {onToggleSplitView && (
                  <div className="settings-card">
                    <div className="setting-row">
                      <div>
                        <span className="setting-name">Split View</span>
                        <span className="setting-desc">Display two panes side-by-side</span>
                      </div>
                      <label className="switch">
                        <input type="checkbox" checked={Boolean(splitView)} onChange={() => onToggleSplitView()} />
                        <span className="slider" />
                      </label>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* APPEARANCE */}
            {activeTab === 'appearance' && (
              <>
                <div className="settings-card">
                  <span className="setting-name">Theme</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {[
                      { id: 'light', label: 'Light', bg: '#f4f5f7', fg: '#2d3436' },
                      { id: 'semi-light', label: 'Parchment', bg: '#f2eadf', fg: '#3e2723' },
                      { id: 'semi-dark', label: 'Twilight', bg: '#1e293b', fg: '#f8fafc' },
                      { id: 'dark', label: 'Dark', bg: '#161b22', fg: '#ecf0f1' },
                    ].map((th) => (
                      <button
                        key={th.id}
                        onClick={() => update({ theme: th.id })}
                        style={{
                          background: th.bg,
                          color: th.fg,
                          border: settings.theme === th.id ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                          borderRadius: 10,
                          padding: '10px 6px',
                          cursor: 'pointer',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                        }}
                      >
                        {th.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-card">
                  <span className="setting-name">Accent</span>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        onClick={() => update({ accentColor: c })}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          background: c,
                          border: settings.accentColor === c ? '2.5px solid var(--text-primary)' : '2px solid transparent',
                          cursor: 'pointer',
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="settings-card">
                  <div className="setting-row">
                    <span className="setting-name">Paper Filter</span>
                    <div className="segmented-control">
                      {[
                        { id: 'original', label: 'Paper' },
                        { id: 'sepia', label: 'Sepia' },
                        { id: 'smart-dark', label: 'Dark' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          className={settings.paperFilter === f.id ? 'active' : ''}
                          onClick={() => update({ paperFilter: f.id })}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-row">
                    <span className="setting-name">Side Note Anchor</span>
                    <div className="segmented-control">
                      {[
                        { id: 'bar', label: 'Vertical Line' },
                        { id: 'highlight', label: 'Highlight' },
                        { id: 'underline', label: 'Underline' },
                        { id: 'none', label: 'None' },
                      ].map((a) => (
                        <button
                          key={a.id}
                          className={(settings.sideNoteAnchor || 'bar') === a.id ? 'active' : ''}
                          onClick={() => update({ sideNoteAnchor: a.id })}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-row">
                    <span className="setting-name">Side Note Panel</span>
                    <div className="segmented-control">
                      {[
                        { id: 'right', label: 'Right' },
                        { id: 'left', label: 'Left' },
                      ].map((s) => (
                        <button
                          key={s.id}
                          className={(settings.sideNoteDefaultSide || 'right') === s.id ? 'active' : ''}
                          onClick={() => update({ sideNoteDefaultSide: s.id })}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* DOCUMENT OPERATIONS (Merge, Split, Insert Note Page, Batch Margins) */}
            {activeTab === 'document' && workspace && (
              <>
                <div className="settings-card">
                  <div className="setting-row">
                    <div>
                      <span className="setting-name">Merge PDF</span>
                      <span className="setting-desc">Append pages from another PDF to this document</span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary-compact"
                      onClick={async () => {
                        await onMergePdf?.();
                        onClose();
                      }}
                    >
                      <Merge size={14} /> Choose PDF…
                    </button>
                  </div>
                </div>

                <div className="settings-card">
                  <span className="setting-name">Split / Extract Pages (1–{workspace.pages.length})</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="form-input"
                      value={splitRangeText}
                      onChange={(e) => setSplitRangeText(e.target.value)}
                      placeholder="1-3, 5"
                    />
                    <button type="button" className="btn-primary-compact" onClick={handleSplit}>
                      <Scissors size={14} /> Extract
                    </button>
                  </div>
                  {splitError && <span style={{ color: '#ef4444', fontSize: '0.76rem' }}>{splitError}</span>}
                </div>

                <div className="settings-card">
                  <span className="setting-name">Insert Note Page</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
                    {NOTE_PAGE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setNoteTemplate(tpl.id)}
                        style={{
                          padding: '8px 4px',
                          borderRadius: 9,
                          border: noteTemplate === tpl.id ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                          background: noteTemplate === tpl.id ? 'rgba(var(--accent-color-rgb), 0.08)' : 'var(--bg-panel)',
                          color: 'var(--text-primary)',
                          fontWeight: 700,
                          fontSize: '0.76rem',
                          cursor: 'pointer',
                        }}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8 }}>
                    <select className="form-input" value={insertPos} onChange={(e) => setInsertPos(e.target.value)}>
                      <option value="after">After p.{currentPageIndex + 1}</option>
                      <option value="before">Before p.{currentPageIndex + 1}</option>
                      <option value="end">At end</option>
                    </select>
                    <select className="form-input" value={sizeChoice} onChange={(e) => setSizeChoice(e.target.value)}>
                      <option value="match">Match page size</option>
                      <option value="letter">{PAGE_SIZES.letter.label}</option>
                      <option value="a4">{PAGE_SIZES.a4.label}</option>
                      <option value="legal">{PAGE_SIZES.legal.label}</option>
                    </select>
                    <button type="button" className="btn-primary-compact" onClick={handleInsertNote}>
                      <FilePlus size={14} /> Insert
                    </button>
                  </div>
                </div>

                <div className="settings-card">
                  <span className="setting-name">Apply Margin Preset to All Pages</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {MARGIN_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="btn-secondary-compact"
                        onClick={() => onApplyMarginsAll?.(p.margins, 'subtle')}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* FORMAT & METADATA (Headers, Footers, Numbers, Watermark, Metadata) */}
            {activeTab === 'format' && workspace && (
              <>
                <div className="sidebar-tab-strip" style={{ borderRadius: 10, border: '1px solid var(--border-color)' }}>
                  {[
                    { id: 'header-footer', label: 'Header / Footer', icon: <AlignCenter size={13} /> },
                    { id: 'numbers', label: 'Numbers', icon: <Hash size={13} /> },
                    { id: 'watermark', label: 'Watermark', icon: <Stamp size={13} /> },
                    { id: 'metadata', label: 'Metadata', icon: <FileText size={13} /> },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`sidebar-tab-btn ${formatSubTab === t.id ? 'active' : ''}`}
                      onClick={() => setFormatSubTab(t.id)}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                {formatSubTab === 'header-footer' &&
                  ['header', 'footer'].map((sec) => (
                    <div className="settings-card" key={sec}>
                      <div className="setting-row">
                        <span className="setting-name" style={{ textTransform: 'capitalize' }}>
                          {sec}
                        </span>
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={Boolean(fmt[sec].enabled)}
                            onChange={(e) => patchFormatting(sec, { enabled: e.target.checked })}
                          />
                          <span className="slider" />
                        </label>
                      </div>
                      {fmt[sec].enabled && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                          <input
                            className="form-input"
                            placeholder="Left"
                            value={fmt[sec].left || ''}
                            onChange={(e) => patchFormatting(sec, { left: e.target.value })}
                          />
                          <input
                            className="form-input"
                            placeholder="Center"
                            value={fmt[sec].center || ''}
                            onChange={(e) => patchFormatting(sec, { center: e.target.value })}
                          />
                          <input
                            className="form-input"
                            placeholder="Right ({n}/{total})"
                            value={fmt[sec].right || ''}
                            onChange={(e) => patchFormatting(sec, { right: e.target.value })}
                          />
                        </div>
                      )}
                    </div>
                  ))}

                {formatSubTab === 'numbers' && (
                  <div className="settings-card">
                    <div className="setting-row">
                      <span className="setting-name">Page Numbers</span>
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={Boolean(fmt.pageNumbers.enabled)}
                          onChange={(e) => patchFormatting('pageNumbers', { enabled: e.target.checked })}
                        />
                        <span className="slider" />
                      </label>
                    </div>
                    {fmt.pageNumbers.enabled && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px', gap: 8 }}>
                        <select
                          className="form-input"
                          value={fmt.pageNumbers.position}
                          onChange={(e) => patchFormatting('pageNumbers', { position: e.target.value })}
                        >
                          <option value="bottom-right">Bottom Right</option>
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-left">Bottom Left</option>
                          <option value="top-right">Top Right</option>
                          <option value="top-center">Top Center</option>
                          <option value="top-left">Top Left</option>
                        </select>
                        <input
                          className="form-input"
                          value={fmt.pageNumbers.format || ''}
                          onChange={(e) => patchFormatting('pageNumbers', { format: e.target.value })}
                        />
                        <input
                          type="number"
                          min={1}
                          className="form-input"
                          value={fmt.pageNumbers.startAt || 1}
                          onChange={(e) =>
                            patchFormatting('pageNumbers', { startAt: Math.max(1, Number(e.target.value) || 1) })
                          }
                        />
                      </div>
                    )}
                  </div>
                )}

                {formatSubTab === 'watermark' && (
                  <div className="settings-card">
                    <div className="setting-row">
                      <span className="setting-name">Watermark</span>
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={Boolean(fmt.watermark.enabled)}
                          onChange={(e) => patchFormatting('watermark', { enabled: e.target.checked })}
                        />
                        <span className="slider" />
                      </label>
                    </div>
                    {fmt.watermark.enabled && (
                      <>
                        <input
                          className="form-input"
                          placeholder="Watermark text"
                          value={fmt.watermark.text || ''}
                          onChange={(e) => patchFormatting('watermark', { text: e.target.value })}
                        />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px', gap: 10 }}>
                          <div>
                            <label style={{ fontSize: '0.72rem' }}>Opacity {Math.round((fmt.watermark.opacity ?? 0.14) * 100)}%</label>
                            <input
                              type="range"
                              min={0.04}
                              max={0.5}
                              step={0.02}
                              value={fmt.watermark.opacity ?? 0.14}
                              onChange={(e) => patchFormatting('watermark', { opacity: Number(e.target.value) })}
                              style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                            />
                          </div>
                          <div>
                            <label style={{ fontSize: '0.72rem' }}>Angle {fmt.watermark.angle ?? 45}°</label>
                            <input
                              type="range"
                              min={-60}
                              max={60}
                              step={5}
                              value={fmt.watermark.angle ?? 45}
                              onChange={(e) => patchFormatting('watermark', { angle: Number(e.target.value) })}
                              style={{ width: '100%', accentColor: 'var(--accent-color)' }}
                            />
                          </div>
                          <input
                            type="number"
                            min={16}
                            max={110}
                            className="form-input"
                            value={fmt.watermark.fontSize || 48}
                            onChange={(e) => patchFormatting('watermark', { fontSize: Number(e.target.value) || 48 })}
                          />
                        </div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(fmt.watermark.tiled)}
                            onChange={(e) => patchFormatting('watermark', { tiled: e.target.checked })}
                          />
                          <span>Tiled</span>
                        </label>
                      </>
                    )}
                  </div>
                )}

                {formatSubTab === 'metadata' && (
                  <div className="settings-card">
                    {[
                      { key: 'title', label: 'Title' },
                      { key: 'author', label: 'Author' },
                      { key: 'subject', label: 'Subject' },
                      { key: 'keywords', label: 'Keywords' },
                    ].map((f) => (
                      <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <label style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                          {f.label}
                        </label>
                        <input
                          className="form-input"
                          value={meta[f.key] || ''}
                          onChange={(e) => patchMetadata(f.key, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* DEFAULT MARGINS */}
            {activeTab === 'margins' && (
              <div className="settings-card">
                <span className="setting-name">Default Margins</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {MARGIN_PRESETS.map((p) => (
                    <button key={p.id} className="btn-secondary-compact" onClick={() => update({ defaultMargins: { ...p.margins } })}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="margin-grid-4">
                  {['top', 'right', 'bottom', 'left'].map((side) => (
                    <div key={side} className="margin-input-box">
                      <label>
                        <span style={{ textTransform: 'capitalize' }}>{side}</span>
                        <span>{settings.defaultMargins?.[side] || 0}pt</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={320}
                        step={10}
                        value={settings.defaultMargins?.[side] || 0}
                        onChange={(e) => update({ defaultMargins: { ...settings.defaultMargins, [side]: Number(e.target.value) } })}
                        style={{ accentColor: 'var(--accent-color)' }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAGS */}
            {activeTab === 'tags' && (
              <div className="settings-card">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(settings.studyTags || []).map((t) => (
                    <div
                      key={t.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '5px 8px',
                        borderRadius: 9,
                        background: 'var(--bg-panel)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <input
                        type="color"
                        value={t.color}
                        onChange={(e) => updateStudyTag(t.id, { color: e.target.value })}
                        style={{ width: 22, height: 22, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                        title="Tag color"
                      />
                      <input
                        className="form-input"
                        style={{ flex: 1, padding: '4px 8px', fontSize: '0.82rem' }}
                        value={t.label}
                        onChange={(e) => updateStudyTag(t.id, { label: e.target.value })}
                      />
                      <button
                        onClick={() => removeStudyTag(t.id)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', display: 'flex', padding: 4 }}
                        title="Delete tag"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <input
                    type="color"
                    value={newTagColor}
                    onChange={(e) => setNewTagColor(e.target.value)}
                    style={{ width: 32, height: 32, border: '1px solid var(--border-color)', borderRadius: 8, cursor: 'pointer' }}
                  />
                  <input
                    className="form-input"
                    placeholder="New tag..."
                    value={newTagLabel}
                    onChange={(e) => setNewTagLabel(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addStudyTag()}
                  />
                  <button className="btn-primary-compact" onClick={addStudyTag} title="Add tag">
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* PERFORMANCE */}
            {activeTab === 'performance' && (
              <>
                <div className="settings-card">
                  <span className="setting-name">Render Quality & Cache</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {Object.entries(QUALITY_PRESETS).map(([key, preset]) => (
                      <button
                        key={key}
                        onClick={() => update({ qualityPreset: key })}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 10,
                          border: settings.qualityPreset === key ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                          background: settings.qualityPreset === key ? 'rgba(var(--accent-color-rgb), 0.08)' : 'var(--bg-panel)',
                          color: 'var(--text-primary)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                        }}
                      >
                        <strong style={{ fontSize: '0.84rem' }}>{preset.label}</strong>
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                          {preset.maxDpr}x · {preset.maxCachePages}p
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-card">
                  <div className="setting-row">
                    <span className="setting-name">Auto-save workspace</span>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={settings.autoSaveSidecar ?? true}
                        onChange={(e) => update({ autoSaveSidecar: e.target.checked })}
                      />
                      <span className="slider" />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* PROFILE */}
            {activeTab === 'profile' && (
              <div className="settings-card">
                {[
                  { key: 'name', label: 'Name' },
                  { key: 'affiliation', label: 'Affiliation' },
                  { key: 'email', label: 'Email' },
                ].map((f) => (
                  <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{f.label}</label>
                    <input
                      className="form-input"
                      value={settings.authorProfile?.[f.key] || ''}
                      onChange={(e) => update({ authorProfile: { ...(settings.authorProfile || {}), [f.key]: e.target.value } })}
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
