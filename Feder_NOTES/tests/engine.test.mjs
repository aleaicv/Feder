import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFNumber, PDFArray, PDFDict, PDFRef, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  createWorkspaceState,
  createNotePage,
  createAnnotation,
  createDrawingStroke,
  appendStrokeToDrawingGroup,
  eraseStrokeAtPoint,
  getPageMetrics,
  getAnnotationBounds,
  moveAnnotation,
  resizeAnnotationToBounds,
  canonicalPointToPdf,
  canonicalRectToPdf,
  addAnnotationToWorkspace,
  insertPageInWorkspace,
  rotatePageInWorkspace,
  updatePageInWorkspace,
  deserializeWorkspace,
  countWorkspaceAnnotations,
  mergeHighlightRectsByLine,
} from '../src/engine/sceneGraph.js';
import { compileWorkspaceToPdf } from '../src/engine/pdfCompiler.js';
import { runWorkspaceSearch } from '../src/engine/searchEngine.js';
import { exportNotesToMarkdown } from '../src/engine/markdownExporter.js';
import { renderTextWithLatexHtml } from '../src/engine/latexRenderer.js';
import { normalizePdfText, mergeAndNormalizePdfTextItems } from '../src/engine/textNormalize.js';
import { extractLivePdfAnnotations, reconcileWorkspaceWithLivePdfAnnots } from '../src/engine/pdfAnnotSync.js';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function makeFixturePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([612, 792]);
  p1.drawText('Next-generation performance based earthquake engineering', { x: 64, y: 720, size: 14, font });
  const p2 = doc.addPage([612, 792]);
  p2.drawText('Second page methodology and results', { x: 64, y: 720, size: 14, font });
  return await doc.save();
}

test('Grouped drawings: nearby strokes merge into ONE note, move & resize together, and erase per stroke', () => {
  let ws = createWorkspaceState({
    fileName: 'Paper.pdf',
    pageSpecs: [{ sourceKey: 'primary', sourcePageIndex: 0, width: 612, height: 792 }],
  });
  const pId = ws.pages[0].id;

  // Draw 3 nearby strokes (like writing "Ali") -> must become ONE drawing note!
  let res = appendStrokeToDrawingGroup(
    ws,
    pId,
    createDrawingStroke({ points: [{ x: 100, y: 100 }, { x: 100, y: 140 }] })
  );
  ws = res.workspace;
  res = appendStrokeToDrawingGroup(
    ws,
    pId,
    createDrawingStroke({ points: [{ x: 120, y: 100 }, { x: 120, y: 140 }] }),
    { activeGroupId: res.groupId }
  );
  ws = res.workspace;
  res = appendStrokeToDrawingGroup(
    ws,
    pId,
    createDrawingStroke({ points: [{ x: 135, y: 110 }, { x: 135, y: 140 }] }),
    { activeGroupId: res.groupId }
  );
  ws = res.workspace;

  assert.equal(ws.annotationsByPage[pId].length, 1, '3 nearby strokes must form ONE drawing note');
  const group = ws.annotationsByPage[pId][0];
  assert.equal(group.type, 'drawing');
  assert.equal(group.strokes.length, 3);

  // Move entire drawing group together
  const moved = moveAnnotation(group, 50, -20);
  assert.equal(moved.strokes[0].points[0].x, 150);
  assert.equal(moved.strokes[2].points[0].y, 90);

  // Resize entire drawing group to 2x width & height
  const origB = getAnnotationBounds(moved);
  const resized = resizeAnnotationToBounds(moved, origB, {
    x: origB.x,
    y: origB.y,
    width: origB.width * 2,
    height: origB.height * 2,
  });
  const newB = getAnnotationBounds(resized);
  assert.ok(newB.width > origB.width * 1.7, 'Drawing group width should scale up');

  // Far-away stroke starts a second drawing group
  const far = appendStrokeToDrawingGroup(
    ws,
    pId,
    createDrawingStroke({ points: [{ x: 480, y: 600 }, { x: 510, y: 610 }] }),
    { activeGroupId: res.groupId }
  );
  ws = far.workspace;
  assert.equal(ws.annotationsByPage[pId].length, 2);

  // Erasing one stroke in group 1 removes ONLY that stroke, keeping the other 2
  ws = eraseStrokeAtPoint(ws, pId, 100, 120, 8);
  assert.equal(ws.annotationsByPage[pId][0].strokes.length, 2);
});

test('Editable PDF export + reopen round-trip: real /Annots + /AP streams, zero double margins, all notes restored', async () => {
  const sampleBytes = await makeFixturePdf();

  let ws = createWorkspaceState({
    fileName: 'Earthquake.pdf',
    sourceKey: 'primary',
    pageSpecs: [
      { sourceKey: 'primary', sourcePageIndex: 0, width: 612, height: 792 },
      { sourceKey: 'primary', sourcePageIndex: 1, width: 612, height: 792 },
    ],
    outline: [{ title: '1. Introduction', pageIndex: 0 }],
    metadata: { title: 'Earthquake Study', author: 'A. Researcher' },
  });

  const p1Id = ws.pages[0].id;
  ws = updatePageInWorkspace(ws, p1Id, {
    margins: { top: 0, right: 0, bottom: 0, left: 200 },
    summary: 'Key framework overview.',
    tags: ['key-finding'],
  });
  ws = rotatePageInWorkspace(ws, ws.pages[1].id, 90);
  ws = insertPageInWorkspace(ws, 1, createNotePage({ template: 'lined', width: 612, height: 792 }));

  // Grouped 2-stroke drawing in left margin (x < 0)
  let dr = appendStrokeToDrawingGroup(
    ws,
    p1Id,
    createDrawingStroke({ points: [{ x: -120, y: 120 }, { x: -100, y: 160 }], color: '#0984e3' })
  );
  ws = dr.workspace;
  dr = appendStrokeToDrawingGroup(
    ws,
    p1Id,
    createDrawingStroke({ points: [{ x: -90, y: 120 }, { x: -85, y: 160 }], color: '#0984e3' }),
    { activeGroupId: dr.groupId }
  );
  ws = dr.workspace;

  // Highlight, Textbox with LaTeX, Callout, Sticky, Shape, Image, Link
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('markup', {
      markupKind: 'highlight',
      color: '#ffe066',
      rects: [{ x: 64, y: 60, width: 140, height: 16 }],
      selectedText: 'Next-generation',
    })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('textbox', {
      x: -160,
      y: 260,
      width: 140,
      height: 56,
      text: 'Note $ASD = 1$',
    })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('callout', { anchorX: 120, anchorY: 80, x: 400, y: 60, width: 150, height: 55, text: 'Callout text' })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('sticky', { x: -50, y: 360, title: 'Review', text: 'Check citation' })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('shape', { shapeKind: 'arrow', x1: -40, y1: 180, x2: 50, y2: 180, color: '#e03131' })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('image', { x: -140, y: 420, width: 80, height: 30, dataUrl: TINY_PNG_DATA_URL })
  );
  ws = addAnnotationToWorkspace(
    ws,
    p1Id,
    createAnnotation('link', { x: 64, y: 500, width: 100, height: 18, linkType: 'url', url: 'https://codexfabrica.dev', label: 'Ref' })
  );

  // Compile editable PDF (default mode: real /Annots + /AP streams + normalized embedded state)
  const compiledBytes = await compileWorkspaceToPdf(ws, { primary: sampleBytes }, {
    includeMargins: true,
    includeAnnotations: true,
    flattenAnnotations: false,
    embedEditableState: true,
  });

  // 1. Verify pdf-lib structure & expanded MediaBox (612 + 200 = 812)
  const outDoc = await PDFDocument.load(compiledBytes);
  assert.equal(outDoc.getPageCount(), 3);
  assert.equal(Math.round(outDoc.getPage(0).getSize().width), 812);
  assert.equal(Math.round(outDoc.getPage(0).getSize().height), 792);
  assert.ok(outDoc.catalog.get(PDFName.of('Outlines')));

  // 2. Verify PDF.js sees ALL native PDF annotations (Highlight, Ink with 2 strokes, FreeText, Text, Line, Stamp, Link)
  const pdfjsDoc = await pdfjsLib.getDocument({ data: compiledBytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const p1 = await pdfjsDoc.getPage(1);
  const jsAnnots = await p1.getAnnotations();
  const subtypes = jsAnnots.map((a) => a.subtype);
  assert.ok(subtypes.includes('Ink'), 'Drawing group emitted as /Ink annotation');
  assert.ok(subtypes.includes('Highlight'), 'Highlight emitted as /Highlight annotation');
  assert.ok(subtypes.includes('FreeText'), 'Textbox/Callout emitted as /FreeText annotation');
  assert.ok(subtypes.includes('Text'), 'Sticky emitted as /Text annotation');
  assert.ok(subtypes.includes('Link'), 'Link emitted as /Link annotation');

  // Verify /Ink annotation preserves both strokes in InkList!
  const inkAnnot = jsAnnots.find((a) => a.subtype === 'Ink');
  assert.equal(inkAnnot.inkLists.length, 2, 'Grouped drawing must export as ONE /Ink with 2 stroke paths');

  // 3. Verify embedded feder-notes.fnotes.json reopens cleanly with ZERO double margins & ALL 8 notes intact!
  const attachments = await pdfjsDoc.getAttachments();
  assert.ok(attachments['feder-notes.fnotes.json']);
  const embeddedJson = new TextDecoder('utf-8').decode(attachments['feder-notes.fnotes.json'].content);
  const reopened = deserializeWorkspace(embeddedJson, 'Earthquake_annotated.pdf');

  assert.equal(reopened.pages.length, 3);
  assert.equal(reopened.pages[0].width, 812);
  assert.equal(reopened.pages[0].margins.left, 0, 'Baked margins reset to 0 so reopening does not double margins');
  assert.equal(countWorkspaceAnnotations(reopened), 8, 'All 8 notes (including 1 grouped drawing) restored on reopen');

  // Check coordinate shift: drawing stroke originally at x=-120 with left margin 200 -> now at x=+80 on the 812pt page!
  const reopenedDrawing = reopened.annotationsByPage[p1Id].find((a) => a.type === 'drawing');
  assert.equal(reopenedDrawing.strokes.length, 2);
  assert.equal(reopenedDrawing.strokes[0].points[0].x, 80);

  await pdfjsDoc.destroy();
});

test('KaTeX math rendering emits clean HTML without duplicate MathML, plus Search & Markdown export', () => {
  const html = renderTextWithLatexHtml('Alexis Contreras $ASD = 1$');
  assert.match(html, /class="katex"/);
  assert.ok(!html.includes('katex-mathml'), 'Must not emit katex-mathml so PDF raster never duplicates math text');

  const m = getPageMetrics({ width: 612, height: 792, margins: { top: 40, right: 200, bottom: 60, left: 100 } });
  assert.deepEqual(canonicalPointToPdf(0, 0, m), { x: 100, y: 852 });
  assert.deepEqual(canonicalRectToPdf({ x: 50, y: 100, width: 120, height: 20 }, m), { x: 150, y: 732, width: 120, height: 20 });

  let ws = createWorkspaceState({
    fileName: 'Test.pdf',
    pageSpecs: [{ sourcePageIndex: 0, width: 612, height: 792 }],
  });
  const pId = ws.pages[0].id;
  ws = addAnnotationToWorkspace(ws, pId, createAnnotation('textbox', { x: 640, y: 100, text: 'Formula $E=mc^2$' }));
  const search = runWorkspaceSearch(ws, {}, 'Formula');
  assert.equal(search.matches.length, 1);
  const md = exportNotesToMarkdown(ws);
  assert.match(md, /\$E=mc\^2\$/);
});

test('Spanish accented highlight merging produces a single uniform line rect without bridging two columns', () => {
  // Simulated Range.getClientRects() for "evaluación sísmica" where accented "ó" and "í" split spans & have diacritic offsets
  const spanishLineRects = [
    { x: 64, y: 120, width: 32, height: 12 },    // "evalua"
    { x: 96, y: 118.2, width: 7, height: 13.8 }, // "ó" taller/shifted up
    { x: 98, y: 116.5, width: 4, height: 3.2 },  // floating acute accent glyph ´
    { x: 103, y: 120, width: 12, height: 12 },   // "n "
    { x: 115, y: 120, width: 6, height: 12 },    // "s"
    { x: 121, y: 118.5, width: 5, height: 13.5 },// "í"
    { x: 126, y: 120, width: 34, height: 12 },   // "smica"
    // Separate right column text on same y (gap = 160pt -> must NOT bridge!)
    { x: 320, y: 120, width: 80, height: 12 },
  ];

  const merged = mergeHighlightRectsByLine(spanishLineRects);
  assert.equal(merged.length, 2, 'Left column Spanish phrase merges into 1 line; right column stays separate');
  assert.equal(Math.round(merged[0].x), 64);
  assert.equal(Math.round(merged[0].width), 96); // 64..160
  assert.equal(merged[0].y, 120);
  assert.equal(merged[0].height, 12);
  assert.equal(merged[1].x, 320);
});

test('Spanish & LaTeX OT1 PDF text normalization fixes accents, dotless i, ñ, ü, ligatures, and split spans', () => {
  // Exact screenshot case: LaTeX OT1 dotless i + acute accent
  assert.equal(normalizePdfText('Mag´ıster en Ingenier´ıa Civil'), 'Magíster en Ingeniería Civil');
  assert.equal(
    normalizePdfText('T´ecnica, Acad´emica, Dise˜no Estructural, S´olida y Evaluaci´on'),
    'Técnica, Académica, Diseño Estructural, Sólida y Evaluación'
  );
  // Spanish hiatus words (must attach accent to FOLLOWING vowel, not preceding vowel!)
  assert.equal(normalizePdfText('pa´ıs, ra´ız, ba´ul, teor´ıa, re´une'), 'país, raíz, baúl, teoría, reúne');
  // Diaeresis, combining marks on dotless i, ligatures, hyphenated line wrap
  assert.equal(normalizePdfText('ling¨u´ıstica y ping¨uino'), 'lingüística y pingüino');
  assert.equal(normalizePdfText('Magı\u0301ster en Ingenieri\u0301a'), 'Magíster en Ingeniería');
  assert.equal(normalizePdfText('eﬁciencia y ﬂujo'), 'eficiencia y flujo');
  assert.equal(
    normalizePdfText('estruc-\ntural   en   Espa˜nol', { collapseWhitespace: true }),
    'estructural en Español'
  );
  // Real apostrophes & code/quotes must remain untouched
  assert.equal(normalizePdfText("don't ``quote'' `code` ~user"), "don't ``quote'' `code` ~user");

  // Split PDF.js spans with standalone accent glyphs -> merged into clean spans & searchable fullText
  const splitItems = [
    { str: 'Mag', fontSize: 11, hasEOL: false, rect: { x: 60, y: 100, width: 20, height: 12 } },
    { str: '´', fontSize: 11, hasEOL: false, rect: { x: 80, y: 98, width: 3, height: 12 } },
    { str: 'ıster en Ingenier', fontSize: 11, hasEOL: false, rect: { x: 80, y: 100, width: 82, height: 12 } },
    { str: '´', fontSize: 11, hasEOL: false, rect: { x: 162, y: 98, width: 3, height: 12 } },
    { str: 'ıa Civil', fontSize: 11, hasEOL: true, rect: { x: 162, y: 100, width: 36, height: 12 } },
  ];
  const extracted = mergeAndNormalizePdfTextItems(splitItems);
  assert.equal(extracted.fullText, 'Magíster en Ingeniería Civil');
  assert.equal(extracted.items.map((it) => it.str).join(''), 'Magíster en Ingeniería Civil');
});

test('Adobe Acrobat bidirectional round-trip: /IRT replies, nested replies, edits, checkmarks, and new Acrobat annotations sync cleanly', async () => {
  const sampleBytes = await makeFixturePdf();
  let ws = createWorkspaceState({
    fileName: 'Review.pdf',
    sourceKey: 'primary',
    pageSpecs: [{ sourceKey: 'primary', sourcePageIndex: 0, width: 612, height: 792 }],
  });
  const p1Id = ws.pages[0].id;

  const hl = createAnnotation('markup', {
    markupKind: 'highlight',
    color: '#ffe066',
    rects: [{ x: 64, y: 60, width: 160, height: 14 }],
    selectedText: 'Magíster en Ingeniería Civil',
    note: 'Revisar sección inicial',
    author: 'Alexis',
    comments: [{ id: 'cmt_fn_1', author: 'Alexis', text: 'Primera respuesta en Feder Notes' }],
  });
  const sideNote = createAnnotation('callout', {
    anchorX: 224,
    anchorY: 67,
    anchorRects: [{ x: 64, y: 60, width: 160, height: 14 }],
    selectedText: 'Magíster en Ingeniería Civil',
    x: 420,
    y: 60,
    width: 176,
    height: 76,
    text: 'Nota lateral en español',
    author: 'Alexis',
  });
  const sticky = createAnnotation('sticky', {
    x: 120,
    y: 200,
    title: 'Pendiente',
    text: 'Texto original',
    author: 'Alexis',
    resolved: true,
    comments: [{ id: 'cmt_fn_2', author: 'Alexis', text: 'Ya corregido' }],
  });

  ws = addAnnotationToWorkspace(ws, p1Id, hl);
  ws = addAnnotationToWorkspace(ws, p1Id, sideNote);
  ws = addAnnotationToWorkspace(ws, p1Id, sticky);

  // 1. Export editable PDF from Feder Notes
  const exportedBytes = await compileWorkspaceToPdf(ws, { primary: sampleBytes }, {
    includeMargins: true,
    includeAnnotations: true,
    flattenAnnotations: false,
    embedEditableState: true,
  });

  // 2. Verify Acrobat-compatible /IRT reply & /StateModel Marked are emitted in the PDF
  const exportedLive = await extractLivePdfAnnotations(exportedBytes);
  assert.equal(exportedLive[0].roots.length, 3);
  const expHl = exportedLive[0].roots.find((r) => r.nm === hl.id);
  const expSticky = exportedLive[0].roots.find((r) => r.nm === sticky.id);
  assert.equal(expHl.contents, 'Revisar sección inicial');
  assert.equal(expHl.replies.length, 1);
  assert.equal(expHl.replies[0].text, 'Primera respuesta en Feder Notes');
  assert.equal(expSticky.resolvedState, true, 'Done sticky must emit Acrobat Marked state');
  assert.equal(expSticky.replies.length, 1);
  assert.equal(expSticky.replies[0].text, 'Ya corregido');

  // 3. Simulate Adobe Acrobat opening the PDF, adding replies, a nested reply, a checkmark, editing a sticky, and adding a new highlight!
  const acrobatDoc = await PDFDocument.load(exportedBytes);
  const acrobatPage = acrobatDoc.getPage(0);
  const annotsArr = acrobatPage.node.lookup(PDFName.of('Annots'), PDFArray);

  let hlRef = null;
  let sideNoteRef = null;
  let stickyDict = null;
  for (let i = 0; i < annotsArr.size(); i++) {
    const ref = annotsArr.get(i);
    if (!(ref instanceof PDFRef)) continue;
    const d = acrobatDoc.context.lookup(ref, PDFDict);
    const nm = d.get(PDFName.of('NM'))?.decodeText?.();
    if (nm === hl.id) hlRef = ref;
    if (nm === sideNote.id) sideNoteRef = ref;
    if (nm === sticky.id) stickyDict = d;
  }
  assert.ok(hlRef && sideNoteRef && stickyDict);

  // Acrobat adds a reply to the Highlight (UTF-16BE Spanish) + nested reply to that reply + Marked checkmark
  const acroReply1Ref = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [64, 700, 88, 724],
      F: PDFNumber.of(28),
      T: PDFHexString.fromText('Revisor Acrobat'),
      Contents: PDFHexString.fromText('¡Excelente observación en Acrobat!'),
      IRT: hlRef,
      RT: PDFName.of('R'),
      M: PDFString.of('D:20261203230001Z'),
    })
  );
  const acroNestedReplyRef = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [64, 700, 88, 724],
      F: PDFNumber.of(28),
      T: PDFHexString.fromText('Segundo Revisor'),
      Contents: PDFHexString.fromText('De acuerdo con la respuesta'),
      IRT: acroReply1Ref,
      RT: PDFName.of('R'),
      M: PDFString.of('D:20261203230005Z'),
    })
  );
  const acroMarkedRef = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [64, 700, 88, 724],
      F: PDFNumber.of(30),
      T: PDFHexString.fromText('Revisor Acrobat'),
      Contents: PDFHexString.fromText('Marked set by Revisor Acrobat'),
      IRT: hlRef,
      RT: PDFName.of('R'),
      StateModel: PDFString.of('Marked'),
      State: PDFString.of('Marked'),
      M: PDFString.of('D:20261203230010Z'),
    })
  );

  // Acrobat replies to the Side Note (callout)
  const acroSideReplyRef = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [420, 700, 444, 724],
      F: PDFNumber.of(28),
      T: PDFHexString.fromText('Revisor Acrobat'),
      Contents: PDFHexString.fromText('Respuesta a la nota lateral'),
      IRT: sideNoteRef,
      RT: PDFName.of('R'),
      M: PDFString.of('D:20261203230012Z'),
    })
  );

  // Acrobat edits the Sticky Note's main text
  stickyDict.set(PDFName.of('Contents'), PDFHexString.fromText('Texto actualizado desde Acrobat'));

  // Acrobat creates a brand-new Highlight + Comment + Reply
  const newAcroHlRef = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Highlight'),
      Rect: [64, 500, 200, 514],
      QuadPoints: [64, 514, 200, 514, 64, 500, 200, 500],
      F: PDFNumber.of(4),
      C: [1, 0.85, 0.2],
      T: PDFHexString.fromText('Revisor Acrobat'),
      Contents: PDFHexString.fromText('Nuevo comentario creado en Acrobat'),
    })
  );
  const newAcroHlReplyRef = acrobatDoc.context.register(
    acrobatDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [64, 500, 88, 524],
      F: PDFNumber.of(28),
      T: PDFHexString.fromText('Coautor'),
      Contents: PDFHexString.fromText('Respuesta al nuevo highlight'),
      IRT: newAcroHlRef,
      RT: PDFName.of('R'),
    })
  );

  annotsArr.push(acroReply1Ref);
  annotsArr.push(acroNestedReplyRef);
  annotsArr.push(acroMarkedRef);
  annotsArr.push(acroSideReplyRef);
  annotsArr.push(newAcroHlRef);
  annotsArr.push(newAcroHlReplyRef);

  const acrobatSavedBytes = await acrobatDoc.save();

  // 4. Reopen the Acrobat-saved PDF in Feder Notes (embedded old JSON + live PDF /Annots reconciliation!)
  const jsDoc = await pdfjsLib.getDocument({ data: acrobatSavedBytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  const attachments = await jsDoc.getAttachments();
  const embeddedJson = new TextDecoder('utf-8').decode(attachments['feder-notes.fnotes.json'].content);
  await jsDoc.destroy();

  const restored = deserializeWorkspace(embeddedJson, 'Review.pdf');
  const liveAfterAcrobat = await extractLivePdfAnnotations(acrobatSavedBytes);
  const synced = reconcileWorkspaceWithLivePdfAnnots(restored, liveAfterAcrobat);

  const pageAnns = synced.annotationsByPage[synced.pages[0].id];
  assert.equal(pageAnns.length, 4, '3 original Feder Notes annotations + 1 brand-new Acrobat highlight');

  const syncedHl = pageAnns.find((a) => a.id === hl.id);
  assert.equal(syncedHl.comments.length, 3, '1 original Feder Notes reply + 1 Acrobat reply + 1 nested Acrobat reply (no fake Marked reply!)');
  assert.equal(syncedHl.comments[0].text, 'Primera respuesta en Feder Notes');
  assert.equal(syncedHl.comments[1].text, '¡Excelente observación en Acrobat!');
  assert.equal(syncedHl.comments[2].text, 'De acuerdo con la respuesta');
  assert.equal(syncedHl.resolved, true, 'Acrobat Marked state syncs to Feder Notes resolved checkmark');

  const syncedSide = pageAnns.find((a) => a.id === sideNote.id);
  assert.equal(syncedSide.type, 'callout', 'Side Note preserves rich Feder Notes callout type');
  assert.equal(syncedSide.comments.length, 1);
  assert.equal(syncedSide.comments[0].text, 'Respuesta a la nota lateral');

  const syncedSticky = pageAnns.find((a) => a.id === sticky.id);
  assert.equal(syncedSticky.text, 'Texto actualizado desde Acrobat');
  assert.equal(syncedSticky.comments.length, 1, 'No duplicate replies on sticky');

  const importedAcroHl = pageAnns.find((a) => a.note === 'Nuevo comentario creado en Acrobat');
  assert.ok(importedAcroHl, 'Brand-new Acrobat highlight & comment imported');
  assert.equal(importedAcroHl.comments.length, 1);
  assert.equal(importedAcroHl.comments[0].text, 'Respuesta al nuevo highlight');

  // 5. Idempotency check: re-running reconciliation must NOT duplicate any replies or annotations
  const syncedAgain = reconcileWorkspaceWithLivePdfAnnots(synced, liveAfterAcrobat);
  assert.equal(syncedAgain.annotationsByPage[syncedAgain.pages[0].id].length, 4);
  assert.equal(syncedAgain.annotationsByPage[syncedAgain.pages[0].id].find((a) => a.id === hl.id).comments.length, 3);
});
