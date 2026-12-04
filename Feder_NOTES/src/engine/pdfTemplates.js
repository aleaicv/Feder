/**
 * Feder Notes — Pure pdf-lib Note Page Template Renderer
 */

import { rgb } from 'pdf-lib';

export function drawNoteTemplateOnPdfPage(page, template, width, height, offsetX = 0, offsetY = 0) {
  const lineColor = rgb(0.84, 0.87, 0.91);
  const accentLine = rgb(0.91, 0.72, 0.72);
  const dotColor = rgb(0.75, 0.78, 0.82);

  if (template === 'lined') {
    for (let y = offsetY + height - 72; y >= offsetY + 48; y -= 24) {
      page.drawLine({ start: { x: offsetX + 48, y }, end: { x: offsetX + width - 48, y }, thickness: 0.6, color: lineColor });
    }
    page.drawLine({ start: { x: offsetX + 82, y: offsetY + 40 }, end: { x: offsetX + 82, y: offsetY + height - 40 }, thickness: 0.8, color: accentLine });
  } else if (template === 'grid') {
    for (let x = offsetX + 36; x <= offsetX + width - 36; x += 18) {
      page.drawLine({ start: { x, y: offsetY + 36 }, end: { x, y: offsetY + height - 36 }, thickness: 0.45, color: lineColor });
    }
    for (let y = offsetY + 36; y <= offsetY + height - 36; y += 18) {
      page.drawLine({ start: { x: offsetX + 36, y }, end: { x: offsetX + width - 36, y }, thickness: 0.45, color: lineColor });
    }
  } else if (template === 'dot') {
    for (let x = offsetX + 36; x <= offsetX + width - 36; x += 18) {
      for (let y = offsetY + 36; y <= offsetY + height - 36; y += 18) {
        page.drawCircle({ x, y, size: 0.9, color: dotColor });
      }
    }
  } else if (template === 'cornell') {
    page.drawLine({ start: { x: offsetX + 36, y: offsetY + height - 72 }, end: { x: offsetX + width - 36, y: offsetY + height - 72 }, thickness: 1, color: rgb(0.65, 0.7, 0.76) });
    page.drawLine({ start: { x: offsetX + 36, y: offsetY + 120 }, end: { x: offsetX + width - 36, y: offsetY + 120 }, thickness: 1, color: rgb(0.65, 0.7, 0.76) });
    page.drawLine({ start: { x: offsetX + 185, y: offsetY + 120 }, end: { x: offsetX + 185, y: offsetY + height - 72 }, thickness: 0.9, color: accentLine });
    for (let y = offsetY + height - 96; y >= offsetY + 136; y -= 22) {
      page.drawLine({ start: { x: offsetX + 196, y }, end: { x: offsetX + width - 36, y }, thickness: 0.5, color: lineColor });
    }
    for (let y = offsetY + 96; y >= offsetY + 48; y -= 22) {
      page.drawLine({ start: { x: offsetX + 44, y }, end: { x: offsetX + width - 36, y }, thickness: 0.5, color: lineColor });
    }
  }
}
