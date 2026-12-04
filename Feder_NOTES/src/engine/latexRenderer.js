/**
 * Feder Notes — KaTeX Inline & Display Math Renderer + PDF Raster Bridge
 */
import katex from 'katex';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render mixed prose + $$display$$ + $inline$ LaTeX string into safe HTML.
 * Uses output: 'html' so MathML never duplicates text when rasterized inside SVG foreignObject.
 */
export function renderTextWithLatexHtml(rawText) {
  if (!rawText) return '';
  const tokenRegex = /(\$\$[\s\S]+?\$\$|\$(?!\$)(?:\\.|[^$\\])+\$)/g;
  const parts = String(rawText).split(tokenRegex);

  return parts
    .map((part) => {
      if (!part) return '';
      if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
        const expr = part.slice(2, -2).trim();
        try {
          return katex.renderToString(expr, {
            displayMode: true,
            output: 'html',
            throwOnError: false,
            strict: false,
          });
        } catch {
          return `<code>${escapeHtml(part)}</code>`;
        }
      }
      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        const expr = part.slice(1, -1).trim();
        try {
          return katex.renderToString(expr, {
            displayMode: false,
            output: 'html',
            throwOnError: false,
            strict: false,
          });
        } catch {
          return `<code>${escapeHtml(part)}</code>`;
        }
      }
      return escapeHtml(part).replace(/\n/g, '<br/>');
    })
    .join('');
}

export function containsLatex(text) {
  return typeof text === 'string' && /\$[^$]+\$/.test(text);
}

/**
 * Render a LaTeX-containing textbox into a crisp high-DPI PNG buffer for PDF embedding.
 */
export async function renderLatexBoxToPng(ann, dpiScale = 2.5) {
  if (typeof document === 'undefined' || !ann?.text) return null;
  const widthPt = Math.max(40, (ann.width || 180) - 8);
  const heightPt = Math.max(24, (ann.height || 60) - 8);
  const fontSize = ann.fontSize || 12;
  const fontFamily =
    ann.fontFamily === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : ann.fontFamily === 'mono'
        ? '"JetBrains Mono", Consolas, monospace'
        : 'Inter, system-ui, sans-serif';

  const html = renderTextWithLatexHtml(ann.text);
  const svgXml = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(widthPt)}" height="${Math.ceil(heightPt)}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml" style="
          font-family: ${fontFamily};
          font-size: ${fontSize}px;
          font-weight: ${ann.bold ? 700 : 400};
          font-style: ${ann.italic ? 'italic' : 'normal'};
          color: ${ann.color || '#1e293b'};
          line-height: 1.35;
          word-wrap: break-word;
          overflow: hidden;
          padding: 2px;
        "><style>.katex-mathml{display:none!important;}.katex{font:normal 1.05em Georgia,"Times New Roman",serif;}.katex .mathnormal,.katex .mathit{font-style:italic;}.katex .mathbf{font-weight:700;}</style>${html}</div>
      </foreignObject>
    </svg>
  `.trim();

  const img = new Image();
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`;

  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(widthPt * dpiScale);
    canvas.height = Math.ceil(heightPt * dpiScale);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpiScale, dpiScale);
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return null;
    return {
      pngBytes: new Uint8Array(await blob.arrayBuffer()),
      widthPt,
      heightPt,
    };
  } catch {
    return null;
  }
}
