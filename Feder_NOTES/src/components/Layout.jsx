import React, { useState, useRef, useEffect } from 'react';
import {
  Feather,
  FolderOpen,
  Save,
  Download,
  FileOutput,
  FileCode2,
  Settings,
  Sun,
  CloudSun,
  SunMoon,
  Moon,
  ChevronDown,
} from 'lucide-react';

export function Layout({
  children,
  theme,
  toggleTheme,
  onLogoClick,
  onOpenPdf,
  onSaveWorkspace,
  onOpenExportModal,
  onQuickMarkdownExport,
  onOpenSettings,
  statusBar,
}) {
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuRef = useRef(null);

  useEffect(() => {
    if (!fileMenuOpen) return;
    const handleClick = (e) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target)) {
        setFileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [fileMenuOpen]);

  return (
    <div className={`app-layout ${theme !== 'light' ? theme : ''}`}>
      <header className="app-header">
        <div className="title-group">
          <div
            onClick={onLogoClick}
            style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer' }}
            title="Home"
          >
            <Feather size={22} color="var(--accent-color)" />
            <h1 className="app-title">Feder Notes</h1>
          </div>
        </div>

        <div className="actions-group">
          <div className="file-menu-container" ref={fileMenuRef}>
            <button
              className={`btn-icon ${fileMenuOpen ? 'active' : ''}`}
              onClick={() => setFileMenuOpen((v) => !v)}
              title="File"
            >
              <FolderOpen size={16} />
              <span>File</span>
              <ChevronDown
                size={13}
                style={{
                  opacity: 0.65,
                  transition: 'transform 0.16s',
                  transform: fileMenuOpen ? 'rotate(180deg)' : 'none',
                }}
              />
            </button>

            {fileMenuOpen && (
              <div className="file-menu-dropdown">
                <button
                  className="file-menu-item"
                  onClick={() => {
                    onOpenPdf?.();
                    setFileMenuOpen(false);
                  }}
                >
                  <FolderOpen size={15} />
                  <span>Open PDF</span>
                  <span className="file-menu-shortcut">Ctrl+O</span>
                </button>
                <div className="file-menu-divider" />
                <button
                  className="file-menu-item"
                  onClick={() => {
                    onSaveWorkspace?.();
                    setFileMenuOpen(false);
                  }}
                >
                  <Save size={15} />
                  <span>Save Workspace</span>
                  <span className="file-menu-shortcut">Ctrl+S</span>
                </button>
                <button
                  className="file-menu-item"
                  onClick={() => {
                    onOpenExportModal?.();
                    setFileMenuOpen(false);
                  }}
                >
                  <Download size={15} />
                  <span>Export PDF</span>
                  <span className="file-menu-shortcut">Ctrl+Shift+S</span>
                </button>
                <button
                  className="file-menu-item"
                  onClick={() => {
                    onQuickMarkdownExport?.();
                    setFileMenuOpen(false);
                  }}
                >
                  <FileCode2 size={15} />
                  <span>Export Markdown</span>
                </button>
                <div className="file-menu-divider" />
                <button
                  className="file-menu-item"
                  onClick={() => {
                    onOpenSettings?.();
                    setFileMenuOpen(false);
                  }}
                >
                  <Settings size={15} />
                  <span>Settings</span>
                  <span className="file-menu-shortcut">Ctrl+,</span>
                </button>
              </div>
            )}
          </div>

          <button className="btn-primary-compact" onClick={onOpenExportModal} title="Export PDF (Ctrl+Shift+S)">
            <FileOutput size={15} />
            <span>Export</span>
          </button>

          <div className="header-divider" />

          <button onClick={toggleTheme} className="btn-icon" title={`Theme: ${theme}`}>
            {theme === 'light' ? (
              <Sun size={18} />
            ) : theme === 'semi-light' ? (
              <CloudSun size={18} />
            ) : theme === 'dark' ? (
              <Moon size={18} />
            ) : (
              <SunMoon size={18} />
            )}
          </button>
        </div>
      </header>

      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
        {children}
      </main>

      {statusBar}
    </div>
  );
}
