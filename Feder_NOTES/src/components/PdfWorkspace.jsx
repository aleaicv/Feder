import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Highlighter, Underline, Strikethrough, Waves, Copy, MessageSquareShare } from 'lucide-react';
import { PdfPageCanvas } from './PdfPageCanvas.jsx';
import { createAnnotation, getPageMetrics } from '../engine/sceneGraph.js';

const EMPTY_ARR = [];

function VirtualizedPdfPane({
  paneId,
  workspace,
  session,
  zoom,
  maxDpr,
  viewMode,
  paperFilter,
  activeTool,
  toolStyle,
  currentPageIndex,
  selectedAnnotationId,
  searchHighlightsByPage,
  studyTags,
  sideNoteAnchor,
  sideNoteDefaultSide,
  newlyCreatedEditId,
  onClearNewlyCreatedEditId,
  authorName,
  scrollToPageTrigger,
  onCurrentPageChange,
  onSelectAnnotation,
  onAddAnnotation,
  onCommitDrawingStroke,
  onEraseAtPoint,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onUpdatePageMargins,
  onOpenPageOptions,
  onTextSelectionAction,
  onNavigateLink,
  onZoomWheel,
  onCacheUpdated,
  onTextIndexed,
  isSecondary = false,
}) {
  const containerRef = useRef(null);
  const [visibleSet, setVisibleSet] = useState(() => new Set([0, 1, 2]));
  const panRef = useRef(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const visibleNow = new Set();
    const observer = new IntersectionObserver(
      (entries) => {
        let topMostVisible = null;
        for (const entry of entries) {
          const idx = Number(entry.target.getAttribute('data-page-index'));
          if (Number.isNaN(idx)) continue;
          if (entry.isIntersecting) visibleNow.add(idx);
          else visibleNow.delete(idx);
        }
        const expanded = new Set();
        for (const idx of visibleNow) {
          expanded.add(idx);
          if (idx > 0) expanded.add(idx - 1);
          if (idx + 1 < workspace.pages.length) expanded.add(idx + 1);
          if (topMostVisible === null || idx < topMostVisible) topMostVisible = idx;
        }
        if (expanded.size === 0) expanded.add(0);
        setVisibleSet(expanded);
        if (!isSecondary && topMostVisible !== null) {
          onCurrentPageChange?.(topMostVisible);
        }
      },
      { root, rootMargin: '260px 0px', threshold: 0.02 }
    );

    root.querySelectorAll('[data-page-index]').forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [workspace.pages.length, viewMode, zoom, isSecondary, onCurrentPageChange]);

  useEffect(() => {
    if (isSecondary || !scrollToPageTrigger || !containerRef.current) return;
    const el = containerRef.current.querySelector(`[data-page-index="${scrollToPageTrigger.pageIndex}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollToPageTrigger, isSecondary]);

  const handleWheel = useCallback(
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        onZoomWheel?.(e.deltaY < 0 ? 0.1 : -0.1);
      }
    },
    [onZoomWheel]
  );

  const handleMouseDown = (e) => {
    if (activeTool !== 'pan' && e.button !== 1) return;
    const el = containerRef.current;
    if (!el) return;
    e.preventDefault();
    panRef.current = { startX: e.clientX, startY: e.clientY, scrollLeft: el.scrollLeft, scrollTop: el.scrollTop };
    const onMove = (ev) => {
      if (!panRef.current) return;
      el.scrollLeft = panRef.current.scrollLeft - (ev.clientX - panRef.current.startX);
      el.scrollTop = panRef.current.scrollTop - (ev.clientY - panRef.current.startY);
    };
    const onUp = () => {
      panRef.current = null;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const rows = useMemo(() => {
    if (viewMode !== 'spread') return workspace.pages.map((p, idx) => [{ page: p, idx }]);
    const grouped = [];
    for (let i = 0; i < workspace.pages.length; i += 2) {
      const pair = [{ page: workspace.pages[i], idx: i }];
      if (workspace.pages[i + 1]) pair.push({ page: workspace.pages[i + 1], idx: i + 1 });
      grouped.push(pair);
    }
    return grouped;
  }, [workspace.pages, viewMode]);

  return (
    <div
      ref={containerRef}
      className={`pdf-viewport-pane ${isSecondary ? 'secondary-pane' : ''}`}
      data-pane-id={paneId}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
    >
      {rows.map((pair, rIdx) => (
        <div key={rIdx} className="pdf-spread-row">
          {pair.map(({ page, idx }) => (
            <PdfPageCanvas
              key={page.id}
              page={page}
              pageIndex={idx}
              isVisible={visibleSet.has(idx)}
              isActivePage={!isSecondary && idx === currentPageIndex}
              session={session}
              zoom={zoom}
              maxDpr={maxDpr}
              paperFilter={paperFilter}
              activeTool={activeTool}
              toolStyle={toolStyle}
              annotations={workspace.annotationsByPage?.[page.id] || EMPTY_ARR}
              selectedAnnotationId={selectedAnnotationId}
              searchHighlights={searchHighlightsByPage?.[page.id] || EMPTY_ARR}
              studyTags={studyTags}
              sideNoteAnchor={sideNoteAnchor}
              sideNoteDefaultSide={sideNoteDefaultSide}
              newlyCreatedEditId={newlyCreatedEditId}
              onClearNewlyCreatedEditId={onClearNewlyCreatedEditId}
              authorName={authorName}
              totalPages={workspace.pages.length}
              onActivatePage={(pIdx) => !isSecondary && onCurrentPageChange?.(pIdx)}
              onSelectAnnotation={onSelectAnnotation}
              onAddAnnotation={onAddAnnotation}
              onCommitDrawingStroke={onCommitDrawingStroke}
              onEraseAtPoint={onEraseAtPoint}
              onUpdateAnnotation={onUpdateAnnotation}
              onDeleteAnnotation={onDeleteAnnotation}
              onUpdatePageMargins={onUpdatePageMargins}
              onOpenPageOptions={onOpenPageOptions}
              onTextSelectionAction={onTextSelectionAction}
              onNavigateLink={onNavigateLink}
              onCacheUpdated={onCacheUpdated}
              onTextIndexed={onTextIndexed}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function PdfWorkspace(props) {
  const {
    workspace,
    secondaryTab,
    splitView,
    toolStyle,
    sideNoteAnchor = 'bar',
    sideNoteDefaultSide = 'right',
    authorName,
    onAddAnnotation,
    onSelectAnnotation,
    onUpdatePageMargins,
  } = props;

  const [selectionPopover, setSelectionPopover] = useState(null);
  const [newlyCreatedEditId, setNewlyCreatedEditId] = useState(null);

  useEffect(() => {
    if (!selectionPopover) return;
    const hide = (e) => {
      if (!e.target.closest?.('.text-selection-popover')) setSelectionPopover(null);
    };
    document.addEventListener('mousedown', hide);
    return () => document.removeEventListener('mousedown', hide);
  }, [selectionPopover]);

  const applyQuickMarkup = (kind) => {
    if (!selectionPopover) return;
    const ann = createAnnotation('markup', {
      markupKind: kind,
      color: kind === 'highlight' ? toolStyle.color || '#ffe066' : '#e03131',
      opacity: kind === 'highlight' ? 0.42 : 0.92,
      rects: selectionPopover.rects,
      selectedText: selectionPopover.selectedText,
      author: authorName,
    });
    onAddAnnotation(selectionPopover.pageId, ann);
    onSelectAnnotation?.(selectionPopover.pageId, ann.id);
    window.getSelection()?.removeAllRanges();
    setSelectionPopover(null);
  };

  const applyQuickSideNote = () => {
    if (!selectionPopover || !selectionPopover.rects.length) return;
    const page = workspace.pages.find((p) => p.id === selectionPopover.pageId);
    if (!page) return;
    const metrics = getPageMetrics(page);
    const side = sideNoteDefaultSide === 'left' ? 'left' : 'right';

    // Ensure the chosen margin has comfortable space for the side-note comment card
    let nextMargins = { ...metrics.margins };
    if (side === 'right' && nextMargins.right < 190) {
      nextMargins.right = 200;
      onUpdatePageMargins?.(page.id, nextMargins);
    } else if (side === 'left' && nextMargins.left < 190) {
      nextMargins.left = 200;
      onUpdatePageMargins?.(page.id, nextMargins);
    }

    const rects = selectionPopover.rects;
    const minY = Math.min(...rects.map((r) => r.y));
    const maxBottom = Math.max(...rects.map((r) => r.y + r.height));
    const midY = (minY + maxBottom) / 2;
    const minX = Math.min(...rects.map((r) => r.x));
    const maxRight = Math.max(...rects.map((r) => r.x + r.width));

    const cardWidth = 176;
    const cardX =
      side === 'right'
        ? metrics.contentWidth + 12
        : -Math.max(190, nextMargins.left) + 12;

    const ann = createAnnotation('callout', {
      anchorX: side === 'right' ? maxRight : minX,
      anchorY: midY,
      anchorRects: rects,
      selectedText: selectionPopover.selectedText,
      side,
      anchorStyle: sideNoteAnchor || 'bar',
      x: cardX,
      y: Math.max(8, minY - 4),
      width: cardWidth,
      height: 76,
      color: toolStyle.color === '#ffe066' ? '#0984e3' : toolStyle.color || '#0984e3',
      text: '',
      author: authorName,
    });
    onAddAnnotation(selectionPopover.pageId, ann);
    onSelectAnnotation?.(selectionPopover.pageId, ann.id);
    setNewlyCreatedEditId(ann.id);
    window.getSelection()?.removeAllRanges();
    setSelectionPopover(null);
  };

  return (
    <div className="pdf-workspace-shell">
      <div className="pdf-split-grid">
        <VirtualizedPdfPane
          {...props}
          paneId="primary"
          newlyCreatedEditId={newlyCreatedEditId}
          onClearNewlyCreatedEditId={() => setNewlyCreatedEditId(null)}
          onTextSelectionAction={setSelectionPopover}
        />
        {splitView && (
          <VirtualizedPdfPane
            {...props}
            paneId="secondary"
            workspace={secondaryTab ? secondaryTab.workspace : workspace}
            session={secondaryTab ? secondaryTab.session : props.session}
            isSecondary={true}
            onTextSelectionAction={setSelectionPopover}
          />
        )}
      </div>

      {selectionPopover && (
        <div
          className="text-selection-popover"
          style={{
            left: Math.max(12, Math.min(window.innerWidth - 260, selectionPopover.screenX - 110)),
            top: Math.max(60, selectionPopover.screenY - 38),
          }}
        >
          <button type="button" className="tool-btn" onClick={() => applyQuickMarkup('highlight')} title="Highlight">
            <Highlighter size={14} color="#eab308" />
          </button>
          <button type="button" className="tool-btn" onClick={() => applyQuickMarkup('underline')} title="Underline">
            <Underline size={14} />
          </button>
          <button type="button" className="tool-btn" onClick={() => applyQuickMarkup('strike')} title="Strikethrough">
            <Strikethrough size={14} />
          </button>
          <button type="button" className="tool-btn" onClick={() => applyQuickMarkup('squiggly')} title="Squiggly">
            <Waves size={14} />
          </button>
          <button type="button" className="tool-btn" onClick={applyQuickSideNote} title="Side Note">
            <MessageSquareShare size={14} color="var(--accent-color)" />
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              navigator.clipboard?.writeText(selectionPopover.selectedText);
              setSelectionPopover(null);
            }}
            title="Copy"
          >
            <Copy size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
