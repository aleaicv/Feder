import React, { useState, useMemo } from 'react';
import { X, FileOutput, FileCode2, Image as ImageIcon, Copy, Check, FileText } from 'lucide-react';
import { countWorkspaceAnnotations } from '../engine/sceneGraph.js';
import { exportNotesToMarkdown } from '../engine/markdownExporter.js';

export function ExportModal({
  workspace,
  currentPageIndex,
  studyTags,
  onCompileAndSavePdf,
  onExportNotesMarkdown,
  onExportFullTextMarkdown,
  onExportCurrentPageImage,
  onClose,
}) {
  const [tab, setTab] = useState('pdf');
  const [pdfOpts, setPdfOpts] = useState({
    includeMargins: true,
    includeAnnotations: true,
    flattenAnnotations: false,
    embedEditableState: true,
    destructiveRedaction: false,
    scrubMetadata: false,
  });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const annCount = useMemo(() => countWorkspaceAnnotations(workspace), [workspace]);
  const markdownPreview = useMemo(() => exportNotesToMarkdown(workspace, { studyTags }), [workspace, studyTags]);

  const runPdfExport = async () => {
    setBusy(true);
    try {
      await onCompileAndSavePdf(pdfOpts);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Export ({workspace.pages.length}p · {annCount} notes)</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-tab-strip" style={{ padding: '6px 18px' }}>
          {[
            { id: 'pdf', label: 'PDF', icon: <FileOutput size={14} /> },
            { id: 'markdown', label: 'Markdown', icon: <FileCode2 size={14} /> },
            { id: 'images', label: 'Image / Text', icon: <ImageIcon size={14} /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`sidebar-tab-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'pdf' && (
            <div className="settings-card">
              {[
                { key: 'includeMargins', label: 'Include extended margins' },
                { key: 'includeAnnotations', label: 'Include annotations & drawings' },
                { key: 'flattenAnnotations', label: 'Flatten annotations (non-editable)' },
                { key: 'destructiveRedaction', label: 'Permanent redaction (rasterize redacted pages)' },
                { key: 'scrubMetadata', label: 'Scrub metadata' },
              ].map((opt) => (
                <div className="setting-row" key={opt.key}>
                  <span className="setting-name" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    {opt.label}
                  </span>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={Boolean(pdfOpts[opt.key])}
                      onChange={(e) => setPdfOpts((p) => ({ ...p, [opt.key]: e.target.checked }))}
                    />
                    <span className="slider" />
                  </label>
                </div>
              ))}
            </div>
          )}

          {tab === 'markdown' && (
            <>
              <pre
                style={{
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 10,
                  padding: 12,
                  maxHeight: 280,
                  overflow: 'auto',
                  fontSize: '0.75rem',
                  fontFamily: 'var(--font-mono)',
                  whiteSpace: 'pre-wrap',
                  margin: 0,
                }}
              >
                {markdownPreview}
              </pre>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  className="btn-secondary-compact"
                  onClick={() => {
                    navigator.clipboard?.writeText(markdownPreview);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                >
                  {copied ? <Check size={14} color="#20c997" /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  className="btn-primary-compact"
                  onClick={async () => {
                    await onExportNotesMarkdown(markdownPreview);
                    onClose();
                  }}
                >
                  <FileCode2 size={15} /> Save .md
                </button>
              </div>
            </>
          )}

          {tab === 'images' && (
            <div className="settings-card">
              <div className="setting-row">
                <span className="setting-name">Page {currentPageIndex + 1} PNG (2×)</span>
                <button
                  className="btn-primary-compact"
                  onClick={async () => {
                    await onExportCurrentPageImage();
                    onClose();
                  }}
                >
                  <ImageIcon size={14} /> Save PNG
                </button>
              </div>
              <div className="setting-row">
                <span className="setting-name">Full PDF text (.md)</span>
                <button
                  className="btn-secondary-compact"
                  onClick={async () => {
                    await onExportFullTextMarkdown();
                    onClose();
                  }}
                >
                  <FileText size={14} /> Save .md
                </button>
              </div>
            </div>
          )}
        </div>

        {tab === 'pdf' && (
          <div className="modal-footer">
            <button className="btn-secondary-compact" onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary-compact" onClick={runPdfExport} disabled={busy}>
              <FileOutput size={15} />
              {busy ? 'Exporting…' : 'Export PDF'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
