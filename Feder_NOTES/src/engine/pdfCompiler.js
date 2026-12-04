/**
 * Feder Notes — Deterministic Lossless PDF Compiler (pdf-lib)
 *
 * Supports two clean modes:
 *  1. Editable PDF (Default):
 *     - Embeds original PDF pages losslessly with 4-sided MediaBox expansion.
 *     - Emits every annotation (grouped drawings, highlights/markups, shapes,
 *       text/LaTeX boxes, callouts, sticky notes, images/signatures, redactions,
 *       links) as a native PDF /Annot with an exact /AP Appearance Form XObject
 *       so Chrome, Edge, Adobe Acrobat, and Preview render them 1:1 identically,
 *       while reopening in Feder Notes keeps every note 100% editable with zero
 *       ghost/duplicate rendering!
 *     - Embeds normalized feder-notes.fnotes.json state (already coordinate-aligned
 *       to the compiled MediaBox so margins never double on reopen).
 *  2. Flattened PDF (Optional):
 *     - Burns annotations permanently into the page content stream (and optionally
 *       rasterizes redacted pages for irreversible destructive redaction).
 */

import { PDFDocument, PDFName, PDFString, PDFHexString, PDFNumber, PDFArray, StandardFonts, rgb, degrees } from 'pdf-lib';
import {
  getPageMetrics,
  canonicalPointToPdf,
  canonicalRectToPdf,
  getAnnotationBounds,
  pointsToSmoothSvgPath,
  rectToSquigglyPath,
  serializeWorkspace,
  moveAnnotation,
  EMBEDDED_PAYLOAD_KEY,
} from './sceneGraph.js';
import { drawNoteTemplateOnPdfPage } from './pdfTemplates.js';
import { normalizePdfText } from './textNormalize.js';

export function parseColor(colorStr, fallbackHex = '#0984e3') {
  if (!colorStr || colorStr === 'transparent') return { color: null, rgbArr: [0, 0, 0], alpha: 0 };
  const s = colorStr.trim();

  const rgbaMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgbaMatch) {
    const r = Math.min(1, Number(rgbaMatch[1]) / 255);
    const g = Math.min(1, Number(rgbaMatch[2]) / 255);
    const b = Math.min(1, Number(rgbaMatch[3]) / 255);
    return {
      color: rgb(r, g, b),
      rgbArr: [r, g, b],
      alpha: rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
    };
  }

  let hex = s.startsWith('#') ? s.slice(1) : fallbackHex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  if (hex.length < 6 || !/^[0-9a-f]+$/i.test(hex.slice(0, 6))) {
    hex = fallbackHex.replace('#', '');
  }
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const alpha = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return { color: rgb(r, g, b), rgbArr: [r, g, b], alpha };
}

export function sanitizeWinAnsi(str) {
  if (!str) return '';
  const normalized = normalizePdfText(String(str));
  const map = {
    '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"',
    '\u2013': '-', '\u2014': '--', '\u2026': '...', '\u2022': '*',
    '\u2192': '->', '\u2190': '<-', '\u21D2': '=>', '\u2264': '<=',
    '\u2265': '>=', '\u2260': '!=', '\u2248': '~=', '\u00D7': 'x',
    '\u00B1': '+/-', '\u2212': '-', '\u03B1': 'alpha', '\u03B2': 'beta',
    '\u03B3': 'gamma', '\u03B4': 'delta', '\u03B5': 'eps', '\u03B8': 'theta',
    '\u03BB': 'lambda', '\u03BC': 'mu', '\u03C0': 'pi', '\u03C3': 'sigma',
    '\u03A3': 'Sum', '\u03A9': 'Omega', '\u221E': 'inf', '\u221A': 'sqrt',
  };
  let out = '';
  for (const ch of normalized) {
    if (map[ch]) {
      out += map[ch];
    } else {
      const code = ch.charCodeAt(0);
      if (code === 10 || code === 13 || code === 9 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
        out += ch;
      } else {
        out += '?';
      }
    }
  }
  return out;
}

function wrapTextLines(text, font, fontSize, maxWidth) {
  const safe = sanitizeWinAnsi(text);
  const paragraphs = safe.split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function decodeDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const b64 = match[2];
  let bytes;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else if (typeof globalThis.Buffer === 'function') {
    bytes = new Uint8Array(globalThis.Buffer.from(b64, 'base64'));
  } else {
    return null;
  }
  return { mime, bytes };
}

async function embedStandardFonts(doc) {
  return {
    sans: await doc.embedFont(StandardFonts.Helvetica),
    sansBold: await doc.embedFont(StandardFonts.HelveticaBold),
    sansItalic: await doc.embedFont(StandardFonts.HelveticaOblique),
    sansBoldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    serif: await doc.embedFont(StandardFonts.TimesRoman),
    serifBold: await doc.embedFont(StandardFonts.TimesRomanBold),
    serifItalic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    serifBoldItalic: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
    mono: await doc.embedFont(StandardFonts.Courier),
    monoBold: await doc.embedFont(StandardFonts.CourierBold),
  };
}

function pickFont(fonts, family, bold, italic) {
  if (family === 'serif') {
    if (bold && italic) return fonts.serifBoldItalic;
    if (bold) return fonts.serifBold;
    if (italic) return fonts.serifItalic;
    return fonts.serif;
  }
  if (family === 'mono') return bold ? fonts.monoBold : fonts.mono;
  if (bold && italic) return fonts.sansBoldItalic;
  if (bold) return fonts.sansBold;
  if (italic) return fonts.sansItalic;
  return fonts.sans;
}

function drawMarginFrame(targetPage, pageDesc, metrics) {
  const { margins, contentWidth, contentHeight, totalWidth, totalHeight } = metrics;
  const hasMargins = margins.top > 0 || margins.right > 0 || margins.bottom > 0 || margins.left > 0;
  if (!hasMargins) return;

  const { color: bgCol } = parseColor(pageDesc.marginBg || '#fbfbf9', '#fbfbf9');
  if (bgCol) {
    targetPage.drawRectangle({ x: 0, y: 0, width: totalWidth, height: totalHeight, color: bgCol });
  }

  const rule = pageDesc.marginRule || 'subtle';
  const ruleCol = rgb(0.86, 0.88, 0.91);
  if (rule === 'lined') {
    const drawSideLines = (xStart, xEnd) => {
      if (xEnd - xStart < 24) return;
      for (let y = margins.bottom + contentHeight - 24; y >= margins.bottom + 16; y -= 22) {
        targetPage.drawLine({ start: { x: xStart + 10, y }, end: { x: xEnd - 10, y }, thickness: 0.45, color: ruleCol });
      }
    };
    if (margins.left >= 40) drawSideLines(0, margins.left);
    if (margins.right >= 40) drawSideLines(margins.left + contentWidth, totalWidth);
  } else if (rule === 'dot') {
    const drawSideDots = (xStart, xEnd) => {
      if (xEnd - xStart < 24) return;
      for (let x = xStart + 14; x < xEnd - 10; x += 16) {
        for (let y = margins.bottom + 16; y < margins.bottom + contentHeight - 10; y += 16) {
          targetPage.drawCircle({ x, y, size: 0.7, color: ruleCol });
        }
      }
    };
    if (margins.left >= 40) drawSideDots(0, margins.left);
    if (margins.right >= 40) drawSideDots(margins.left + contentWidth, totalWidth);
  }

  targetPage.drawRectangle({
    x: margins.left,
    y: margins.bottom,
    width: contentWidth,
    height: contentHeight,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.84, 0.86, 0.9),
    borderWidth: 0.6,
  });
}

async function embedAndDrawOriginalPage(outDoc, targetPage, srcDoc, pageDesc, metrics) {
  const srcPage = srcDoc.getPage(pageDesc.sourcePageIndex);
  const { width: rawW, height: rawH } = srcPage.getSize();
  const intrinsicRot = ((srcPage.getRotation()?.angle || 0) % 360 + 360) % 360;
  const totalRot = (((intrinsicRot + (pageDesc.rotation || 0)) % 360) + 360) % 360;

  const crop = metrics.crop || { top: 0, right: 0, bottom: 0, left: 0 };
  let bb = { left: 0, bottom: 0, right: rawW, top: rawH };
  if (totalRot === 0) {
    bb = { left: crop.left, bottom: crop.bottom, right: Math.max(crop.left + 10, rawW - crop.right), top: Math.max(crop.bottom + 10, rawH - crop.top) };
  } else if (totalRot === 90) {
    bb = { left: crop.top, bottom: crop.left, right: Math.max(crop.top + 10, rawW - crop.bottom), top: Math.max(crop.left + 10, rawH - crop.right) };
  } else if (totalRot === 180) {
    bb = { left: crop.right, bottom: crop.top, right: Math.max(crop.right + 10, rawW - crop.left), top: Math.max(crop.top + 10, rawH - crop.bottom) };
  } else if (totalRot === 270) {
    bb = { left: crop.bottom, bottom: crop.right, right: Math.max(crop.bottom + 10, rawW - crop.top), top: Math.max(crop.right + 10, rawH - crop.left) };
  }

  const embedded = await outDoc.embedPage(srcPage, bb);
  const ew = embedded.width;
  const eh = embedded.height;
  const mx = metrics.margins.left;
  const my = metrics.margins.bottom;

  if (totalRot === 0) {
    targetPage.drawPage(embedded, { x: mx, y: my, width: metrics.contentWidth, height: metrics.contentHeight });
  } else if (totalRot === 90) {
    targetPage.drawPage(embedded, {
      x: mx,
      y: my + metrics.contentHeight,
      xScale: metrics.contentHeight / Math.max(1, ew),
      yScale: metrics.contentWidth / Math.max(1, eh),
      rotate: degrees(-90),
    });
  } else if (totalRot === 180) {
    targetPage.drawPage(embedded, {
      x: mx + metrics.contentWidth,
      y: my + metrics.contentHeight,
      xScale: metrics.contentWidth / Math.max(1, ew),
      yScale: metrics.contentHeight / Math.max(1, eh),
      rotate: degrees(180),
    });
  } else if (totalRot === 270) {
    targetPage.drawPage(embedded, {
      x: mx + metrics.contentWidth,
      y: my,
      xScale: metrics.contentHeight / Math.max(1, ew),
      yScale: metrics.contentWidth / Math.max(1, eh),
      rotate: degrees(90),
    });
  }
}

/**
 * Draw a single annotation onto any pdf-lib target page given metrics.
 * Used BOTH for flattened mode AND for generating standalone /AP Form XObject appearance streams!
 */
async function drawSingleAnnotationVisual(doc, page, ann, metrics, fonts, options = {}) {
  const originPdfX = metrics.margins.left;
  const originPdfY = metrics.totalHeight - metrics.margins.top;

  switch (ann.type) {
    case 'markup': {
      const { color } = parseColor(ann.color || '#ffe066');
      if (!color) break;
      const opacity = ann.opacity ?? (ann.markupKind === 'highlight' ? 0.42 : 0.9);
      for (const r of ann.rects || []) {
        const pr = canonicalRectToPdf(r, metrics);
        if (ann.markupKind === 'highlight' || !ann.markupKind) {
          page.drawRectangle({ x: pr.x, y: pr.y, width: pr.width, height: pr.height, color, opacity });
        } else if (ann.markupKind === 'underline') {
          page.drawLine({ start: { x: pr.x, y: pr.y + 1.2 }, end: { x: pr.x + pr.width, y: pr.y + 1.2 }, thickness: 1.5, color, opacity });
        } else if (ann.markupKind === 'strike') {
          const midY = pr.y + pr.height * 0.48;
          page.drawLine({ start: { x: pr.x, y: midY }, end: { x: pr.x + pr.width, y: midY }, thickness: 1.4, color, opacity });
        } else if (ann.markupKind === 'squiggly') {
          const d = rectToSquigglyPath(r);
          if (d) {
            page.drawSvgPath(d, { x: originPdfX, y: originPdfY, borderColor: color, borderWidth: 1.25, borderOpacity: opacity });
          }
        }
      }
      break;
    }

    case 'drawing': {
      for (const stroke of ann.strokes || []) {
        const d = pointsToSmoothSvgPath(stroke.points);
        if (!d) continue;
        const { color } = parseColor(stroke.color || ann.color || '#0984e3');
        if (!color) continue;
        page.drawSvgPath(d, {
          x: originPdfX,
          y: originPdfY,
          borderColor: color,
          borderWidth: stroke.strokeWidth || ann.strokeWidth || 2,
          borderOpacity: stroke.opacity ?? ann.opacity ?? 1,
          borderLineCap: 1,
        });
      }
      break;
    }

    case 'ink': {
      const d = pointsToSmoothSvgPath(ann.points);
      if (!d) break;
      const { color } = parseColor(ann.color || '#0984e3');
      if (!color) break;
      page.drawSvgPath(d, {
        x: originPdfX,
        y: originPdfY,
        borderColor: color,
        borderWidth: ann.strokeWidth || 2,
        borderOpacity: ann.opacity ?? 1,
        borderLineCap: 1,
      });
      break;
    }

    case 'shape': {
      const { color: strokeCol } = parseColor(ann.color || '#0984e3');
      const { color: fillCol, alpha: fillAlpha } = parseColor(ann.fillColor || 'transparent');
      const sw = ann.strokeWidth || 2;
      const op = ann.opacity ?? 1;

      if (ann.shapeKind === 'line' || ann.shapeKind === 'arrow') {
        const p1 = canonicalPointToPdf(ann.x1, ann.y1, metrics);
        const p2 = canonicalPointToPdf(ann.x2, ann.y2, metrics);
        page.drawLine({ start: p1, end: p2, thickness: sw, color: strokeCol, opacity: op });
        if (ann.shapeKind === 'arrow') {
          const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
          const headLen = Math.max(8, sw * 4.2);
          const spread = Math.PI / 6.5;
          page.drawLine({
            start: p2,
            end: { x: p2.x - headLen * Math.cos(angle - spread), y: p2.y - headLen * Math.sin(angle - spread) },
            thickness: sw,
            color: strokeCol,
            opacity: op,
          });
          page.drawLine({
            start: p2,
            end: { x: p2.x - headLen * Math.cos(angle + spread), y: p2.y - headLen * Math.sin(angle + spread) },
            thickness: sw,
            color: strokeCol,
            opacity: op,
          });
        }
      } else if (ann.shapeKind === 'rect') {
        const rect = canonicalRectToPdf(
          {
            x: Math.min(ann.x1, ann.x2),
            y: Math.min(ann.y1, ann.y2),
            width: Math.abs(ann.x2 - ann.x1),
            height: Math.abs(ann.y2 - ann.y1),
          },
          metrics
        );
        page.drawRectangle({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          borderColor: strokeCol,
          borderWidth: sw,
          borderOpacity: op,
          ...(fillCol && fillAlpha > 0 ? { color: fillCol, opacity: fillAlpha * op } : {}),
        });
      } else if (ann.shapeKind === 'ellipse') {
        const center = canonicalPointToPdf((ann.x1 + ann.x2) / 2, (ann.y1 + ann.y2) / 2, metrics);
        page.drawEllipse({
          x: center.x,
          y: center.y,
          xScale: Math.max(1, Math.abs(ann.x2 - ann.x1) / 2),
          yScale: Math.max(1, Math.abs(ann.y2 - ann.y1) / 2),
          borderColor: strokeCol,
          borderWidth: sw,
          borderOpacity: op,
          ...(fillCol && fillAlpha > 0 ? { color: fillCol, opacity: fillAlpha * op } : {}),
        });
      }
      break;
    }

    case 'textbox': {
      const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
      const { color: bgCol, alpha: bgAlpha } = parseColor(ann.backgroundColor || 'transparent');
      const { color: borderCol, alpha: borderAlpha } = parseColor(ann.borderColor || 'transparent');

      if ((bgCol && bgAlpha > 0) || (borderCol && borderAlpha > 0)) {
        page.drawRectangle({
          x: pr.x,
          y: pr.y,
          width: pr.width,
          height: pr.height,
          ...(bgCol && bgAlpha > 0 ? { color: bgCol, opacity: bgAlpha } : {}),
          ...(borderCol && borderAlpha > 0 && !ann.isPatch ? { borderColor: borderCol, borderWidth: 0.75, borderOpacity: borderAlpha } : {}),
        });
      }

      const hasLatex = typeof ann.text === 'string' && /\$[^$]+\$/.test(ann.text);
      if (hasLatex && typeof options.renderLatexToPngFn === 'function') {
        try {
          const rendered = await options.renderLatexToPngFn(ann);
          if (rendered?.pngBytes) {
            const img = await doc.embedPng(rendered.pngBytes);
            const pad = 4;
            const maxW = Math.max(8, pr.width - pad * 2);
            const maxH = Math.max(8, pr.height - pad * 2);
            const scale = Math.min(maxW / rendered.widthPt, maxH / rendered.heightPt, 1);
            const drawW = rendered.widthPt * scale;
            const drawH = rendered.heightPt * scale;
            page.drawImage(img, { x: pr.x + pad, y: pr.y + pr.height - pad - drawH, width: drawW, height: drawH });
            break;
          }
        } catch {
          // fallback to clean text
        }
      }

      const font = pickFont(fonts, ann.fontFamily, ann.bold, ann.italic);
      const fontSize = Math.max(6, ann.fontSize || 12);
      const { color: textCol } = parseColor(ann.color || '#1e293b', '#1e293b');
      const pad = 6;
      const lines = wrapTextLines(ann.text || '', font, fontSize, Math.max(20, pr.width - pad * 2));
      let curY = pr.y + pr.height - pad - fontSize * 0.9;
      for (const line of lines) {
        if (curY < pr.y + 2) break;
        page.drawText(line, { x: pr.x + pad, y: curY, size: fontSize, font, color: textCol });
        curY -= fontSize * 1.32;
      }
      break;
    }

    case 'callout': {
      const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
      const { color: accentCol } = parseColor(ann.color || '#0984e3', '#0984e3');
      const { color: bgCol } = parseColor(ann.backgroundColor || '#ffffff', '#ffffff');
      const anchorStyle = ann.anchorStyle || 'bar';
      const rects = ann.anchorRects || [];

      if (rects.length > 0) {
        if (anchorStyle === 'bar') {
          const minY = Math.min(...rects.map((r) => r.y));
          const maxBottom = Math.max(...rects.map((r) => r.y + r.height));
          const minX = Math.min(...rects.map((r) => r.x));
          const maxRight = Math.max(...rects.map((r) => r.x + r.width));
          const barX = ann.side === 'left' ? minX - 4 : maxRight + 4;
          const pTop = canonicalPointToPdf(barX, minY, metrics);
          const pBot = canonicalPointToPdf(barX, maxBottom, metrics);
          page.drawLine({ start: pTop, end: pBot, thickness: 2.4, color: accentCol });
        } else if (anchorStyle === 'highlight') {
          for (const r of rects) {
            const hr = canonicalRectToPdf(r, metrics);
            page.drawRectangle({ x: hr.x, y: hr.y, width: hr.width, height: hr.height, color: accentCol, opacity: 0.22 });
          }
        } else if (anchorStyle === 'underline') {
          for (const r of rects) {
            const hr = canonicalRectToPdf(r, metrics);
            page.drawLine({ start: { x: hr.x, y: hr.y + 1 }, end: { x: hr.x + hr.width, y: hr.y + 1 }, thickness: 1.5, color: accentCol });
          }
        }
      } else {
        const anchor = canonicalPointToPdf(ann.anchorX, ann.anchorY, metrics);
        const boxMidX = pr.x + pr.width / 2;
        const boxMidY = pr.y + pr.height / 2;
        const startX = anchor.x < pr.x ? pr.x : anchor.x > pr.x + pr.width ? pr.x + pr.width : boxMidX;
        page.drawLine({ start: { x: startX, y: boxMidY }, end: anchor, thickness: 1.3, color: accentCol });
      }

      page.drawRectangle({ x: pr.x, y: pr.y, width: pr.width, height: pr.height, color: bgCol, borderColor: rgb(0.84, 0.86, 0.9), borderWidth: 0.8 });
      const stripeX = ann.side === 'left' ? pr.x + pr.width - 3 : pr.x;
      page.drawRectangle({ x: stripeX, y: pr.y, width: 3, height: pr.height, color: accentCol });

      const fontSize = Math.max(7, ann.fontSize || 10.5);
      const lines = wrapTextLines(ann.text || '', fonts.sans, fontSize, Math.max(20, pr.width - 16));
      let curY = pr.y + pr.height - 8 - fontSize * 0.9;
      for (const line of lines) {
        if (curY < pr.y + 4) break;
        page.drawText(line, { x: pr.x + 8, y: curY, size: fontSize, font: fonts.sans, color: rgb(0.15, 0.17, 0.2) });
        curY -= fontSize * 1.32;
      }
      break;
    }

    case 'sticky': {
      const pt = canonicalPointToPdf(ann.x, ann.y, metrics);
      const { color: pinCol } = parseColor(ann.color || '#ffe066', '#ffe066');
      page.drawRectangle({ x: pt.x - 8, y: pt.y - 8, width: 16, height: 16, color: pinCol, borderColor: rgb(0.25, 0.25, 0.25), borderWidth: 0.7 });
      page.drawLine({ start: { x: pt.x - 4, y: pt.y + 2 }, end: { x: pt.x + 4, y: pt.y + 2 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.2) });
      page.drawLine({ start: { x: pt.x - 4, y: pt.y - 2 }, end: { x: pt.x + 2, y: pt.y - 2 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.2) });
      break;
    }

    case 'redaction': {
      const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
      const isWhite = ann.style === 'whiteout';
      page.drawRectangle({ x: pr.x, y: pr.y, width: pr.width, height: pr.height, color: isWhite ? rgb(1, 1, 1) : rgb(0, 0, 0) });
      if (ann.label && !isWhite) {
        page.drawText(sanitizeWinAnsi(ann.label), {
          x: pr.x + 4,
          y: pr.y + Math.max(2, pr.height / 2 - 4),
          size: Math.min(10, Math.max(6, pr.height * 0.5)),
          font: fonts.sansBold,
          color: rgb(1, 1, 1),
        });
      }
      break;
    }

    case 'image': {
      const decoded = decodeDataUrl(ann.dataUrl);
      if (!decoded) break;
      const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
      try {
        const embeddedImg = decoded.mime.includes('jpeg') || decoded.mime.includes('jpg')
          ? await doc.embedJpg(decoded.bytes)
          : await doc.embedPng(decoded.bytes);
        page.drawImage(embeddedImg, { x: pr.x, y: pr.y, width: pr.width, height: pr.height, opacity: ann.opacity ?? 1 });
      } catch {
        // ignore invalid image
      }
      break;
    }

    case 'link': {
      const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
      const { color: linkCol } = parseColor(ann.color || '#0984e3', '#0984e3');
      if (ann.label) {
        page.drawText(sanitizeWinAnsi(ann.label), {
          x: pr.x + 2,
          y: pr.y + Math.max(3, pr.height / 2 - 4),
          size: 10,
          font: fonts.sans,
          color: linkCol,
        });
      }
      page.drawLine({ start: { x: pr.x, y: pr.y + 1 }, end: { x: pr.x + pr.width, y: pr.y + 1 }, thickness: 0.75, color: linkCol, opacity: 0.7 });
      break;
    }

    default:
      break;
  }
}

/**
 * Compute full PDF [x1, y1, x2, y2] bounding rect of any annotation (including callout leader line).
 */
function getPdfAnnotRect(ann, metrics) {
  let b;
  if (ann.type === 'callout') {
    const rects = ann.anchorRects || [];
    const xs = [ann.anchorX, ann.x, ann.x + ann.width, ...rects.flatMap((r) => [r.x, r.x + r.width])];
    const ys = [ann.anchorY, ann.y, ann.y + ann.height, ...rects.flatMap((r) => [r.y, r.y + r.height])];
    const minX = Math.min(...xs) - 10;
    const minY = Math.min(...ys) - 10;
    const maxX = Math.max(...xs) + 10;
    const maxY = Math.max(...ys) + 10;
    b = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  } else {
    const raw = getAnnotationBounds(ann);
    const pad = 6;
    b = { x: raw.x - pad, y: raw.y - pad, width: Math.max(16, raw.width + pad * 2), height: Math.max(16, raw.height + pad * 2) };
  }
  const pr = canonicalRectToPdf(b, metrics);
  return {
    canonicalBounds: b,
    pdfRect: [pr.x, pr.y, pr.x + pr.width, pr.y + pr.height],
    width: pr.width,
    height: pr.height,
  };
}

function formatPdfDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Emit a real PDF /Annot dictionary complete with a pixel-exact /AP Form XObject Appearance Stream
 * PLUS standard ISO 32000-1 /IRT threaded reply annotations & /StateModel Marked status so
 * Adobe Acrobat, Preview, Foxit, and Chrome display comments, replies, and checkmarks 1:1 —
 * AND any replies/edits made in Adobe Acrobat sync straight back into Feder Notes on reopen!
 */
async function emitEditablePdfAnnotation(outDoc, targetPage, ann, metrics, options, linkCollectors) {
  const { canonicalBounds, pdfRect, width, height } = getPdfAnnotRect(ann, metrics);

  // Build standalone Form XObject Appearance Stream (/AP << /N ref >>)
  const tmpDoc = await PDFDocument.create();
  const tmpFonts = await embedStandardFonts(tmpDoc);
  const tmpPage = tmpDoc.addPage([width, height]);
  // Local metrics where canonical point (canonicalBounds.x, canonicalBounds.y) maps to local top-left (0, height)
  const localMetrics = {
    margins: { top: -canonicalBounds.y, left: -canonicalBounds.x, right: 0, bottom: 0 },
    totalWidth: width,
    totalHeight: height,
  };
  await drawSingleAnnotationVisual(tmpDoc, tmpPage, ann, localMetrics, tmpFonts, options);
  const embeddedAp = await outDoc.embedPage(tmpPage);
  await embeddedAp.embed();

  const { rgbArr } = parseColor(ann.color || '#0984e3', '#0984e3');
  const authorRaw = (ann.author || '').trim() || 'Feder Notes';
  const baseTimestamp = Date.now();
  const parentDateStr = formatPdfDate(new Date(baseTimestamp));

  // Map to standard PDF annotation subtype
  let subtype = 'Stamp';
  let subject = 'Annotation';
  if (ann.type === 'markup') {
    subtype =
      ann.markupKind === 'underline'
        ? 'Underline'
        : ann.markupKind === 'strike'
          ? 'StrikeOut'
          : ann.markupKind === 'squiggly'
            ? 'Squiggly'
            : 'Highlight';
    subject = subtype === 'StrikeOut' ? 'Cross-Out' : subtype;
  } else if (ann.type === 'drawing' || ann.type === 'ink') {
    subtype = 'Ink';
    subject = 'Pencil';
  } else if (ann.type === 'shape') {
    subtype = ann.shapeKind === 'rect' ? 'Square' : ann.shapeKind === 'ellipse' ? 'Circle' : 'Line';
    subject = subtype;
  } else if (ann.type === 'textbox' || ann.type === 'callout') {
    subtype = 'FreeText';
    subject = ann.type === 'callout' ? 'Side Note' : ann.isPatch ? 'Edit Text' : 'Text Box';
  } else if (ann.type === 'sticky') {
    subtype = 'Text';
    subject = ann.title?.trim() || 'Sticky Note';
  } else if (ann.type === 'link') {
    subtype = 'Link';
  }

  // Clean primary comment/body text (replies are emitted as real ISO 32000-1 /IRT child annotations!)
  let contentsRaw = '';
  if (ann.type === 'sticky' || ann.type === 'textbox' || ann.type === 'callout') {
    contentsRaw = ann.text || '';
  } else {
    contentsRaw = ann.note || '';
  }

  // Link annotations are wired in second pass after all outPages exist (for internal GoTo page links)
  if (ann.type === 'link') {
    linkCollectors.push({ targetPage, rect: pdfRect, ann, apRef: embeddedAp.ref });
    return;
  }

  const annotRef = outDoc.context.nextRef();
  const dictObj = {
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of(subtype),
    Rect: pdfRect,
    F: PDFNumber.of(4), // Print flag
    C: rgbArr,
    T: PDFHexString.fromText(authorRaw),
    Subj: PDFHexString.fromText(subject),
    NM: PDFString.of(sanitizeWinAnsi(ann.id)),
    Contents: PDFHexString.fromText(contentsRaw),
    M: PDFString.of(parentDateStr),
    CreationDate: PDFString.of(parentDateStr),
    AP: outDoc.context.obj({ N: embeddedAp.ref }),
  };

  if (ann.type === 'markup' && Array.isArray(ann.rects) && ann.rects.length) {
    const qp = [];
    for (const r of ann.rects) {
      const pr = canonicalRectToPdf(r, metrics);
      // PDF QuadPoints: top-left, top-right, bottom-left, bottom-right
      qp.push(
        pr.x, pr.y + pr.height,
        pr.x + pr.width, pr.y + pr.height,
        pr.x, pr.y,
        pr.x + pr.width, pr.y
      );
    }
    dictObj.QuadPoints = qp;
  } else if (ann.type === 'drawing' || ann.type === 'ink') {
    const strokes = ann.type === 'drawing' ? ann.strokes || [] : [{ points: ann.points || [] }];
    const inkList = strokes
      .filter((s) => s.points?.length)
      .map((s) => {
        const flat = [];
        for (const p of s.points) {
          const pp = canonicalPointToPdf(p.x, p.y, metrics);
          flat.push(pp.x, pp.y);
        }
        return flat;
      });
    if (inkList.length) dictObj.InkList = inkList;
  } else if (ann.type === 'sticky') {
    dictObj.Name = PDFName.of('Comment');
    dictObj.Open = false;
  }

  // Attach standard closed /Popup for non-FreeText markup/note annotations so Acrobat opens threads cleanly
  let popupRef = null;
  if (subtype !== 'FreeText') {
    popupRef = outDoc.context.nextRef();
    dictObj.Popup = popupRef;
  }

  outDoc.context.assign(annotRef, outDoc.context.obj(dictObj));
  addAnnotRefToPage(targetPage, outDoc, annotRef);

  if (popupRef) {
    const popupRect = [
      Math.min(metrics.totalWidth - 200, Math.max(0, pdfRect[2] + 8)),
      Math.max(0, pdfRect[3] - 120),
      Math.min(metrics.totalWidth, Math.max(200, pdfRect[2] + 208)),
      Math.min(metrics.totalHeight, pdfRect[3]),
    ];
    outDoc.context.assign(
      popupRef,
      outDoc.context.obj({
        Type: PDFName.of('Annot'),
        Subtype: PDFName.of('Popup'),
        Rect: popupRect,
        Parent: annotRef,
        Open: false,
      })
    );
    addAnnotRefToPage(targetPage, outDoc, popupRef);
  }

  // Emit ISO 32000-1 /IRT threaded Reply annotations (100% native Adobe Acrobat Replies!)
  const replies = Array.isArray(ann.comments) ? ann.comments : [];
  for (let ri = 0; ri < replies.length; ri++) {
    const c = replies[ri];
    if (!c?.text?.trim()) continue;
    const replyDate = formatPdfDate(new Date(baseTimestamp + (ri + 1) * 1000));
    const replyAuthor = (c.author || '').trim() || authorRaw;
    const replyRef = outDoc.context.register(
      outDoc.context.obj({
        Type: PDFName.of('Annot'),
        Subtype: PDFName.of('Text'),
        Rect: [pdfRect[0], Math.max(0, pdfRect[3] - 24), pdfRect[0] + 24, pdfRect[3]],
        F: PDFNumber.of(28), // Print(4) | NoZoom(8) | NoRotate(16) — Acrobat standard reply flags
        C: rgbArr,
        T: PDFHexString.fromText(replyAuthor),
        Subj: PDFHexString.fromText('Sticky Note'),
        NM: PDFString.of(sanitizeWinAnsi(c.id || `cmt_${ann.id}_${ri}`)),
        Contents: PDFHexString.fromText(c.text.trim()),
        IRT: annotRef,
        RT: PDFName.of('R'),
        M: PDFString.of(replyDate),
        CreationDate: PDFString.of(replyDate),
        Open: false,
      })
    );
    addAnnotRefToPage(targetPage, outDoc, replyRef);
  }

  // Emit standard Acrobat "Marked" checkmark status when annotation is marked Done
  if (ann.resolved) {
    const stateDate = formatPdfDate(new Date(baseTimestamp + (replies.length + 2) * 1000));
    const stateRef = outDoc.context.register(
      outDoc.context.obj({
        Type: PDFName.of('Annot'),
        Subtype: PDFName.of('Text'),
        Rect: [pdfRect[0], Math.max(0, pdfRect[3] - 24), pdfRect[0] + 24, pdfRect[3]],
        F: PDFNumber.of(30), // Hidden(2) | Print(4) | NoZoom(8) | NoRotate(16)
        T: PDFHexString.fromText(authorRaw),
        NM: PDFString.of(sanitizeWinAnsi(`${ann.id}_marked`)),
        Contents: PDFHexString.fromText(`Marked set by ${authorRaw}`),
        IRT: annotRef,
        RT: PDFName.of('R'),
        StateModel: PDFString.of('Marked'),
        State: PDFString.of('Marked'),
        M: PDFString.of(stateDate),
        CreationDate: PDFString.of(stateDate),
      })
    );
    addAnnotRefToPage(targetPage, outDoc, stateRef);
  }
}

function addAnnotRefToPage(page, outDoc, annotRef) {
  const existing = page.node.get(PDFName.of('Annots'));
  if (existing instanceof PDFArray) {
    existing.push(annotRef);
  } else {
    page.node.set(PDFName.of('Annots'), outDoc.context.obj([annotRef]));
  }
}

function drawPageFormatting(targetPage, formatting, metrics, pageNumber, totalPages, fonts) {
  if (!formatting) return;
  const { totalWidth, totalHeight } = metrics;

  const replaceTokens = (str) =>
    sanitizeWinAnsi(
      String(str || '')
        .replace(/\{n\}/g, String(pageNumber))
        .replace(/\{total\}/g, String(totalPages))
        .replace(/\{date\}/g, new Date().toISOString().slice(0, 10))
    );

  if (formatting.header?.enabled) {
    const h = formatting.header;
    const size = h.fontSize || 9;
    const { color } = parseColor(h.color || '#636e72', '#636e72');
    const y = totalHeight - 24;
    if (h.left) targetPage.drawText(replaceTokens(h.left), { x: 32, y, size, font: fonts.sans, color });
    if (h.center) {
      const t = replaceTokens(h.center);
      targetPage.drawText(t, { x: (totalWidth - fonts.sans.widthOfTextAtSize(t, size)) / 2, y, size, font: fonts.sans, color });
    }
    if (h.right) {
      const t = replaceTokens(h.right);
      targetPage.drawText(t, { x: totalWidth - fonts.sans.widthOfTextAtSize(t, size) - 32, y, size, font: fonts.sans, color });
    }
  }

  if (formatting.footer?.enabled) {
    const f = formatting.footer;
    const size = f.fontSize || 9;
    const { color } = parseColor(f.color || '#636e72', '#636e72');
    const y = 18;
    if (f.left) targetPage.drawText(replaceTokens(f.left), { x: 32, y, size, font: fonts.sans, color });
    if (f.center) {
      const t = replaceTokens(f.center);
      targetPage.drawText(t, { x: (totalWidth - fonts.sans.widthOfTextAtSize(t, size)) / 2, y, size, font: fonts.sans, color });
    }
    if (f.right) {
      const t = replaceTokens(f.right);
      targetPage.drawText(t, { x: totalWidth - fonts.sans.widthOfTextAtSize(t, size) - 32, y, size, font: fonts.sans, color });
    }
  }

  if (formatting.pageNumbers?.enabled) {
    const pn = formatting.pageNumbers;
    const num = pageNumber + (Number(pn.startAt) || 1) - 1;
    const label = sanitizeWinAnsi(
      (pn.format || 'Page {n} of {total}').replace(/\{n\}/g, String(num)).replace(/\{total\}/g, String(totalPages))
    );
    const size = pn.fontSize || 9;
    const { color } = parseColor(pn.color || '#636e72', '#636e72');
    const tw = fonts.sans.widthOfTextAtSize(label, size);
    const pos = pn.position || 'bottom-right';
    const y = pos.startsWith('top') ? totalHeight - 24 : 18;
    const x = pos.endsWith('left') ? 32 : pos.endsWith('center') ? (totalWidth - tw) / 2 : totalWidth - tw - 32;
    targetPage.drawText(label, { x, y, size, font: fonts.sans, color });
  }

  if (formatting.watermark?.enabled && formatting.watermark.text?.trim()) {
    const wm = formatting.watermark;
    const text = sanitizeWinAnsi(wm.text.trim());
    const size = Math.max(12, wm.fontSize || 54);
    const angle = wm.angle ?? 45;
    const opacity = Math.max(0.03, Math.min(0.8, wm.opacity ?? 0.14));
    const { color } = parseColor(wm.color || '#636e72', '#636e72');
    const tw = fonts.sansBold.widthOfTextAtSize(text, size);

    if (wm.tiled) {
      for (let gx = 40; gx < totalWidth; gx += Math.max(180, tw + 70)) {
        for (let gy = 80; gy < totalHeight; gy += 190) {
          targetPage.drawText(text, { x: gx, y: gy, size: size * 0.65, font: fonts.sansBold, color, opacity, rotate: degrees(angle) });
        }
      }
    } else {
      const rad = (angle * Math.PI) / 180;
      const cx = totalWidth / 2 - (tw / 2) * Math.cos(rad);
      const cy = totalHeight / 2 - (tw / 2) * Math.sin(rad);
      targetPage.drawText(text, { x: cx, y: cy, size, font: fonts.sansBold, color, opacity, rotate: degrees(angle) });
    }
  }
}

function writeOutlinesToPdf(outDoc, outlineNodes, pageIdToOutIndex, outPages) {
  if (!Array.isArray(outlineNodes) || outlineNodes.length === 0 || outPages.length === 0) return;

  const outlineRootRef = outDoc.context.nextRef();
  const buildLevel = (nodes, parentRef) => {
    const refs = nodes.map(() => outDoc.context.nextRef());
    let totalCount = 0;

    nodes.forEach((node, i) => {
      const pIdx = pageIdToOutIndex.has(node.pageId)
        ? pageIdToOutIndex.get(node.pageId)
        : Math.max(0, Math.min(outPages.length - 1, node.pageIndexHint || 0));
      const destPage = outPages[pIdx];
      const dictObj = {
        Title: PDFString.of(sanitizeWinAnsi(node.title || 'Section')),
        Parent: parentRef,
        Dest: outDoc.context.obj([destPage.ref, PDFName.of('Fit')]),
      };
      if (i > 0) dictObj.Prev = refs[i - 1];
      if (i < refs.length - 1) dictObj.Next = refs[i + 1];

      if (node.children?.length > 0) {
        const childRes = buildLevel(node.children, refs[i]);
        dictObj.First = childRes.first;
        dictObj.Last = childRes.last;
        dictObj.Count = PDFNumber.of(childRes.count);
        totalCount += childRes.count;
      }
      totalCount += 1;
      outDoc.context.assign(refs[i], outDoc.context.obj(dictObj));
    });

    return { first: refs[0], last: refs[refs.length - 1], count: totalCount };
  };

  const top = buildLevel(outlineNodes, outlineRootRef);
  outDoc.context.assign(
    outlineRootRef,
    outDoc.context.obj({
      Type: PDFName.of('Outlines'),
      First: top.first,
      Last: top.last,
      Count: PDFNumber.of(top.count),
    })
  );
  outDoc.catalog.set(PDFName.of('Outlines'), outlineRootRef);
}

/**
 * Shift an annotation by (+margins.left, +margins.top) so it maps 1:1 onto the
 * compiled PDF whose MediaBox already includes the expanded margins!
 */
function shiftAnnotationForCompiledPdf(ann, dx, dy) {
  if (!dx && !dy) return ann;
  if (ann.type === 'callout') {
    return {
      ...ann,
      anchorX: ann.anchorX + dx,
      anchorY: ann.anchorY + dy,
      anchorRects: (ann.anchorRects || []).map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
      x: ann.x + dx,
      y: ann.y + dy,
    };
  }
  return moveAnnotation(ann, dx, dy);
}

export async function compileWorkspaceToPdf(workspace, sourceBytesMap = {}, options = {}) {
  const {
    includeMargins = true,
    includeAnnotations = true,
    flattenAnnotations = false,
    destructiveRedaction = false,
    scrubMetadata = false,
    embedEditableState = true,
    pageIndices = null,
    renderLatexToPngFn = null,
    rasterizeRedactedPageFn = null,
  } = options;

  const outDoc = await PDFDocument.create();
  const fonts = await embedStandardFonts(outDoc);

  const loadedSources = new Map();
  const getSrcDoc = async (sourceKey) => {
    if (loadedSources.has(sourceKey)) return loadedSources.get(sourceKey);
    const bytes = sourceBytesMap[sourceKey];
    if (!bytes) return null;
    const loaded = await PDFDocument.load(bytes, { ignoreEncryption: true });
    loadedSources.set(sourceKey, loaded);
    return loaded;
  };

  const selectedIndices = Array.isArray(pageIndices)
    ? pageIndices.filter((i) => i >= 0 && i < workspace.pages.length)
    : workspace.pages.map((_, i) => i);

  const outPages = [];
  const pageIdToOutIndex = new Map();
  const linkCollectors = [];
  const totalOutPages = selectedIndices.length;

  // Build normalized re-openable workspace snapshot matching the exact compiled PDF pages!
  const reexportPages = [];
  const reexportAnnsByPage = {};

  for (let outIdx = 0; outIdx < selectedIndices.length; outIdx++) {
    const wsIdx = selectedIndices[outIdx];
    const origPageDesc = workspace.pages[wsIdx];
    const pageDesc = includeMargins
      ? origPageDesc
      : { ...origPageDesc, margins: { top: 0, right: 0, bottom: 0, left: 0 } };
    const metrics = getPageMetrics(pageDesc);
    const pageAnns = includeAnnotations ? workspace.annotationsByPage?.[origPageDesc.id] || [] : [];
    const redactions = pageAnns.filter((a) => a.type === 'redaction');

    const targetPage = outDoc.addPage([metrics.totalWidth, metrics.totalHeight]);
    outPages.push(targetPage);
    pageIdToOutIndex.set(origPageDesc.id, outIdx);

    // 1. Background & Extended Margin workspace frame
    drawMarginFrame(targetPage, pageDesc, metrics);

    // 2. Original PDF content OR Note page template OR Destructively Redacted Raster
    const useDestructiveRaster = destructiveRedaction && redactions.length > 0 && typeof rasterizeRedactedPageFn === 'function';
    if (useDestructiveRaster) {
      const pngBytes = await rasterizeRedactedPageFn(pageDesc, metrics, redactions);
      const rasterImg = await outDoc.embedPng(pngBytes);
      targetPage.drawImage(rasterImg, { x: 0, y: 0, width: metrics.totalWidth, height: metrics.totalHeight });
    } else if (pageDesc.kind === 'note') {
      targetPage.drawRectangle({
        x: metrics.margins.left,
        y: metrics.margins.bottom,
        width: metrics.contentWidth,
        height: metrics.contentHeight,
        color: rgb(1, 1, 1),
      });
      drawNoteTemplateOnPdfPage(
        targetPage,
        pageDesc.template || 'blank',
        metrics.contentWidth,
        metrics.contentHeight,
        metrics.margins.left,
        metrics.margins.bottom
      );
    } else if (pageDesc.kind === 'pdf') {
      const srcDoc = await getSrcDoc(pageDesc.sourceKey);
      if (srcDoc && pageDesc.sourcePageIndex >= 0 && pageDesc.sourcePageIndex < srcDoc.getPageCount()) {
        await embedAndDrawOriginalPage(outDoc, targetPage, srcDoc, pageDesc, metrics);
      }
    }

    // 3. Emit Annotations:
    //    - In default Editable mode: emit native PDF /Annots with /AP Appearance Form XObjects!
    //    - In Flattened mode: bake visuals directly into the static page content stream.
    const annsToEmit = useDestructiveRaster ? pageAnns.filter((a) => a.type !== 'redaction') : pageAnns;

    if (flattenAnnotations) {
      for (const ann of annsToEmit) {
        await drawSingleAnnotationVisual(outDoc, targetPage, ann, metrics, fonts, { renderLatexToPngFn });
        if (ann.type === 'link') {
          const pr = canonicalRectToPdf({ x: ann.x, y: ann.y, width: ann.width, height: ann.height }, metrics);
          linkCollectors.push({ targetPage, rect: [pr.x, pr.y, pr.x + pr.width, pr.y + pr.height], ann, apRef: null });
        }
      }
    } else {
      for (const ann of annsToEmit) {
        await emitEditablePdfAnnotation(outDoc, targetPage, ann, metrics, { renderLatexToPngFn }, linkCollectors);
      }
    }

    // 4. Page Formatting (Headers, Footers, Page Numbers, Watermark)
    drawPageFormatting(targetPage, workspace.formatting, metrics, outIdx + 1, totalOutPages, fonts);

    // 5. Record coordinate-normalized page & annotations for lossless reopening in Feder Notes!
    reexportPages.push({
      id: origPageDesc.id,
      kind: 'pdf',
      sourceKey: 'primary',
      sourcePageIndex: outIdx,
      width: metrics.totalWidth,
      height: metrics.totalHeight,
      rotation: 0,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      marginBg: origPageDesc.marginBg || '#fbfbf9',
      marginRule: origPageDesc.marginRule || 'subtle',
      template: null,
      summary: origPageDesc.summary || '',
      tags: origPageDesc.tags || [],
      bookmarked: Boolean(origPageDesc.bookmarked),
    });

    if (!flattenAnnotations) {
      reexportAnnsByPage[origPageDesc.id] = annsToEmit.map((a) =>
        shiftAnnotationForCompiledPdf(a, metrics.margins.left, metrics.margins.top)
      );
    }
  }

  // Wire up Link annotations (URI + internal GoTo)
  for (const item of linkCollectors) {
    const { targetPage, rect, ann, apRef } = item;
    if (ann.linkType === 'page') {
      const destIdx = Math.max(0, Math.min(outPages.length - 1, Number(ann.targetPageIndex) || 0));
      const destPage = outPages[destIdx];
      if (destPage) {
        const dictObj = {
          Type: PDFName.of('Annot'),
          Subtype: PDFName.of('Link'),
          Rect: rect,
          Border: [0, 0, 0],
          Dest: outDoc.context.obj([destPage.ref, PDFName.of('Fit')]),
          ...(apRef ? { AP: outDoc.context.obj({ N: apRef }) } : {}),
        };
        addAnnotRefToPage(targetPage, outDoc, outDoc.context.register(outDoc.context.obj(dictObj)));
      }
    } else if (ann.url) {
      const dictObj = {
        Type: PDFName.of('Annot'),
        Subtype: PDFName.of('Link'),
        Rect: rect,
        Border: [0, 0, 0],
        A: outDoc.context.obj({
          Type: PDFName.of('Action'),
          S: PDFName.of('URI'),
          URI: PDFString.of(sanitizeWinAnsi(ann.url)),
        }),
        ...(apRef ? { AP: outDoc.context.obj({ N: apRef }) } : {}),
      };
      addAnnotRefToPage(targetPage, outDoc, outDoc.context.register(outDoc.context.obj(dictObj)));
    }
  }

  writeOutlinesToPdf(outDoc, workspace.outline, pageIdToOutIndex, outPages);

  if (scrubMetadata) {
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.setCreator('');
    outDoc.setProducer('');
  } else {
    const m = workspace.metadata || {};
    if (m.title) outDoc.setTitle(sanitizeWinAnsi(m.title));
    if (m.author) outDoc.setAuthor(sanitizeWinAnsi(m.author));
    if (m.subject) outDoc.setSubject(sanitizeWinAnsi(m.subject));
    if (m.keywords) {
      const kw = Array.isArray(m.keywords)
        ? m.keywords
        : String(m.keywords).split(',').map((s) => s.trim()).filter(Boolean);
      outDoc.setKeywords(kw.map(sanitizeWinAnsi));
    }
    outDoc.setCreator(sanitizeWinAnsi(m.creator || 'Feder Notes'));
    outDoc.setProducer('Feder Notes PDF Compiler (CodexFabrica)');
  }

  // Embed normalized editable workspace attachment inside the PDF so reopening in Feder Notes
  // restores ALL notes, grouped drawings, LaTeX textboxes, callouts, tags & summaries cleanly!
  if (embedEditableState && !flattenAnnotations && !scrubMetadata) {
    try {
      const normalizedWs = {
        ...workspace,
        pages: reexportPages,
        annotationsByPage: reexportAnnsByPage,
        extraSources: {},
      };
      const jsonStr = serializeWorkspace(normalizedWs);
      const payloadBytes = new TextEncoder().encode(jsonStr);
      await outDoc.attach(payloadBytes, 'feder-notes.fnotes.json', {
        mimeType: 'application/json',
        description: EMBEDDED_PAYLOAD_KEY,
        creationDate: new Date(),
        modificationDate: new Date(),
      });
    } catch {
      // Non-fatal
    }
  }

  return await outDoc.save({ useObjectStreams: true });
}
