/**
 * Feder Notes — Lightweight PDF Runtime (PDF.js Worker + Strict LRU Cache)
 *
 * Key architecture features:
 *  - Renders PDF page bitmaps with annotationMode: 0 (DISABLE) so existing PDF /Annots
 *    never double-render underneath Feder Notes' interactive editable overlay!
 *  - Automatically imports BOTH Feder Notes embedded workspace payloads AND any standard
 *    existing PDF annotations (/Highlight, /Underline, /StrikeOut, /Squiggly, /Ink,
 *    /FreeText, /Text, /Line, /Square, /Circle, /Link) from Acrobat, Zotero, Preview, etc.!
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  createId,
  createAnnotation,
  createDrawingStroke,
  pdfRectToCanonical,
  pdfPointToCanonical,
  EMBEDDED_PAYLOAD_KEY,
} from './sceneGraph.js';
import { normalizePdfText, mergeAndNormalizePdfTextItems } from './textNormalize.js';
import { extractLivePdfAnnotations } from './pdfAnnotSync.js';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export const QUALITY_PRESETS = {
  eco: { label: 'Eco', maxDpr: 1.0, maxCachePages: 5 },
  balanced: { label: 'Balanced', maxDpr: 1.5, maxCachePages: 8 },
  crisp: { label: 'Crisp', maxDpr: 2.0, maxCachePages: 12 },
};

class CanvasLRUCache {
  constructor(maxEntries = 8) {
    this.maxEntries = maxEntries;
    this.map = new Map();
  }

  setMaxEntries(n) {
    this.maxEntries = Math.max(2, n);
    this.evictIfNeeded();
  }

  get(key) {
    if (!this.map.has(key)) return null;
    const entry = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key, value) {
    if (this.map.has(key)) {
      const old = this.map.get(key);
      if (old !== value) this.disposeEntry(old);
      this.map.delete(key);
    }
    this.map.set(key, value);
    this.evictIfNeeded();
  }

  evictIfNeeded() {
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      const oldestVal = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      this.disposeEntry(oldestVal);
    }
  }

  disposeEntry(entry) {
    if (entry?.canvas) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
  }

  clear() {
    for (const val of this.map.values()) this.disposeEntry(val);
    this.map.clear();
  }

  getStats() {
    let bytes = 0;
    for (const val of this.map.values()) {
      if (val?.canvas) bytes += val.canvas.width * val.canvas.height * 4;
    }
    return { count: this.map.size, estimatedMB: Math.round((bytes / 1048576) * 10) / 10 };
  }
}

function rgbArrayToHex(colorArr, fallback = '#ffe066') {
  if (!colorArr || colorArr.length < 3) return fallback;
  const max = Math.max(colorArr[0], colorArr[1], colorArr[2]);
  const scale = max <= 1 ? 255 : 1;
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v * scale))).toString(16).padStart(2, '0');
  return `#${toHex(colorArr[0])}${toHex(colorArr[1])}${toHex(colorArr[2])}`;
}

/**
 * Convert standard PDF.js page annotations (from Adobe Acrobat, Zotero, Chrome, Edge,
 * Preview, or Feder Notes) into native editable Feder Notes annotations.
 */
export function convertPdfjsAnnotationsToScene(rawAnnots, pageWidth, pageHeight) {
  if (!Array.isArray(rawAnnots) || rawAnnots.length === 0) return [];
  const metrics = {
    margins: { top: 0, right: 0, bottom: 0, left: 0 },
    totalWidth: pageWidth,
    totalHeight: pageHeight,
  };

  // First pass: index by PDF.js object id & collect /IRT replies + Acrobat state marks
  const byId = new Map();
  for (const a of rawAnnots) {
    if (a?.id) byId.set(a.id, a);
  }
  const repliesByRootId = new Map();
  const stateByRootId = new Map();

  const resolveRootId = (a) => {
    const visited = new Set([a.id]);
    let cur = a;
    while (cur.inReplyTo && cur.replyType !== 'Group') {
      if (visited.has(cur.inReplyTo)) break;
      visited.add(cur.inReplyTo);
      const parent = byId.get(cur.inReplyTo);
      if (!parent) return cur.inReplyTo;
      cur = parent;
    }
    return cur.id;
  };

  for (const a of rawAnnots) {
    if (!a || !a.inReplyTo || a.replyType === 'Group') continue;
    const rootId = resolveRootId(a);
    const st = (a.state || '').toLowerCase();
    if (a.stateModel || a.state) {
      if (st === 'marked' || st === 'completed' || st === 'accepted') stateByRootId.set(rootId, true);
      else if (st === 'unmarked' || st === 'none') stateByRootId.set(rootId, false);
    } else {
      const txt = normalizePdfText(a.contentsObj?.str || a.contents || '').trim();
      if (txt) {
        if (!repliesByRootId.has(rootId)) repliesByRootId.set(rootId, []);
        repliesByRootId.get(rootId).push({
          id: createId('cmt'),
          author: normalizePdfText(a.titleObj?.str || a.title || '').trim() || 'Reviewer',
          text: txt,
        });
      }
    }
  }

  const out = [];

  for (const a of rawAnnots) {
    if (!a || !a.rect || a.rect.length < 4) continue;
    if (a.inReplyTo && a.replyType !== 'Group') continue;
    const subtype = a.subtype || '';
    if (subtype === 'Popup' || subtype === 'Widget') continue;

    const rect = pdfRectToCanonical(a.rect, metrics);
    const author = normalizePdfText(a.titleObj?.str || a.title || '').trim();
    const contents = normalizePdfText(a.contentsObj?.str || a.contents || '').trim();
    const comments = repliesByRootId.get(a.id) || [];
    const resolved = Boolean(stateByRootId.get(a.id));

    if (['Highlight', 'Underline', 'StrikeOut', 'Squiggly'].includes(subtype)) {
      const markupKind =
        subtype === 'Underline'
          ? 'underline'
          : subtype === 'StrikeOut'
            ? 'strike'
            : subtype === 'Squiggly'
              ? 'squiggly'
              : 'highlight';
      const rects = [];
      if (Array.isArray(a.quadPoints) && a.quadPoints.length >= 4) {
        // pdfjs v4 normalizes quadPoints as array of quads [[{x,y}x4], ...] OR flat array
        if (typeof a.quadPoints[0] === 'number') {
          for (let i = 0; i + 7 < a.quadPoints.length; i += 8) {
            const xs = [a.quadPoints[i], a.quadPoints[i + 2], a.quadPoints[i + 4], a.quadPoints[i + 6]];
            const ys = [a.quadPoints[i + 1], a.quadPoints[i + 3], a.quadPoints[i + 5], a.quadPoints[i + 7]];
            rects.push(pdfRectToCanonical([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], metrics));
          }
        } else if (Array.isArray(a.quadPoints[0])) {
          for (const quad of a.quadPoints) {
            const xs = quad.map((p) => p.x);
            const ys = quad.map((p) => p.y);
            rects.push(pdfRectToCanonical([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], metrics));
          }
        }
      }
      if (!rects.length) rects.push(rect);
      out.push(
        createAnnotation('markup', {
          markupKind,
          color: rgbArrayToHex(a.color, markupKind === 'highlight' ? '#ffe066' : '#e03131'),
          opacity: markupKind === 'highlight' ? 0.42 : 0.9,
          rects,
          selectedText: '',
          note: contents,
          comments,
          resolved,
          author,
        })
      );
    } else if (subtype === 'Ink' && Array.isArray(a.inkLists) && a.inkLists.length) {
      const color = rgbArrayToHex(a.color, '#0984e3');
      const sw = a.borderStyle?.width || 2.2;
      const strokes = a.inkLists
        .map((list) => {
          const pts = [];
          if (list.length && typeof list[0] === 'object' && 'x' in list[0]) {
            for (const p of list) pts.push(pdfPointToCanonical(p.x, p.y, metrics));
          } else {
            for (let i = 0; i + 1 < list.length; i += 2) {
              pts.push(pdfPointToCanonical(list[i], list[i + 1], metrics));
            }
          }
          return pts.length ? createDrawingStroke({ brush: 'pen', color, strokeWidth: sw, opacity: 1, points: pts }) : null;
        })
        .filter(Boolean);
      if (strokes.length) {
        out.push(createAnnotation('drawing', { title: 'Drawing', note: contents, comments, resolved, color, strokeWidth: sw, strokes, author }));
      }
    } else if (subtype === 'Text') {
      const lines = contents.split('\n');
      const title = lines.length > 1 ? lines[0] : 'Note';
      const body = lines.length > 1 ? lines.slice(1).join('\n') : contents;
      out.push(
        createAnnotation('sticky', {
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
          color: rgbArrayToHex(a.color, '#ffe066'),
          title,
          text: body,
          comments,
          resolved,
          author,
        })
      );
    } else if (subtype === 'FreeText') {
      out.push(
        createAnnotation('textbox', {
          x: rect.x,
          y: rect.y,
          width: Math.max(80, rect.width),
          height: Math.max(28, rect.height),
          text: contents,
          comments,
          resolved,
          color: '#1e293b',
          borderColor: rgbArrayToHex(a.color, '#cbd5e1'),
          author,
        })
      );
    } else if (subtype === 'Square' || subtype === 'Circle' || subtype === 'Line') {
      out.push(
        createAnnotation('shape', {
          shapeKind: subtype === 'Square' ? 'rect' : subtype === 'Circle' ? 'ellipse' : 'line',
          x1: rect.x,
          y1: rect.y,
          x2: rect.x + rect.width,
          y2: rect.y + rect.height,
          color: rgbArrayToHex(a.color, '#0984e3'),
          strokeWidth: a.borderStyle?.width || 2,
          note: contents,
          comments,
          resolved,
          author,
        })
      );
    } else if (subtype === 'Link' && a.url) {
      out.push(
        createAnnotation('link', {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          linkType: 'url',
          url: a.url,
          label: contents || '',
          color: '#0984e3',
          author,
        })
      );
    }
  }
  return out;
}

export class PdfDocumentSession {
  constructor({ maxCachePages = 8 } = {}) {
    this.sources = new Map();
    this.pageCache = new CanvasLRUCache(maxCachePages);
    this.thumbCache = new Map();
    this.textCache = new Map();
    this.inflightRenders = new Map();
  }

  setQualityLimit(maxCachePages) {
    this.pageCache.setMaxEntries(maxCachePages);
  }

  async addSource(sourceKey, rawBytes, fileName = 'Document.pdf') {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    const copyForWorker = bytes.slice();
    const loadingTask = pdfjsLib.getDocument({
      data: copyForWorker,
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: false,
    });
    const pdfjsDoc = await loadingTask.promise;
    this.sources.set(sourceKey, { bytes, pdfjsDoc, fileName });

    const pageSpecs = [];
    const importedAnnotationsByIndex = {};

    for (let i = 1; i <= pdfjsDoc.numPages; i++) {
      const page = await pdfjsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1, rotation: 0 });
      pageSpecs.push({
        kind: 'pdf',
        sourceKey,
        sourcePageIndex: i - 1,
        width: vp.width,
        height: vp.height,
        rotation: 0,
      });

      // Extract any existing standard PDF annotations so they show up in Left Sidebar & are editable!
      try {
        const rawAnnots = await page.getAnnotations({ intent: 'display' });
        const converted = convertPdfjsAnnotationsToScene(rawAnnots, vp.width, vp.height);
        if (converted.length > 0) {
          importedAnnotationsByIndex[i - 1] = converted;
        }
      } catch {
        // ignore malformed annotations on external PDFs
      }
      page.cleanup();
    }

    let metadata = {};
    try {
      const metaObj = await pdfjsDoc.getMetadata();
      const info = metaObj?.info || {};
      metadata = {
        title: info.Title || '',
        author: info.Author || '',
        subject: info.Subject || '',
        keywords: info.Keywords || '',
        creator: info.Creator || '',
      };
    } catch {
      // ignore
    }

    let outline = [];
    try {
      const rawOutline = await pdfjsDoc.getOutline();
      if (Array.isArray(rawOutline)) {
        outline = await this.resolveOutlineTree(pdfjsDoc, rawOutline);
      }
    } catch {
      outline = [];
    }

    let embeddedWorkspaceJson = null;
    try {
      const attachments = await pdfjsDoc.getAttachments();
      if (attachments) {
        const key = Object.keys(attachments).find(
          (k) => k.toLowerCase().includes('feder-notes.fnotes.json') || k === EMBEDDED_PAYLOAD_KEY
        );
        if (key && attachments[key]?.content) {
          embeddedWorkspaceJson = new TextDecoder('utf-8').decode(attachments[key].content);
        }
      }
    } catch {
      // ignore
    }

    let liveAnnotationsByIndex = {};
    try {
      liveAnnotationsByIndex = await extractLivePdfAnnotations(bytes);
    } catch {
      liveAnnotationsByIndex = {};
    }

    return {
      sourceKey,
      numPages: pdfjsDoc.numPages,
      pageSpecs,
      importedAnnotationsByIndex,
      liveAnnotationsByIndex,
      metadata,
      outline,
      embeddedWorkspaceJson,
    };
  }

  async resolveOutlineTree(pdfjsDoc, nodes) {
    const result = [];
    for (const node of nodes || []) {
      let pageIndex = 0;
      try {
        let dest = node.dest;
        if (typeof dest === 'string') dest = await pdfjsDoc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) pageIndex = await pdfjsDoc.getPageIndex(dest[0]);
      } catch {
        pageIndex = 0;
      }
      result.push({
        id: createId('bm'),
        title: node.title || 'Section',
        pageIndex,
        children: await this.resolveOutlineTree(pdfjsDoc, node.items || []),
      });
    }
    return result;
  }

  getSourceBytesMap() {
    const out = {};
    for (const [k, v] of this.sources.entries()) out[k] = v.bytes;
    return out;
  }

  /**
   * Render PDF page canvas with annotationMode: 0 (DISABLE) so PDF /Annots are rendered
   * strictly by Feder Notes' interactive vector/DOM layer — zero ghost/duplicate notes!
   */
  async renderPageBitmap(sourceKey, sourcePageIndex, rotation = 0, scale = 1, maxDpr = 1.5) {
    const src = this.sources.get(sourceKey);
    if (!src) return null;

    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, maxDpr);
    const effectiveScale = Math.max(0.2, Math.min(4.5, Math.round(scale * dpr * 100) / 100));
    const cacheKey = `${sourceKey}:${sourcePageIndex}:${rotation}:${effectiveScale}`;

    const cached = this.pageCache.get(cacheKey);
    if (cached) return cached;
    if (this.inflightRenders.has(cacheKey)) return this.inflightRenders.get(cacheKey);

    const promise = (async () => {
      try {
        const page = await src.pdfjsDoc.getPage(sourcePageIndex + 1);
        const vp = page.getViewport({ scale: effectiveScale, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
        page.cleanup();

        const entry = { canvas, width: canvas.width, height: canvas.height, effectiveScale };
        this.pageCache.set(cacheKey, entry);
        return entry;
      } finally {
        this.inflightRenders.delete(cacheKey);
      }
    })();

    this.inflightRenders.set(cacheKey, promise);
    return promise;
  }

  async renderThumbnail(sourceKey, sourcePageIndex, rotation = 0, targetWidth = 124) {
    const src = this.sources.get(sourceKey);
    if (!src) return null;

    const cacheKey = `${sourceKey}:${sourcePageIndex}:${rotation}:${targetWidth}`;
    if (this.thumbCache.has(cacheKey)) return this.thumbCache.get(cacheKey);

    const page = await src.pdfjsDoc.getPage(sourcePageIndex + 1);
    const baseVp = page.getViewport({ scale: 1, rotation });
    const scale = targetWidth / Math.max(1, baseVp.width);
    const vp = page.getViewport({ scale, rotation });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: 0 }).promise;
    page.cleanup();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    canvas.width = 0;
    canvas.height = 0;

    if (this.thumbCache.size > 48) {
      const oldest = this.thumbCache.keys().next().value;
      this.thumbCache.delete(oldest);
    }
    this.thumbCache.set(cacheKey, dataUrl);
    return dataUrl;
  }

  async extractPageText(sourceKey, sourcePageIndex, rotation = 0) {
    const src = this.sources.get(sourceKey);
    if (!src) return { fullText: '', items: [] };

    const cacheKey = `${sourceKey}:${sourcePageIndex}:${rotation}`;
    if (this.textCache.has(cacheKey)) return this.textCache.get(cacheKey);

    const page = await src.pdfjsDoc.getPage(sourcePageIndex + 1);
    const vp = page.getViewport({ scale: 1, rotation });
    const textContent = await page.getTextContent();
    page.cleanup();

    const rawItems = [];
    for (const item of textContent.items || []) {
      if (!item.str) continue;
      const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 10;
      const width = Math.max(2, item.width || fontHeight * item.str.length * 0.5);
      const x = tx[4];
      const y = tx[5] - fontHeight * 0.85;

      rawItems.push({
        str: item.str,
        fontSize: fontHeight,
        hasEOL: Boolean(item.hasEOL),
        rect: { x, y, width, height: fontHeight * 1.15 },
      });
    }

    const result = mergeAndNormalizePdfTextItems(rawItems);
    this.textCache.set(cacheKey, result);
    return result;
  }

  async rasterizePageWithRedactions(pageDesc, metrics, redactions = [], scale = 2.0) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(metrics.totalWidth * scale));
    canvas.height = Math.max(1, Math.round(metrics.totalHeight * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = pageDesc.marginBg || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (pageDesc.kind === 'pdf' && this.sources.has(pageDesc.sourceKey)) {
      const src = this.sources.get(pageDesc.sourceKey);
      const pdfPage = await src.pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
      const vp = pdfPage.getViewport({ scale, rotation: pageDesc.rotation || 0 });
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.floor(vp.width));
      tmp.height = Math.max(1, Math.floor(vp.height));
      const tCtx = tmp.getContext('2d', { alpha: false });
      tCtx.fillStyle = '#ffffff';
      tCtx.fillRect(0, 0, tmp.width, tmp.height);
      await pdfPage.render({ canvasContext: tCtx, viewport: vp, annotationMode: 0 }).promise;
      pdfPage.cleanup();

      const sx = (metrics.crop.left || 0) * scale;
      const sy = (metrics.crop.top || 0) * scale;
      const sw = metrics.contentWidth * scale;
      const sh = metrics.contentHeight * scale;
      ctx.drawImage(tmp, sx, sy, sw, sh, metrics.margins.left * scale, metrics.margins.top * scale, sw, sh);
      tmp.width = 0;
      tmp.height = 0;
    }

    for (const r of redactions) {
      ctx.fillStyle = r.style === 'whiteout' ? '#ffffff' : '#000000';
      ctx.fillRect((r.x + metrics.margins.left) * scale, (r.y + metrics.margins.top) * scale, r.width * scale, r.height * scale);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = 0;
    canvas.height = 0;
    return new Uint8Array(await blob.arrayBuffer());
  }

  getCacheStats() {
    return {
      ...this.pageCache.getStats(),
      thumbnails: this.thumbCache.size,
      indexedTextPages: this.textCache.size,
    };
  }

  async destroy() {
    this.pageCache.clear();
    this.thumbCache.clear();
    this.textCache.clear();
    for (const src of this.sources.values()) {
      try {
        await src.pdfjsDoc.destroy();
      } catch {
        // ignore
      }
    }
    this.sources.clear();
  }
}
