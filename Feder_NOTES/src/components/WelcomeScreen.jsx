import React, { useState } from 'react';
import {
  Feather,
  FolderOpen,
  BookOpen,
  Settings,
  Sun,
  Moon,
  SunMoon,
  CloudSun,
  X,
  FileText,
} from 'lucide-react';

export function WelcomeScreen({
  onOpenPdf,
  recentDocs = [],
  onOpenRecent,
  onRemoveRecent,
  theme,
  toggleTheme,
  settings,
  onUpdateSettings,
  isElectron,
}) {
  const [showAllRecents, setShowAllRecents] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);

  const hasRecents = recentDocs.length > 0;
  const visibleRecents = showAllRecents ? recentDocs : recentDocs.slice(0, 4);
  const topOffset = isElectron ? 32 : 0;

  const updateProfile = (key, value) => {
    onUpdateSettings({
      ...settings,
      authorProfile: { ...(settings.authorProfile || {}), [key]: value },
    });
  };

  return (
    <div
      className={`welcome-screen app-layout ${theme !== 'light' ? theme : ''}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: '100%',
        background: 'var(--bg-app)',
        color: 'var(--text-primary)',
        overflowY: 'auto',
        padding: `${24 + topOffset}px 24px 48px 24px`,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          position: 'fixed',
          top: topOffset,
          left: 0,
          right: 0,
          padding: '12px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          zIndex: 2500,
          pointerEvents: 'none',
        }}
      >
        <button
          onClick={() => setShowProfileDrawer(!showProfileDrawer)}
          style={{
            ...btnIconStyle,
            pointerEvents: 'auto',
            background: showProfileDrawer ? 'var(--accent-color)' : 'var(--bg-panel)',
            color: showProfileDrawer ? '#ffffff' : 'var(--text-primary)',
            borderColor: showProfileDrawer ? 'var(--accent-color)' : 'var(--border-color)',
          }}
          title="Author Profile"
        >
          <Settings size={20} />
        </button>

        <button onClick={toggleTheme} style={{ ...btnIconStyle, pointerEvents: 'auto' }} title={`Theme: ${theme}`}>
          {theme === 'light' ? (
            <Sun size={20} />
          ) : theme === 'semi-light' ? (
            <CloudSun size={20} />
          ) : theme === 'dark' ? (
            <Moon size={20} />
          ) : (
            <SunMoon size={20} />
          )}
        </button>
      </div>

      {/* Brand */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 32 }}>
        <Feather size={44} color="var(--accent-color)" />
        <h1 style={{ fontSize: '3.2rem', margin: 0, fontWeight: 900, letterSpacing: '-1.8px', lineHeight: 1 }}>
          Feder Notes
        </h1>
      </div>

      {/* Main Action Grid */}
      <div
        style={{
          maxWidth: hasRecents ? 820 : 420,
          width: '100%',
          display: 'grid',
          gridTemplateColumns: hasRecents ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
          gap: 18,
        }}
      >
        {/* Open PDF */}
        <div style={{ ...cardStyle, justifyContent: 'space-between', minHeight: 190 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={iconBoxStyle}>
              <FolderOpen size={20} />
            </div>
            <h3 style={cardTitleStyle}>Open PDF</h3>
          </div>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '14px 0 18px' }}>
            Browse or drop a PDF file.
          </p>
          <button onClick={onOpenPdf} style={btnPrimaryStyle}>
            <FolderOpen size={17} />
            Browse PDF
          </button>
        </div>

        {/* Recent PDFs */}
        {hasRecents && (
          <div style={{ ...cardStyle, minWidth: 0, maxWidth: 401, width: '100%', overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <div style={iconBoxStyle}>
                <BookOpen size={20} />
              </div>
              <h3 style={cardTitleStyle}>Recent</h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              {visibleRecents.map((doc) => (
                <div key={doc.id || doc.fileName} style={{ position: 'relative', minWidth: 0 }}>
                  <button
                    onClick={() => onOpenRecent(doc)}
                    style={{ ...recentBtnStyle, overflow: 'hidden' }}
                    title={doc.filePath || doc.fileName}
                  >
                    <FileText size={15} color="var(--accent-color)" style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: '0.86rem',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {doc.fileName}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {doc.pageCount || '?'}p · {doc.annotationsCount || 0} notes
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveRecent(doc);
                    }}
                    style={removeRecentStyle}
                    title="Remove"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {recentDocs.length > 4 && (
                <button
                  onClick={() => setShowAllRecents(!showAllRecents)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-color)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    alignSelf: 'center',
                    padding: 4,
                  }}
                >
                  {showAllRecents ? 'Less' : `All (${recentDocs.length})`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Author Profile Drawer */}
      <div
        style={{
          position: 'fixed',
          top: topOffset,
          left: showProfileDrawer ? 0 : -380,
          width: 340,
          height: `calc(100vh - ${topOffset}px)`,
          background: 'var(--bg-panel)',
          boxShadow: showProfileDrawer ? '16px 0 40px rgba(0,0,0,0.18)' : 'none',
          borderRight: '1px solid var(--border-color)',
          zIndex: 2000,
          transition: 'left 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          padding: '74px 24px 24px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          overflowY: 'auto',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800 }}>Author Profile</h2>
        {[
          { key: 'name', label: 'Name' },
          { key: 'affiliation', label: 'Affiliation' },
          { key: 'email', label: 'Email' },
        ].map((f) => (
          <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label style={labelStyle}>{f.label}</label>
            <input
              className="form-input"
              value={settings?.authorProfile?.[f.key] || ''}
              onChange={(e) => updateProfile(f.key, e.target.value)}
            />
          </div>
        ))}
      </div>

      {showProfileDrawer && (
        <div
          onClick={() => setShowProfileDrawer(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.18)', zIndex: 1999 }}
        />
      )}
    </div>
  );
}

const btnIconStyle = {
  background: 'var(--bg-panel)',
  border: '1px solid var(--border-color)',
  borderRadius: '12px',
  width: '40px',
  height: '40px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  color: 'var(--text-primary)',
  boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
};

const cardStyle = {
  background: 'var(--bg-panel)',
  padding: '22px 24px',
  borderRadius: '22px',
  border: '1px solid var(--border-color)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: '0 10px 30px rgba(0,0,0,0.04)',
};

const iconBoxStyle = {
  width: '38px',
  height: '38px',
  background: 'rgba(var(--accent-color-rgb), 0.1)',
  color: 'var(--accent-color)',
  borderRadius: '10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const cardTitleStyle = {
  margin: 0,
  fontSize: '1.1rem',
  fontWeight: 800,
  color: 'var(--text-primary)',
};

const labelStyle = {
  fontSize: '0.72rem',
  fontWeight: 800,
  color: 'var(--text-secondary)',
  textTransform: 'uppercase',
  letterSpacing: '0.07em',
};

const btnPrimaryStyle = {
  padding: '11px 18px',
  background: 'var(--accent-color)',
  color: '#ffffff',
  border: 'none',
  borderRadius: '12px',
  fontWeight: 700,
  fontSize: '0.9rem',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  cursor: 'pointer',
  width: '100%',
  boxShadow: '0 4px 12px rgba(var(--accent-color-rgb), 0.25)',
};

const recentBtnStyle = {
  width: '100%',
  padding: '9px 36px 9px 11px',
  background: 'var(--bg-app)',
  border: '1px solid var(--border-color)',
  borderRadius: '11px',
  color: 'var(--text-primary)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  textAlign: 'left',
};

const removeRecentStyle = {
  position: 'absolute',
  right: 8,
  top: '50%',
  transform: 'translateY(-50%)',
  background: 'transparent',
  border: 'none',
  color: 'var(--text-secondary)',
  cursor: 'pointer',
  width: 24,
  height: 24,
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};
