/**
 * Feder Notes — Full-Text, Annotation, Margin Note & Bookmark Search Engine
 * Supports plain substring, whole-word, case-sensitive, and regular expression queries.
 */

export function buildSearchRegex(query, { caseSensitive = false, wholeWord = false, regex = false } = {}) {
  if (!query || !query.trim()) return null;
  let pattern = query;
  if (!regex) {
    pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  if (wholeWord) {
    pattern = `\\b(?:${pattern})\\b`;
  }
  const flags = caseSensitive ? 'g' : 'gi';
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

function makeSnippet(text, index, matchLen, radius = 44) {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + matchLen + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return {
    before: prefix + text.slice(start, index),
    match: text.slice(index, index + matchLen),
    after: text.slice(index + matchLen, end) + suffix,
  };
}

/**
 * Search across:
 *  1. Extracted PDF page text (pageTextMap: { [pageId]: { fullText, items: [{ str, rect }] } })
 *  2. Annotations (textboxes, sticky notes, callouts, markup selectedText & notes, comments)
 *  3. Page summaries & tags
 *  4. Bookmarks / Outline titles
 */
export function runWorkspaceSearch(workspace, pageTextMap, query, options = {}) {
  const re = buildSearchRegex(query, options);
  if (!re || !workspace) return { matches: [], error: query && options.regex ? 'Invalid regular expression' : null };

  const matches = [];
  const maxMatches = options.maxMatches || 400;

  const pushMatch = (m) => {
    if (matches.length < maxMatches) matches.push(m);
  };

  // 1. Pages: PDF Text + Page Summary + Annotations
  for (let pIdx = 0; pIdx < workspace.pages.length; pIdx++) {
    if (matches.length >= maxMatches) break;
    const page = workspace.pages[pIdx];

    // 1a. PDF text layer
    const textEntry = pageTextMap?.[page.id];
    if (textEntry?.fullText) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(textEntry.fullText)) !== null) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        // Locate approximate bounding rects from text items
        const rects = findRectsForSpan(textEntry.items || [], m.index, m[0].length);
        pushMatch({
          id: `txt_${page.id}_${m.index}`,
          source: 'pdf',
          pageId: page.id,
          pageNumber: pIdx + 1,
          snippet: makeSnippet(textEntry.fullText, m.index, m[0].length),
          rects,
        });
        if (matches.length >= maxMatches) break;
      }
    }

    // 1b. Page summary
    if (page.summary) {
      re.lastIndex = 0;
      const m = re.exec(page.summary);
      if (m && m[0].length > 0) {
        pushMatch({
          id: `sum_${page.id}_${m.index}`,
          source: 'summary',
          pageId: page.id,
          pageNumber: pIdx + 1,
          snippet: makeSnippet(page.summary, m.index, m[0].length),
        });
      }
    }

    // 1c. Annotations & Margin Notes
    const anns = workspace.annotationsByPage?.[page.id] || [];
    for (const ann of anns) {
      if (matches.length >= maxMatches) break;
      const textParts = [];
      if (ann.text) textParts.push(ann.text);
      if (ann.title) textParts.push(ann.title);
      if (ann.selectedText) textParts.push(ann.selectedText);
      if (ann.note) textParts.push(ann.note);
      if (Array.isArray(ann.comments)) {
        for (const c of ann.comments) {
          if (c.text) textParts.push(c.text);
        }
      }
      const combined = textParts.join(' · ');
      if (!combined) continue;
      re.lastIndex = 0;
      const m = re.exec(combined);
      if (m && m[0].length > 0) {
        pushMatch({
          id: `ann_${ann.id}_${m.index}`,
          source: 'annotation',
          annotationId: ann.id,
          annotationType: ann.type,
          pageId: page.id,
          pageNumber: pIdx + 1,
          snippet: makeSnippet(combined, m.index, m[0].length),
        });
      }
    }
  }

  // 2. Bookmarks / Outline
  const pageIndexById = new Map(workspace.pages.map((p, idx) => [p.id, idx]));
  const walkOutline = (nodes) => {
    for (const node of nodes || []) {
      if (matches.length >= maxMatches) return;
      if (node.title) {
        re.lastIndex = 0;
        const m = re.exec(node.title);
        if (m && m[0].length > 0) {
          const pIdx = pageIndexById.has(node.pageId) ? pageIndexById.get(node.pageId) : (node.pageIndexHint || 0);
          pushMatch({
            id: `bm_${node.id}`,
            source: 'bookmark',
            pageId: workspace.pages[pIdx]?.id || null,
            pageNumber: pIdx + 1,
            snippet: makeSnippet(node.title, m.index, m[0].length),
          });
        }
      }
      if (node.children?.length) walkOutline(node.children);
    }
  };
  walkOutline(workspace.outline);

  return { matches, error: null };
}

function findRectsForSpan(items, startOffset, length) {
  const endOffset = startOffset + length;
  const rects = [];
  for (const item of items) {
    if (item.end <= startOffset) continue;
    if (item.start >= endOffset) break;
    if (item.rect) {
      // Estimate sub-rect within the text item proportionally
      const itemLen = Math.max(1, item.end - item.start);
      const localStart = Math.max(0, startOffset - item.start);
      const localEnd = Math.min(itemLen, endOffset - item.start);
      const fracStart = localStart / itemLen;
      const fracWidth = Math.max(0.05, (localEnd - localStart) / itemLen);
      rects.push({
        x: item.rect.x + item.rect.width * fracStart,
        y: item.rect.y,
        width: item.rect.width * fracWidth,
        height: item.rect.height,
      });
    }
  }
  return rects;
}
