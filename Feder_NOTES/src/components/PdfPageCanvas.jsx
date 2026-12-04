import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  StickyNote,
  ExternalLink,
  CornerDownRight,
  X,
  Trash2,
  MessageSquare,
  Send,
  Bold,
  Italic,
  Sigma,
  ArrowLeftRight,
  Check,
  Reply,
  Link2,
  SlidersHorizontal,
  Bookmark,
} from 'lucide-react';
import {
  getPageMetrics,
  createAnnotation,
  createDrawingStroke,
  simplifyPoints,
  pointsToSmoothSvgPath,
  rectToSquigglyPath,
  mergeHighlightRectsByLine,
  getAnnotationBounds,
  moveAnnotation,
  resizeAnnotationToBounds,
  hitTestAnnotation,
  DEFAULT_STUDY_TAGS,
  createId,
} from '../engine/sceneGraph.js';
import { renderTextWithLatexHtml } from '../engine/latexRenderer.js';
import { normalizePdfText } from '../engine/textNormalize.js';
import { ColorPickerButton } from './ColorPickerButton.jsx';
import { TagPickerButton } from './TagPickerButton.jsx';

const CORNER_HANDLES = [
  { id: 'nw', cursor: 'nwse-resize', style: { left: -6, top: -6 } },
  { id: 'ne', cursor: 'nesw-resize', style: { right: -6, top: -6 } },
  { id: 'sw', cursor: 'nesw-resize', style: { left: -6, bottom: -6 } },
  { id: 'se', cursor: 'nwse-resize', style: { right: -6, bottom: -6 } },
];

function computeResizedBounds(orig, corner, dx, dy, minW = 24, minH = 18) {
  let { x, y, width, height } = orig;
  if (corner.includes('e')) {
    width = Math.max(minW, orig.width + dx);
  }
  if (corner.includes('s')) {
    height = Math.max(minH, orig.height + dy);
  }
  if (corner.includes('w')) {
    const nextW = Math.max(minW, orig.width - dx);
    x = orig.x + (orig.width - nextW);
    width = nextW;
  }
  if (corner.includes('n')) {
    const nextH = Math.max(minH, orig.height - dy);
    y = orig.y + (orig.height - nextH);
    height = nextH;
  }
  return { x, y, width, height };
}

export const PdfPageCanvas = React.memo(function PdfPageCanvas({
  page,
  pageIndex,
  isVisible,
  isActivePage,
  session,
  zoom,
  maxDpr,
  paperFilter,
  activeTool,
  toolStyle,
  annotations = [],
  selectedAnnotationId,
  searchHighlights = [],
  studyTags = DEFAULT_STUDY_TAGS,
  sideNoteAnchor = 'bar',
  sideNoteDefaultSide = 'right',
  newlyCreatedEditId = null,
  onClearNewlyCreatedEditId,
  authorName,
  totalPages = 1,
  onActivatePage,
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
  onCacheUpdated,
  onTextIndexed,
}) {
  const outerRef = useRef(null);
  const canvasRef = useRef(null);
  const livePathRef = useRef(null);
  const liveShapeRef = useRef(null);
  const activeDrawingGroupRef = useRef(null);

  const metrics = useMemo(() => getPageMetrics(page), [page]);
  const totalPxW = Math.round(metrics.totalWidth * zoom);
  const totalPxH = Math.round(metrics.totalHeight * zoom);
  const contentPxW = Math.round(metrics.contentWidth * zoom);
  const contentPxH = Math.round(metrics.contentHeight * zoom);

  const [textItems, setTextItems] = useState([]);
  const [editingAnnId, setEditingAnnId] = useState(null);
  const [openStickyId, setOpenStickyId] = useState(null);
  const [dragMarginSide, setDragMarginSide] = useState(null);
  const [popoverState, setPopoverState] = useState({ annId: null, mode: null });
  const [commentDraft, setCommentDraft] = useState('');
  const [replyDraft, setReplyDraft] = useState('');

  const drawStateRef = useRef(null);
  const didDragRef = useRef(false);

  const effectiveEditingId =
    editingAnnId || (newlyCreatedEditId && annotations.some((a) => a.id === newlyCreatedEditId) ? newlyCreatedEditId : null);

  const finishTextEditing = useCallback(
    (ann) => {
      if (!ann) return;
      setEditingAnnId(null);
      if (newlyCreatedEditId === ann.id) onClearNewlyCreatedEditId?.();
      if (!ann.text?.trim() && (ann.comments || []).length === 0) {
        onDeleteAnnotation?.(page.id, ann.id);
      }
    },
    [newlyCreatedEditId, onClearNewlyCreatedEditId, onDeleteAnnotation, page.id]
  );

  // Close open sticky note when clicking anywhere outside it — and remove it if user wrote nothing!
  const closeStickyAndCleanup = useCallback(
    (stickyId) => {
      if (!stickyId) return;
      setOpenStickyId(null);
      const target = annotations.find((a) => a.id === stickyId && a.type === 'sticky');
      if (target) {
        const hasText = Boolean(target.text?.trim());
        const hasCustomTitle = Boolean(target.title?.trim()) && target.title.trim() !== 'Note';
        const hasComments = (target.comments || []).length > 0;
        if (!hasText && !hasCustomTitle && !hasComments) {
          onDeleteAnnotation?.(page.id, target.id);
        }
      }
    },
    [annotations, onDeleteAnnotation, page.id]
  );

  useEffect(() => {
    if (!openStickyId) return;
    const onGlobalPointerDown = (e) => {
      if (
        e.target.closest?.('.ann-sticky-pin') ||
        e.target.closest?.('.ann-sticky-popover') ||
        e.target.closest?.('.ann-floating-bar') ||
        e.target.closest?.('.color-picker-popover') ||
        e.target.closest?.('.tag-picker-popover')
      ) {
        return;
      }
      closeStickyAndCleanup(openStickyId);
    };
    document.addEventListener('pointerdown', onGlobalPointerDown);
    return () => document.removeEventListener('pointerdown', onGlobalPointerDown);
  }, [openStickyId, closeStickyAndCleanup]);

  // Close inline Side Note editor when clicking outside it (allows Tag & Send buttons inside card)
  useEffect(() => {
    if (!effectiveEditingId) return;
    const target = annotations.find((a) => a.id === effectiveEditingId && a.type === 'callout');
    if (!target) return;
    const onGlobalPointerDown = (e) => {
      if (e.target.closest?.('.ann-sidenote-card') || e.target.closest?.('.tag-picker-popover')) return;
      finishTextEditing(target);
    };
    document.addEventListener('pointerdown', onGlobalPointerDown);
    return () => document.removeEventListener('pointerdown', onGlobalPointerDown);
  }, [effectiveEditingId, annotations, finishTextEditing]);

  // Close floating-bar popover (Comment / Reply / Link) when clicking outside
  useEffect(() => {
    if (!popoverState.mode) return;
    const onGlobalPointerDown = (e) => {
      if (
        e.target.closest?.('.ann-floating-bar') ||
        e.target.closest?.('.tag-picker-popover') ||
        e.target.closest?.('.color-picker-popover')
      ) {
        return;
      }
      setPopoverState({ annId: null, mode: null });
    };
    document.addEventListener('pointerdown', onGlobalPointerDown);
    return () => document.removeEventListener('pointerdown', onGlobalPointerDown);
  }, [popoverState.mode]);

  // Reset active drawing group when leaving pen/brush mode
  useEffect(() => {
    if (activeTool !== 'pen' && activeTool !== 'brush') {
      activeDrawingGroupRef.current = null;
    }
  }, [activeTool]);

  // 1. Render PDF canvas bitmap only while visible in viewport
  useEffect(() => {
    if (!isVisible || page.kind !== 'pdf' || !session) return;
    let cancelled = false;

    (async () => {
      try {
        const entry = await session.renderPageBitmap(
          page.sourceKey,
          page.sourcePageIndex,
          page.rotation || 0,
          zoom,
          maxDpr
        );
        if (cancelled || !entry || !canvasRef.current) return;

        const cvs = canvasRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const targetW = Math.max(1, Math.round(metrics.contentWidth * zoom * dpr));
        const targetH = Math.max(1, Math.round(metrics.contentHeight * zoom * dpr));
        if (cvs.width !== targetW || cvs.height !== targetH) {
          cvs.width = targetW;
          cvs.height = targetH;
        }
        const ctx = cvs.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);

        const ratio = entry.effectiveScale;
        const sx = (metrics.crop.left || 0) * ratio;
        const sy = (metrics.crop.top || 0) * ratio;
        const sw = metrics.contentWidth * ratio;
        const sh = metrics.contentHeight * ratio;
        ctx.drawImage(entry.canvas, sx, sy, sw, sh, 0, 0, targetW, targetH);
        onCacheUpdated?.();
      } catch {
        // Ignore canceled renders during fast scroll
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isVisible,
    page.kind,
    page.sourceKey,
    page.sourcePageIndex,
    page.rotation,
    metrics.crop.left,
    metrics.crop.top,
    metrics.contentWidth,
    metrics.contentHeight,
    zoom,
    maxDpr,
    session,
    onCacheUpdated,
  ]);

  // 2. Lazily load PDF text layer for selectable highlighting & search indexing
  useEffect(() => {
    if (!isVisible || page.kind !== 'pdf' || !session) return;
    let cancelled = false;
    session.extractPageText(page.sourceKey, page.sourcePageIndex, page.rotation || 0).then((res) => {
      if (cancelled) return;
      setTextItems(res.items || []);
      onTextIndexed?.(page.id, res);
    });
    return () => {
      cancelled = true;
    };
  }, [isVisible, page.kind, page.id, page.sourceKey, page.sourcePageIndex, page.rotation, session, onTextIndexed]);

  const clientToCanonical = useCallback(
    (clientX, clientY) => {
      const rect = outerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left) / zoom - metrics.margins.left,
        y: (clientY - rect.top) / zoom - metrics.margins.top,
      };
    },
    [zoom, metrics.margins.left, metrics.margins.top]
  );

  // Capture text selection for highlight/underline/strike/squiggly
  const handleTextMouseUp = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !outerRef.current) return;
    const selectedText = normalizePdfText(sel.toString(), { collapseWhitespace: true });
    if (!selectedText) return;

    const range = sel.getRangeAt(0);
    if (!outerRef.current.contains(range.commonAncestorContainer)) return;

    const outerRect = outerRef.current.getBoundingClientRect();
    const rawRects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    if (!rawRects.length) return;

    const rawCanonicalRects = rawRects.map((r) => ({
      x: (r.left - outerRect.left) / zoom - metrics.margins.left,
      y: (r.top - outerRect.top) / zoom - metrics.margins.top,
      width: r.width / zoom,
      height: r.height / zoom,
    }));
    const canonicalRects = mergeHighlightRectsByLine(rawCanonicalRects);

    const isMarkupTool = ['highlight', 'underline', 'strike', 'squiggly'].includes(activeTool);
    if (isMarkupTool) {
      const ann = createAnnotation('markup', {
        markupKind: activeTool,
        color: activeTool === 'highlight' ? toolStyle.color || '#ffe066' : toolStyle.color || '#e03131',
        opacity: activeTool === 'highlight' ? 0.42 : 0.92,
        rects: canonicalRects,
        selectedText,
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
      setPopoverState({ annId: ann.id, mode: null });
      sel.removeAllRanges();
    } else if (activeTool === 'select') {
      const firstRect = rawRects[0];
      onTextSelectionAction?.({
        pageId: page.id,
        selectedText,
        rects: canonicalRects,
        screenX: firstRect.left + firstRect.width / 2,
        screenY: firstRect.top - 10,
      });
    }
  }, [activeTool, toolStyle.color, zoom, metrics.margins.left, metrics.margins.top, page.id, authorName, onAddAnnotation, onSelectAnnotation, onTextSelectionAction]);

  // Unified Pointer Gesture for Moving or Resizing ANY annotation (never collides with page pointerdown!)
  const beginAnnotationGesture = useCallback(
    (ann, mode, e, corner = 'se') => {
      if (e.button !== 0) return;
      if (mode === 'move' && effectiveEditingId === ann.id) return;
      e.stopPropagation();
      e.preventDefault();
      onActivatePage?.(pageIndex);
      onSelectAnnotation?.(page.id, ann.id);

      const startX = e.clientX;
      const startY = e.clientY;
      const snapshotAnn = structuredClone(ann);
      const origBounds = getAnnotationBounds(snapshotAnn);
      let pushedHistory = false;
      didDragRef.current = false;

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / zoom;
        const dy = (ev.clientY - startY) / zoom;
        if (!pushedHistory && Math.hypot(dx, dy) < 1) return;

        const opts = { skipHistory: pushedHistory };
        pushedHistory = true;
        didDragRef.current = true;

        if (mode === 'move') {
          onUpdateAnnotation?.(page.id, ann.id, () => moveAnnotation(snapshotAnn, dx, dy), opts);
        } else if (mode === 'resize') {
          const nextBounds = computeResizedBounds(origBounds, corner, dx, dy);
          onUpdateAnnotation?.(page.id, ann.id, () => resizeAnnotationToBounds(snapshotAnn, origBounds, nextBounds), opts);
        } else if (mode === 'callout-anchor') {
          onUpdateAnnotation?.(
            page.id,
            ann.id,
            { anchorX: snapshotAnn.anchorX + dx, anchorY: snapshotAnn.anchorY + dy },
            opts
          );
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [effectiveEditingId, pageIndex, page.id, zoom, onActivatePage, onSelectAnnotation, onUpdateAnnotation]
  );

  // Page Canvas Pointer Down (Drawing, Shapes, Eraser, Select SVG items, Place Text/Sticky)
  const handleCanvasPointerDown = (e) => {
    if (e.button !== 0) return;
    onActivatePage?.(pageIndex);
    setPopoverState({ annId: null, mode: null });

    if (activeTool === 'pan') return;
    const pt = clientToCanonical(e.clientX, e.clientY);

    if (activeTool === 'select') {
      // Check SVG annotations: movable items drag; markups (highlight/underline/strike/squiggly) ONLY select!
      for (let i = annotations.length - 1; i >= 0; i--) {
        const ann = annotations[i];
        if (['drawing', 'ink', 'shape', 'redaction', 'link'].includes(ann.type) && hitTestAnnotation(ann, pt.x, pt.y, 7)) {
          if (ann.type === 'link' && (e.ctrlKey || e.metaKey)) {
            onNavigateLink?.(ann);
            return;
          }
          beginAnnotationGesture(ann, 'move', e);
          return;
        }
        if (ann.type === 'markup' && hitTestAnnotation(ann, pt.x, pt.y, 6)) {
          onSelectAnnotation?.(page.id, ann.id);
          return;
        }
      }
      onSelectAnnotation?.(page.id, null);
      return;
    }

    if (['highlight', 'underline', 'strike', 'squiggly'].includes(activeTool)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (activeTool === 'textbox' || activeTool === 'patch') {
      const isPatch = activeTool === 'patch';
      const ann = createAnnotation('textbox', {
        x: pt.x,
        y: pt.y,
        width: isPatch ? 180 : 210,
        height: isPatch ? 28 : 68,
        text: '',
        fontSize: toolStyle.fontSize || 12,
        color: isPatch ? '#111827' : toolStyle.color === '#ffe066' ? '#1e293b' : toolStyle.color || '#1e293b',
        backgroundColor: isPatch ? '#ffffff' : 'rgba(255,255,255,0.94)',
        borderColor: isPatch ? 'transparent' : '#cbd5e1',
        isPatch,
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
      setEditingAnnId(ann.id);
      return;
    }

    if (activeTool === 'sticky') {
      const ann = createAnnotation('sticky', {
        x: pt.x,
        y: pt.y,
        color: toolStyle.color || '#ffe066',
        title: 'Note',
        text: '',
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
      setOpenStickyId(ann.id);
      return;
    }

    if (activeTool === 'eraser') {
      drawStateRef.current = { mode: 'erase' };
      onEraseAtPoint?.(page.id, pt.x, pt.y);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'brush') {
      drawStateRef.current = {
        mode: 'ink',
        brush: activeTool === 'brush' ? 'highlighter' : 'pen',
        points: [pt],
      };
      updateLiveSvgPreview();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (['line', 'arrow', 'rect', 'ellipse', 'callout', 'redaction', 'link'].includes(activeTool)) {
      drawStateRef.current = {
        mode: activeTool,
        start: pt,
        current: pt,
        shift: e.shiftKey,
      };
      updateLiveSvgPreview();
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const updateLiveSvgPreview = () => {
    const st = drawStateRef.current;
    if (!st) return;

    if (st.mode === 'ink' && livePathRef.current) {
      livePathRef.current.setAttribute('d', pointsToSmoothSvgPath(st.points));
      livePathRef.current.setAttribute('stroke', toolStyle.color || '#0984e3');
      livePathRef.current.setAttribute(
        'stroke-width',
        String(st.brush === 'highlighter' ? toolStyle.brushWidth || 14 : toolStyle.strokeWidth || 2.2)
      );
      livePathRef.current.setAttribute('stroke-opacity', st.brush === 'highlighter' ? '0.35' : '1');
      livePathRef.current.style.display = 'block';
    } else if (liveShapeRef.current && st.start && st.current) {
      let { x: x2, y: y2 } = st.current;
      const { x: x1, y: y1 } = st.start;
      if (st.shift) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        if (st.mode === 'line' || st.mode === 'arrow') {
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          x2 = x1 + len * Math.cos(angle);
          y2 = y1 + len * Math.sin(angle);
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          x2 = x1 + Math.sign(dx || 1) * side;
          y2 = y1 + Math.sign(dy || 1) * side;
        }
      }
      st.snappedEnd = { x: x2, y: y2 };

      const el = liveShapeRef.current;
      el.style.display = 'block';
      if (st.mode === 'line' || st.mode === 'arrow' || st.mode === 'callout') {
        el.setAttribute('d', `M ${x1} ${y1} L ${x2} ${y2}`);
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', toolStyle.color || '#0984e3');
        el.setAttribute('stroke-width', String(toolStyle.strokeWidth || 2));
      } else {
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        el.setAttribute('d', `M ${rx} ${ry} H ${rx + rw} V ${ry + rh} H ${rx} Z`);
        el.setAttribute('fill', st.mode === 'redaction' ? 'rgba(0,0,0,0.72)' : 'rgba(9,132,227,0.08)');
        el.setAttribute('stroke', st.mode === 'redaction' ? '#000000' : toolStyle.color || '#0984e3');
        el.setAttribute('stroke-width', String(toolStyle.strokeWidth || 1.8));
      }
    }
  };

  const handleCanvasPointerMove = (e) => {
    const st = drawStateRef.current;
    if (!st) return;
    const pt = clientToCanonical(e.clientX, e.clientY);

    if (st.mode === 'ink') {
      const prev = st.points[st.points.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.5) {
        st.points.push(pt);
        updateLiveSvgPreview();
      }
    } else if (st.mode === 'erase') {
      onEraseAtPoint?.(page.id, pt.x, pt.y);
    } else if (st.start) {
      st.current = pt;
      st.shift = e.shiftKey;
      updateLiveSvgPreview();
    }
  };

  const handleCanvasPointerUp = (e) => {
    const st = drawStateRef.current;
    if (!st) return;
    drawStateRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);

    if (livePathRef.current) livePathRef.current.style.display = 'none';
    if (liveShapeRef.current) liveShapeRef.current.style.display = 'none';

    if (st.mode === 'ink' && st.points.length > 0) {
      const simplified = simplifyPoints(st.points, 0.85);
      const stroke = createDrawingStroke({
        brush: st.brush,
        color: toolStyle.color || '#0984e3',
        strokeWidth: st.brush === 'highlighter' ? toolStyle.brushWidth || 14 : toolStyle.strokeWidth || 2.2,
        opacity: st.brush === 'highlighter' ? 0.35 : 1,
        points: simplified,
      });
      const groupId = onCommitDrawingStroke?.(page.id, stroke, activeDrawingGroupRef.current);
      if (groupId) activeDrawingGroupRef.current = groupId;
    } else if (['line', 'arrow', 'rect', 'ellipse'].includes(st.mode)) {
      const end = st.snappedEnd || st.current;
      if (Math.hypot(end.x - st.start.x, end.y - st.start.y) < 3) return;
      const ann = createAnnotation('shape', {
        shapeKind: st.mode,
        x1: st.start.x,
        y1: st.start.y,
        x2: end.x,
        y2: end.y,
        color: toolStyle.color || '#0984e3',
        strokeWidth: toolStyle.strokeWidth || 2,
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
    } else if (st.mode === 'callout') {
      const side = sideNoteDefaultSide === 'left' ? 'left' : 'right';
      const nextMargins = { ...metrics.margins };
      if (side === 'right' && nextMargins.right < 190) {
        nextMargins.right = 200;
        onUpdatePageMargins?.(page.id, nextMargins);
      } else if (side === 'left' && nextMargins.left < 190) {
        nextMargins.left = 200;
        onUpdatePageMargins?.(page.id, nextMargins);
      }
      const cardX =
        side === 'right'
          ? metrics.contentWidth + 12
          : -Math.max(190, nextMargins.left) + 12;
      const ann = createAnnotation('callout', {
        anchorX: st.start.x,
        anchorY: st.start.y,
        anchorRects: [{ x: st.start.x - 4, y: st.start.y - 6, width: 8, height: 14 }],
        side,
        anchorStyle: sideNoteAnchor || 'bar',
        x: cardX,
        y: Math.max(8, st.start.y - 12),
        width: 176,
        height: 76,
        color: toolStyle.color === '#ffe066' ? '#0984e3' : toolStyle.color || '#0984e3',
        text: '',
        fontSize: toolStyle.fontSize || 11,
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
      setEditingAnnId(ann.id);
    } else if (st.mode === 'redaction') {
      const end = st.snappedEnd || st.current;
      const ann = createAnnotation('redaction', {
        x: Math.min(st.start.x, end.x),
        y: Math.min(st.start.y, end.y),
        width: Math.max(20, Math.abs(end.x - st.start.x)),
        height: Math.max(12, Math.abs(end.y - st.start.y)),
        style: 'blackout',
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
    } else if (st.mode === 'link') {
      const end = st.snappedEnd || st.current;
      const ann = createAnnotation('link', {
        x: Math.min(st.start.x, end.x),
        y: Math.min(st.start.y, end.y),
        width: Math.max(60, Math.abs(end.x - st.start.x)),
        height: Math.max(18, Math.abs(end.y - st.start.y)),
        linkType: 'url',
        url: 'https://',
        label: 'Link',
        color: '#0984e3',
        author: authorName,
      });
      onAddAnnotation(page.id, ann);
      onSelectAnnotation?.(page.id, ann.id);
      setPopoverState({ annId: ann.id, mode: 'link' });
    }
  };

  // Interactive 4-Sided Margin Edge Dragging (uses pointer events consistently!)
  const startMarginDrag = (side, e) => {
    e.preventDefault();
    e.stopPropagation();
    onActivatePage?.(pageIndex);
    setDragMarginSide(side);
    const startX = e.clientX;
    const startY = e.clientY;
    const startVal = metrics.margins[side];

    const onMove = (ev) => {
      let deltaPx = 0;
      if (side === 'right') deltaPx = ev.clientX - startX;
      else if (side === 'left') deltaPx = startX - ev.clientX;
      else if (side === 'bottom') deltaPx = ev.clientY - startY;
      else if (side === 'top') deltaPx = startY - ev.clientY;
      const nextPt = Math.max(0, Math.min(480, Math.round(startVal + deltaPx / zoom)));
      onUpdatePageMargins?.(page.id, { ...metrics.margins, [side]: nextPt }, { skipHistory: true });
    };

    const onUp = () => {
      setDragMarginSide(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (!isVisible) {
    return (
      <div
        ref={outerRef}
        data-page-id={page.id}
        data-page-index={pageIndex}
        className={`pdf-page-outer ${isActivePage ? 'active-page' : ''}`}
        style={{ width: totalPxW, height: totalPxH, background: page.marginBg || '#fbfbf9' }}
      >
        <div className="pdf-page-badge">{pageIndex + 1}</div>
      </div>
    );
  }

  const filterClass =
    paperFilter === 'sepia'
      ? 'pdf-paper-filter-sepia'
      : paperFilter === 'smart-dark'
        ? 'pdf-paper-filter-smart-dark'
        : '';

  const svgInteractive = !['select', 'pan', 'highlight', 'underline', 'strike', 'squiggly'].includes(activeTool);
  const textSelectable = ['select', 'highlight', 'underline', 'strike', 'squiggly'].includes(activeTool);
  const cursorStyle = activeTool === 'pan' ? 'grab' : svgInteractive ? 'crosshair' : 'default';

  const hasExtendedMargins =
    metrics.margins.top > 0 || metrics.margins.right > 0 || metrics.margins.bottom > 0 || metrics.margins.left > 0;

  const selectedAnn = annotations.find((a) => a.id === selectedAnnotationId) || null;
  const selectedBounds = selectedAnn ? getAnnotationBounds(selectedAnn) : null;
  const isSvgResizableSelected =
    selectedAnn && ['drawing', 'ink', 'shape', 'redaction', 'link'].includes(selectedAnn.type);
  const isSelfNoteType = Boolean(selectedAnn && ['sticky', 'textbox', 'callout'].includes(selectedAnn.type));
  const activePopoverMode =
    selectedAnn && popoverState.annId === selectedAnn.id ? popoverState.mode : null;
  const hasExistingComment = Boolean(selectedAnn?.note?.trim() || (selectedAnn?.comments || []).length > 0);
  const selectedReplyCount = (selectedAnn?.comments || []).length;

  const togglePopoverMode = (mode) => {
    if (!selectedAnn) return;
    const nextMode = activePopoverMode === mode ? null : mode;
    if (nextMode === 'comment') setCommentDraft(selectedAnn.note || '');
    if (nextMode === 'reply') setReplyDraft('');
    if (nextMode && openStickyId) setOpenStickyId(null);
    setPopoverState({ annId: selectedAnn.id, mode: nextMode });
  };

  const submitComment = () => {
    if (!selectedAnn) return;
    onUpdateAnnotation?.(page.id, selectedAnn.id, { note: commentDraft.trim() });
    setPopoverState({ annId: selectedAnn.id, mode: null });
  };

  const toggleSideNoteSide = (ann) => {
    const nextSide = ann.side === 'left' ? 'right' : 'left';
    const nextMargins = { ...metrics.margins };
    if (nextSide === 'right' && nextMargins.right < 190) {
      nextMargins.right = 200;
      onUpdatePageMargins?.(page.id, nextMargins);
    } else if (nextSide === 'left' && nextMargins.left < 190) {
      nextMargins.left = 200;
      onUpdatePageMargins?.(page.id, nextMargins);
    }
    const nextX =
      nextSide === 'right'
        ? metrics.contentWidth + 12
        : -Math.max(190, nextMargins.left) + 12;
    const rects = ann.anchorRects || [];
    const nextAnchorX = rects.length
      ? nextSide === 'right'
        ? Math.max(...rects.map((r) => r.x + r.width))
        : Math.min(...rects.map((r) => r.x))
      : ann.anchorX;
    onUpdateAnnotation?.(page.id, ann.id, { side: nextSide, x: nextX, anchorX: nextAnchorX });
  };

  const addReplyToSelected = () => {
    const text = replyDraft.trim();
    if (!text || !selectedAnn) return;
    onUpdateAnnotation?.(page.id, selectedAnn.id, {
      comments: [...(selectedAnn.comments || []), { id: createId('cmt'), author: authorName || 'You', text }],
    });
    setReplyDraft('');
  };

  return (
    <div
      ref={outerRef}
      data-page-id={page.id}
      data-page-index={pageIndex}
      className={`pdf-page-outer ${isActivePage ? 'active-page' : ''}`}
      style={{
        width: totalPxW,
        height: totalPxH,
        background: page.marginBg || '#fbfbf9',
        cursor: cursorStyle,
      }}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
    >
      {/* Minimal Page Number */}
      <div className="pdf-page-badge">{pageIndex + 1}</div>

      {/* Small Page Corner Button (Margins, Summary, Tags, Rotate, Crop & Page Actions) */}
      <button
        type="button"
        className={`pdf-page-corner-btn ${isActivePage ? 'is-active' : ''}`}
        title={`Page ${pageIndex + 1} — Margins, Summary, Crop & Actions`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onActivatePage?.(pageIndex);
          onOpenPageOptions?.(pageIndex);
        }}
      >
        {page.bookmarked && <Bookmark size={11} fill="#f59e0b" color="#f59e0b" />}
        <SlidersHorizontal size={12} />
      </button>

      {/* 4-Sided Margin Guide Rules */}
      {hasExtendedMargins && (
        <svg
          width={totalPxW}
          height={totalPxH}
          viewBox={`${-metrics.margins.left} ${-metrics.margins.top} ${metrics.totalWidth} ${metrics.totalHeight}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }}
        >
          {page.marginRule === 'lined' && (
            <g stroke="#d8dee9" strokeWidth="0.6">
              {metrics.margins.left >= 40 &&
                Array.from({ length: Math.floor(metrics.contentHeight / 22) }, (_, i) => (
                  <line key={`ml_${i}`} x1={-metrics.margins.left + 10} x2={-10} y1={24 + i * 22} y2={24 + i * 22} />
                ))}
              {metrics.margins.right >= 40 &&
                Array.from({ length: Math.floor(metrics.contentHeight / 22) }, (_, i) => (
                  <line
                    key={`mr_${i}`}
                    x1={metrics.contentWidth + 10}
                    x2={metrics.contentWidth + metrics.margins.right - 10}
                    y1={24 + i * 22}
                    y2={24 + i * 22}
                  />
                ))}
            </g>
          )}
          {page.marginRule === 'dot' && (
            <g fill="#cbd5e1">
              {metrics.margins.right >= 40 &&
                Array.from({ length: Math.floor((metrics.margins.right - 20) / 16) }, (_, cx) =>
                  Array.from({ length: Math.floor((metrics.contentHeight - 20) / 16) }, (_, cy) => (
                    <circle key={`dr_${cx}_${cy}`} cx={metrics.contentWidth + 14 + cx * 16} cy={16 + cy * 16} r="0.9" />
                  ))
                )}
              {metrics.margins.left >= 40 &&
                Array.from({ length: Math.floor((metrics.margins.left - 20) / 16) }, (_, cx) =>
                  Array.from({ length: Math.floor((metrics.contentHeight - 20) / 16) }, (_, cy) => (
                    <circle key={`dl_${cx}_${cy}`} cx={-metrics.margins.left + 14 + cx * 16} cy={16 + cy * 16} r="0.9" />
                  ))
                )}
            </g>
          )}
          <rect
            x={0}
            y={0}
            width={metrics.contentWidth}
            height={metrics.contentHeight}
            fill="#ffffff"
            stroke="#cbd5e1"
            strokeWidth="0.9"
            strokeDasharray="4 3"
          />
        </svg>
      )}

      {/* PDF Canvas or Note Page Template */}
      {page.kind === 'pdf' ? (
        <canvas
          ref={canvasRef}
          className={filterClass}
          style={{
            position: 'absolute',
            left: Math.round(metrics.margins.left * zoom),
            top: Math.round(metrics.margins.top * zoom),
            width: contentPxW,
            height: contentPxH,
            pointerEvents: 'none',
            zIndex: 2,
          }}
        />
      ) : (
        <NotePageBackground
          template={page.template || 'blank'}
          width={metrics.contentWidth}
          height={metrics.contentHeight}
          leftPx={Math.round(metrics.margins.left * zoom)}
          topPx={Math.round(metrics.margins.top * zoom)}
          widthPx={contentPxW}
          heightPx={contentPxH}
          filterClass={filterClass}
        />
      )}

      {/* Selectable PDF Text Layer */}
      {page.kind === 'pdf' && textItems.length > 0 && (
        <div
          className={`pdf-text-layer ${textSelectable ? 'selectable' : ''}`}
          style={{
            left: Math.round(metrics.margins.left * zoom),
            top: Math.round(metrics.margins.top * zoom),
            width: contentPxW,
            height: contentPxH,
            zIndex: textSelectable ? 12 : 4,
          }}
          onMouseUp={handleTextMouseUp}
        >
          {textItems.map((it, idx) => (
            <span
              key={idx}
              className="pdf-text-span"
              style={{
                left: (it.rect.x - (metrics.crop.left || 0)) * zoom,
                top: (it.rect.y - (metrics.crop.top || 0)) * zoom,
                fontSize: Math.max(6, it.fontSize * zoom),
                width: Math.max(4, it.rect.width * zoom),
                height: Math.max(8, it.rect.height * zoom),
              }}
            >
              {it.str}
            </span>
          ))}
        </div>
      )}

      {/* Vector SVG Annotation Overlay */}
      <svg
        width={totalPxW}
        height={totalPxH}
        viewBox={`${-metrics.margins.left} ${-metrics.margins.top} ${metrics.totalWidth} ${metrics.totalHeight}`}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 15,
          overflow: 'visible',
        }}
      >
        <defs>
          <marker id={`arrow_${page.id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="context-stroke" />
          </marker>
        </defs>

        {searchHighlights.map((r, i) => (
          <rect
            key={`sh_${i}`}
            x={r.x - (metrics.crop.left || 0)}
            y={r.y - (metrics.crop.top || 0)}
            width={r.width}
            height={r.height}
            fill="#ff922b"
            fillOpacity="0.42"
            stroke="#e8590c"
            strokeWidth="0.8"
            rx="1.5"
          />
        ))}

        {annotations.map((ann) => {
          const isSel = ann.id === selectedAnnotationId;

          if (ann.type === 'markup') {
            return (
              <g key={ann.id}>
                {(ann.rects || []).map((r, ri) => {
                  if (ann.markupKind === 'highlight' || !ann.markupKind) {
                    return (
                      <rect
                        key={ri}
                        x={r.x}
                        y={r.y}
                        width={r.width}
                        height={r.height}
                        fill={ann.color || '#ffe066'}
                        fillOpacity={ann.opacity ?? 0.42}
                        stroke={isSel ? 'var(--accent-color)' : 'none'}
                        strokeWidth={isSel ? 1 : 0}
                        rx="1.5"
                      />
                    );
                  }
                  if (ann.markupKind === 'underline') {
                    return (
                      <line
                        key={ri}
                        x1={r.x}
                        y1={r.y + r.height - 1}
                        x2={r.x + r.width}
                        y2={r.y + r.height - 1}
                        stroke={ann.color || '#e03131'}
                        strokeWidth="1.6"
                        strokeOpacity={ann.opacity ?? 0.9}
                      />
                    );
                  }
                  if (ann.markupKind === 'strike') {
                    return (
                      <line
                        key={ri}
                        x1={r.x}
                        y1={r.y + r.height * 0.5}
                        x2={r.x + r.width}
                        y2={r.y + r.height * 0.5}
                        stroke={ann.color || '#e03131'}
                        strokeWidth="1.5"
                        strokeOpacity={ann.opacity ?? 0.9}
                      />
                    );
                  }
                  if (ann.markupKind === 'squiggly') {
                    return (
                      <path
                        key={ri}
                        d={rectToSquigglyPath(r)}
                        fill="none"
                        stroke={ann.color || '#e03131'}
                        strokeWidth="1.3"
                        strokeOpacity={ann.opacity ?? 0.9}
                      />
                    );
                  }
                  return null;
                })}
              </g>
            );
          }

          if (ann.type === 'drawing') {
            return (
              <g key={ann.id}>
                {(ann.strokes || []).map((s, si) => (
                  <path
                    key={s.id || si}
                    d={pointsToSmoothSvgPath(s.points)}
                    fill="none"
                    stroke={s.color || ann.color || '#0984e3'}
                    strokeWidth={s.strokeWidth || ann.strokeWidth || 2}
                    strokeOpacity={s.opacity ?? ann.opacity ?? 1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </g>
            );
          }

          if (ann.type === 'ink') {
            return (
              <path
                key={ann.id}
                d={pointsToSmoothSvgPath(ann.points)}
                fill="none"
                stroke={ann.color || '#0984e3'}
                strokeWidth={ann.strokeWidth || 2}
                strokeOpacity={ann.opacity ?? 1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          }

          if (ann.type === 'shape') {
            const common = {
              stroke: ann.color || '#0984e3',
              strokeWidth: ann.strokeWidth || 2,
              strokeOpacity: ann.opacity ?? 1,
              fill: ann.fillColor || 'none',
            };
            if (ann.shapeKind === 'line' || ann.shapeKind === 'arrow') {
              return (
                <line
                  key={ann.id}
                  x1={ann.x1}
                  y1={ann.y1}
                  x2={ann.x2}
                  y2={ann.y2}
                  {...common}
                  markerEnd={ann.shapeKind === 'arrow' ? `url(#arrow_${page.id})` : undefined}
                />
              );
            }
            if (ann.shapeKind === 'rect') {
              return (
                <rect
                  key={ann.id}
                  x={Math.min(ann.x1, ann.x2)}
                  y={Math.min(ann.y1, ann.y2)}
                  width={Math.abs(ann.x2 - ann.x1)}
                  height={Math.abs(ann.y2 - ann.y1)}
                  {...common}
                />
              );
            }
            if (ann.shapeKind === 'ellipse') {
              return (
                <ellipse
                  key={ann.id}
                  cx={(ann.x1 + ann.x2) / 2}
                  cy={(ann.y1 + ann.y2) / 2}
                  rx={Math.abs(ann.x2 - ann.x1) / 2}
                  ry={Math.abs(ann.y2 - ann.y1) / 2}
                  {...common}
                />
              );
            }
          }

          if (ann.type === 'callout') {
            const anchorStyle = ann.anchorStyle || sideNoteAnchor || 'bar';
            const rects = ann.anchorRects || [];
            const col = ann.color || '#0984e3';
            if (rects.length > 0) {
              const minY = Math.min(...rects.map((r) => r.y));
              const maxBottom = Math.max(...rects.map((r) => r.y + r.height));
              const minX = Math.min(...rects.map((r) => r.x));
              const maxRight = Math.max(...rects.map((r) => r.x + r.width));
              const barX = ann.side === 'left' ? minX - 4 : maxRight + 4;
              return (
                <g key={ann.id}>
                  {anchorStyle === 'bar' && (
                    <line
                      x1={barX}
                      y1={minY}
                      x2={barX}
                      y2={maxBottom}
                      stroke={col}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                  )}
                  {anchorStyle === 'highlight' &&
                    rects.map((r, ri) => (
                      <rect key={ri} x={r.x} y={r.y} width={r.width} height={r.height} fill={col} fillOpacity="0.22" rx="1.5" />
                    ))}
                  {anchorStyle === 'underline' &&
                    rects.map((r, ri) => (
                      <line key={ri} x1={r.x} y1={r.y + r.height - 1} x2={r.x + r.width} y2={r.y + r.height - 1} stroke={col} strokeWidth="1.5" />
                    ))}
                </g>
              );
            }
            const startX =
              ann.anchorX < ann.x ? ann.x : ann.anchorX > ann.x + ann.width ? ann.x + ann.width : ann.x + ann.width / 2;
            const startY = ann.y + ann.height / 2;
            return (
              <line
                key={ann.id}
                x1={startX}
                y1={startY}
                x2={ann.anchorX}
                y2={ann.anchorY}
                stroke={col}
                strokeWidth="1.4"
                strokeDasharray="3 2"
              />
            );
          }

          if (ann.type === 'redaction') {
            return (
              <g key={ann.id}>
                <rect
                  x={ann.x}
                  y={ann.y}
                  width={ann.width}
                  height={ann.height}
                  fill={ann.style === 'whiteout' ? '#ffffff' : '#000000'}
                  stroke={ann.style === 'whiteout' ? '#cbd5e1' : 'none'}
                  strokeWidth="0.6"
                />
                {ann.label && ann.style !== 'whiteout' && (
                  <text
                    x={ann.x + 5}
                    y={ann.y + ann.height / 2 + 3}
                    fill="#ffffff"
                    fontSize={Math.min(10, Math.max(7, ann.height * 0.45))}
                    fontWeight="700"
                    fontFamily="Inter, sans-serif"
                  >
                    {ann.label}
                  </text>
                )}
              </g>
            );
          }

          if (ann.type === 'link') {
            return (
              <g key={ann.id}>
                <rect
                  x={ann.x}
                  y={ann.y}
                  width={ann.width}
                  height={ann.height}
                  fill="rgba(9, 132, 227, 0.08)"
                  stroke={ann.color || '#0984e3'}
                  strokeWidth="0.8"
                  strokeDasharray="3 2"
                  rx="2"
                />
                {ann.label && (
                  <text x={ann.x + 4} y={ann.y + ann.height * 0.68} fill={ann.color || '#0984e3'} fontSize="10" fontFamily="Inter, sans-serif">
                    {ann.label}
                  </text>
                )}
              </g>
            );
          }

          return null;
        })}

        <path ref={livePathRef} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'none' }} />
        <path ref={liveShapeRef} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'none' }} />
      </svg>

      {/* Interactive Selection Box + 4 Corner Resize Handles for SVG Items (Drawing Groups, Shapes, Redactions, Links) */}
      {isSvgResizableSelected && selectedBounds && (
        <div
          className="ann-selection-frame"
          style={{
            left: (selectedBounds.x + metrics.margins.left) * zoom,
            top: (selectedBounds.y + metrics.margins.top) * zoom,
            width: Math.max(18, selectedBounds.width * zoom),
            height: Math.max(18, selectedBounds.height * zoom),
          }}
          onPointerDown={(e) => beginAnnotationGesture(selectedAnn, 'move', e)}
        >
          {CORNER_HANDLES.map((h) => (
            <div
              key={h.id}
              className="ann-resize-handle"
              style={{ ...h.style, cursor: h.cursor }}
              onPointerDown={(e) => beginAnnotationGesture(selectedAnn, 'resize', e, h.id)}
              title="Resize"
            />
          ))}
        </div>
      )}

      {/* Draggable Callout Arrow Tip Handle only for legacy arrow callouts without anchorRects */}
      {selectedAnn?.type === 'callout' && !(selectedAnn.anchorRects?.length > 0) && (
        <div
          className="ann-anchor-handle"
          style={{
            left: (selectedAnn.anchorX + metrics.margins.left) * zoom,
            top: (selectedAnn.anchorY + metrics.margins.top) * zoom,
          }}
          onPointerDown={(e) => beginAnnotationGesture(selectedAnn, 'callout-anchor', e)}
          title="Move arrow tip"
        />
      )}

      {/* Rich DOM Overlays: Text/LaTeX Boxes, Comfortable Side Note Cards, Images, Sticky Pins */}
      {annotations.map((ann) => {
        const isSel = ann.id === selectedAnnotationId;

        if (ann.type === 'callout') {
          const isEditing = effectiveEditingId === ann.id;
          const cardTag = studyTags.find((t) => t.id === ann.tagId);
          return (
            <div
              key={ann.id}
              className={`ann-sidenote-card ${isSel ? 'selected' : ''}`}
              style={{
                left: (ann.x + metrics.margins.left) * zoom,
                top: (ann.y + metrics.margins.top) * zoom,
                width: ann.width * zoom,
                minHeight: ann.height * zoom,
                fontSize: (ann.fontSize || 11.5) * zoom,
                borderLeft: ann.side !== 'left' ? `3px solid ${ann.color || '#0984e3'}` : undefined,
                borderRight: ann.side === 'left' ? `3px solid ${ann.color || '#0984e3'}` : undefined,
              }}
              onPointerDown={(e) => beginAnnotationGesture(ann, 'move', e)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation?.(page.id, ann.id);
                setPopoverState({ annId: null, mode: null });
                setEditingAnnId(ann.id);
              }}
            >
              {ann.selectedText && (
                <div className="ann-sidenote-quote" style={{ borderColor: ann.color || '#0984e3' }}>
                  "{normalizePdfText(ann.selectedText, { collapseWhitespace: true })}"
                </div>
              )}

              {isEditing ? (
                <div
                  className="comment-composer-box"
                  style={{ padding: '6px 7px', gap: 5 }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <textarea
                    autoFocus
                    rows={3}
                    className="ann-textbox-editor"
                    style={{ minHeight: Math.max(40, (ann.height - 46) * zoom), width: '100%' }}
                    value={ann.text || ''}
                    placeholder="Write note..."
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateAnnotation?.(page.id, ann.id, { text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                        e.preventDefault();
                        finishTextEditing(ann);
                      }
                    }}
                  />
                  <div className="comment-composer-footer" style={{ paddingTop: 5 }}>
                    <TagPickerButton
                      tagId={ann.tagId}
                      studyTags={studyTags}
                      onChange={(tagId) => onUpdateAnnotation?.(page.id, ann.id, { tagId })}
                      align="left"
                    />
                    <button
                      type="button"
                      className="btn-primary-compact"
                      style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      onClick={() => finishTextEditing(ann)}
                      title="Save (Ctrl+Enter)"
                    >
                      <Send size={11} />
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  style={{ width: '100%', lineHeight: 1.45, textDecoration: ann.resolved ? 'line-through' : 'none', opacity: ann.resolved ? 0.68 : 1 }}
                  dangerouslySetInnerHTML={{
                    __html: ann.text
                      ? renderTextWithLatexHtml(ann.text)
                      : '<span style="opacity:0.4;font-style:italic">Double-click to edit</span>',
                  }}
                />
              )}

              {cardTag && !isEditing && (
                <span
                  style={{
                    alignSelf: 'flex-start',
                    padding: '1px 6px',
                    borderRadius: 10,
                    fontSize: '0.68em',
                    fontWeight: 700,
                    background: `${cardTag.color}22`,
                    color: cardTag.color,
                  }}
                >
                  {cardTag.label}
                </span>
              )}

              {!isEditing && (ann.comments || []).length > 0 && (
                <div className="ann-sidenote-replies">
                  {ann.comments.map((c) => (
                    <div key={c.id} className="ann-sidenote-reply-line">
                      <strong style={{ color: 'var(--accent-color)' }}>{c.author}:</strong> {c.text}
                    </div>
                  ))}
                </div>
              )}

              {isSel &&
                !isEditing &&
                CORNER_HANDLES.map((h) => (
                  <div
                    key={h.id}
                    className="ann-resize-handle"
                    style={{ ...h.style, cursor: h.cursor }}
                    onPointerDown={(e) => beginAnnotationGesture(ann, 'resize', e, h.id)}
                    title="Resize"
                  />
                ))}
            </div>
          );
        }

        if (ann.type === 'textbox') {
          const isEditing = effectiveEditingId === ann.id;
          const fontFam =
            ann.fontFamily === 'serif'
              ? 'Georgia, "Times New Roman", serif'
              : ann.fontFamily === 'mono'
                ? 'var(--font-mono)'
                : 'var(--font-sans)';
          const placeholderText = ann.isPatch ? 'Edit text...' : 'Type or $LaTeX$';
          return (
            <div
              key={ann.id}
              className={`ann-textbox-overlay ${isSel ? 'selected' : ''}`}
              style={{
                left: (ann.x + metrics.margins.left) * zoom,
                top: (ann.y + metrics.margins.top) * zoom,
                width: ann.width * zoom,
                height: ann.height * zoom,
                fontSize: (ann.fontSize || 12) * zoom,
                fontFamily: fontFam,
                fontWeight: ann.bold ? 700 : 400,
                fontStyle: ann.italic ? 'italic' : 'normal',
                color: ann.color || '#1e293b',
                background: ann.backgroundColor || 'rgba(255,255,255,0.94)',
                border:
                  ann.borderColor && ann.borderColor !== 'transparent'
                    ? `1px solid ${ann.borderColor}`
                    : isSel
                      ? '1px dashed var(--accent-color)'
                      : 'none',
              }}
              onPointerDown={(e) => beginAnnotationGesture(ann, 'move', e)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation?.(page.id, ann.id);
                setPopoverState({ annId: null, mode: null });
                setEditingAnnId(ann.id);
              }}
            >
              <div className="ann-textbox-inner">
                {isEditing ? (
                  <textarea
                    autoFocus
                    className="ann-textbox-editor"
                    value={ann.text || ''}
                    placeholder={placeholderText}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateAnnotation?.(page.id, ann.id, { text: e.target.value })}
                    onBlur={() => finishTextEditing(ann)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                        e.preventDefault();
                        finishTextEditing(ann);
                      }
                    }}
                  />
                ) : (
                  <div
                    style={{ width: '100%', height: '100%' }}
                    dangerouslySetInnerHTML={{
                      __html: ann.text
                        ? renderTextWithLatexHtml(ann.text)
                        : `<span style="opacity:0.4;font-style:italic">${placeholderText}</span>`,
                    }}
                  />
                )}
              </div>

              {isSel &&
                !isEditing &&
                CORNER_HANDLES.map((h) => (
                  <div
                    key={h.id}
                    className="ann-resize-handle"
                    style={{ ...h.style, cursor: h.cursor }}
                    onPointerDown={(e) => beginAnnotationGesture(ann, 'resize', e, h.id)}
                    title="Resize"
                  />
                ))}
            </div>
          );
        }

        if (ann.type === 'image') {
          return (
            <div
              key={ann.id}
              style={{
                position: 'absolute',
                left: (ann.x + metrics.margins.left) * zoom,
                top: (ann.y + metrics.margins.top) * zoom,
                width: ann.width * zoom,
                height: ann.height * zoom,
                zIndex: 24,
                cursor: 'move',
                outline: isSel ? '2px solid var(--accent-color)' : 'none',
              }}
              onPointerDown={(e) => beginAnnotationGesture(ann, 'move', e)}
            >
              <img
                src={ann.dataUrl}
                alt={ann.isSignature ? 'Signature' : 'Image'}
                draggable={false}
                style={{ width: '100%', height: '100%', objectFit: 'contain', opacity: ann.opacity ?? 1, display: 'block' }}
              />
              {isSel &&
                CORNER_HANDLES.map((h) => (
                  <div
                    key={h.id}
                    className="ann-resize-handle"
                    style={{ ...h.style, cursor: h.cursor }}
                    onPointerDown={(e) => beginAnnotationGesture(ann, 'resize', e, h.id)}
                    title="Resize"
                  />
                ))}
            </div>
          );
        }

        if (ann.type === 'sticky') {
          const isOpen = openStickyId === ann.id;
          return (
            <div
              key={ann.id}
              className={`ann-sticky-pin ${isSel ? 'selected' : ''}`}
              style={{
                left: (ann.x + metrics.margins.left) * zoom,
                top: (ann.y + metrics.margins.top) * zoom,
                background: ann.color || '#ffe066',
                color: '#1e293b',
                opacity: ann.resolved ? 0.68 : 1,
              }}
              onPointerDown={(e) => beginAnnotationGesture(ann, 'move', e)}
              onClick={(e) => {
                e.stopPropagation();
                if (didDragRef.current) {
                  didDragRef.current = false;
                  return;
                }
                onSelectAnnotation?.(page.id, ann.id);
                setPopoverState({ annId: null, mode: null });
                if (isOpen) closeStickyAndCleanup(ann.id);
                else setOpenStickyId(ann.id);
              }}
              title={ann.title || 'Sticky Note'}
            >
              <StickyNote size={13} />
              {isOpen && (
                <div
                  className="ann-sticky-popover"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <input
                      value={ann.title || ''}
                      onChange={(e) => onUpdateAnnotation?.(page.id, ann.id, { title: e.target.value })}
                      placeholder="Title"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        color: 'var(--text-primary)',
                        outline: 'none',
                        flex: 1,
                      }}
                    />
                    <button className="btn-icon small" onClick={() => closeStickyAndCleanup(ann.id)} style={{ padding: 2 }}>
                      <X size={13} />
                    </button>
                  </div>
                  <div className="comment-composer-box">
                    <textarea
                      autoFocus
                      rows={3}
                      className="comment-composer-textarea"
                      value={ann.text || ''}
                      placeholder="Write note..."
                      onChange={(e) => onUpdateAnnotation?.(page.id, ann.id, { text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                          e.preventDefault();
                          closeStickyAndCleanup(ann.id);
                        }
                      }}
                    />
                    <div className="comment-composer-footer">
                      <TagPickerButton
                        tagId={ann.tagId}
                        studyTags={studyTags}
                        onChange={(tagId) => onUpdateAnnotation?.(page.id, ann.id, { tagId })}
                        align="left"
                      />
                      <button
                        type="button"
                        className="btn-primary-compact"
                        style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                        onClick={() => closeStickyAndCleanup(ann.id)}
                        title="Save (Ctrl+Enter)"
                      >
                        <Send size={11} />
                      </button>
                    </div>
                  </div>
                  {(ann.comments || []).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
                      {ann.comments.map((c) => (
                        <div key={c.id} className="ann-reply-bubble">
                          <strong style={{ color: 'var(--accent-color)' }}>{c.author}:</strong> {c.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }

        return null;
      })}

      {/* Compact Floating Quick-Properties Pill for Selected Annotation */}
      {selectedAnn && selectedBounds && effectiveEditingId !== selectedAnn.id && (
        <div
          className="ann-floating-bar"
          style={{
            left: Math.max(6, Math.min(totalPxW - 280, (selectedBounds.x + metrics.margins.left) * zoom)),
            top: Math.max(6, (selectedBounds.y + metrics.margins.top) * zoom - 38),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Compact Single Color Button */}
          {selectedAnn.type !== 'image' && selectedAnn.type !== 'redaction' && (
            <ColorPickerButton
              color={selectedAnn.color || '#ffe066'}
              onChange={(c) => onUpdateAnnotation?.(page.id, selectedAnn.id, { color: c })}
              size={18}
              align="left"
            />
          )}

          {selectedAnn.type === 'callout' && (
            <button
              type="button"
              className="tool-btn"
              style={{ height: 22, padding: '0 6px' }}
              onClick={() => toggleSideNoteSide(selectedAnn)}
              title={selectedAnn.side === 'left' ? 'Move to right margin' : 'Move to left margin'}
            >
              <ArrowLeftRight size={12} />
            </button>
          )}

          {selectedAnn.type === 'textbox' && (
            <>
              <button
                type="button"
                className={`tool-btn ${selectedAnn.bold ? 'active' : ''}`}
                style={{ height: 22, padding: '0 5px' }}
                onClick={() => onUpdateAnnotation?.(page.id, selectedAnn.id, { bold: !selectedAnn.bold })}
                title="Bold"
              >
                <Bold size={12} />
              </button>
              <button
                type="button"
                className={`tool-btn ${selectedAnn.italic ? 'active' : ''}`}
                style={{ height: 22, padding: '0 5px' }}
                onClick={() => onUpdateAnnotation?.(page.id, selectedAnn.id, { italic: !selectedAnn.italic })}
                title="Italic"
              >
                <Italic size={12} />
              </button>
              <button
                type="button"
                className="tool-btn"
                style={{ height: 22, padding: '0 5px' }}
                onClick={() => {
                  onUpdateAnnotation?.(page.id, selectedAnn.id, { text: (selectedAnn.text || '') + ' $E=mc^2$' });
                  setEditingAnnId(selectedAnn.id);
                }}
                title="Insert LaTeX"
              >
                <Sigma size={12} />
              </button>
            </>
          )}

          {selectedAnn.type === 'redaction' && (
            <button
              type="button"
              className="tool-btn"
              style={{ height: 22, padding: '0 6px', fontSize: '0.7rem' }}
              onClick={() =>
                onUpdateAnnotation?.(page.id, selectedAnn.id, {
                  style: selectedAnn.style === 'whiteout' ? 'blackout' : 'whiteout',
                })
              }
            >
              {selectedAnn.style === 'whiteout' ? 'Whiteout' : 'Blackout'}
            </button>
          )}

          {selectedAnn.type === 'link' && (
            <>
              <button
                type="button"
                className="tool-btn"
                style={{ height: 22, padding: '0 6px', fontSize: '0.7rem', color: 'var(--accent-color)' }}
                onClick={() => onNavigateLink?.(selectedAnn)}
                title={selectedAnn.linkType === 'page' ? `Go to page ${(selectedAnn.targetPageIndex || 0) + 1}` : selectedAnn.url || 'Open link'}
              >
                {selectedAnn.linkType === 'page' ? <CornerDownRight size={11} /> : <ExternalLink size={11} />}
              </button>
              <button
                type="button"
                className={`tool-btn ${activePopoverMode === 'link' ? 'active' : ''}`}
                style={{ height: 22, padding: '0 5px' }}
                onClick={() => togglePopoverMode('link')}
                title="Edit link"
              >
                <Link2 size={12} />
              </button>
            </>
          )}

          {/* Self-contained notes (Sticky, Text, Cover & Edit Text, Side Notes): Tag + Reply ONLY (no Comment button) */}
          {isSelfNoteType ? (
            <>
              <TagPickerButton
                tagId={selectedAnn.tagId}
                studyTags={studyTags}
                onChange={(tagId) => onUpdateAnnotation?.(page.id, selectedAnn.id, { tagId })}
                align="left"
              />
              <button
                type="button"
                className={`tool-btn floating-action-reply ${activePopoverMode === 'reply' ? 'active' : ''}`}
                style={{ height: 22, padding: '0 5px' }}
                onClick={() => togglePopoverMode('reply')}
                title={selectedReplyCount > 0 ? `Replies (${selectedReplyCount})` : 'Reply'}
              >
                <Reply size={12} />
                {selectedReplyCount > 0 && <span className="floating-reply-count">{selectedReplyCount}</span>}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={`tool-btn ${activePopoverMode === 'comment' || hasExistingComment ? 'active' : ''}`}
              style={{ height: 22, padding: '0 5px' }}
              onClick={() => togglePopoverMode('comment')}
              title="Comment"
            >
              <MessageSquare size={12} />
            </button>
          )}

          <button
            type="button"
            className={`tool-btn floating-action-done ${selectedAnn.resolved ? 'is-resolved' : ''}`}
            style={{ height: 22, padding: '0 5px' }}
            onClick={() => onUpdateAnnotation?.(page.id, selectedAnn.id, { resolved: !selectedAnn.resolved })}
            title={selectedAnn.resolved ? 'Mark undone' : 'Mark done'}
          >
            <Check size={12} />
          </button>

          <button
            type="button"
            className="tool-btn floating-action-delete"
            style={{ height: 22, padding: '0 5px' }}
            onClick={() => onDeleteAnnotation?.(page.id, selectedAnn.id)}
            title="Delete (Del)"
          >
            <Trash2 size={12} />
          </button>

          {/* Dedicated Link Editor Popover */}
          {activePopoverMode === 'link' && selectedAnn.type === 'link' && (
            <div className="ann-details-popover" style={{ minWidth: 240 }} onPointerDown={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="segmented-control" style={{ display: 'flex' }}>
                  <button
                    type="button"
                    style={{ flex: 1, fontSize: '0.72rem' }}
                    className={selectedAnn.linkType !== 'page' ? 'active' : ''}
                    onClick={() => onUpdateAnnotation?.(page.id, selectedAnn.id, { linkType: 'url' })}
                  >
                    URL
                  </button>
                  <button
                    type="button"
                    style={{ flex: 1, fontSize: '0.72rem' }}
                    className={selectedAnn.linkType === 'page' ? 'active' : ''}
                    onClick={() => onUpdateAnnotation?.(page.id, selectedAnn.id, { linkType: 'page' })}
                  >
                    Page
                  </button>
                </div>
                <input
                  className="form-input"
                  style={{ padding: '5px 7px', fontSize: '0.76rem' }}
                  placeholder="Label"
                  value={selectedAnn.label || ''}
                  onChange={(e) => onUpdateAnnotation?.(page.id, selectedAnn.id, { label: e.target.value })}
                />
                {selectedAnn.linkType === 'page' ? (
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    className="form-input"
                    style={{ padding: '5px 7px', fontSize: '0.76rem' }}
                    value={(selectedAnn.targetPageIndex || 0) + 1}
                    onChange={(e) =>
                      onUpdateAnnotation?.(page.id, selectedAnn.id, {
                        targetPageIndex: Math.max(0, Math.min(totalPages - 1, (Number(e.target.value) || 1) - 1)),
                      })
                    }
                  />
                ) : (
                  <input
                    autoFocus
                    className="form-input"
                    style={{ padding: '5px 7px', fontSize: '0.76rem' }}
                    placeholder="https://..."
                    value={selectedAnn.url || ''}
                    onChange={(e) => onUpdateAnnotation?.(page.id, selectedAnn.id, { url: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setPopoverState({ annId: null, mode: null });
                    }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Reply-Only Popover (Sticky Notes, Text, Cover & Edit Text, Side Notes) */}
          {activePopoverMode === 'reply' && isSelfNoteType && (
            <div className="ann-details-popover" style={{ minWidth: 256 }} onPointerDown={(e) => e.stopPropagation()}>
              {(selectedAnn.comments || []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
                  {selectedAnn.comments.map((c) => (
                    <div key={c.id} className="ann-reply-bubble">
                      <strong style={{ color: 'var(--accent-color)' }}>{c.author}:</strong> {c.text}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 5, width: '100%' }}>
                <input
                  autoFocus
                  className="form-input"
                  style={{ flex: 1, padding: '5px 8px', fontSize: '0.76rem' }}
                  placeholder="Reply..."
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addReplyToSelected();
                    } else if (e.key === 'Escape') {
                      setPopoverState({ annId: null, mode: null });
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-primary-compact"
                  style={{ padding: '4px 8px' }}
                  onClick={addReplyToSelected}
                  title="Send reply"
                >
                  <Send size={11} />
                </button>
              </div>
            </div>
          )}

          {/* Unified Comment Popover (Visual Marks: Highlight, Underline, Strike, Squiggly, Drawing, Shape, Image, Redaction, Link) */}
          {activePopoverMode === 'comment' && !isSelfNoteType && (
            <div className="ann-details-popover" onPointerDown={(e) => e.stopPropagation()}>
              <div className="comment-composer-box">
                <textarea
                  autoFocus
                  rows={3}
                  className="comment-composer-textarea"
                  placeholder="Write a comment..."
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      submitComment();
                    } else if (e.key === 'Escape') {
                      setPopoverState({ annId: null, mode: null });
                    }
                  }}
                />
                <div className="comment-composer-footer">
                  <TagPickerButton
                    tagId={selectedAnn.tagId}
                    studyTags={studyTags}
                    onChange={(tagId) => onUpdateAnnotation?.(page.id, selectedAnn.id, { tagId })}
                    align="left"
                  />

                  <button
                    type="button"
                    className="btn-primary-compact"
                    style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                    onClick={submitComment}
                    title="Send comment (Ctrl+Enter)"
                  >
                    <Send size={12} />
                  </button>
                </div>
              </div>

              {/* Replies — only shown once a comment exists */}
              {hasExistingComment && (
                <>
                  {(selectedAnn.comments || []).map((c) => (
                    <div key={c.id} className="ann-reply-bubble">
                      <strong style={{ color: 'var(--accent-color)' }}>{c.author}:</strong> {c.text}
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 5, width: '100%' }}>
                    <input
                      className="form-input"
                      style={{ flex: 1, padding: '4px 7px', fontSize: '0.74rem' }}
                      placeholder="Reply..."
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addReplyToSelected()}
                    />
                    <button type="button" className="btn-primary-compact" style={{ padding: '4px 8px' }} onClick={addReplyToSelected}>
                      <Send size={11} />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4-Sided Interactive Margin Drag Handles */}
      {['top', 'right', 'bottom', 'left'].map((side) => (
        <div
          key={side}
          className={`margin-drag-handle ${side} ${dragMarginSide === side ? 'dragging' : ''}`}
          onPointerDown={(e) => startMarginDrag(side, e)}
          title={`Drag ${side} margin (${metrics.margins[side]}pt)`}
        >
          {side === 'left' || side === 'right' ? '⋮' : '⋯'}
        </div>
      ))}
    </div>
  );
});

function NotePageBackground({ template, width, height, leftPx, topPx, widthPx, heightPx, filterClass }) {
  return (
    <svg
      className={filterClass}
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        position: 'absolute',
        left: leftPx,
        top: topPx,
        background: '#ffffff',
        pointerEvents: 'none',
        zIndex: 2,
      }}
    >
      {template === 'lined' && (
        <g>
          {Array.from({ length: Math.floor((height - 120) / 24) + 1 }, (_, i) => (
            <line key={i} x1={48} x2={width - 48} y1={72 + i * 24} y2={72 + i * 24} stroke="#d6dde6" strokeWidth="0.7" />
          ))}
          <line x1={82} x2={82} y1={40} y2={height - 40} stroke="#e9b8b8" strokeWidth="0.9" />
        </g>
      )}
      {template === 'grid' && (
        <g stroke="#dce2ea" strokeWidth="0.5">
          {Array.from({ length: Math.floor((width - 72) / 18) + 1 }, (_, i) => (
            <line key={`gx_${i}`} x1={36 + i * 18} x2={36 + i * 18} y1={36} y2={height - 36} />
          ))}
          {Array.from({ length: Math.floor((height - 72) / 18) + 1 }, (_, i) => (
            <line key={`gy_${i}`} x1={36} x2={width - 36} y1={36 + i * 18} y2={36 + i * 18} />
          ))}
        </g>
      )}
      {template === 'dot' && (
        <g fill="#c2cad4">
          {Array.from({ length: Math.floor((width - 72) / 18) + 1 }, (_, xi) =>
            Array.from({ length: Math.floor((height - 72) / 18) + 1 }, (_, yi) => (
              <circle key={`d_${xi}_${yi}`} cx={36 + xi * 18} cy={36 + yi * 18} r="1" />
            ))
          )}
        </g>
      )}
      {template === 'cornell' && (
        <g>
          <line x1={36} x2={width - 36} y1={72} y2={72} stroke="#9fb0c4" strokeWidth="1.1" />
          <line x1={36} x2={width - 36} y1={height - 120} y2={height - 120} stroke="#9fb0c4" strokeWidth="1.1" />
          <line x1={185} x2={185} y1={72} y2={height - 120} stroke="#e9b8b8" strokeWidth="1" />
          {Array.from({ length: Math.floor((height - 216) / 22) }, (_, i) => (
            <line key={`cn_${i}`} x1={196} x2={width - 36} y1={96 + i * 22} y2={96 + i * 22} stroke="#dce2ea" strokeWidth="0.6" />
          ))}
          {Array.from({ length: 3 }, (_, i) => (
            <line key={`cs_${i}`} x1={44} x2={width - 36} y1={height - 96 + i * 22} y2={height - 96 + i * 22} stroke="#dce2ea" strokeWidth="0.6" />
          ))}
        </g>
      )}
    </svg>
  );
}
