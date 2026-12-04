import React, { useState, useEffect, useMemo } from 'react';
import {
  RotateCw,
  Copy,
  Trash2,
  Bookmark,
  FilePlus,
  Plus,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Check,
  Reply,
  Send,
} from 'lucide-react';
import { createId, DEFAULT_STUDY_TAGS } from '../engine/sceneGraph.js';
import { runWorkspaceSearch } from '../engine/searchEngine.js';
import { normalizePdfText } from '../engine/textNormalize.js';

function LazyThumbImage({ page, session }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    if (page.kind !== 'pdf' || !session) return;
    let cancelled = false;
    session.renderThumbnail(page.sourceKey, page.sourcePageIndex, page.rotation || 0, 124).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [page.kind, page.sourceKey, page.sourcePageIndex, page.rotation, session]);

  if (page.kind === 'note') {
    return (
      <div
        style={{
          width: '100%',
          height: 148,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#ffffff',
          color: '#64748b',
          fontSize: '0.7rem',
          fontWeight: 700,
          gap: 4,
        }}
      >
        <Sparkles size={15} color="var(--accent-color)" />
        <span>{(page.template || 'blank').toUpperCase()}</span>
      </div>
    );
  }

  return src ? <img src={src} alt={`Page ${page.sourcePageIndex + 1}`} /> : null;
}

export function LeftSidebar({
  workspace,
  session,
  currentPageIndex,
  pageTextMap,
  studyTags = DEFAULT_STUDY_TAGS,
  authorName = '',
  activeTab,
  onJumpToPage,
  onReorderPages,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onToggleBookmarkPage,
  onInsertNotePageAfter,
  onUpdateOutline,
  onSelectAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onSearchHighlightsChange,
  onIndexAllText,
}) {
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [newBmTitle, setNewBmTitle] = useState('');
  const [collapsedNodes, setCollapsedNodes] = useState({});
  const [noteTagFilter, setNoteTagFilter] = useState('all');
  const [replyOpenAnnId, setReplyOpenAnnId] = useState(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [query, setQuery] = useState('');
  const [searchOpts, setSearchOpts] = useState({ caseSensitive: false, wholeWord: false, regex: false });
  const [isIndexing, setIsIndexing] = useState(false);

  const pageIndexById = useMemo(
    () => new Map(workspace.pages.map((p, idx) => [p.id, idx])),
    [workspace.pages]
  );

  const searchResult = useMemo(() => {
    if (!query.trim()) return { matches: [], error: null };
    return runWorkspaceSearch(workspace, pageTextMap, query, searchOpts);
  }, [workspace, pageTextMap, query, searchOpts]);

  useEffect(() => {
    if (!onSearchHighlightsChange) return;
    if (!query.trim()) {
      onSearchHighlightsChange({});
      return;
    }
    const byPage = {};
    for (const m of searchResult.matches) {
      if (m.source === 'pdf' && m.pageId && m.rects?.length) {
        if (!byPage[m.pageId]) byPage[m.pageId] = [];
        byPage[m.pageId].push(...m.rects);
      }
    }
    onSearchHighlightsChange(byPage);
  }, [query, searchResult.matches, onSearchHighlightsChange]);

  const handleIndexAllForSearch = async () => {
    if (!onIndexAllText) return;
    setIsIndexing(true);
    try {
      await onIndexAllText();
    } finally {
      setIsIndexing(false);
    }
  };

  const allNotes = useMemo(() => {
    const out = [];
    workspace.pages.forEach((p, idx) => {
      const list = workspace.annotationsByPage?.[p.id] || [];
      for (const a of list) {
        if (noteTagFilter !== 'all' && a.tagId !== noteTagFilter) continue;
        out.push({ pageId: p.id, pageNumber: idx + 1, ann: a });
      }
    });
    return out;
  }, [workspace.pages, workspace.annotationsByPage, noteTagFilter]);

  const submitSidebarReply = (pageId, ann) => {
    const text = replyDraft.trim();
    if (!text) return;
    onUpdateAnnotation?.(pageId, ann.id, {
      comments: [...(ann.comments || []), { id: createId('cmt'), author: authorName || 'You', text }],
    });
    setReplyDraft('');
    setReplyOpenAnnId(null);
  };

  const addRootBookmark = () => {
    const title = newBmTitle.trim() || `Page ${currentPageIndex + 1}`;
    const page = workspace.pages[currentPageIndex];
    if (!page) return;
    onUpdateOutline([
      ...(workspace.outline || []),
      { id: createId('bm'), title, pageId: page.id, pageIndexHint: currentPageIndex, children: [] },
    ]);
    setNewBmTitle('');
  };

  const addChildBookmark = (parentId) => {
    const page = workspace.pages[currentPageIndex];
    if (!page) return;
    const child = { id: createId('bm'), title: `Page ${currentPageIndex + 1}`, pageId: page.id, pageIndexHint: currentPageIndex, children: [] };
    const walk = (nodes) =>
      nodes.map((n) => (n.id === parentId ? { ...n, children: [...(n.children || []), child] } : { ...n, children: walk(n.children || []) }));
    onUpdateOutline(walk(workspace.outline || []));
  };

  const deleteBookmark = (targetId) => {
    const walk = (nodes) => nodes.filter((n) => n.id !== targetId).map((n) => ({ ...n, children: walk(n.children || []) }));
    onUpdateOutline(walk(workspace.outline || []));
  };

  const renameBookmark = (targetId, title) => {
    const walk = (nodes) => nodes.map((n) => (n.id === targetId ? { ...n, title } : { ...n, children: walk(n.children || []) }));
    onUpdateOutline(walk(workspace.outline || []));
  };

  const renderOutlineNodes = (nodes, depth = 0) =>
    (nodes || []).map((node) => {
      const pIdx = pageIndexById.has(node.pageId) ? pageIndexById.get(node.pageId) : node.pageIndexHint || 0;
      const hasChildren = (node.children || []).length > 0;
      const isCollapsed = collapsedNodes[node.id];
      return (
        <div key={node.id} style={{ paddingLeft: depth * 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 6px',
              borderRadius: 7,
              cursor: 'pointer',
              background: pIdx === currentPageIndex ? 'rgba(var(--accent-color-rgb), 0.08)' : 'transparent',
            }}
            onClick={() => onJumpToPage(pIdx)}
          >
            {hasChildren ? (
              <button
                className="btn-icon small"
                style={{ padding: 1 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsedNodes((prev) => ({ ...prev, [node.id]: !prev[node.id] }));
                }}
              >
                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
            ) : (
              <span style={{ width: 14 }} />
            )}

            <input
              value={node.title}
              onChange={(e) => renameBookmark(node.id, e.target.value)}
              onClick={(e) => e.stopPropagation()}
              style={{
                flex: 1,
                border: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.8rem',
                fontWeight: 500,
                outline: 'none',
                minWidth: 0,
              }}
            />
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
              {pIdx + 1}
            </span>
            <button
              className="btn-icon small"
              style={{ padding: 2 }}
              title="Add child"
              onClick={(e) => {
                e.stopPropagation();
                addChildBookmark(node.id);
              }}
            >
              <Plus size={11} />
            </button>
            <button
              className="btn-icon small"
              style={{ padding: 2 }}
              title="Delete"
              onClick={(e) => {
                e.stopPropagation();
                deleteBookmark(node.id);
              }}
            >
              <Trash2 size={11} />
            </button>
          </div>
          {hasChildren && !isCollapsed && renderOutlineNodes(node.children, depth + 1)}
        </div>
      );
    });

  const tabTitles = { thumbnails: 'Pages', outline: 'Outline', notes: 'Notes', search: 'Search' };

  return (
    <aside className="side-panel left">
      <div
        style={{
          height: 34,
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          fontSize: '0.72rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--text-secondary)',
          borderBottom: '1px solid var(--border-color)',
          flexShrink: 0,
        }}
      >
        {tabTitles[activeTab] || 'Pages'}
      </div>

      {/* PAGES */}
      {activeTab === 'thumbnails' && (
        <div className="sidebar-scroll-body">
          {workspace.pages.map((page, idx) => {
            const annCount = (workspace.annotationsByPage?.[page.id] || []).length;
            return (
              <div
                key={page.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIdx(idx);
                }}
                onDragLeave={() => setDragOverIdx(null)}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) onReorderPages(dragIdx, idx);
                  setDragIdx(null);
                  setDragOverIdx(null);
                }}
                className={`thumb-card ${idx === currentPageIndex ? 'active' : ''} ${dragOverIdx === idx ? 'drag-over' : ''}`}
                onClick={() => onJumpToPage(idx)}
              >
                <div className="thumb-preview-box">
                  <LazyThumbImage page={page} session={session} />
                  {annCount > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        background: 'var(--accent-color)',
                        color: '#fff',
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        padding: '1px 5px',
                        borderRadius: 8,
                      }}
                    >
                      {annCount}
                    </span>
                  )}
                </div>

                <div className="thumb-actions-bar">
                  <strong style={{ color: idx === currentPageIndex ? 'var(--accent-color)' : 'var(--text-primary)' }}>
                    {idx + 1}
                  </strong>
                  <div style={{ display: 'flex', gap: 1 }} onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn-icon small"
                      style={{ padding: 3, color: page.bookmarked ? '#f59e0b' : undefined }}
                      onClick={() => onToggleBookmarkPage(page.id)}
                      title="Star"
                    >
                      <Bookmark size={12} fill={page.bookmarked ? 'currentColor' : 'none'} />
                    </button>
                    <button className="btn-icon small" style={{ padding: 3 }} onClick={() => onRotatePage(page.id, 90)} title="Rotate">
                      <RotateCw size={12} />
                    </button>
                    <button className="btn-icon small" style={{ padding: 3 }} onClick={() => onInsertNotePageAfter(idx)} title="Insert note page">
                      <FilePlus size={12} />
                    </button>
                    <button className="btn-icon small" style={{ padding: 3 }} onClick={() => onDuplicatePage(idx)} title="Duplicate">
                      <Copy size={12} />
                    </button>
                    <button
                      className="btn-icon small"
                      style={{ padding: 3 }}
                      disabled={workspace.pages.length <= 1}
                      onClick={() => onDeletePage(idx)}
                      title="Delete"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* OUTLINE */}
      {activeTab === 'outline' && (
        <div className="sidebar-scroll-body">
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="form-input"
              placeholder={`Add bookmark (p.${currentPageIndex + 1})`}
              value={newBmTitle}
              onChange={(e) => setNewBmTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addRootBookmark()}
              style={{ fontSize: '0.78rem', padding: '6px 8px' }}
            />
            <button className="btn-primary-compact" style={{ padding: '6px 9px' }} onClick={addRootBookmark} title="Add">
              <Plus size={14} />
            </button>
          </div>

          {workspace.outline?.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{renderOutlineNodes(workspace.outline)}</div>
          ) : (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', padding: 12, textAlign: 'center' }}>
              No bookmarks
            </div>
          )}
        </div>
      )}

      {/* NOTES */}
      {activeTab === 'notes' && (
        <div className="sidebar-scroll-body">
          <select
            className="form-input"
            value={noteTagFilter}
            onChange={(e) => setNoteTagFilter(e.target.value)}
            style={{ padding: '5px 8px', fontSize: '0.78rem' }}
          >
            <option value="all">Notes ({allNotes.length})</option>
            {studyTags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          {allNotes.length === 0 ? (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', padding: 12, textAlign: 'center' }}>
              Start adding notes to the PDF by selecting text.
            </div>
          ) : (
            allNotes.map(({ pageId, pageNumber, ann }) => {
              const tag = studyTags.find((t) => t.id === ann.tagId);
              const typeLabel =
                ann.type === 'markup'
                  ? ann.markupKind || 'highlight'
                  : ann.type === 'callout'
                    ? 'side note'
                    : ann.type === 'textbox'
                      ? ann.isPatch
                        ? 'edit text'
                        : 'text'
                      : ann.type === 'redaction'
                        ? 'redact'
                        : ann.type === 'image'
                          ? ann.isSignature
                            ? 'signature'
                            : 'image'
                          : ann.type === 'shape'
                            ? ann.shapeKind || 'shape'
                            : ann.type;

              const cleanSelected = ann.selectedText
                ? normalizePdfText(ann.selectedText, { collapseWhitespace: true })
                : '';

              let quoteText = null;
              let primaryText = '';
              let secondaryNote = null;

              if (ann.type === 'callout') {
                quoteText = cleanSelected || null;
                primaryText = ann.text || cleanSelected || 'Side note';
                if (primaryText === quoteText) quoteText = null;
              } else if (ann.type === 'drawing') {
                primaryText = ann.note?.trim() || `${ann.title || 'Drawing'} (${ann.strokes?.length || 0})`;
              } else if (ann.type === 'sticky') {
                const customTitle = ann.title?.trim() && ann.title.trim() !== 'Note' ? ann.title.trim() : null;
                primaryText = ann.text?.trim() || customTitle || 'Sticky note';
                if (customTitle && ann.text?.trim()) quoteText = customTitle;
              } else {
                primaryText = cleanSelected || ann.text || ann.note || ann.title || ann.label || typeLabel;
                if (ann.note?.trim() && ann.note.trim() !== primaryText) {
                  secondaryNote = ann.note.trim();
                }
              }

              const isReplyOpen = replyOpenAnnId === ann.id;

              return (
                <div
                  key={ann.id}
                  className={`search-match-item ${ann.resolved ? 'note-card-resolved' : ''}`}
                  onClick={() => {
                    onJumpToPage(pageNumber - 1);
                    onSelectAnnotation(pageId, ann.id);
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--accent-color)' }}>
                        {typeLabel}
                      </span>
                      <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                        p.{pageNumber}
                      </span>
                    </div>

                    {/* 3 Action Buttons: Done (green hover), Reply, Trash (red hover) */}
                    <div className="note-actions-row" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`note-action-btn done ${ann.resolved ? 'is-resolved' : ''}`}
                        title={ann.resolved ? 'Mark undone' : 'Mark done'}
                        onClick={() => onUpdateAnnotation?.(pageId, ann.id, { resolved: !ann.resolved })}
                      >
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        className="note-action-btn reply"
                        title="Reply"
                        onClick={() => {
                          setReplyOpenAnnId(isReplyOpen ? null : ann.id);
                          setReplyDraft('');
                        }}
                      >
                        <Reply size={13} />
                      </button>
                      <button
                        type="button"
                        className="note-action-btn delete"
                        title="Delete"
                        onClick={() => onDeleteAnnotation?.(pageId, ann.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {quoteText && (
                    <div
                      style={{
                        fontSize: '0.7rem',
                        color: 'var(--text-secondary)',
                        fontStyle: 'italic',
                        borderLeft: `2px solid ${ann.color || 'var(--accent-color)'}`,
                        paddingLeft: 5,
                        marginBottom: 3,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {ann.type === 'callout' ? `"${quoteText}"` : quoteText}
                    </div>
                  )}

                  <div
                    style={{
                      color: 'var(--text-primary)',
                      textDecoration: ann.resolved ? 'line-through' : 'none',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {primaryText}
                  </div>

                  {secondaryNote && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                      {secondaryNote}
                    </div>
                  )}

                  {tag && (
                    <span
                      style={{
                        display: 'inline-block',
                        marginTop: 4,
                        padding: '1px 6px',
                        borderRadius: 10,
                        fontSize: '0.64rem',
                        fontWeight: 700,
                        background: `${tag.color}22`,
                        color: tag.color,
                      }}
                    >
                      {tag.label}
                    </span>
                  )}

                  {/* Existing Replies */}
                  {(ann.comments || []).length > 0 && (
                    <div
                      style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 3, borderTop: '1px solid var(--border-color)', paddingTop: 5 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {ann.comments.map((c) => (
                        <div key={c.id} style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          <strong style={{ color: 'var(--text-primary)' }}>{c.author}:</strong> {c.text}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inline Reply Input */}
                  {isReplyOpen && (
                    <div
                      style={{ display: 'flex', gap: 4, marginTop: 6 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        autoFocus
                        className="form-input"
                        style={{ flex: 1, padding: '4px 6px', fontSize: '0.74rem' }}
                        placeholder="Reply..."
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') submitSidebarReply(pageId, ann);
                          else if (e.key === 'Escape') setReplyOpenAnnId(null);
                        }}
                      />
                      <button
                        type="button"
                        className="btn-primary-compact"
                        style={{ padding: '4px 7px' }}
                        onClick={() => submitSidebarReply(pageId, ann)}
                      >
                        <Send size={11} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SEARCH */}
      {activeTab === 'search' && (
        <div className="sidebar-scroll-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input
              className="form-input"
              placeholder="Search..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ fontSize: '0.82rem' }}
            />
            <div style={{ display: 'flex', gap: 4 }}>
              {[
                { key: 'caseSensitive', label: 'Aa', title: 'Case sensitive' },
                { key: 'wholeWord', label: 'W', title: 'Whole word' },
                { key: 'regex', label: '.*', title: 'Regex' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`tool-btn ${searchOpts[opt.key] ? 'active' : ''}`}
                  style={{ height: 24, padding: '0 7px', fontSize: '0.72rem' }}
                  onClick={() => setSearchOpts((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))}
                  title={opt.title}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                className="tool-btn"
                style={{ height: 24, padding: '0 7px', fontSize: '0.7rem', marginLeft: 'auto' }}
                onClick={handleIndexAllForSearch}
                disabled={isIndexing}
                title="Index all pages"
              >
                {isIndexing ? '…' : 'Index'}
              </button>
            </div>
          </div>

          {searchResult.error && <div style={{ fontSize: '0.74rem', color: '#ef4444' }}>{searchResult.error}</div>}

          {query.trim() && !searchResult.error && (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              {searchResult.matches.length} found
            </div>
          )}

          {searchResult.matches.map((m) => (
            <div
              key={m.id}
              className="search-match-item"
              onClick={() => {
                onJumpToPage(m.pageNumber - 1);
                if (m.annotationId && m.pageId) onSelectAnnotation(m.pageId, m.annotationId);
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <span style={{ fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--accent-color)' }}>
                  {m.source}
                </span>
                <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                  p.{m.pageNumber}
                </span>
              </div>
              <div>
                {m.snippet.before}
                <span className="search-match-highlight">{m.snippet.match}</span>
                {m.snippet.after}
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
