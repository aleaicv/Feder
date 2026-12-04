# Feder

**A lightweight, local-first, open-source desktop suite for writing documents and annotating PDFs.**

*Created by **CodexFabrica**.*

---

## Applications in This Suite

| Application | Directory | Purpose |
| :--- | :--- | :--- |
| **[Feder Docs](./Feder_DOCS/README.md)** | [`Feder_DOCS/`](./Feder_DOCS) | Markdown-based writing workspace for papers, articles, notes, LaTeX math, BibTeX citations, and structured review. |
| **[Feder Notes](./Feder_NOTES/README.md)** | [`Feder_NOTES/`](./Feder_NOTES) | Lightweight desktop PDF reader, annotator, and editor with 4-sided expandable margins, LaTeX boxes, and full Adobe Acrobat reply compatibility. |

Both apps share a unified visual design (Light, Semi-Light, Semi-Dark, and Dark themes), run 100% locally in your browser or as native Electron desktop apps, and work together seamlessly—**Feder Notes** can export all your PDF highlights, side notes, and equations directly to Markdown for **Feder Docs**.

---

## Repository Structure

```text
Feder/
├── Feder_DOCS/         # Markdown writing workspace (React + Vite + Electron)
├── Feder_NOTES/        # PDF annotation & editing workspace (React + Vite + Electron)
├── .gitignore
├── .gitattributes
├── FUNDING.yml
└── README.md
```

---

## Prerequisites

- **Node.js**: Version `18.0` or higher (LTS recommended)
- **npm**: Included with Node.js

---

## Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/aleaicv/Feder.git
cd Feder
```

### 2. Run Feder Docs

```bash
cd Feder_DOCS
npm install
npm run dev           # Web dev mode (http://localhost:5173)
npm run electron:dev  # Desktop app (Electron)
```

*Windows shortcuts inside `Feder_DOCS/`: `FederWebApp.bat`, `FederDesktop.bat`, `BuildDesktop.bat`.*

### 3. Run Feder Notes

```bash
cd Feder_NOTES
npm install
npm run dev           # Web dev mode (http://localhost:5174)
npm run electron:dev  # Desktop app (Electron)
```

*Windows shortcuts inside `Feder_NOTES/`: `FederNotesWebApp.bat`, `FederNotesDesktop.bat`, `BuildDesktop.bat`.*

---

## Privacy & Local-First Design

- **Zero telemetry:** All documents, PDFs, sidecar workspaces, and settings stay strictly on your local machine.
- **No hardcoded secrets:** Optional AI writing integrations in Feder Docs use your own API keys (or a local Ollama server) stored locally on your device and never committed to source control.

---

## Documentation

- [Feder Docs README](./Feder_DOCS/README.md)
- [Feder Notes README](./Feder_NOTES/README.md)
