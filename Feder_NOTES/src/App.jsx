import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Feather,
  CheckCircle2,
  PanelLeftOpen,
  PanelLeftClose,
  LayoutGrid,
  ListTree,
  MessageSquareText,
  Search,
} from 'lucide-react';
import { Layout } from './components/Layout.jsx';
import { WelcomeScreen } from './components/WelcomeScreen.jsx';
import { DocumentTabs } from './components/DocumentTabs.jsx';
import { AnnotationToolbar } from './components/AnnotationToolbar.jsx';
import { PdfWorkspace } from './components/PdfWorkspace.jsx';
import { LeftSidebar } from './components/LeftSidebar.jsx';
import { ResizablePanels } from './components/ResizablePanels.jsx';
import { StatusBar } from './components/StatusBar.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { PageMarginsModal } from './components/PageMarginsModal.jsx';
import { ExportModal } from './components/ExportModal.jsx';
import { SignatureModal } from './components/SignatureModal.jsx';

import {
  createId,
  createWorkspaceState,
  createNotePage,
  createAnnotation,
  addAnnotationToWorkspace,
  appendStrokeToDrawingGroup,
  eraseStrokeAtPoint,
  updateAnnotationInWorkspace,
  deleteAnnotationFromWorkspace,
  updatePageInWorkspace,
  applyMarginsToAllPages,
  reorderPagesInWorkspace,
  insertPageInWorkspace,
  duplicatePageInWorkspace,
  deletePageFromWorkspace,
  rotatePageInWorkspace,
  serializeWorkspace,
  deserializeWorkspace,
  pushHistory,
  countWorkspaceAnnotations,
  getPageMetrics,
} from './engine/sceneGraph.js';
import { PdfDocumentSession, QUALITY_PRESETS } from './engine/pdfRuntime.js';
import {
  reconcileWorkspaceWithLivePdfAnnots,
  convertLiveRootToSceneAnnotation,
} from './engine/pdfAnnotSync.js';
import { compileWorkspaceToPdf } from './engine/pdfCompiler.js';
import { exportNotesToMarkdown, exportPdfTextToMarkdown } from './engine/markdownExporter.js';
import { renderLatexBoxToPng } from './engine/latexRenderer.js';
import {
  isElectronEnv,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  loadRecentDocs,
  recordRecentDoc,
  removeRecentDoc,
  loadWorkspaceSidecar,
  saveWorkspaceSidecar,
  savePdfBytesToDisk,
  saveMarkdownToDisk,
  pickPdfFiles,
  pickImageFile,
  triggerBrowserDownload,
} from './engine/storage.js';

function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '9, 132, 227';
}

export default function App() {
  const isElectron = isElectronEnv();

  const [settings, setSettings] = useState(() => structuredClone(DEFAULT_APP_SETTINGS));
  const [recentDocs, setRecentDocs] = useState([]);
  const [viewState, setViewState] = useState('welcome');
  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);

  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [leftTab, setLeftTab] = useState('thumbnails');
  const [viewMode, setViewMode] = useState('continuous');
  const [splitView, setSplitView] = useState(false);
  const [zoom, setZoom] = useState(1.1);

  const [activeTool, setActiveTool] = useState('select');
  const [toolStyle, setToolStyle] = useState({
    color: '#ffe066',
    strokeWidth: 2.2,
    brushWidth: 14,
    fontSize: 12,
  });

  const [searchHighlightsByPage, setSearchHighlightsByPage] = useState({});
  const [scrollToPageTrigger, setScrollToPageTrigger] = useState(null);
  const [cacheStats, setCacheStats] = useState({ count: 0, estimatedMB: 0 });

  const [activeModal, setActiveModal] = useState(null); // 'settings' | 'margins' | 'export' | 'signature'
  const [pageOptionsIndex, setPageOptionsIndex] = useState(null);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const autoSaveTimersRef = useRef(new Map());

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    loadAppSettings().then(setSettings);
    loadRecentDocs().then(setRecentDocs);
    if (isElectron) document.body.classList.add('is-desktop');
  }, [isElectron]);

  useEffect(() => {
    document.documentElement.classList.remove('dark', 'semi-dark', 'semi-light');
    if (settings.theme && settings.theme !== 'light') {
      document.documentElement.classList.add(settings.theme);
    }
    const accent = settings.accentColor || '#0984e3';
    document.documentElement.style.setProperty('--accent-color', accent);
    document.documentElement.style.setProperty('--accent-color-rgb', hexToRgb(accent));
  }, [settings.theme, settings.accentColor]);

  useEffect(() => {
    const preset = QUALITY_PRESETS[settings.qualityPreset] || QUALITY_PRESETS.balanced;
    tabs.forEach((t) => t.session?.setQualityLimit(preset.maxCachePages));
  }, [settings.qualityPreset, tabs]);

  const handleUpdateSettings = useCallback((next) => {
    setSettings(next);
    saveAppSettings(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const order = ['light', 'semi-light', 'semi-dark', 'dark'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    handleUpdateSettings({ ...settings, theme: next });
  }, [settings, handleUpdateSettings]);

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) || tabs[0] || null, [tabs, activeTabId]);
  const secondaryTab = useMemo(() => {
    if (!splitView || tabs.length < 2) return null;
    return tabs.find((t) => t.id !== activeTab?.id) || null;
  }, [splitView, tabs, activeTab]);

  const mutateActiveWorkspace = useCallback(
    (updaterFn, { skipHistory = false } = {}) => {
      if (!activeTabId) return;
      setTabs((prevTabs) =>
        prevTabs.map((tab) => {
          if (tab.id !== activeTabId) return tab;
          const nextWs = updaterFn(tab.workspace);
          if (nextWs === tab.workspace) return tab;
          const nextHistory = skipHistory ? tab.history : pushHistory(tab.history, tab.workspace, nextWs);

          if (settings.autoSaveSidecar) {
            const existingTimer = autoSaveTimersRef.current.get(tab.id);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => {
              const serialized = serializeWorkspace(nextWs);
              saveWorkspaceSidecar(nextWs.filePath, nextWs.fileName, serialized, tab.byteLength || 0)
                .then(() => {
                  setTabs((curr) => curr.map((ct) => (ct.id === tab.id ? { ...ct, isDirty: false } : ct)));
                })
                .catch(() => {});
            }, 1500);
            autoSaveTimersRef.current.set(tab.id, timer);
          }

          return { ...tab, workspace: nextWs, history: nextHistory, isDirty: true };
        })
      );
    },
    [activeTabId, settings.autoSaveSidecar]
  );

  const patchActiveTab = useCallback(
    (patchFn) => {
      if (!activeTabId) return;
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, ...(typeof patchFn === 'function' ? patchFn(t) : patchFn) } : t))
      );
    },
    [activeTabId]
  );

  // Open PDF and automatically restore embedded Feder Notes state OR import existing native PDF /Annots!
  const openPdfBufferAsTab = useCallback(
    async ({ bytes, fileName, filePath = null }) => {
      setLoadingMessage(`Opening ${fileName}…`);
      try {
        const preset = QUALITY_PRESETS[settings.qualityPreset] || QUALITY_PRESETS.balanced;
        const session = new PdfDocumentSession({ maxCachePages: preset.maxCachePages });
        const loaded = await session.addSource('primary', bytes, fileName);

        let workspace = null;
        const sidecarJson = await loadWorkspaceSidecar(filePath, fileName, bytes.byteLength);

        let sidecarWs = null;
        if (sidecarJson) {
          try {
            const candidate = deserializeWorkspace(sidecarJson, fileName, filePath);
            if (candidate.pages.length > 0) sidecarWs = candidate;
          } catch {
            sidecarWs = null;
          }
        }

        let embeddedWs = null;
        if (loaded.embeddedWorkspaceJson) {
          try {
            const candidate = deserializeWorkspace(loaded.embeddedWorkspaceJson, fileName, filePath);
            if (candidate.pages.length > 0) embeddedWs = candidate;
          } catch {
            embeddedWs = null;
          }
        }

        // Prefer sidecar if it exists and has notes (or no embedded state); otherwise restore embedded Feder Notes state!
        if (sidecarWs && (!embeddedWs || countWorkspaceAnnotations(sidecarWs) >= countWorkspaceAnnotations(embeddedWs))) {
          workspace = sidecarWs;
        } else if (embeddedWs) {
          workspace = embeddedWs;
        }

        // CRITICAL: Always reconcile restored workspace with live PDF /Annots so replies, comments,
        // Marked/Done checkmarks, and new annotations saved in Adobe Acrobat (or other editors) sync right in!
        if (workspace && loaded.liveAnnotationsByIndex && Object.keys(loaded.liveAnnotationsByIndex).length > 0) {
          workspace = reconcileWorkspaceWithLivePdfAnnots(workspace, loaded.liveAnnotationsByIndex);
        }

        // Fallback: create workspace from PDF pages AND populate existing native PDF annotations (Acrobat/Zotero/Preview/etc.)
        if (!workspace) {
          const prebuiltSpecs = loaded.pageSpecs.map((spec) => ({ ...spec, id: createId('pg') }));
          const annotationsByPage = {};
          prebuiltSpecs.forEach((spec, idx) => {
            const liveEntry = loaded.liveAnnotationsByIndex?.[idx];
            if (liveEntry?.roots?.length > 0) {
              const metrics = {
                margins: { top: 0, right: 0, bottom: 0, left: 0 },
                totalWidth: liveEntry.pageWidth || spec.width,
                totalHeight: liveEntry.pageHeight || spec.height,
              };
              const converted = liveEntry.roots
                .map((r) => convertLiveRootToSceneAnnotation(r, metrics))
                .filter(Boolean);
              if (converted.length > 0) {
                annotationsByPage[spec.id] = converted;
                return;
              }
            }
            const imported = loaded.importedAnnotationsByIndex?.[idx];
            if (imported && imported.length > 0) {
              annotationsByPage[spec.id] = imported;
            }
          });
          workspace = createWorkspaceState({
            fileName,
            filePath,
            sourceKey: 'primary',
            pageSpecs: prebuiltSpecs,
            outline: loaded.outline,
            metadata: loaded.metadata,
            defaultMargins: settings.defaultMargins,
            annotationsByPage,
          });
        }

        const tabId = createId('tab');
        const newTab = {
          id: tabId,
          workspace,
          session,
          byteLength: bytes.byteLength,
          history: { past: [], future: [] },
          isDirty: false,
          currentPageIndex: 0,
          selectedAnnotation: null,
          pageTextMap: {},
        };

        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(tabId);
        setViewState('workspace');
        setCacheStats(session.getCacheStats());

        const updatedRecents = await recordRecentDoc({
          fileName,
          filePath,
          pageCount: workspace.pages.length,
          annotationsCount: countWorkspaceAnnotations(workspace),
        });
        setRecentDocs(updatedRecents);
      } catch (err) {
        console.error('Failed to open PDF:', err);
        showToast(`Failed to open PDF: ${err.message || err}`);
      } finally {
        setLoadingMessage('');
      }
    },
    [settings.qualityPreset, settings.defaultMargins, showToast]
  );

  const handleOpenPdfDialog = useCallback(async () => {
    const picked = await pickPdfFiles({ multiple: true });
    for (const f of picked) await openPdfBufferAsTab(f);
  }, [openPdfBufferAsTab]);

  const handleOpenRecent = useCallback(
    async (doc) => {
      if (isElectron && doc.filePath) {
        try {
          const exists = await window.electronAPI.exists(doc.filePath);
          if (!exists) {
            showToast('File not found.');
            return;
          }
          const buf = await window.electronAPI.readFileBuffer(doc.filePath);
          await openPdfBufferAsTab({
            bytes: buf instanceof Uint8Array ? buf : new Uint8Array(buf),
            fileName: doc.fileName,
            filePath: doc.filePath,
          });
          return;
        } catch (err) {
          showToast(`Error: ${err.message}`);
          return;
        }
      }
      await handleOpenPdfDialog();
    },
    [isElectron, openPdfBufferAsTab, handleOpenPdfDialog, showToast]
  );

  const handleCloseTab = useCallback(
    (tabId) => {
      const target = tabs.find((t) => t.id === tabId);
      if (target?.session) target.session.destroy();
      const remaining = tabs.filter((t) => t.id !== tabId);
      setTabs(remaining);
      if (remaining.length === 0) {
        setActiveTabId(null);
        setViewState('welcome');
      } else if (activeTabId === tabId) {
        setActiveTabId(remaining[remaining.length - 1].id);
      }
    },
    [tabs, activeTabId]
  );

  const handleSaveWorkspace = useCallback(async () => {
    if (!activeTab) return;
    const json = serializeWorkspace(activeTab.workspace);
    try {
      await saveWorkspaceSidecar(activeTab.workspace.filePath, activeTab.workspace.fileName, json, activeTab.byteLength || 0);
      patchActiveTab({ isDirty: false });
      showToast('Workspace saved');
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    }
  }, [activeTab, patchActiveTab, showToast]);

  const handleUndo = useCallback(() => {
    if (!activeTab || activeTab.history.past.length === 0) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const previous = t.history.past[t.history.past.length - 1];
        return {
          ...t,
          workspace: previous,
          history: {
            past: t.history.past.slice(0, -1),
            future: [t.workspace, ...t.history.future].slice(0, 60),
          },
          isDirty: true,
        };
      })
    );
  }, [activeTab]);

  const handleRedo = useCallback(() => {
    if (!activeTab || activeTab.history.future.length === 0) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const next = t.history.future[0];
        return {
          ...t,
          workspace: next,
          history: {
            past: [...t.history.past, t.workspace].slice(-60),
            future: t.history.future.slice(1),
          },
          isDirty: true,
        };
      })
    );
  }, [activeTab]);

  const handleCompileAndSavePdf = useCallback(
    async (compileOpts = {}) => {
      if (!activeTab) return;
      setLoadingMessage('Exporting PDF…');
      try {
        const sourceBytesMap = activeTab.session.getSourceBytesMap();
        const pdfBytes = await compileWorkspaceToPdf(activeTab.workspace, sourceBytesMap, {
          ...compileOpts,
          renderLatexToPngFn: renderLatexBoxToPng,
          rasterizeRedactedPageFn: compileOpts.destructiveRedaction
            ? (pageDesc, metrics, redactions) => activeTab.session.rasterizePageWithRedactions(pageDesc, metrics, redactions, 2.0)
            : null,
        });
        const baseName = activeTab.workspace.fileName.replace(/\.pdf$/i, '');
        const res = await savePdfBytesToDisk(pdfBytes, `${baseName}_annotated.pdf`);
        if (!res.canceled) {
          patchActiveTab({ isDirty: false });
          showToast('PDF exported');
        }
      } catch (err) {
        console.error('PDF compile error:', err);
        showToast(`Export failed: ${err.message}`);
      } finally {
        setLoadingMessage('');
      }
    },
    [activeTab, patchActiveTab, showToast]
  );

  const handleSplitExtractPages = useCallback(
    async (pageIndices) => {
      if (!activeTab) return;
      setLoadingMessage('Extracting pages…');
      try {
        const sourceBytesMap = activeTab.session.getSourceBytesMap();
        const pdfBytes = await compileWorkspaceToPdf(activeTab.workspace, sourceBytesMap, {
          includeMargins: true,
          includeAnnotations: true,
          embedEditableState: true,
          pageIndices,
          renderLatexToPngFn: renderLatexBoxToPng,
        });
        const baseName = activeTab.workspace.fileName.replace(/\.pdf$/i, '');
        const res = await savePdfBytesToDisk(pdfBytes, `${baseName}_extracted.pdf`);
        if (!res.canceled) showToast(`Extracted ${pageIndices.length} pages`);
      } catch (err) {
        showToast(`Extract failed: ${err.message}`);
      } finally {
        setLoadingMessage('');
      }
    },
    [activeTab, showToast]
  );

  const handleMergePdf = useCallback(async () => {
    if (!activeTab) return;
    const picked = await pickPdfFiles({ multiple: false });
    if (!picked.length) return;
    const f = picked[0];
    setLoadingMessage('Merging PDF…');
    try {
      const mergeKey = createId('src');
      const loaded = await activeTab.session.addSource(mergeKey, f.bytes, f.fileName);
      mutateActiveWorkspace((ws) => {
        const appendedPages = loaded.pageSpecs.map((spec) => ({
          id: createId('pg'),
          kind: 'pdf',
          sourceKey: mergeKey,
          sourcePageIndex: spec.sourcePageIndex,
          width: spec.width,
          height: spec.height,
          rotation: 0,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
          margins: { ...settings.defaultMargins },
          marginBg: '#fbfbf9',
          marginRule: 'subtle',
          template: null,
          summary: '',
          tags: [],
          bookmarked: false,
        }));
        const nextAnns = { ...ws.annotationsByPage };
        appendedPages.forEach((p, i) => {
          const imp = loaded.importedAnnotationsByIndex?.[i];
          if (imp?.length) nextAnns[p.id] = imp;
        });
        return {
          ...ws,
          pages: [...ws.pages, ...appendedPages],
          annotationsByPage: nextAnns,
          extraSources: { ...ws.extraSources, [mergeKey]: { fileName: f.fileName, pageCount: loaded.numPages } },
        };
      });
      showToast(`Merged ${loaded.numPages} pages`);
    } catch (err) {
      showToast(`Merge failed: ${err.message}`);
    } finally {
      setLoadingMessage('');
    }
  }, [activeTab, mutateActiveWorkspace, settings.defaultMargins, showToast]);

  const handleExportNotesMarkdown = useCallback(
    async (preRenderedMd) => {
      if (!activeTab) return;
      const md = preRenderedMd || exportNotesToMarkdown(activeTab.workspace, { studyTags: settings.studyTags });
      const baseName = activeTab.workspace.fileName.replace(/\.pdf$/i, '');
      const res = await saveMarkdownToDisk(md, `${baseName}_notes.md`);
      if (!res.canceled) showToast('Markdown exported');
    },
    [activeTab, settings.studyTags, showToast]
  );

  const handleIndexAllText = useCallback(async () => {
    if (!activeTab) return {};
    const collected = { ...(activeTab.pageTextMap || {}) };
    for (const page of activeTab.workspace.pages) {
      if (page.kind === 'pdf' && !collected[page.id]) {
        collected[page.id] = await activeTab.session.extractPageText(page.sourceKey, page.sourcePageIndex, page.rotation || 0);
      }
    }
    patchActiveTab({ pageTextMap: collected });
    return collected;
  }, [activeTab, patchActiveTab]);

  const handleExportFullTextMarkdown = useCallback(async () => {
    if (!activeTab) return;
    setLoadingMessage('Extracting text…');
    try {
      const textMap = await handleIndexAllText();
      const md = exportPdfTextToMarkdown(activeTab.workspace, textMap);
      const baseName = activeTab.workspace.fileName.replace(/\.pdf$/i, '');
      const res = await saveMarkdownToDisk(md, `${baseName}.md`);
      if (!res.canceled) showToast('Text exported');
    } finally {
      setLoadingMessage('');
    }
  }, [activeTab, handleIndexAllText, showToast]);

  const handleExportCurrentPageImage = useCallback(async () => {
    if (!activeTab) return;
    const page = activeTab.workspace.pages[activeTab.currentPageIndex];
    if (!page) return;
    const metrics = getPageMetrics(page);
    const pngBytes = await activeTab.session.rasterizePageWithRedactions(page, metrics, [], 2.0);
    const baseName = activeTab.workspace.fileName.replace(/\.pdf$/i, '');
    triggerBrowserDownload(pngBytes, `${baseName}_p${activeTab.currentPageIndex + 1}.png`, 'image/png');
    showToast('PNG saved');
  }, [activeTab, showToast]);

  const handleInsertImage = useCallback(async () => {
    if (!activeTab) return;
    const img = await pickImageFile();
    if (!img) return;
    const page = activeTab.workspace.pages[activeTab.currentPageIndex];
    if (!page) return;
    const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
    const w = 180;
    const h = Math.max(40, Math.min(260, Math.round(w * aspect)));
    const ann = createAnnotation('image', {
      x: 72,
      y: 72,
      width: w,
      height: h,
      dataUrl: img.dataUrl,
      mimeType: img.mimeType,
      author: settings.authorProfile?.name || '',
    });
    mutateActiveWorkspace((ws) => addAnnotationToWorkspace(ws, page.id, ann));
    patchActiveTab({ selectedAnnotation: { pageId: page.id, annId: ann.id } });
    setActiveTool('select');
  }, [activeTab, mutateActiveWorkspace, patchActiveTab, settings.authorProfile?.name]);

  const handleInsertSignature = useCallback(
    (sig) => {
      if (!activeTab) return;
      const page = activeTab.workspace.pages[activeTab.currentPageIndex];
      if (!page) return;
      const ann = createAnnotation('image', {
        x: 90,
        y: 120,
        width: sig.width || 170,
        height: sig.height || 54,
        dataUrl: sig.dataUrl,
        mimeType: 'image/png',
        isSignature: true,
        author: settings.authorProfile?.name || '',
      });
      mutateActiveWorkspace((ws) => addAnnotationToWorkspace(ws, page.id, ann));
      patchActiveTab({ selectedAnnotation: { pageId: page.id, annId: ann.id } });
      setActiveTool('select');
    },
    [activeTab, mutateActiveWorkspace, patchActiveTab, settings.authorProfile?.name]
  );

  // Grouped Drawing Commit: groups nearby strokes automatically into ONE drawing note!
  const handleCommitDrawingStroke = useCallback(
    (pageId, stroke, preferredGroupId) => {
      let resolvedGroupId = preferredGroupId;
      mutateActiveWorkspace((ws) => {
        const res = appendStrokeToDrawingGroup(ws, pageId, stroke, {
          activeGroupId: preferredGroupId,
          proximityPt: 72,
          author: settings.authorProfile?.name || '',
        });
        resolvedGroupId = res.groupId;
        return res.workspace;
      });
      return resolvedGroupId;
    },
    [mutateActiveWorkspace, settings.authorProfile?.name]
  );

  const handleEraseAtPoint = useCallback(
    (pageId, px, py) => {
      mutateActiveWorkspace((ws) => eraseStrokeAtPoint(ws, pageId, px, py, 10));
    },
    [mutateActiveWorkspace]
  );

  const handleJumpToPage = useCallback(
    (pageIndex) => {
      if (!activeTab) return;
      const clamped = Math.max(0, Math.min(activeTab.workspace.pages.length - 1, pageIndex));
      patchActiveTab({ currentPageIndex: clamped });
      setScrollToPageTrigger({ pageIndex: clamped, ts: Date.now() });
    },
    [activeTab, patchActiveTab]
  );

  const handleNavigateLink = useCallback(
    (ann) => {
      if (ann.linkType === 'page') {
        handleJumpToPage(ann.targetPageIndex || 0);
      } else if (ann.url) {
        if (isElectron && window.electronAPI?.openExternal) window.electronAPI.openExternal(ann.url);
        else window.open(ann.url, '_blank', 'noopener,noreferrer');
      }
    },
    [handleJumpToPage, isElectron]
  );

  // Drag & Drop PDF
  useEffect(() => {
    const onDragOver = (e) => e.preventDefault();
    const onDrop = async (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.name.toLowerCase().endsWith('.pdf'));
      for (const f of files) {
        const ab = await f.arrayBuffer();
        await openPdfBufferAsTab({ bytes: new Uint8Array(ab), fileName: f.name, filePath: f.path || null });
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [openPdfBufferAsTab]);

  // Global Shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenPdfDialog();
        return;
      }
      if (!activeTab) return;

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setActiveModal('export');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveWorkspace();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setActiveModal('settings');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if ((settings.features?.leftPanel ?? true) && (settings.features?.leftPanelSearch ?? true)) {
          e.preventDefault();
          setShowLeftSidebar(true);
          setLeftTab('search');
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isEditing) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isEditing) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setZoom(1);
        return;
      }

      if (isEditing) return;

      if (e.key === 'Escape') {
        setActiveTool('select');
        patchActiveTab({ selectedAnnotation: null });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && activeTab.selectedAnnotation) {
        const { pageId, annId } = activeTab.selectedAnnotation;
        mutateActiveWorkspace((ws) => deleteAnnotationFromWorkspace(ws, pageId, annId));
        patchActiveTab({ selectedAnnotation: null });
      } else {
        const toolKeys = {
          v: 'select', h: 'pan', '1': 'highlight', '2': 'underline', '3': 'strike', '4': 'squiggly',
          p: 'pen', b: 'brush', e: 'eraser', t: 'textbox', n: 'sticky', c: 'callout',
        };
        const mapped = toolKeys[e.key.toLowerCase()];
        if (mapped) setActiveTool(mapped);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, settings.features, handleOpenPdfDialog, handleSaveWorkspace, handleUndo, handleRedo, mutateActiveWorkspace, patchActiveTab]);

  const features = {
    leftPanel: true,
    leftPanelPages: true,
    leftPanelOutline: true,
    leftPanelNotes: true,
    leftPanelSearch: true,
    ...(settings.features || {}),
  };

  const enabledRailItems = [
    features.leftPanelPages && { id: 'thumbnails', title: 'Pages', icon: <LayoutGrid size={17} /> },
    features.leftPanelOutline && { id: 'outline', title: 'Outline', icon: <ListTree size={17} /> },
    features.leftPanelNotes && { id: 'notes', title: 'Notes', icon: <MessageSquareText size={17} /> },
    features.leftPanelSearch && { id: 'search', title: 'Search', icon: <Search size={17} /> },
  ].filter(Boolean);

  const isLeftPanelEnabled = Boolean(features.leftPanel && enabledRailItems.length > 0);
  const effectiveLeftTab = enabledRailItems.some((it) => it.id === leftTab)
    ? leftTab
    : enabledRailItems[0]?.id || 'thumbnails';

  const currentPage = activeTab?.workspace?.pages[activeTab.currentPageIndex] || null;
  const pageOptionsTargetIdx =
    pageOptionsIndex !== null && activeTab?.workspace?.pages[pageOptionsIndex]
      ? pageOptionsIndex
      : activeTab?.currentPageIndex || 0;
  const pageOptionsTargetPage = activeTab?.workspace?.pages[pageOptionsTargetIdx] || currentPage;
  const qualityCfg = QUALITY_PRESETS[settings.qualityPreset] || QUALITY_PRESETS.balanced;

  const openPageOptionsForIndex = useCallback(
    (idx) => {
      setPageOptionsIndex(idx);
      setActiveModal('margins');
    },
    []
  );

  const handleTextIndexed = useCallback(
    (pageId, res) => {
      patchActiveTab((t) => {
        if (t.pageTextMap?.[pageId]) return {};
        return { pageTextMap: { ...t.pageTextMap, [pageId]: res } };
      });
    },
    [patchActiveTab]
  );

  const handleCacheUpdated = useCallback(() => {
    if (activeTab?.session) setCacheStats(activeTab.session.getCacheStats());
  }, [activeTab]);

  const handleFitWidth = useCallback(() => {
    if (!currentPage) return;
    const m = getPageMetrics(currentPage);
    const railW = isLeftPanelEnabled ? 48 : 0;
    const sidebarW = isLeftPanelEnabled && showLeftSidebar ? 260 : 0;
    const avail = window.innerWidth - railW - sidebarW - 80;
    setZoom(Math.max(0.5, Math.min(2.4, Math.round((avail / m.totalWidth) * 100) / 100)));
  }, [currentPage, isLeftPanelEnabled, showLeftSidebar]);

  return (
    <>
      {isElectron && <div className="titlebar-drag-region">Feder Notes</div>}

      {viewState === 'welcome' || !activeTab ? (
        <WelcomeScreen
          onOpenPdf={handleOpenPdfDialog}
          recentDocs={recentDocs}
          onOpenRecent={handleOpenRecent}
          onRemoveRecent={async (doc) => setRecentDocs(await removeRecentDoc(doc))}
          theme={settings.theme}
          toggleTheme={toggleTheme}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          isElectron={isElectron}
        />
      ) : (
        <Layout
          theme={settings.theme}
          toggleTheme={toggleTheme}
          onLogoClick={() => setViewState('welcome')}
          onOpenPdf={handleOpenPdfDialog}
          onSaveWorkspace={handleSaveWorkspace}
          onOpenExportModal={() => setActiveModal('export')}
          onQuickMarkdownExport={() => handleExportNotesMarkdown()}
          onOpenSettings={() => setActiveModal('settings')}
          statusBar={
            <StatusBar
              currentPageIndex={activeTab.currentPageIndex}
              totalPages={activeTab.workspace.pages.length}
              onJumpToPage={handleJumpToPage}
              zoom={zoom}
              onZoomChange={setZoom}
              onFitWidth={handleFitWidth}
              viewMode={viewMode}
              onCycleViewMode={() => setViewMode((v) => (v === 'continuous' ? 'spread' : 'continuous'))}
              splitView={splitView}
              onToggleSplitView={() => setSplitView((v) => !v)}
              paperFilter={settings.paperFilter}
              onCyclePaperFilter={() => {
                const order = ['original', 'sepia', 'smart-dark'];
                const next = order[(order.indexOf(settings.paperFilter) + 1) % order.length];
                handleUpdateSettings({ ...settings, paperFilter: next });
              }}
              qualityPreset={settings.qualityPreset}
              onCycleQualityPreset={() => {
                const order = ['eco', 'balanced', 'crisp'];
                const next = order[(order.indexOf(settings.qualityPreset) + 1) % order.length];
                handleUpdateSettings({ ...settings, qualityPreset: next });
              }}
              cacheStats={cacheStats}
              annotationsCount={countWorkspaceAnnotations(activeTab.workspace)}
              isDirty={activeTab.isDirty}
            />
          }
        >
          <DocumentTabs
            tabs={tabs}
            activeTabId={activeTab.id}
            onSelectTab={(id) => {
              setActiveTabId(id);
              setSearchHighlightsByPage({});
            }}
            onCloseTab={handleCloseTab}
            onOpenNew={handleOpenPdfDialog}
          />

          <AnnotationToolbar
            activeTool={activeTool}
            onSelectTool={setActiveTool}
            toolStyle={toolStyle}
            onUpdateToolStyle={(patch) => setToolStyle((prev) => ({ ...prev, ...patch }))}
            canUndo={activeTab.history.past.length > 0}
            canRedo={activeTab.history.future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onInsertImage={handleInsertImage}
            onOpenSignatureModal={() => setActiveModal('signature')}
            onOpenMarginsModal={() => openPageOptionsForIndex(activeTab.currentPageIndex)}
            currentPageMargins={currentPage?.margins}
            onApplyMarginPreset={(margins, allPages) => {
              if (allPages) {
                mutateActiveWorkspace((ws) => applyMarginsToAllPages(ws, margins));
              } else if (currentPage) {
                mutateActiveWorkspace((ws) => updatePageInWorkspace(ws, currentPage.id, { margins }));
              }
            }}
          />

          {/* Far-Left Collapsible Icon Rail + Resizable Workspace */}
          <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
            {isLeftPanelEnabled && (
              <nav className="left-icon-rail" aria-label="Sidebar Navigation">
                <button
                  type="button"
                  className={`rail-toggle-btn ${showLeftSidebar ? 'open' : ''}`}
                  onClick={() => setShowLeftSidebar((v) => !v)}
                  title={showLeftSidebar ? 'Close sidebar' : 'Open sidebar'}
                >
                  {showLeftSidebar ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
                </button>

                {enabledRailItems.map((item) => {
                  const isActive = showLeftSidebar && effectiveLeftTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`rail-icon-btn ${isActive ? 'active' : ''}`}
                      title={item.title}
                      onClick={() => {
                        if (showLeftSidebar && effectiveLeftTab === item.id) {
                          setShowLeftSidebar(false);
                        } else {
                          setLeftTab(item.id);
                          setShowLeftSidebar(true);
                        }
                      }}
                    >
                      {item.icon}
                    </button>
                  );
                })}
              </nav>
            )}

            <ResizablePanels
            left={
              isLeftPanelEnabled && showLeftSidebar ? (
                <LeftSidebar
                  workspace={activeTab.workspace}
                  session={activeTab.session}
                  currentPageIndex={activeTab.currentPageIndex}
                  pageTextMap={activeTab.pageTextMap}
                  studyTags={settings.studyTags}
                  sideNoteAnchor={settings.sideNoteAnchor || 'bar'}
                  sideNoteDefaultSide={settings.sideNoteDefaultSide || 'right'}
                  authorName={settings.authorProfile?.name || ''}
                  activeTab={effectiveLeftTab}
                  onJumpToPage={handleJumpToPage}
                  onReorderPages={(from, to) => mutateActiveWorkspace((ws) => reorderPagesInWorkspace(ws, from, to))}
                  onRotatePage={(pageId, deg) => mutateActiveWorkspace((ws) => rotatePageInWorkspace(ws, pageId, deg))}
                  onDuplicatePage={(idx) => mutateActiveWorkspace((ws) => duplicatePageInWorkspace(ws, idx))}
                  onDeletePage={(idx) => {
                    mutateActiveWorkspace((ws) => deletePageFromWorkspace(ws, idx));
                    if (activeTab.currentPageIndex >= activeTab.workspace.pages.length - 1) {
                      patchActiveTab({ currentPageIndex: Math.max(0, activeTab.currentPageIndex - 1) });
                    }
                  }}
                  onToggleBookmarkPage={(pageId) =>
                    mutateActiveWorkspace((ws) =>
                      updatePageInWorkspace(ws, pageId, (p) => ({ ...p, bookmarked: !p.bookmarked }))
                    )
                  }
                  onInsertNotePageAfter={(idx) => {
                    const ref = activeTab.workspace.pages[idx];
                    const notePage = createNotePage({
                      template: 'lined',
                      width: ref?.width || 612,
                      height: ref?.height || 792,
                      margins: settings.defaultMargins,
                    });
                    mutateActiveWorkspace((ws) => insertPageInWorkspace(ws, idx + 1, notePage));
                  }}
                  onUpdateOutline={(outline) => mutateActiveWorkspace((ws) => ({ ...ws, outline }))}
                  onSelectAnnotation={(pageId, annId) => patchActiveTab({ selectedAnnotation: { pageId, annId } })}
                  onUpdateAnnotation={(pageId, annId, patch) =>
                    mutateActiveWorkspace((ws) => updateAnnotationInWorkspace(ws, pageId, annId, patch))
                  }
                  onDeleteAnnotation={(pageId, annId) => {
                    mutateActiveWorkspace((ws) => deleteAnnotationFromWorkspace(ws, pageId, annId));
                    if (activeTab.selectedAnnotation?.annId === annId) {
                      patchActiveTab({ selectedAnnotation: null });
                    }
                  }}
                  onSearchHighlightsChange={setSearchHighlightsByPage}
                  onIndexAllText={handleIndexAllText}
                />
              ) : null
            }
            center={
              activeTab.workspace.pages.length > 0 ? (
                <PdfWorkspace
                  workspace={activeTab.workspace}
                  session={activeTab.session}
                  secondaryTab={secondaryTab}
                  splitView={splitView}
                  zoom={zoom}
                  maxDpr={qualityCfg.maxDpr}
                  viewMode={viewMode}
                  paperFilter={settings.paperFilter}
                  activeTool={activeTool}
                  toolStyle={toolStyle}
                  currentPageIndex={activeTab.currentPageIndex}
                  selectedAnnotationId={activeTab.selectedAnnotation?.annId || null}
                  searchHighlightsByPage={searchHighlightsByPage}
                  studyTags={settings.studyTags}
                  sideNoteAnchor={settings.sideNoteAnchor || 'bar'}
                  sideNoteDefaultSide={settings.sideNoteDefaultSide || 'right'}
                  authorName={settings.authorProfile?.name || ''}
                  scrollToPageTrigger={scrollToPageTrigger}
                  onCurrentPageChange={(idx) => patchActiveTab({ currentPageIndex: idx })}
                  onSelectAnnotation={(pageId, annId) =>
                    patchActiveTab({ selectedAnnotation: annId ? { pageId, annId } : null })
                  }
                  onAddAnnotation={(pageId, ann) =>
                    mutateActiveWorkspace((ws) => addAnnotationToWorkspace(ws, pageId, ann))
                  }
                  onCommitDrawingStroke={handleCommitDrawingStroke}
                  onEraseAtPoint={handleEraseAtPoint}
                  onUpdateAnnotation={(pageId, annId, updater, opts) =>
                    mutateActiveWorkspace((ws) => updateAnnotationInWorkspace(ws, pageId, annId, updater), opts)
                  }
                  onDeleteAnnotation={(pageId, annId) => {
                    mutateActiveWorkspace((ws) => deleteAnnotationFromWorkspace(ws, pageId, annId));
                    if (activeTab.selectedAnnotation?.annId === annId) {
                      patchActiveTab({ selectedAnnotation: null });
                    }
                  }}
                  onUpdatePageMargins={(pageId, margins, opts) =>
                    mutateActiveWorkspace((ws) => updatePageInWorkspace(ws, pageId, { margins }), opts)
                  }
                  onOpenPageOptions={openPageOptionsForIndex}
                  onNavigateLink={handleNavigateLink}
                  onZoomWheel={(delta) => setZoom((z) => Math.max(0.4, Math.min(3.0, Math.round((z + delta) * 100) / 100)))}
                  onCacheUpdated={handleCacheUpdated}
                  onTextIndexed={handleTextIndexed}
                />
              ) : (
                <div className="empty-workspace-canvas">
                  <Feather size={64} style={{ opacity: 0.14 }} />
                </div>
              )
            }
          />
          </div>
        </Layout>
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          workspace={activeTab?.workspace || null}
          currentPageIndex={activeTab?.currentPageIndex || 0}
          splitView={splitView}
          onToggleSplitView={() => setSplitView((v) => !v)}
          onInsertNotePage={(index, opts) => {
            const np = createNotePage({ ...opts, margins: settings.defaultMargins });
            mutateActiveWorkspace((ws) => insertPageInWorkspace(ws, index, np));
            handleJumpToPage(index);
          }}
          onMergePdf={handleMergePdf}
          onSplitExtractPages={handleSplitExtractPages}
          onApplyMarginsAll={(margins, rule) => {
            mutateActiveWorkspace((ws) => applyMarginsToAllPages(ws, margins, rule));
            showToast('Applied to all pages');
          }}
          onUpdateFormatting={(formatting) => mutateActiveWorkspace((ws) => ({ ...ws, formatting }))}
          onUpdateMetadata={(metadata) => mutateActiveWorkspace((ws) => ({ ...ws, metadata }))}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'margins' && activeTab && (
        <PageMarginsModal
          workspace={activeTab.workspace}
          currentPage={pageOptionsTargetPage}
          currentPageIndex={pageOptionsTargetIdx}
          studyTags={settings.studyTags}
          onUpdatePageMargins={(pageId, margins) =>
            mutateActiveWorkspace((ws) => updatePageInWorkspace(ws, pageId, { margins }))
          }
          onApplyMarginsAll={(margins, rule) => {
            mutateActiveWorkspace((ws) => applyMarginsToAllPages(ws, margins, rule));
            showToast('Applied to all pages');
          }}
          onUpdatePage={(pageId, patch) => mutateActiveWorkspace((ws) => updatePageInWorkspace(ws, pageId, patch))}
          onRotatePage={(pageId, deg) => mutateActiveWorkspace((ws) => rotatePageInWorkspace(ws, pageId, deg))}
          onToggleBookmarkPage={(pageId) =>
            mutateActiveWorkspace((ws) =>
              updatePageInWorkspace(ws, pageId, (p) => ({ ...p, bookmarked: !p.bookmarked }))
            )
          }
          onInsertNotePage={(index, opts) => {
            const np = createNotePage({ ...opts, margins: settings.defaultMargins });
            mutateActiveWorkspace((ws) => insertPageInWorkspace(ws, index, np));
            handleJumpToPage(index);
          }}
          onDuplicatePage={(idx) => mutateActiveWorkspace((ws) => duplicatePageInWorkspace(ws, idx))}
          onDeletePage={(idx) => {
            mutateActiveWorkspace((ws) => deletePageFromWorkspace(ws, idx));
            if (activeTab.currentPageIndex >= activeTab.workspace.pages.length - 1) {
              patchActiveTab({ currentPageIndex: Math.max(0, activeTab.currentPageIndex - 1) });
            }
          }}
          onClose={() => {
            setActiveModal(null);
            setPageOptionsIndex(null);
          }}
        />
      )}

      {activeModal === 'export' && activeTab && (
        <ExportModal
          workspace={activeTab.workspace}
          currentPageIndex={activeTab.currentPageIndex}
          studyTags={settings.studyTags}
          onCompileAndSavePdf={handleCompileAndSavePdf}
          onExportNotesMarkdown={handleExportNotesMarkdown}
          onExportFullTextMarkdown={handleExportFullTextMarkdown}
          onExportCurrentPageImage={handleExportCurrentPageImage}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'signature' && activeTab && (
        <SignatureModal
          savedSignatures={settings.savedSignatures || []}
          onSaveLibrary={(savedSignatures) => handleUpdateSettings({ ...settings, savedSignatures })}
          onInsertSignature={handleInsertSignature}
          onClose={() => setActiveModal(null)}
        />
      )}

      {loadingMessage && (
        <div className="loading-overlay">
          <div className="spinner" />
          <span>{loadingMessage}</span>
        </div>
      )}

      {toast && (
        <div className="toast-banner">
          <CheckCircle2 size={16} color="var(--accent-color)" />
          <span>{toast}</span>
        </div>
      )}
    </>
  );
}
