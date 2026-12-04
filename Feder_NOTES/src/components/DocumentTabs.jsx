import React, { useRef } from 'react';
import { FileText, X, Plus } from 'lucide-react';

export function DocumentTabs({ tabs = [], activeTabId, onSelectTab, onCloseTab, onOpenNew }) {
  const ribbonRef = useRef(null);

  const handleWheel = (e) => {
    if (ribbonRef.current && e.deltaY !== 0) {
      ribbonRef.current.scrollLeft += e.deltaY;
    }
  };

  return (
    <div className="document-tabs-ribbon" ref={ribbonRef} onWheel={handleWheel}>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            className={`document-tab ${isActive ? 'active' : ''}`}
            onClick={() => onSelectTab?.(tab.id)}
            title={tab.workspace.filePath || tab.workspace.fileName}
          >
            <FileText size={13} color={isActive ? 'var(--accent-color)' : 'var(--text-secondary)'} style={{ flexShrink: 0 }} />
            <span className="document-tab-title">{tab.workspace.fileName}</span>
            {tab.isDirty && <span className="document-tab-dirty" title="Unsaved workspace changes" />}
            <button
              type="button"
              className="document-tab-close"
              title="Close tab"
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab?.(tab.id);
              }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="btn-icon small"
        onClick={onOpenNew}
        title="Open another PDF in new tab"
        style={{ marginLeft: 4, height: 26, width: 26, padding: 0 }}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
