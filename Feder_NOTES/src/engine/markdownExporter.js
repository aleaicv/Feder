/**
 * Feder Notes — Markdown Exporter (Feder Docs Native Format)
 *
 * Exports highlights, margin notes, LaTeX boxes, sticky comments, callouts,
 * bookmarks, and page summaries into a clean Markdown document ready to open
 * directly in Feder Docs.
 */

import { DEFAULT_STUDY_TAGS, getPageMetrics } from './sceneGraph.js';
import { normalizePdfText } from './textNormalize.js';

function isMarginAnnotation(ann, metrics) {
  const x = ann.x ?? ann.anchorX ?? ann.rects?.[0]?.x ?? ann.points?.[0]?.x ?? 0;
  const y = ann.y ?? ann.anchorY ?? ann.rects?.[0]?.y ?? ann.points?.[0]?.y ?? 0;
  return x < 0 || x > metrics.contentWidth || y < 0 || y > metrics.contentHeight;
}

function getTagLabel(tagId, studyTags) {
  if (!tagId) return null;
  const tag = (studyTags || DEFAULT_STUDY_TAGS).find((t) => t.id === tagId);
  return tag ? tag.label : tagId;
}

/**
 * Export all study notes & annotations organized cleanly by page for Feder Docs.
 */
export function exportNotesToMarkdown(workspace, { studyTags = DEFAULT_STUDY_TAGS, includeFrontmatter = true, includeBookmarks = true } = {}) {
  const lines = [];
  const title = workspace.metadata?.title || workspace.fileName.replace(/\.pdf$/i, '');

  if (includeFrontmatter) {
    lines.push('---');
    lines.push(`title: "${title.replace(/"/g, '\\"')} — Reading Notes"`);
    if (workspace.metadata?.author) lines.push(`author: "${workspace.metadata.author.replace(/"/g, '\\"')}"`);
    lines.push(`source_pdf: "${workspace.fileName.replace(/"/g, '\\"')}"`);
    lines.push(`exported_by: "Feder Notes"`);
    lines.push(`date: "${new Date().toISOString().slice(0, 10)}"`);
    lines.push('---');
    lines.push('');
  }

  lines.push(`# ${title} — Reading & Margin Notes`);
  lines.push('');
  lines.push(`> Source document: \`${workspace.fileName}\` (${workspace.pages.length} pages)`);
  lines.push('');

  // Bookmarks / Outline
  if (includeBookmarks && workspace.outline?.length > 0) {
    const pageIndexById = new Map(workspace.pages.map((p, idx) => [p.id, idx + 1]));
    lines.push('## Table of Contents & Bookmarks');
    lines.push('');
    const renderOutline = (nodes, depth = 0) => {
      for (const n of nodes) {
        const pNum = pageIndexById.get(n.pageId) || (n.pageIndexHint ?? 0) + 1;
        lines.push(`${'  '.repeat(depth)}- **${n.title}** *(p. ${pNum})*`);
        if (n.children?.length) renderOutline(n.children, depth + 1);
      }
    };
    renderOutline(workspace.outline);
    lines.push('');
  }

  lines.push('## Page-by-Page Notes & Highlights');
  lines.push('');

  let exportedPages = 0;

  workspace.pages.forEach((page, idx) => {
    const pNum = idx + 1;
    const metrics = getPageMetrics(page);
    const anns = workspace.annotationsByPage?.[page.id] || [];
    const hasSummary = Boolean(page.summary?.trim());
    const hasTags = page.tags?.length > 0;
    const textualAnns = anns.filter((a) =>
      ['markup', 'textbox', 'sticky', 'callout'].includes(a.type)
    );
    const inkCount = anns.filter((a) => a.type === 'drawing' || a.type === 'ink' || a.type === 'shape').length;

    if (!hasSummary && !hasTags && textualAnns.length === 0 && inkCount === 0 && page.kind !== 'note') {
      return;
    }

    exportedPages++;
    const pageKindBadge = page.kind === 'note' ? ` · Inserted Note Page (${page.template || 'blank'})` : '';
    lines.push(`### Page ${pNum}${pageKindBadge}`);
    lines.push('');

    if (hasTags) {
      const tagLabels = page.tags.map((id) => `\`#${getTagLabel(id, studyTags)}\``).join(' ');
      lines.push(`**Tags:** ${tagLabels}`);
      lines.push('');
    }

    if (hasSummary) {
      lines.push(`**Page Summary:** ${page.summary.trim()}`);
      lines.push('');
    }

    // Group by Highlights/Markups, Margin Notes, Page Text/LaTeX Boxes, Sticky/Callout Comments
    const markups = textualAnns.filter((a) => a.type === 'markup');
    const marginNotes = textualAnns.filter((a) => a.type !== 'markup' && isMarginAnnotation(a, metrics));
    const pageNotes = textualAnns.filter((a) => a.type !== 'markup' && !isMarginAnnotation(a, metrics));

    if (markups.length > 0) {
      lines.push('#### Highlights & Text Markup');
      for (const m of markups) {
        const tag = getTagLabel(m.tagId, studyTags);
        const tagStr = tag ? ` **[${tag}]**` : '';
        const quote = normalizePdfText(m.selectedText || '(highlighted region)', { collapseWhitespace: true });
        lines.push(`> "${quote}"${tagStr}`);
        if (m.note?.trim()) {
          lines.push(`> — *Note:* ${m.note.trim()}`);
        }
        if (m.comments?.length) {
          for (const c of m.comments) {
            lines.push(`> — *${c.author || 'Comment'}:* ${c.text}`);
          }
        }
        lines.push('');
      }
    }

    if (marginNotes.length > 0) {
      lines.push('#### Margin Notes');
      for (const n of marginNotes) {
        const tag = getTagLabel(n.tagId, studyTags);
        const tagStr = tag ? ` **[${tag}]**` : '';
        const body = (n.text || n.title || '').trim();
        if (body) {
          lines.push(`- ${tagStr ? `${tagStr} ` : ''}${body}`);
        }
        if (n.comments?.length) {
          for (const c of n.comments) {
            lines.push(`  - *${c.author || 'Reply'}:* ${c.text}`);
          }
        }
      }
      lines.push('');
    }

    if (pageNotes.length > 0) {
      lines.push('#### Text Boxes, Equations & Comments');
      for (const n of pageNotes) {
        const tag = getTagLabel(n.tagId, studyTags);
        const tagStr = tag ? ` **[${tag}]**` : '';
        const titlePrefix = n.type === 'sticky' && n.title ? `**${n.title}:** ` : '';
        const body = (n.text || '').trim();
        if (body) {
          lines.push(`- ${titlePrefix}${tagStr ? `${tagStr} ` : ''}${body}`);
        }
        if (n.comments?.length) {
          for (const c of n.comments) {
            lines.push(`  - *${c.author || 'Reply'}:* ${c.text}`);
          }
        }
      }
      lines.push('');
    }

    if (inkCount > 0) {
      lines.push(`*Contains ${inkCount} vector sketch/diagram annotation${inkCount > 1 ? 's' : ''} on page ${pNum}.*`);
      lines.push('');
    }
  });

  if (exportedPages === 0) {
    lines.push('*No highlights, margin notes, or page summaries have been added yet.*');
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Convert extracted PDF full text across pages into a clean Markdown document for Feder Docs.
 */
export function exportPdfTextToMarkdown(workspace, pageTextMap) {
  const title = workspace.metadata?.title || workspace.fileName.replace(/\.pdf$/i, '');
  const lines = [
    '---',
    `title: "${title.replace(/"/g, '\\"')}"`,
    `source_pdf: "${workspace.fileName.replace(/"/g, '\\"')}"`,
    `converted_by: "Feder Notes"`,
    '---',
    '',
    `# ${title}`,
    '',
  ];

  workspace.pages.forEach((page, idx) => {
    lines.push(`## Page ${idx + 1}`);
    lines.push('');
    const entry = pageTextMap?.[page.id];
    if (entry?.fullText?.trim()) {
      lines.push(entry.fullText.trim());
    } else if (page.kind === 'note') {
      lines.push(`*(Inserted ${page.template || 'blank'} note page)*`);
    } else {
      lines.push('*(No selectable text on this page)*');
    }
    lines.push('');
  });

  return lines.join('\n');
}
