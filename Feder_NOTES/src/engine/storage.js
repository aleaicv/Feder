/**
 * Feder Notes — Unified Desktop (Electron) & Browser Storage / File I/O Layer
 */

import { get, set } from 'idb-keyval';
import { DEFAULT_MARGINS, DEFAULT_STUDY_TAGS } from './sceneGraph.js';

export const isElectronEnv = () => typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);

export const DEFAULT_APP_SETTINGS = {
  theme: 'light', // 'light' | 'semi-light' | 'semi-dark' | 'dark'
  accentColor: '#0984e3',
  paperFilter: 'original', // 'original' | 'sepia' | 'smart-dark'
  qualityPreset: 'balanced', // 'eco' | 'balanced' | 'crisp'
  defaultMargins: { ...DEFAULT_MARGINS },
  sideNoteAnchor: 'bar', // 'bar' | 'highlight' | 'underline' | 'none'
  sideNoteDefaultSide: 'right', // 'right' | 'left'
  autoSaveSidecar: true,
  features: {
    leftPanel: true,
    leftPanelPages: true,
    leftPanelOutline: true,
    leftPanelNotes: true,
    leftPanelSearch: true,
  },
  studyTags: DEFAULT_STUDY_TAGS,
  authorProfile: {
    name: '',
    affiliation: '',
    email: '',
    role: '',
  },
  savedSignatures: [], // [{ id, label, dataUrl, width, height }]
};

export async function loadAppSettings() {
  try {
    const saved = await get('federNotesSettings');
    if (!saved) return structuredClone(DEFAULT_APP_SETTINGS);
    return {
      ...structuredClone(DEFAULT_APP_SETTINGS),
      ...saved,
      defaultMargins: { ...DEFAULT_MARGINS, ...(saved.defaultMargins || {}) },
      features: { ...DEFAULT_APP_SETTINGS.features, ...(saved.features || {}) },
      authorProfile: { ...DEFAULT_APP_SETTINGS.authorProfile, ...(saved.authorProfile || {}) },
      studyTags: Array.isArray(saved.studyTags) && saved.studyTags.length ? saved.studyTags : DEFAULT_STUDY_TAGS,
      savedSignatures: Array.isArray(saved.savedSignatures) ? saved.savedSignatures : [],
    };
  } catch {
    return structuredClone(DEFAULT_APP_SETTINGS);
  }
}

export async function saveAppSettings(settings) {
  try {
    await set('federNotesSettings', settings);
  } catch {
    // ignore storage quota errors
  }
}

export async function loadRecentDocs() {
  try {
    return (await get('federNotesRecentDocs')) || [];
  } catch {
    return [];
  }
}

export async function recordRecentDoc({ fileName, filePath, pageCount, annotationsCount = 0 }) {
  try {
    const current = await loadRecentDocs();
    const filtered = current.filter((d) => (filePath ? d.filePath !== filePath : d.fileName !== fileName));
    const updated = [
      {
        id: `${Date.now()}`,
        fileName,
        filePath: filePath || null,
        pageCount: pageCount || 0,
        annotationsCount,
        lastOpened: Date.now(),
      },
      ...filtered,
    ].slice(0, 10);
    await set('federNotesRecentDocs', updated);
    return updated;
  } catch {
    return [];
  }
}

export async function removeRecentDoc(entry) {
  const current = await loadRecentDocs();
  const updated = current.filter((d) => (entry.filePath ? d.filePath !== entry.filePath : d.fileName !== entry.fileName));
  await set('federNotesRecentDocs', updated);
  return updated;
}

/**
 * Sidecar path helper: foo/paper.pdf -> foo/paper.pdf.fnotes.json
 */
export function getSidecarPath(pdfPath) {
  if (!pdfPath) return null;
  if (pdfPath.endsWith('.fnotes.json')) return pdfPath;
  return `${pdfPath}.fnotes.json`;
}

export async function loadWorkspaceSidecar(pdfPath, fileName, byteLength = 0) {
  if (isElectronEnv() && pdfPath) {
    const scPath = getSidecarPath(pdfPath);
    try {
      const exists = await window.electronAPI.exists(scPath);
      if (exists) {
        return await window.electronAPI.readText(scPath);
      }
    } catch {
      return null;
    }
    return null;
  }
  try {
    return (await get(`federNotesSidecar:${fileName}:${byteLength}`)) || null;
  } catch {
    return null;
  }
}

export async function saveWorkspaceSidecar(pdfPath, fileName, jsonString, byteLength = 0) {
  if (isElectronEnv() && pdfPath) {
    const scPath = getSidecarPath(pdfPath);
    await window.electronAPI.writeText(scPath, jsonString);
    return { savedTo: scPath };
  }
  await set(`federNotesSidecar:${fileName}:${byteLength}`, jsonString);
  return { savedTo: fileName };
}

/**
 * Trigger browser download fallback when running outside Electron.
 */
export function triggerBrowserDownload(data, fileName, mimeType = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Save compiled PDF bytes via Electron native dialog (or overwrite path) or browser download.
 */
export async function savePdfBytesToDisk(pdfBytes, defaultFileName, targetPath = null) {
  if (isElectronEnv()) {
    const filePath = targetPath || (await window.electronAPI.savePdfDialog({ defaultPath: defaultFileName }));
    if (!filePath) return { canceled: true };
    await window.electronAPI.writeFileBuffer(filePath, pdfBytes);
    return { canceled: false, filePath };
  }
  triggerBrowserDownload(pdfBytes, defaultFileName, 'application/pdf');
  return { canceled: false, filePath: defaultFileName };
}

/**
 * Save Markdown string (for Feder Docs) via Electron dialog or browser download.
 */
export async function saveMarkdownToDisk(markdownText, defaultFileName) {
  if (isElectronEnv()) {
    const filePath = await window.electronAPI.saveMarkdownDialog({ defaultPath: defaultFileName });
    if (!filePath) return { canceled: true };
    await window.electronAPI.writeText(filePath, markdownText);
    return { canceled: false, filePath };
  }
  triggerBrowserDownload(markdownText, defaultFileName, 'text/markdown;charset=utf-8');
  return { canceled: false, filePath: defaultFileName };
}

/**
 * Open one or more PDF files from disk (Electron native dialog or hidden web input).
 */
export async function pickPdfFiles({ multiple = true } = {}) {
  if (isElectronEnv()) {
    const paths = await window.electronAPI.openPdfDialog({ multiple });
    if (!paths || !paths.length) return [];
    const results = [];
    for (const p of paths) {
      const buf = await window.electronAPI.readFileBuffer(p);
      const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      const name = p.split(/[\\/]/).pop() || 'document.pdf';
      results.push({ fileName: name, filePath: p, bytes });
    }
    return results;
  }

  return await new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,application/pdf';
    input.multiple = multiple;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      const results = [];
      for (const f of files) {
        const ab = await f.arrayBuffer();
        results.push({ fileName: f.name, filePath: null, bytes: new Uint8Array(ab) });
      }
      resolve(results);
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/**
 * Pick an image file (PNG/JPEG/WebP) and return a data URL + natural aspect ratio.
 */
export async function pickImageFile() {
  if (isElectronEnv()) {
    const p = await window.electronAPI.openImageDialog();
    if (!p) return null;
    const buf = await window.electronAPI.readFileBuffer(p);
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const ext = (p.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
    const blob = new Blob([bytes], { type: mime });
    return await blobToImagePayload(blob, mime);
  }

  return await new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const payload = await blobToImagePayload(file, file.type || 'image/png');
      resolve(payload);
    };
    input.click();
  });
}

function blobToImagePayload(blob, mimeType) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => resolve({ dataUrl, mimeType, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
      img.onerror = () => resolve({ dataUrl, mimeType, naturalWidth: 200, naturalHeight: 120 });
      img.src = dataUrl;
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
