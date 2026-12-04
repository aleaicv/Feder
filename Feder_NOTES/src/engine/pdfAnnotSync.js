/**
 * Feder Notes — Bidirectional PDF /Annots & Adobe Acrobat Reply Sync Engine
 *
 * Reads live ISO 32000-1 PDF annotations directly via pdf-lib so we preserve:
 *   - Exact /NM IDs (matching Feder Notes annotation & reply IDs 1:1)
 *   - Threaded /IRT ("In Reply To") + /RT /R replies (including nested replies-to-replies)
 *   - Acrobat review/done status (/StateModel Marked/Review + /State Marked/Completed/Accepted)
 *   - Full Unicode UTF-16BE & WinAnsi /Contents, /T (author), and /Subj
 *   - Brand-new annotations & comment edits made in Adobe Acrobat, Preview, Foxit, etc.
 */

import {
  PDFDocument,
  PDFName,
  PDFArray,
  PDFDict,
  PDFRef,
  PDFString,
  PDFHexString,
  PDFNumber,
} from 'pdf-lib';
import {
  createId,
  createAnnotation,
  createDrawingStroke,
  getPageMetrics,
  getAnnotationBounds,
  pdfRectToCanonical,
  pdfPointToCanonical,
} from './sceneGraph.js';
import { normalizePdfText } from './textNormalize.js';

function decodePdfTextObj(obj) {
  if (!obj) return '';
  try {
    if (obj instanceof PDFHexString || obj instanceof PDFString) {
      return obj.decodeText();
    }
    if (typeof obj.decodeText === 'function') {
      return obj.decodeText();
    }
    if (typeof obj.asString === 'function') {
      return obj.asString();
    }
  } catch {
    // fallback below
  }
  return '';
}

function getDictName(dict, key, context) {
  const raw = dict.get(PDFName.of(key));
  const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw;
  if (resolved instanceof PDFName) {
    return resolved.decodeText();
  }
  return '';
}

function getDictText(dict, key, context) {
  const raw = dict.get(PDFName.of(key));
  const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw;
  return decodePdfTextObj(resolved);
}

function getNumberArray(dict, key, context) {
  const raw = dict.get(PDFName.of(key));
  const arr = raw instanceof PDFRef ? context.lookup(raw) : raw;
  if (!(arr instanceof PDFArray)) return null;
  const out = [];
  for (let i = 0; i < arr.size(); i++) {
    const item = arr.get(i);
    const val = item instanceof PDFRef ? context.lookup(item) : item;
    if (val instanceof PDFNumber) out.push(val.asNumber());
  }
  return out;
}

function rgbArrayToHex(colorArr, fallback = '#ffe066') {
  if (!colorArr || colorArr.length < 3) return fallback;
  const max = Math.max(colorArr[0], colorArr[1], colorArr[2]);
  const scale = max <= 1 ? 255 : 1;
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v * scale))).toString(16).padStart(2, '0');
  return `#${toHex(colorArr[0])}${toHex(colorArr[1])}${toHex(colorArr[2])}`;
}

function parsePdfDateSortable(d) {
  if (!d || typeof d !== 'string') return '';
  const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(d);
  if (!m) return d;
  return `${m[1]}${m[2] || '01'}${m[3] || '01'}${m[4] || '00'}${m[5] || '00'}${m[6] || '00'}`;
}

function interpretResolvedState(state, stateModel) {
  const st = (state || '').trim().toLowerCase();
  const sm = (stateModel || '').trim().toLowerCase();
  if (!st && !sm) return null;
  if (st === 'marked' || st === 'completed' || st === 'accepted') return true;
  if (st === 'unmarked' || st === 'none' || st === 'rejected' || st === 'cancelled') return false;
  return null;
}

/**
 * Extract all live PDF /Annots from raw PDF bytes using pdf-lib, grouping /IRT replies
 * and Acrobat Marked/Review status annotations cleanly onto their root parent annotations.
 */
export async function extractLivePdfAnnotations(pdfBytes) {
  if (!pdfBytes || !pdfBytes.byteLength) return {};
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const ctx = doc.context;
    const pages = doc.getPages();
    const byPageIndex = {};

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const page = pages[pIdx];
      const { width: pageWidth, height: pageHeight } = page.getSize();
      const annotsRaw = page.node.get(PDFName.of('Annots'));
      const annotsArr = annotsRaw instanceof PDFRef ? ctx.lookup(annotsRaw) : annotsRaw;
      if (!(annotsArr instanceof PDFArray) || annotsArr.size() === 0) continue;

      const parsed = [];
      const byRefTag = new Map();

      for (let i = 0; i < annotsArr.size(); i++) {
        const entry = annotsArr.get(i);
        const refTag = entry instanceof PDFRef ? entry.tag : `inline_${i}`;
        const dict = entry instanceof PDFRef ? ctx.lookup(entry) : entry;
        if (!(dict instanceof PDFDict)) continue;

        const subtype = getDictName(dict, 'Subtype', ctx);
        if (!subtype || subtype === 'Popup' || subtype === 'Widget') continue;

        const irtRaw = dict.get(PDFName.of('IRT'));
        const irtRefTag = irtRaw instanceof PDFRef ? irtRaw.tag : null;
        const rt = getDictName(dict, 'RT', ctx) || (irtRefTag ? 'R' : '');

        const rect = getNumberArray(dict, 'Rect', ctx);
        const quadPoints = getNumberArray(dict, 'QuadPoints', ctx);
        const colorArr = getNumberArray(dict, 'C', ctx);

        // InkList: array of number arrays
        let inkLists = null;
        const inkRaw = dict.get(PDFName.of('InkList'));
        const inkArr = inkRaw instanceof PDFRef ? ctx.lookup(inkRaw) : inkRaw;
        if (inkArr instanceof PDFArray) {
          inkLists = [];
          for (let j = 0; j < inkArr.size(); j++) {
            const subRaw = inkArr.get(j);
            const sub = subRaw instanceof PDFRef ? ctx.lookup(subRaw) : subRaw;
            if (sub instanceof PDFArray) {
              const nums = [];
              for (let k = 0; k < sub.size(); k++) {
                const nRaw = sub.get(k);
                const n = nRaw instanceof PDFRef ? ctx.lookup(nRaw) : nRaw;
                if (n instanceof PDFNumber) nums.push(n.asNumber());
              }
              if (nums.length >= 2) inkLists.push(nums);
            }
          }
        }

        // Border stroke width (/BS -> /W)
        let borderWidth = 2;
        const bsRaw = dict.get(PDFName.of('BS'));
        const bsDict = bsRaw instanceof PDFRef ? ctx.lookup(bsRaw) : bsRaw;
        if (bsDict instanceof PDFDict) {
          const wRaw = bsDict.get(PDFName.of('W'));
          const w = wRaw instanceof PDFRef ? ctx.lookup(wRaw) : wRaw;
          if (w instanceof PDFNumber) borderWidth = w.asNumber();
        }

        // Link URL (/A -> /URI)
        let url = '';
        const aRaw = dict.get(PDFName.of('A'));
        const aDict = aRaw instanceof PDFRef ? ctx.lookup(aRaw) : aRaw;
        if (aDict instanceof PDFDict) {
          url = getDictText(aDict, 'URI', ctx);
        }

        const nm = getDictText(dict, 'NM', ctx).trim();
        const author = normalizePdfText(getDictText(dict, 'T', ctx)).trim();
        const contents = normalizePdfText(getDictText(dict, 'Contents', ctx));
        const subject = normalizePdfText(getDictText(dict, 'Subj', ctx)).trim();
        const state = getDictText(dict, 'State', ctx).trim();
        const stateModel = getDictText(dict, 'StateModel', ctx).trim();
        const modDate = getDictText(dict, 'M', ctx).trim();
        const creationDate = getDictText(dict, 'CreationDate', ctx).trim();

        const item = {
          orderIndex: i,
          refTag,
          nm,
          subtype,
          irtRefTag,
          rt,
          rect,
          quadPoints,
          inkLists,
          colorArr,
          borderWidth,
          url,
          author,
          contents,
          subject,
          state,
          stateModel,
          sortDate: parsePdfDateSortable(modDate || creationDate),
          replies: [],
          resolvedState: null,
          resolvedStateSortKey: '',
        };
        parsed.push(item);
        byRefTag.set(refTag, item);
      }

      // Resolve /IRT chains (including reply-to-reply) onto their root parent annotation
      const roots = [];
      const resolveRoot = (item) => {
        const visited = new Set([item.refTag]);
        let cur = item;
        while (cur.irtRefTag && cur.rt !== 'Group') {
          if (visited.has(cur.irtRefTag)) break;
          visited.add(cur.irtRefTag);
          const parent = byRefTag.get(cur.irtRefTag);
          if (!parent) break;
          cur = parent;
        }
        return cur;
      };

      for (const item of parsed) {
        if (item.irtRefTag && item.rt !== 'Group') {
          const root = resolveRoot(item);
          if (root && root !== item) {
            const stateVal = interpretResolvedState(item.state, item.stateModel);
            if (item.stateModel || item.state) {
              // Acrobat Marked / Review state record -> update parent resolved flag, do not add as fake reply
              if (stateVal !== null) {
                const key = `${item.sortDate}_${String(item.orderIndex).padStart(6, '0')}`;
                if (!root.resolvedStateSortKey || key >= root.resolvedStateSortKey) {
                  root.resolvedState = stateVal;
                  root.resolvedStateSortKey = key;
                }
              }
            } else if (item.contents.trim()) {
              root.replies.push({
                id: item.nm || createId('cmt'),
                nm: item.nm || null,
                author: item.author || 'Reviewer',
                text: item.contents.trim(),
                sortDate: item.sortDate,
                orderIndex: item.orderIndex,
              });
            }
            continue;
          }
        }
        roots.push(item);
      }

      // Sort each root's replies chronologically (falling back to PDF /Annots order)
      for (const r of roots) {
        if (r.replies.length > 1) {
          r.replies.sort((a, b) => {
            if (a.sortDate && b.sortDate && a.sortDate !== b.sortDate) {
              return a.sortDate.localeCompare(b.sortDate);
            }
            return a.orderIndex - b.orderIndex;
          });
        }
      }

      if (roots.length > 0) {
        byPageIndex[pIdx] = { pageWidth, pageHeight, roots };
      }
    }

    return byPageIndex;
  } catch {
    return {};
  }
}

/**
 * Convert a parsed live PDF root annotation (with its /IRT replies & state) into a Feder Notes annotation.
 */
export function convertLiveRootToSceneAnnotation(live, metrics) {
  if (!live || !live.rect || live.rect.length < 4) return null;
  const rect = pdfRectToCanonical(live.rect, metrics);
  const subtype = live.subtype;
  const author = live.author || '';
  const contents = (live.contents || '').trim();
  const comments = (live.replies || []).map((r) => ({
    id: r.nm || r.id || createId('cmt'),
    author: r.author || 'Reviewer',
    text: r.text,
  }));
  const resolved = Boolean(live.resolvedState);
  const baseExtras = {
    ...(live.nm ? { id: live.nm } : {}),
    author,
    comments,
    resolved,
  };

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
    if (Array.isArray(live.quadPoints) && live.quadPoints.length >= 8) {
      for (let i = 0; i + 7 < live.quadPoints.length; i += 8) {
        const xs = [live.quadPoints[i], live.quadPoints[i + 2], live.quadPoints[i + 4], live.quadPoints[i + 6]];
        const ys = [live.quadPoints[i + 1], live.quadPoints[i + 3], live.quadPoints[i + 5], live.quadPoints[i + 7]];
        rects.push(pdfRectToCanonical([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], metrics));
      }
    }
    if (!rects.length) rects.push(rect);
    return createAnnotation('markup', {
      ...baseExtras,
      markupKind,
      color: rgbArrayToHex(live.colorArr, markupKind === 'highlight' ? '#ffe066' : '#e03131'),
      opacity: markupKind === 'highlight' ? 0.42 : 0.9,
      rects,
      selectedText: '',
      note: contents,
    });
  }

  if (subtype === 'Ink' && Array.isArray(live.inkLists) && live.inkLists.length) {
    const color = rgbArrayToHex(live.colorArr, '#0984e3');
    const sw = live.borderWidth || 2.2;
    const strokes = live.inkLists
      .map((nums) => {
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) {
          pts.push(pdfPointToCanonical(nums[i], nums[i + 1], metrics));
        }
        return pts.length ? createDrawingStroke({ brush: 'pen', color, strokeWidth: sw, opacity: 1, points: pts }) : null;
      })
      .filter(Boolean);
    if (strokes.length) {
      return createAnnotation('drawing', {
        ...baseExtras,
        title: 'Drawing',
        note: contents,
        color,
        strokeWidth: sw,
        strokes,
      });
    }
  }

  if (subtype === 'Text') {
    const title = live.subject && live.subject !== 'Sticky Note' ? live.subject : 'Note';
    return createAnnotation('sticky', {
      ...baseExtras,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      color: rgbArrayToHex(live.colorArr, '#ffe066'),
      title,
      text: contents,
    });
  }

  if (subtype === 'FreeText') {
    return createAnnotation('textbox', {
      ...baseExtras,
      x: rect.x,
      y: rect.y,
      width: Math.max(80, rect.width),
      height: Math.max(28, rect.height),
      text: contents,
      color: '#1e293b',
      borderColor: rgbArrayToHex(live.colorArr, '#cbd5e1'),
    });
  }

  if (subtype === 'Square' || subtype === 'Circle' || subtype === 'Line') {
    return createAnnotation('shape', {
      ...baseExtras,
      shapeKind: subtype === 'Square' ? 'rect' : subtype === 'Circle' ? 'ellipse' : 'line',
      x1: rect.x,
      y1: rect.y,
      x2: rect.x + rect.width,
      y2: rect.y + rect.height,
      color: rgbArrayToHex(live.colorArr, '#0984e3'),
      strokeWidth: live.borderWidth || 2,
      note: contents,
    });
  }

  if (subtype === 'Link' && live.url) {
    return createAnnotation('link', {
      ...baseExtras,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      linkType: 'url',
      url: live.url,
      label: contents || '',
      color: '#0984e3',
    });
  }

  return null;
}

function isCompatibleSubtype(wsType, pdfSubtype) {
  if (wsType === 'markup') return ['Highlight', 'Underline', 'StrikeOut', 'Squiggly'].includes(pdfSubtype);
  if (wsType === 'textbox' || wsType === 'callout') return pdfSubtype === 'FreeText';
  if (wsType === 'sticky') return pdfSubtype === 'Text';
  if (wsType === 'drawing' || wsType === 'ink') return pdfSubtype === 'Ink';
  if (wsType === 'shape') return ['Square', 'Circle', 'Line'].includes(pdfSubtype);
  if (wsType === 'image' || wsType === 'redaction') return pdfSubtype === 'Stamp';
  if (wsType === 'link') return pdfSubtype === 'Link';
  return false;
}

function rectsNear(a, b) {
  if (!a || !b) return false;
  const acx = a.x + a.width / 2;
  const acy = a.y + a.height / 2;
  const bcx = b.x + b.width / 2;
  const bcy = b.y + b.height / 2;
  if (Math.hypot(acx - bcx, acy - bcy) <= 18) return true;
  const ox = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = ox * oy;
  const minArea = Math.max(1, Math.min(a.width * a.height, b.width * b.height));
  return inter / minArea >= 0.45;
}

function normReplySig(author, text) {
  return `${(author || '').trim().toLowerCase()}|${(text || '').trim().replace(/\s+/g, ' ')}`;
}

function mergeReplies(existingComments = [], liveReplies = []) {
  const merged = existingComments.map((c) => ({ ...c }));
  let changed = false;

  for (const r of liveReplies) {
    const cleanText = (r.text || '').trim();
    if (!cleanText) continue;

    // 1. Exact ID (/NM) match -> update text if edited in Acrobat
    if (r.nm) {
      const byId = merged.find((c) => c.id === r.nm);
      if (byId) {
        if (byId.text.trim() !== cleanText) {
          byId.text = cleanText;
          changed = true;
        }
        continue;
      }
    }

    // 2. Content match (same author + same text)
    const sig = normReplySig(r.author, cleanText);
    const existsBySig = merged.some((c) => normReplySig(c.author, c.text) === sig);
    if (existsBySig) continue;

    merged.push({
      id: r.nm || createId('cmt'),
      author: r.author || 'Reviewer',
      text: cleanText,
    });
    changed = true;
  }

  return { comments: merged, changed };
}

/**
 * Reconcile a restored Feder Notes workspace (from embedded JSON or sidecar) against the
 * live PDF /Annots parsed directly from the file. Pulls in replies, comment edits,
 * Marked/Done checkmarks, and brand-new annotations created in Adobe Acrobat or other viewers!
 */
export function reconcileWorkspaceWithLivePdfAnnots(workspace, liveByPageIndex) {
  if (!workspace || !liveByPageIndex || Object.keys(liveByPageIndex).length === 0) {
    return workspace;
  }

  let anyChanged = false;
  const nextAnnotationsByPage = { ...(workspace.annotationsByPage || {}) };

  workspace.pages.forEach((page, idx) => {
    const liveEntry = liveByPageIndex[idx];
    if (!liveEntry || !liveEntry.roots?.length) return;

    const metrics = getPageMetrics(page);
    const existingList = (nextAnnotationsByPage[page.id] || []).map((a) => ({ ...a }));
    const matchedIndices = new Set();
    const addedAnns = [];
    let pageChanged = false;

    for (const live of liveEntry.roots) {
      // 1. Match by exact Feder Notes ID stored in PDF /NM
      let matchIdx = -1;
      if (live.nm) {
        matchIdx = existingList.findIndex((a, i) => !matchedIndices.has(i) && a.id === live.nm);
      }

      // 2. Fallback: match by compatible type & geometric overlap (if external editor regenerated /NM)
      if (matchIdx === -1 && live.rect && live.rect.length >= 4) {
        const liveRect = pdfRectToCanonical(live.rect, metrics);
        matchIdx = existingList.findIndex(
          (a, i) => !matchedIndices.has(i) && isCompatibleSubtype(a.type, live.subtype) && rectsNear(getAnnotationBounds(a), liveRect)
        );
      }

      if (matchIdx >= 0) {
        matchedIndices.add(matchIdx);
        const wsAnn = existingList[matchIdx];

        // A. Merge Acrobat /IRT replies into wsAnn.comments
        if (live.replies?.length > 0) {
          const { comments, changed } = mergeReplies(wsAnn.comments || [], live.replies);
          if (changed) {
            wsAnn.comments = comments;
            pageChanged = true;
          }
        }

        // B. Sync comment/text edits made in Acrobat
        const liveText = (live.contents || '').trim();
        if (liveText) {
          if (['markup', 'drawing', 'ink', 'shape', 'image', 'redaction'].includes(wsAnn.type)) {
            const curNote = (wsAnn.note || '').trim();
            const legacyFallbacks = new Set(
              [wsAnn.selectedText, wsAnn.title, wsAnn.label].filter(Boolean).map((v) => normalizePdfText(v).trim())
            );
            if (liveText !== curNote && !legacyFallbacks.has(liveText)) {
              wsAnn.note = liveText;
              pageChanged = true;
            }
          } else if (wsAnn.type === 'sticky') {
            const curText = (wsAnn.text || '').trim();
            const legacySticky = [wsAnn.title, wsAnn.text, ...(wsAnn.comments || []).map((c) => `${c.author || 'Reply'}: ${c.text}`)]
              .filter(Boolean)
              .join('\n')
              .trim();
            if (liveText !== curText && liveText !== legacySticky) {
              wsAnn.text = liveText;
              pageChanged = true;
            }
          } else if (wsAnn.type === 'textbox' || wsAnn.type === 'callout') {
            const curText = (wsAnn.text || '').trim();
            if (liveText !== curText) {
              wsAnn.text = liveText;
              pageChanged = true;
            }
          }
        }

        // C. Sync Acrobat Marked/Completed status into resolved checkmark
        if (live.resolvedState !== null && Boolean(wsAnn.resolved) !== live.resolvedState) {
          wsAnn.resolved = live.resolvedState;
          pageChanged = true;
        }
      } else {
        // Brand-new annotation added in Adobe Acrobat (or another external PDF editor)!
        const imported = convertLiveRootToSceneAnnotation(live, metrics);
        if (imported) {
          addedAnns.push(imported);
          pageChanged = true;
        }
      }
    }

    if (pageChanged) {
      nextAnnotationsByPage[page.id] = [...existingList, ...addedAnns];
      anyChanged = true;
    }
  });

  if (!anyChanged) return workspace;
  return {
    ...workspace,
    annotationsByPage: nextAnnotationsByPage,
  };
}
