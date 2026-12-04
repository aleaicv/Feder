# Feder Docs

**A lightweight, local-first Markdown writing workspace for researchers, engineers, journalists, scholars, and writers.**

*Part of the **Feder** suite by **CodexFabrica**.*

---

## Overview

**Feder Docs** is an open-source writing workspace built around plain-text Markdown, YAML frontmatter, KaTeX mathematics, and BibTeX references. It runs locally in your browser or as a native Electron desktop application, keeping all your drafts, figures, notes, and citations directly on your filesystem.

---

## Key Features

- **5 Focused Writing Modes:** Switch between *Journalist*, *Researcher*, *Engineer*, *Scholar*, and *Scriptwriter* workflows tailored to different document structures.
- **Split Markdown Editor & Live Preview:** Resizable side-by-side panels with multi-tab document management, GitHub Flavored Markdown (GFM), and full inline/display **KaTeX** math rendering.
- **Project Explorer & Asset Management:** Browse project folders (`notes/`, `ideas/`, `figures/`), preview images directly inside tabs, and manage figure uploads and YAML document metadata.
- **Academic Citations & Review Comments:** Import and manage `references.bib` BibTeX entries, insert citations, and organize manuscript feedback with categorized review comment tags (*Methodological*, *Conceptual*, *Clarification*, *Structure*, etc.).
- **Visual Knowledge Graphs:** Explore connected notes and ideas through built-in **Notes Graph** and **Ideas Graph** views.
- **Optional AI Writing Assistance:** Bring-your-own-key inline continuations and text improvements using **Gemini**, **OpenAI**, or a fully local **Ollama** instance (API keys are stored only in local settings).
- **Publication Exports:** Export clean **PDF** documents and **LaTeX** source files directly from your Markdown workspace.
- **Consistent Themes:** Switch cleanly between *Light*, *Semi-Light*, *Semi-Dark*, and *Dark* themes.

---

## Prerequisites

- **Node.js**: Version `18.0` or higher
- **npm**: Included with Node.js

---

## Installation

```bash
git clone https://github.com/aleaicv/Feder.git
cd Feder/Feder_DOCS
npm install
```

---

## Usage

### Web Mode (Local Browser)

Double-click **`FederWebApp.bat`** or run:

```bash
npm run dev
```

### Desktop Mode (Electron)

Double-click **`FederDesktop.bat`** or run:

```bash
npm run electron:dev
```

### Build Desktop Installer (Windows)

Double-click **`BuildDesktop.bat`** (may request Administrator privileges for electron-builder symlinks) or run:

```bash
npm run electron:build
```

Generated executables are placed in `dist_electron/` (and copied to `download_installer/` when using `BuildDesktop.bat`).

### Lint & Production Bundle

```bash
npm run lint
npm run build
```
