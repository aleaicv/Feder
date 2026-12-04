/**
 * Feder Notes — Virtual Scene Graph & Workspace State Model
 *
 * All spatial coordinates are stored in canonical PDF points (pt, 1/72 in)
 * relative to the top-left corner (0, 0) of the original PDF content area.
 */

export const WORKSPACE_SCHEMA_VERSION = 2;
export const EMBEDDED_PAYLOAD_KEY = 'FederNotesWorkspaceV1';

export const DEFAULT_MARGINS = { top: 0, right: 0, bottom: 0, left: 0 };

export const MARGIN_PRESETS = [
  { id: 'none', label: 'Original', margins: { top: 0, right: 0, bottom: 0, left: 0 } },
  { id: 'right-notes', label: 'Right', margins: { top: 0, right: 200, bottom: 0, left: 0 } },
  { id: 'left-notes', label: 'Left', margins: { top: 0, right: 0, bottom: 0, left: 200 } },
  { id: 'both-sides', label: 'Both Sides', margins: { top: 0, right: 170, bottom: 0, left: 170 } },
  { id: 'cornell', label: 'Cornell', margins: { top: 48, right: 200, bottom: 110, left: 24 } },
  { id: 'all-around', label: 'All Sides', margins: { top: 90, right: 150, bottom: 90, left: 150 } },
];

export const NOTE_PAGE_TEMPLATES = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dot', label: 'Dot Grid' },
  { id: 'cornell', label: 'Cornell' },
];

export const PAGE_SIZES = {
  letter: { label: 'US Letter', width: 612, height: 792 },
  a4: { label: 'A4', width: 595.28, height: 841.89 },
  legal: { label: 'US Legal', width: 612, height: 1008 },
};

export const ANNOTATION_COLORS = [
  '#ffe066',
  '#74c0fc',
  '#63e6be',
  '#ffa8a8',
  '#d0bfff',
  '#ffc078',
  '#0984e3',
  '#e03131',
  '#2f9e44',
  '#1e293b',
  '#000000',
];

export const DEFAULT_STUDY_TAGS = [
  { id: 'key-finding', label: 'Key', color: '#0984e3' },
  { id: 'question', label: 'Question', color: '#ff922b' },
  { id: 'methodology', label: 'Method', color: '#20c997' },
  { id: 'critique', label: 'Critique', color: '#ff4d4d' },
  { id: 'citation', label: 'Citation', color: '#845ef7' },
  { id: 'definition', label: 'Definition', color: '#22b8cf' },
  { id: 'equation', label: 'Math', color: '#f06595' },
  { id: 'todo', label: 'Todo', color: '#fcc419' },
];

export const DEFAULT_PAGE_FORMATTING = {
  header: { enabled: false, left: '', center: '', right: '', fontSize: 9, color: '#636e72' },
  footer: { enabled: false, left: '', center: '', right: '', fontSize: 9, color: '#636e72' },
  pageNumbers: { enabled: false, position: 'bottom-right', format: 'Page {n} of {total}', startAt: 1, fontSize: 9, color: '#636e72' },
  watermark: { enabled: false, text: 'DRAFT', opacity: 0.14, fontSize: 54, angle: 45, color: '#636e72', tiled: false },
};

export function createId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getPageMetrics(page) {
  const baseW = page.width || 612;
  const baseH = page.height || 792;
  const rot = ((page.rotation || 0) % 360 + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  const rotW = swapped ? baseH : baseW;
  const rotH = swapped ? baseW : baseH;

  const crop = page.crop || { top: 0, right: 0, bottom: 0, left: 0 };
  const contentWidth = Math.max(72, rotW - (crop.left || 0) - (crop.right || 0));
  const contentHeight = Math.max(72, rotH - (crop.top || 0) - (crop.bottom || 0));

  const margins = {
    top: Math.max(0, Number(page.margins?.top) || 0),
    right: Math.max(0, Number(page.margins?.right) || 0),
    bottom: Math.max(0, Number(page.margins?.bottom) || 0),
    left: Math.max(0, Number(page.margins?.left) || 0),
  };

  return {
    baseW,
    baseH,
    rot,
    rotW,
    rotH,
    crop,
    contentWidth,
    contentHeight,
    margins,
    totalWidth: margins.left + contentWidth + margins.right,
    totalHeight: margins.top + contentHeight + margins.bottom,
  };
}

export function canonicalPointToPdf(x, y, metrics) {
  return {
    x: x + metrics.margins.left,
    y: metrics.totalHeight - (y + metrics.margins.top),
  };
}

export function canonicalRectToPdf(rect, metrics) {
  return {
    x: rect.x + metrics.margins.left,
    y: metrics.totalHeight - (rect.y + metrics.margins.top + rect.height),
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Reverse transform: PDF bottom-left point (pdfX, pdfY) -> canonical top-left point (x, y)
 */
export function pdfPointToCanonical(pdfX, pdfY, metrics) {
  return {
    x: pdfX - metrics.margins.left,
    y: metrics.totalHeight - pdfY - metrics.margins.top,
  };
}

/**
 * Reverse transform: PDF [x1, y1, x2, y2] rect -> canonical { x, y, width, height }
 */
export function pdfRectToCanonical(pdfRect, metrics) {
  const [x1, y1, x2, y2] = pdfRect;
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return {
    x: minX - metrics.margins.left,
    y: metrics.totalHeight - maxY - metrics.margins.top,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY),
  };
}

export function createWorkspaceState({
  docId = createId('doc'),
  fileName = 'Untitled.pdf',
  filePath = null,
  sourceKey = 'primary',
  pageSpecs = [],
  outline = [],
  metadata = {},
  defaultMargins = DEFAULT_MARGINS,
  annotationsByPage = {},
}) {
  const pages = pageSpecs.map((spec, idx) => ({
    id: spec.id || createId('pg'),
    kind: spec.kind || 'pdf',
    sourceKey: spec.sourceKey || sourceKey,
    sourcePageIndex: spec.sourcePageIndex ?? idx,
    width: spec.width || 612,
    height: spec.height || 792,
    rotation: spec.rotation || 0,
    crop: spec.crop || { top: 0, right: 0, bottom: 0, left: 0 },
    margins: { ...DEFAULT_MARGINS, ...defaultMargins, ...(spec.margins || {}) },
    marginBg: spec.marginBg || '#fbfbf9',
    marginRule: spec.marginRule || 'subtle',
    template: spec.template || null,
    summary: spec.summary || '',
    tags: Array.isArray(spec.tags) ? spec.tags : [],
    bookmarked: Boolean(spec.bookmarked),
  }));

  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    docId,
    fileName,
    filePath,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    metadata: {
      title: metadata.title || fileName.replace(/\.pdf$/i, ''),
      author: metadata.author || '',
      subject: metadata.subject || '',
      keywords: metadata.keywords || '',
      creator: metadata.creator || 'Feder Notes',
    },
    pages,
    annotationsByPage: { ...annotationsByPage },
    outline: normalizeOutline(outline, pages),
    formatting: structuredClone(DEFAULT_PAGE_FORMATTING),
    extraSources: {},
  };
}

function normalizeOutline(items, pages) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const pageIndex = typeof item.pageIndex === 'number' ? item.pageIndex : 0;
    const targetPage = pages[Math.max(0, Math.min(pages.length - 1, pageIndex))];
    return {
      id: item.id || createId('bm'),
      title: item.title || 'Section',
      pageId: item.pageId || (targetPage ? targetPage.id : null),
      pageIndexHint: pageIndex,
      children: normalizeOutline(item.children || [], pages),
    };
  });
}

export function createNotePage({
  template = 'lined',
  width = 612,
  height = 792,
  margins = DEFAULT_MARGINS,
} = {}) {
  return {
    id: createId('pg'),
    kind: 'note',
    sourceKey: null,
    sourcePageIndex: -1,
    width,
    height,
    rotation: 0,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    margins: { ...DEFAULT_MARGINS, ...margins },
    marginBg: '#fbfbf9',
    marginRule: 'none',
    template,
    summary: '',
    tags: [],
    bookmarked: false,
  };
}

/**
 * Supported annotation types:
 *  - 'drawing'   Grouped freehand drawing ({ strokes: [{ id, brush, color, strokeWidth, opacity, points }] })
 *  - 'ink'       Legacy single-stroke ink (supported for backwards compatibility)
 *  - 'shape'     'line' | 'arrow' | 'rect' | 'ellipse'
 *  - 'markup'    'highlight' | 'underline' | 'strike' | 'squiggly'
 *  - 'textbox'   Formatted text + LaTeX box (and cover-edit patches)
 *  - 'sticky'    Sticky note pin
 *  - 'callout'   Arrow + note box
 *  - 'redaction' Blackout / Whiteout box
 *  - 'image'     Inserted image / signature
 *  - 'link'      URL or internal page link
 */
export function createAnnotation(type, props = {}) {
  const now = new Date().toISOString();
  const base = {
    id: props.id || createId('ann'),
    type,
    createdAt: props.createdAt || now,
    updatedAt: now,
    author: props.author || '',
    tagId: props.tagId || null,
    resolved: Boolean(props.resolved),
    comments: props.comments || [],
  };

  switch (type) {
    case 'drawing':
      return {
        ...base,
        title: props.title || 'Drawing',
        color: props.color || props.strokes?.[0]?.color || '#0984e3',
        strokeWidth: props.strokeWidth ?? props.strokes?.[0]?.strokeWidth ?? 2.2,
        opacity: props.opacity ?? props.strokes?.[0]?.opacity ?? 1,
        strokes: Array.isArray(props.strokes) ? props.strokes : [],
      };
    case 'ink':
      return {
        ...base,
        brush: props.brush || 'pen',
        color: props.color || '#0984e3',
        strokeWidth: props.strokeWidth ?? (props.brush === 'highlighter' ? 14 : 2.2),
        opacity: props.opacity ?? (props.brush === 'highlighter' ? 0.35 : 1),
        points: props.points || [],
      };
    case 'shape':
      return {
        ...base,
        shapeKind: props.shapeKind || 'rect',
        x1: props.x1 ?? 0,
        y1: props.y1 ?? 0,
        x2: props.x2 ?? 80,
        y2: props.y2 ?? 60,
        color: props.color || '#0984e3',
        fillColor: props.fillColor || 'transparent',
        strokeWidth: props.strokeWidth ?? 2,
        opacity: props.opacity ?? 1,
      };
    case 'markup':
      return {
        ...base,
        markupKind: props.markupKind || 'highlight',
        color: props.color || '#ffe066',
        opacity: props.opacity ?? (props.markupKind === 'highlight' || !props.markupKind ? 0.42 : 0.9),
        rects: props.rects || [],
        selectedText: props.selectedText || '',
        note: props.note || '',
      };
    case 'textbox':
      return {
        ...base,
        x: props.x ?? 40,
        y: props.y ?? 40,
        width: props.width ?? 190,
        height: props.height ?? 64,
        text: props.text ?? '',
        fontSize: props.fontSize ?? 12,
        fontFamily: props.fontFamily || 'sans',
        color: props.color || '#1e293b',
        backgroundColor: props.backgroundColor || 'rgba(255,255,255,0.94)',
        borderColor: props.borderColor || '#cbd5e1',
        bold: Boolean(props.bold),
        italic: Boolean(props.italic),
        isPatch: Boolean(props.isPatch),
      };
    case 'sticky':
      return {
        ...base,
        x: props.x ?? 40,
        y: props.y ?? 40,
        color: props.color || '#ffe066',
        title: props.title || 'Note',
        text: props.text || '',
        resolved: Boolean(props.resolved),
      };
    case 'callout':
      return {
        ...base,
        anchorX: props.anchorX ?? 100,
        anchorY: props.anchorY ?? 100,
        anchorRects: Array.isArray(props.anchorRects) ? props.anchorRects : [],
        selectedText: props.selectedText || '',
        side: props.side || 'right', // 'right' | 'left'
        anchorStyle: props.anchorStyle || 'bar', // 'bar' | 'highlight' | 'underline' | 'none'
        x: props.x ?? 180,
        y: props.y ?? 70,
        width: props.width ?? 176,
        height: props.height ?? 74,
        color: props.color || '#0984e3',
        backgroundColor: props.backgroundColor || '#ffffff',
        text: props.text ?? '',
        fontSize: props.fontSize ?? 11,
      };
    case 'redaction':
      return {
        ...base,
        x: props.x ?? 40,
        y: props.y ?? 40,
        width: props.width ?? 120,
        height: props.height ?? 20,
        style: props.style || 'blackout',
        label: props.label || '',
      };
    case 'image':
      return {
        ...base,
        x: props.x ?? 60,
        y: props.y ?? 60,
        width: props.width ?? 160,
        height: props.height ?? 80,
        dataUrl: props.dataUrl || '',
        mimeType: props.mimeType || 'image/png',
        isSignature: Boolean(props.isSignature),
        opacity: props.opacity ?? 1,
      };
    case 'link':
      return {
        ...base,
        x: props.x ?? 60,
        y: props.y ?? 60,
        width: props.width ?? 120,
        height: props.height ?? 22,
        linkType: props.linkType || 'url',
        url: props.url || 'https://',
        targetPageIndex: props.targetPageIndex ?? 0,
        label: props.label || '',
        color: props.color || '#0984e3',
      };
    default:
      return { ...base, ...props };
  }
}

export function createDrawingStroke({ brush = 'pen', color = '#0984e3', strokeWidth = 2.2, opacity = 1, points = [] } = {}) {
  return { id: createId('str'), brush, color, strokeWidth, opacity, points };
}

/**
 * Append a new stroke into an existing nearby drawing group, or create a new drawing group.
 * Proximity threshold defaults to 72pt (~1 inch) so continuous handwriting/diagrams group automatically!
 */
export function appendStrokeToDrawingGroup(ws, pageId, stroke, { activeGroupId = null, proximityPt = 72, author = '' } = {}) {
  const pageAnns = ws.annotationsByPage?.[pageId] || [];
  const strokeBounds = getPointsBounds(stroke.points, stroke.strokeWidth);

  const isNearBounds = (a, b, pad) =>
    a.x <= b.x + b.width + pad &&
    a.x + a.width + pad >= b.x &&
    a.y <= b.y + b.height + pad &&
    a.y + a.height + pad >= b.y;

  // 1. Prefer explicitly active drawing group if stroke is reasonably close to it
  let targetGroup = null;
  if (activeGroupId) {
    const candidate = pageAnns.find((a) => a.id === activeGroupId && a.type === 'drawing');
    if (candidate && isNearBounds(getAnnotationBounds(candidate), strokeBounds, proximityPt)) {
      targetGroup = candidate;
    }
  }

  // 2. Otherwise check the most recent drawing group on the page within proximity
  if (!targetGroup) {
    for (let i = pageAnns.length - 1; i >= 0; i--) {
      const a = pageAnns[i];
      if (a.type === 'drawing' && isNearBounds(getAnnotationBounds(a), strokeBounds, proximityPt)) {
        targetGroup = a;
        break;
      }
    }
  }

  if (targetGroup) {
    const updatedWs = updateAnnotationInWorkspace(ws, pageId, targetGroup.id, (g) => ({
      ...g,
      strokes: [...(g.strokes || []), stroke],
    }));
    return { workspace: updatedWs, groupId: targetGroup.id };
  }

  const newGroup = createAnnotation('drawing', {
    color: stroke.color,
    strokeWidth: stroke.strokeWidth,
    opacity: stroke.opacity,
    strokes: [stroke],
    author,
  });
  return {
    workspace: addAnnotationToWorkspace(ws, pageId, newGroup),
    groupId: newGroup.id,
  };
}

/**
 * Erase individual strokes hit at (px, py) inside drawing groups, removing the group if empty.
 */
export function eraseStrokeAtPoint(ws, pageId, px, py, radius = 10) {
  const prev = ws.annotationsByPage?.[pageId];
  if (!prev || !prev.length) return ws;

  let changed = false;
  const next = [];

  for (const ann of prev) {
    if (ann.type === 'drawing') {
      const remaining = (ann.strokes || []).filter((s) => !hitTestPoints(s.points, px, py, Math.max(radius, (s.strokeWidth || 2) / 2 + 4)));
      if (remaining.length !== (ann.strokes || []).length) {
        changed = true;
        if (remaining.length > 0) {
          next.push({ ...ann, strokes: remaining, updatedAt: new Date().toISOString() });
        }
      } else {
        next.push(ann);
      }
    } else if (hitTestAnnotation(ann, px, py, radius)) {
      changed = true;
    } else {
      next.push(ann);
    }
  }

  if (!changed) return ws;
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    annotationsByPage: { ...ws.annotationsByPage, [pageId]: next },
  };
}

export function simplifyPoints(points, tolerance = 0.9) {
  if (!points || points.length <= 2) return points || [];
  const sqTol = tolerance * tolerance;

  function sqSegDist(p, p1, p2) {
    let x = p1.x;
    let y = p1.y;
    let dx = p2.x - x;
    let dy = p2.y - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) {
        x = p2.x;
        y = p2.y;
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    dx = p.x - x;
    dy = p.y - y;
    return dx * dx + dy * dy;
  }

  function simplifyDP(pts, first, last, out) {
    let maxDist = sqTol;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxDist) {
        idx = i;
        maxDist = d;
      }
    }
    if (idx !== -1) {
      if (idx - first > 1) simplifyDP(pts, first, idx, out);
      out.push(pts[idx]);
      if (last - idx > 1) simplifyDP(pts, idx, last, out);
    }
  }

  const out = [points[0]];
  simplifyDP(points, 0, points.length - 1, out);
  out.push(points[points.length - 1]);
  return out;
}

export function pointsToSmoothSvgPath(points) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(2)} ${p.y.toFixed(2)} L ${(p.x + 0.1).toFixed(2)} ${(p.y + 0.1).toFixed(2)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

export function rectToSquigglyPath(rect, waveLen = 5, amp = 1.6) {
  const y = rect.y + rect.height - 1;
  const startX = rect.x;
  const endX = rect.x + rect.width;
  if (endX <= startX) return '';
  let d = `M ${startX.toFixed(2)} ${y.toFixed(2)}`;
  let dir = -1;
  for (let x = startX; x < endX; x += waveLen) {
    const nextX = Math.min(endX, x + waveLen);
    const midX = (x + nextX) / 2;
    d += ` Q ${midX.toFixed(2)} ${(y + dir * amp).toFixed(2)} ${nextX.toFixed(2)} ${y.toFixed(2)}`;
    dir *= -1;
  }
  return d;
}

/**
 * Merge fragmented Range.getClientRects() boxes (especially accented Spanish characters
 * like á, é, í, ó, ú, ñ, ü whose PDF glyph/diacritic spans sit at slightly offset y/heights)
 * into clean, uniform single-line highlight rects while respecting multi-column gutters.
 */
export function mergeHighlightRectsByLine(rawRects) {
  if (!Array.isArray(rawRects) || rawRects.length === 0) return [];

  const valid = rawRects
    .filter((r) => r && r.width > 0.4 && r.height > 0.4)
    .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));

  if (valid.length <= 1) return valid;

  // Estimate dominant line height from non-diacritic spans (median height of boxes >= 5pt tall)
  const bodyHeights = valid
    .map((r) => r.height)
    .filter((h) => h >= 4.5)
    .sort((a, b) => a - b);
  const medianH = bodyHeights.length ? bodyHeights[Math.floor(bodyHeights.length / 2)] : valid[0].height;

  // Sort primarily by vertical center, secondarily left-to-right
  const sorted = [...valid].sort((a, b) => {
    const midA = a.y + a.height / 2;
    const midB = b.y + b.height / 2;
    if (Math.abs(midA - midB) <= medianH * 0.55) return a.x - b.x;
    return midA - midB;
  });

  // Cluster boxes belonging to the same visual line
  const lines = [];
  for (const r of sorted) {
    const rMidY = r.y + r.height / 2;
    let targetLine = null;
    for (const line of lines) {
      // Match if vertical centers are close OR diacritic accent sits right above the line's top edge
      const sameCenter = Math.abs(rMidY - line.anchorMidY) <= Math.max(medianH, line.anchorH) * 0.68;
      const diacriticAbove =
        r.height < line.anchorH * 0.7 &&
        r.y + r.height >= line.anchorTop - line.anchorH * 0.35 &&
        r.y <= line.anchorBottom;
      if (sameCenter || diacriticAbove) {
        targetLine = line;
        break;
      }
    }
    if (targetLine) {
      targetLine.rects.push(r);
      // Update anchor using full-height body rects so diacritics don't skew line center
      if (r.height >= medianH * 0.65) {
        const body = targetLine.rects.filter((item) => item.height >= medianH * 0.65);
        const ys = body.map((item) => item.y).sort((a, b) => a - b);
        const hs = body.map((item) => item.height).sort((a, b) => a - b);
        targetLine.anchorTop = ys[Math.floor(ys.length / 2)];
        targetLine.anchorH = hs[Math.floor(hs.length / 2)];
        targetLine.anchorBottom = targetLine.anchorTop + targetLine.anchorH;
        targetLine.anchorMidY = targetLine.anchorTop + targetLine.anchorH / 2;
      }
    } else {
      lines.push({
        anchorTop: r.y,
        anchorH: Math.max(r.height, medianH * 0.8),
        anchorBottom: r.y + Math.max(r.height, medianH * 0.8),
        anchorMidY: r.y + Math.max(r.height, medianH * 0.8) / 2,
        rects: [r],
      });
    }
  }

  // Within each visual line, merge horizontally contiguous spans (splitting across wide column gutters)
  const merged = [];
  for (const line of lines) {
    const byX = [...line.rects].sort((a, b) => a.x - b.x);
    const maxGap = Math.max(18, line.anchorH * 2.2);
    let segStart = byX[0].x;
    let segEnd = byX[0].x + byX[0].width;

    for (let i = 1; i < byX.length; i++) {
      const r = byX[i];
      if (r.x <= segEnd + maxGap) {
        segEnd = Math.max(segEnd, r.x + r.width);
      } else {
        merged.push({
          x: segStart,
          y: line.anchorTop,
          width: Math.max(2, segEnd - segStart),
          height: line.anchorH,
        });
        segStart = r.x;
        segEnd = r.x + r.width;
      }
    }
    merged.push({
      x: segStart,
      y: line.anchorTop,
      width: Math.max(2, segEnd - segStart),
      height: line.anchorH,
    });
  }

  return merged;
}

export function getPointsBounds(points, strokeWidth = 2) {
  if (!points || !points.length) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = (strokeWidth || 2) / 2 + 3;
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(8, maxX - minX + pad * 2),
    height: Math.max(8, maxY - minY + pad * 2),
  };
}

export function getAnnotationBounds(ann) {
  if (!ann) return { x: 0, y: 0, width: 0, height: 0 };
  switch (ann.type) {
    case 'drawing': {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let maxStroke = 2;
      for (const s of ann.strokes || []) {
        if ((s.strokeWidth || 2) > maxStroke) maxStroke = s.strokeWidth;
        for (const p of s.points || []) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      }
      if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
      const pad = maxStroke / 2 + 4;
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(12, maxX - minX + pad * 2),
        height: Math.max(12, maxY - minY + pad * 2),
      };
    }
    case 'ink':
      return getPointsBounds(ann.points, ann.strokeWidth);
    case 'shape': {
      const minX = Math.min(ann.x1, ann.x2);
      const minY = Math.min(ann.y1, ann.y2);
      const pad = (ann.strokeWidth || 2) + 4;
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(12, Math.abs(ann.x2 - ann.x1) + pad * 2),
        height: Math.max(12, Math.abs(ann.y2 - ann.y1) + pad * 2),
      };
    }
    case 'markup': {
      if (!ann.rects || !ann.rects.length) return { x: 0, y: 0, width: 0, height: 0 };
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const r of ann.rects) {
        if (r.x < minX) minX = r.x;
        if (r.y < minY) minY = r.y;
        if (r.x + r.width > maxX) maxX = r.x + r.width;
        if (r.y + r.height > maxY) maxY = r.y + r.height;
      }
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    case 'sticky':
      return { x: ann.x - 12, y: ann.y - 12, width: 24, height: 24 };
    case 'callout':
      return { x: ann.x || 0, y: ann.y || 0, width: ann.width || 160, height: ann.height || 60 };
    default:
      return { x: ann.x || 0, y: ann.y || 0, width: ann.width || 40, height: ann.height || 20 };
  }
}

export function moveAnnotation(ann, dx, dy) {
  if (!dx && !dy) return ann;
  const now = new Date().toISOString();
  switch (ann.type) {
    case 'drawing':
      return {
        ...ann,
        updatedAt: now,
        strokes: (ann.strokes || []).map((s) => ({
          ...s,
          points: (s.points || []).map((p) => ({ x: p.x + dx, y: p.y + dy })),
        })),
      };
    case 'ink':
      return { ...ann, updatedAt: now, points: ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    case 'shape':
      return { ...ann, updatedAt: now, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy };
    case 'markup':
      return { ...ann, updatedAt: now, rects: ann.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
    case 'callout':
      return { ...ann, updatedAt: now, x: ann.x + dx, y: ann.y + dy };
    default:
      return { ...ann, updatedAt: now, x: (ann.x || 0) + dx, y: (ann.y || 0) + dy };
  }
}

/**
 * Resize any bounding-box annotation (drawing group, ink, shape, redaction, link, textbox, callout, image)
 * cleanly from oldBounds -> newBounds.
 */
export function resizeAnnotationToBounds(ann, oldBounds, newBounds) {
  const now = new Date().toISOString();
  const safeOldW = Math.max(8, oldBounds.width);
  const safeOldH = Math.max(8, oldBounds.height);
  const newW = Math.max(16, newBounds.width);
  const newH = Math.max(14, newBounds.height);
  const sx = newW / safeOldW;
  const sy = newH / safeOldH;

  const mapPt = (p) => ({
    x: newBounds.x + (p.x - oldBounds.x) * sx,
    y: newBounds.y + (p.y - oldBounds.y) * sy,
  });

  switch (ann.type) {
    case 'drawing':
      return {
        ...ann,
        updatedAt: now,
        strokes: (ann.strokes || []).map((s) => ({
          ...s,
          points: (s.points || []).map(mapPt),
        })),
      };
    case 'ink':
      return { ...ann, updatedAt: now, points: (ann.points || []).map(mapPt) };
    case 'shape': {
      const p1 = mapPt({ x: ann.x1, y: ann.y1 });
      const p2 = mapPt({ x: ann.x2, y: ann.y2 });
      return { ...ann, updatedAt: now, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    }
    default:
      return {
        ...ann,
        updatedAt: now,
        x: newBounds.x,
        y: newBounds.y,
        width: newW,
        height: newH,
      };
  }
}

export function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestPoints(pts, px, py, tol) {
  if (!pts || !pts.length) return false;
  if (pts.length === 1) return Math.hypot(px - pts[0].x, py - pts[0].y) <= tol;
  for (let i = 0; i < pts.length - 1; i++) {
    if (pointToSegmentDistance(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= tol) {
      return true;
    }
  }
  return false;
}

export function hitTestAnnotation(ann, px, py, radius = 8) {
  if (!ann) return false;
  switch (ann.type) {
    case 'drawing': {
      // Allow grabbing anywhere inside the drawing group's bounding box OR on any stroke!
      const b = getAnnotationBounds(ann);
      if (px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) return true;
      return (ann.strokes || []).some((s) => hitTestPoints(s.points, px, py, Math.max(radius, (s.strokeWidth || 2) / 2 + 4)));
    }
    case 'ink': {
      const tol = Math.max(radius, (ann.strokeWidth || 2) / 2 + 4);
      return hitTestPoints(ann.points, px, py, tol);
    }
    case 'shape': {
      const tol = Math.max(radius, (ann.strokeWidth || 2) + 4);
      if (ann.shapeKind === 'line' || ann.shapeKind === 'arrow') {
        return pointToSegmentDistance(px, py, ann.x1, ann.y1, ann.x2, ann.y2) <= tol;
      }
      const b = getAnnotationBounds(ann);
      return px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height;
    }
    case 'markup':
      return (ann.rects || []).some(
        (r) => px >= r.x - 2 && px <= r.x + r.width + 2 && py >= r.y - 2 && py <= r.y + r.height + 2
      );
    case 'sticky':
      return Math.hypot(px - ann.x, py - ann.y) <= 14;
    case 'callout': {
      const inBox = px >= ann.x && px <= ann.x + ann.width && py >= ann.y && py <= ann.y + ann.height;
      const onLine = pointToSegmentDistance(px, py, ann.anchorX, ann.anchorY, ann.x + ann.width / 2, ann.y + ann.height / 2) <= radius;
      return inBox || onLine;
    }
    default:
      return px >= ann.x && px <= ann.x + ann.width && py >= ann.y && py <= ann.y + ann.height;
  }
}

export function addAnnotationToWorkspace(ws, pageId, annotation) {
  const prev = ws.annotationsByPage[pageId] || [];
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    annotationsByPage: {
      ...ws.annotationsByPage,
      [pageId]: [...prev, annotation],
    },
  };
}

export function updateAnnotationInWorkspace(ws, pageId, annId, updater) {
  const prev = ws.annotationsByPage[pageId];
  if (!prev) return ws;
  const next = prev.map((a) => {
    if (a.id !== annId) return a;
    const patched = typeof updater === 'function' ? updater(a) : { ...a, ...updater };
    // Sync color/strokeWidth/opacity changes to all strokes in a drawing group
    if (patched.type === 'drawing' && typeof updater !== 'function') {
      const strokes = (patched.strokes || []).map((s) => ({
        ...s,
        ...(updater.color !== undefined ? { color: updater.color } : {}),
        ...(updater.strokeWidth !== undefined ? { strokeWidth: updater.strokeWidth } : {}),
        ...(updater.opacity !== undefined ? { opacity: updater.opacity } : {}),
      }));
      return { ...patched, strokes, updatedAt: new Date().toISOString() };
    }
    return { ...patched, updatedAt: new Date().toISOString() };
  });
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    annotationsByPage: {
      ...ws.annotationsByPage,
      [pageId]: next,
    },
  };
}

export function deleteAnnotationFromWorkspace(ws, pageId, annId) {
  const prev = ws.annotationsByPage[pageId];
  if (!prev) return ws;
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    annotationsByPage: {
      ...ws.annotationsByPage,
      [pageId]: prev.filter((a) => a.id !== annId),
    },
  };
}

export function updatePageInWorkspace(ws, pageId, updater) {
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    pages: ws.pages.map((p) => {
      if (p.id !== pageId) return p;
      return typeof updater === 'function' ? updater(p) : { ...p, ...updater };
    }),
  };
}

export function applyMarginsToAllPages(ws, margins, marginRule) {
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    pages: ws.pages.map((p) => ({
      ...p,
      margins: { ...DEFAULT_MARGINS, ...margins },
      ...(marginRule ? { marginRule } : {}),
    })),
  };
}

export function reorderPagesInWorkspace(ws, fromIndex, toIndex) {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= ws.pages.length || toIndex >= ws.pages.length) {
    return ws;
  }
  const nextPages = [...ws.pages];
  const [moved] = nextPages.splice(fromIndex, 1);
  nextPages.splice(toIndex, 0, moved);
  return { ...ws, updatedAt: new Date().toISOString(), pages: nextPages };
}

export function insertPageInWorkspace(ws, index, newPage) {
  const nextPages = [...ws.pages];
  const clamped = Math.max(0, Math.min(nextPages.length, index));
  nextPages.splice(clamped, 0, newPage);
  return { ...ws, updatedAt: new Date().toISOString(), pages: nextPages };
}

export function duplicatePageInWorkspace(ws, pageIndex) {
  const orig = ws.pages[pageIndex];
  if (!orig) return ws;
  const copy = { ...structuredClone(orig), id: createId('pg') };
  const origAnns = ws.annotationsByPage[orig.id] || [];
  const copiedAnns = origAnns.map((a) => ({ ...structuredClone(a), id: createId('ann') }));
  const nextPages = [...ws.pages];
  nextPages.splice(pageIndex + 1, 0, copy);
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    pages: nextPages,
    annotationsByPage: {
      ...ws.annotationsByPage,
      [copy.id]: copiedAnns,
    },
  };
}

export function deletePageFromWorkspace(ws, pageIndex) {
  if (ws.pages.length <= 1) return ws;
  const target = ws.pages[pageIndex];
  if (!target) return ws;
  const nextPages = ws.pages.filter((_, i) => i !== pageIndex);
  const nextAnns = { ...ws.annotationsByPage };
  delete nextAnns[target.id];
  return {
    ...ws,
    updatedAt: new Date().toISOString(),
    pages: nextPages,
    annotationsByPage: nextAnns,
  };
}

export function rotatePageInWorkspace(ws, pageId, deltaDeg = 90) {
  return updatePageInWorkspace(ws, pageId, (p) => ({
    ...p,
    rotation: (((p.rotation || 0) + deltaDeg) % 360 + 360) % 360,
  }));
}

export function serializeWorkspace(ws) {
  return JSON.stringify(
    {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      app: 'Feder Notes',
      docId: ws.docId,
      fileName: ws.fileName,
      createdAt: ws.createdAt,
      updatedAt: new Date().toISOString(),
      metadata: ws.metadata,
      pages: ws.pages,
      annotationsByPage: ws.annotationsByPage,
      outline: ws.outline,
      formatting: ws.formatting,
      extraSources: ws.extraSources,
    },
    null,
    2
  );
}

export function deserializeWorkspace(jsonString, fallbackFileName = 'Document.pdf', filePath = null) {
  const parsed = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
  if (!parsed || !Array.isArray(parsed.pages)) {
    throw new Error('Invalid Feder Notes workspace format.');
  }
  return {
    schemaVersion: parsed.schemaVersion || WORKSPACE_SCHEMA_VERSION,
    docId: parsed.docId || createId('doc'),
    fileName: parsed.fileName || fallbackFileName,
    filePath: filePath || parsed.filePath || null,
    createdAt: parsed.createdAt || new Date().toISOString(),
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    metadata: parsed.metadata || { title: fallbackFileName.replace(/\.pdf$/i, ''), author: '', subject: '', keywords: '', creator: 'Feder Notes' },
    pages: parsed.pages.map((p) => ({
      ...p,
      margins: { ...DEFAULT_MARGINS, ...(p.margins || {}) },
      crop: { top: 0, right: 0, bottom: 0, left: 0, ...(p.crop || {}) },
      tags: Array.isArray(p.tags) ? p.tags : [],
    })),
    annotationsByPage: parsed.annotationsByPage || {},
    outline: Array.isArray(parsed.outline) ? parsed.outline : [],
    formatting: {
      ...structuredClone(DEFAULT_PAGE_FORMATTING),
      ...(parsed.formatting || {}),
    },
    extraSources: parsed.extraSources || {},
  };
}

export const MAX_HISTORY = 60;

export function pushHistory(history, currentWorkspace, _nextWorkspace) {
  const past = [...history.past, currentWorkspace];
  if (past.length > MAX_HISTORY) past.shift();
  return { past, future: [] };
}

export function countWorkspaceAnnotations(ws) {
  if (!ws?.annotationsByPage) return 0;
  let total = 0;
  for (const list of Object.values(ws.annotationsByPage)) {
    if (Array.isArray(list)) total += list.length;
  }
  return total;
}
