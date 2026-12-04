# Feder Notes

**The lightweight desktop PDF workspace for reading, annotating, reviewing, and editing research papers and books.**

*Part of the **Feder** suite by **CodexFabrica**.*

---

## Overview

**Feder Notes** is a fast, low-memory desktop PDF reader, annotator, and editing workbench built for **research papers, textbooks, and technical documents**. It combines smooth non-destructive editing, expandable 4-sided margins, LaTeX math boxes, and full bidirectional compatibility with **Adobe Acrobat** and standard PDF viewers.

---

## Architecture: Smooth Editing, Exact PDF Compilation

Traditional PDF editors feel heavy because they mutate binary PDF structures on every click or keep dozens of full-resolution canvases alive in RAM. **Feder Notes** uses a three-layer architecture:

1. **Virtualized LRU Page Renderer:** PDF pages are rendered off the main thread via a PDF.js Web Worker (`annotationMode: DISABLE` to prevent duplicate/ghost overlays). Only pages near the viewport remain allocated under a strict LRU bitmap cache with selectable quality presets (*Eco*, *Balanced*, *Crisp*).
2. **Canonical PDF-Point Scene Graph (`.fnotes.json`):** Every highlight, side note, grouped drawing, text/LaTeX box, sticky note, shape, redaction, and 4-sided margin expansion lives in an immutable canonical `pt` scene graph with instant undo/redo and automatic local saving.
3. **Lossless Native PDF Compiler & Acrobat Sync:** On export, `pdf-lib` copies original pages losslessly, expands `MediaBox` for any added margins, writes native ISO 32000-1 `/Annots` with exact `/AP` Form XObject appearance streams, UTF-16BE Unicode strings, `/IRT` threaded replies, and `/StateModel (Marked)` review checkmarks—and embeds editable workspace state. When you reopen a PDF edited in **Adobe Acrobat**, Feder Notes automatically reconciles live `/Annots` to pull in new replies, edits, checkmarks, and annotations with zero duplicates.

---

## Core Capabilities

### 1. Text Markup, Side Notes & Review Workflow

- **Text-Anchored Markup:** Highlight, underline, strikethrough, and squiggly markup snapped to PDF text geometry—including automatic **Spanish / European & LaTeX OT1 accent normalization** (`á, é, í, ó, ú, ñ, ü`, dotless `ı`, ligatures) and clean single-line highlight merging that respects multi-column layouts.
- **Side Notes (Margin Comments):** Select text to create a margin comment card anchored with your preferred visual style (*Vertical Bar*, *Highlight*, *Underline*, or *None*) on the right or left margin, swappable at any time.
- **Consistent Annotation Controls:** Self-contained written notes (*Sticky Notes*, *Text / LaTeX*, *Cover & Edit Text*, *Side Notes*) provide direct *Tag*, *Reply*, *Done*, and *Delete* controls; visual marks (*Highlights*, *Drawings*, *Shapes*, *Images*, *Redactions*, *Links*) provide a unified *Comment* composer with custom user-defined tags and threaded replies.
- **Adobe Acrobat Compatibility:** Comments, threaded `/IRT` replies (including nested replies), Spanish/Unicode text, and Done/Marked checkmarks stay in sync across **Feder Notes** and **Adobe Acrobat**.

### 2. Drawing, Math & Page Editing

- **Grouped Vector Drawing:** Nearby pen and highlighter brush strokes automatically group into a single movable, resizable drawing note (with a per-stroke eraser).
- **Rich Text, LaTeX Math & Cover-and-Edit:** Place formatted text boxes with **KaTeX** inline/display equations or cleanly cover and replace existing PDF text regions.
- **Shapes, Media, Links & Redaction:** Lines, arrows, rectangles, ellipses (with `Shift` snapping), images, handwritten/typed signatures, clickable URL or internal page hyperlinks, and blackout/whiteout redaction (with optional destructive rasterization on export).

### 3. Expandable 4-Sided Margins & Page Management

- **4-Sided Margin Workspace:** Drag page edges or apply presets to expand **left, right, top, or bottom** margins (plain, lined, or dot-grid) for spacious margin derivations and side notes.
- **Page Operations & Formatting:** Merge PDFs, split/extract ranges, drag-and-drop reorder, rotate, duplicate, crop, insert note pages (*blank*, *lined*, *grid*, *dot*, *Cornell*), and add headers, footers, page numbers, or watermarks.

### 4. Navigation, Search & Feder Docs Integration

- **Focused Collapsible Interface:** Far-left collapsible icon rail toggling *Pages*, *Outline*, *Notes* (with *Done*, *Reply*, and *Delete* actions), and *Search* (full-text, case-sensitive, whole-word, and RegExp).
- **Multi-Tab, Split View & Themes:** Multi-document tabs, side-by-side split view, single-page or two-page spreads, *Light / Semi-Light / Semi-Dark / Dark* themes, and *Original / Warm Sepia / Smart Dark* paper filters.
- **Export to Feder Docs:** Export all highlights, side notes, LaTeX equations, and replies to clean Markdown (`.md`) ready to open directly in **Feder Docs**.

---

## Prerequisites

- **Node.js**: Version `18.0` or higher
- **npm**: Included with Node.js

---

## Installation

```bash
git clone https://github.com/aleaicv/Feder.git
cd Feder/Feder_NOTES
npm install
```

---

## Usage

### Web Mode (Local Browser)

Double-click **`FederNotesWebApp.bat`** or run:

```bash
npm run dev
```

### Desktop Mode (Electron)

Double-click **`FederNotesDesktop.bat`** or run:

```bash
npm run electron:dev
```

### Build Desktop Installer (Windows)

Double-click **`BuildDesktop.bat`** or run:

```bash
npm run electron:build
```

### Tests, Lint & Build

```bash
npm test
npm run lint
npm run build
```
