# SPEC.md — PetalDeck Product & Technical Specification

## 1. Product Identity
- **App Name**: PetalDeck
- **Bundle Identifier**: `com.petaldeck.app`
- **Repository**: `https://github.com/WuChengzhe020627/petal-deck`
- **Concept**: A local-first, modular Bento-canvas personal knowledge workspace with an integrated AI copilot. Built for extreme visual elegance, zero clutter, and high extensibility across arbitrary knowledge domains.
- **UI Language**: English (`en`). All strings live in `src/i18n/en.ts`. Reserve `locale: "en"` in `config.json` and a minimal `useI18n()` hook so Chinese (`zh-CN`) can be added later via a single dictionary swap.

---

## 2. Visual Design System — Sakura Porcelain Pink & Concentric Floating Islands

### 2.1 Strict Anti-Clutter Aesthetics
- **No emojis anywhere in the UI.** Use 1.5px stroke `lucide-react` icons only.
- **No permanent "Edit" buttons cluttering cards.** Cards stay clean in read state; subtle floating controls (drag handle, color tint, delete) appear smoothly on card hover or in Arrange mode.
- **No visual seam between Topbar and Left Sidebar.** They form a single continuous Sakura Pink frame wrapping the floating white content islands.
- **No in-app changelog, tour popups, or wordy empty-state essays.**

### 2.2 Color Palette
| Token | Hex / Value | Usage |
|---|---|---|
| `--shell-bg` | `#FBF1F3` | Continuous seamless frame (Left Sidebar + Topbar + outer padding) |
| `--shell-hover` | `rgba(255, 255, 255, 0.55)` | Sidebar item hover state |
| `--shell-active` | `#FFFFFF` | Active sidebar pill (with subtle rose shadow `0 2px 8px rgba(180, 90, 115, 0.08)`) |
| `--island-bg` | `#FFFFFF` | Main Canvas island & Right AI island background |
| `--island-border` | `#F0DFE3` | Crisp 1px hairline border around floating islands |
| `--card-bg` | `#FFFFFF` | Default Bento card surface |
| `--card-border` | `#EFE3E6` | Subtle 1px card border |
| `--card-tint-rose` | `#FFF7F9` | Optional card background tint: Blush |
| `--card-tint-cream` | `#FFFBF5` | Optional card background tint: Cream |
| `--card-tint-lilac` | `#F8F6FC` | Optional card background tint: Mist |
| `--card-tint-sage` | `#F5FAF7` | Optional card background tint: Sage |
| `--accent` | `#D96B88` | Primary buttons, active switches, focus rings, highlight borders |
| `--accent-hover` | `#C75876` | Hover state for primary controls |
| `--accent-soft` | `#FCE8EE` | Soft badge fills, search match highlights, selected chips |
| `--ink-primary` | `#2D2226` | Primary text (warm cocoa charcoal, never harsh `#000`) |
| `--ink-secondary` | `#7A686E` | Secondary text, metadata, placeholders |
| `--ink-muted` | `#A8959B` | Subtle captions, disabled states |
| `--danger` | `#D1435B` | Destructive confirmation actions |

### 2.3 Apple Concentric Corner Geometry
Follow R_outer = R_inner + gap strictly so every nested corner aligns visually:
- **Outer App Window**: Native macOS rounded window corners (`~12-20px` OS chrome).
- **Shell Frame Padding**: `8px` outer gap around floating islands (`8px` gap between Main Canvas island and Right AI island).
- **Floating Islands (Main Canvas & Right AI Panel)**: `border-radius: 18px`, `1px solid var(--island-border)`, soft shadow `0 2px 12px rgba(130, 60, 80, 0.04)`.
- **Canvas Inner Padding**: `12px`.
- **Bento Cards**: `border-radius: 12px`.
- **Inner Controls (inputs, secondary buttons, popovers)**: `border-radius: 8px`.
- **Pills (active sidebar item, topbar search, segmented toggles, update pill)**: `border-radius: 9999px`.

### 2.4 Window Chrome & Layout Shell
- **Topbar (`44px` height, integrated seamlessly into `#FBF1F3`, draggable region)**:
  - Left: Space for macOS traffic lights (`76px` left inset on macOS) + Sidebar collapse button (`Cmd+[`).
  - Center: Translucent pill Local Find bar (`rgba(255,255,255,0.72)`, `Cmd/Ctrl+F`) — free, local, zero AI.
  - Right: Subtle Update pill (only shown when update available) + Arrange Layout toggle (`Layout` / `Done`) + `+ Card` trigger + AI Panel collapse button (`Cmd+]`) + Windows min/max/close controls (Windows only).
- **Left Sidebar (`236px` default, collapsible with smooth spring animation)**:
  - Top: **Space Switcher** pill (switch between unlimited independent Spaces/Workspaces, e.g., create/rename/delete spaces, choose icon & subtle accent).
  - Middle: Page list for the active space (create, rename inline, reorder via drag, delete with confirmation).
  - Bottom: Minimal `Settings` gear button.
- **Main Canvas Island**: Flexible center area hosting the 12-column Bento grid for the active page.
- **Right AI Island (`360px` default, resizable `300px-540px`, collapsible with spring animation)**:
  - Fully enclosed rounded white island matching the main canvas height.

### 2.5 Typography & Splash Micro-Animation
- **Fonts**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif`; Monospace: `"SF Mono", "JetBrains Mono", ui-monospace, monospace` for metrics/code/tags.
- **Splash Animation**: On cold launch, render `petaldeck-logo.svg` centered on `#FBF1F3`; animate the 3 translucent petals unfolding gently with a spring curve and fading out within `450ms` directly into the loaded islands. No blocking loader.

---

## 3. Data Storage & Architecture

### 3.1 Tech Stack
- **Desktop Runtime**: Tauri v2 (Rust backend).
- **Frontend**: React 18/19 + TypeScript + Tailwind CSS v4 + Framer Motion (subtle spring transitions) + `lucide-react`.
- **Grid Engine**: `react-grid-layout` (12-column responsive Bento grid, smooth drag & corner resize).
- **Rich Text**: TipTap (Markdown shortcuts, slash menu, task lists, callouts, code blocks).
- **Flowchart**: `@xyflow/react` (React Flow) for interactive node/edge diagrams.
- **Local Database**: SQLite via `rusqlite` (bundled feature, with `fts5` enabled) in Rust.
- **Document Parsing (Rust or clean sidecar/JS parser)**: Extract plain text from uploaded `.pdf`, `.docx`, `.xlsx`, `.md`, `.txt` for local indexing and RAG; pass uploaded images as base64 data URLs to OpenRouter multimodal models when queried/ingested.

### 3.2 Native OS AppData Isolation
Resolve root directory strictly via Tauri `app.path().app_data_dir()`:
- **macOS**: `~/Library/Application Support/com.petaldeck.app/`
- **Windows**: `%APPDATA%\com.petaldeck.app\`

Directory layout inside `<app_data_dir>/`:
- `petal.db` — SQLite database storing spaces, pages, cards, FTS5 chunks, embeddings, and chat sessions/messages.
- `files/` — Local vault for uploaded PDFs, images, and Office files (UUID filenames with original metadata in DB).
- `config.json` — User settings (`openrouterApiKey`, `llmModel`, `embeddingModel`, `locale`, sidebar/AI panel widths).

Data rules:
- **Security**: `openrouterApiKey` is stored only in local `config.json`, never logged, never committed to Git.
- **Backup**: Settings provides `Open Data Folder`, `Export Vault (.zip)` (bundles `petal.db` + `files/`, excluding API key by default with optional toggle), and `Import Vault (.zip)`.

### 3.3 Core SQLite Schema
- `spaces (id, name, icon, order_index, created_at, updated_at)`
- `pages (id, space_id, title, icon, order_index, created_at, updated_at)`
- `cards (id, page_id, type, title, x, y, w, h, tint, data_json, created_at, updated_at)`
- `assets (id, space_id, page_id, card_id, original_name, mime_type, rel_path, extracted_text, created_at)`
- `fts_index` (SQLite FTS5 virtual table indexing `card_id`, `page_id`, `space_id`, `title`, `plain_text`)
- `chunks (id, space_id, page_id, card_id, asset_id, content, embedding_blob, model, updated_at)`
- `chat_sessions (id, title, scope, space_id, page_id, created_at, updated_at)`
- `chat_messages (id, session_id, role, content, citations_json, staging_payload_json, created_at)`

---

## 4. Modular Bento Canvas & 9 Atomic Card Types

### 4.1 Interaction Modes
- **Default Mode (Read & Direct Edit)**: Click text/cells to edit inline cleanly. Text selection and copy work normally without accidentally dragging cards.
- **Arrange Mode (Toggle in topbar)**: Subtle rose dot-grid appears on canvas; cards reveal clean drag handles and corner resize handles. Changes auto-save debounced to SQLite.
- **Card Header Hover Bar**: Change card tint (`White`, `Blush`, `Cream`, `Mist`, `Sage`), toggle card title visibility, duplicate, or delete card.
- **Page Templates**: When creating a new page, offer clean starter layouts (`Blank`, `Architecture Board`, `Comparison Sheet`, `Research Wall`).

### 4.2 The 9 Built-in Card Types
1. **`note` (Rich Text)**: TipTap editor with Markdown shortcuts, headings, bullet/todo lists, blockquotes, subtle rose callout box, inline code.
2. **`table` (Dynamic Matrix)**: Add/remove columns and rows freely, reorder columns, inline cell editing, optional colored status pills, paste TSV/CSV from Excel directly to populate rows.
3. **`flowchart` (Interactive Diagram)**: React Flow canvas inside card. Double-click to add node, drag handles to connect (bidirectional/directional arrows), editable edge labels, dashed/solid line toggle, node color picker, fit-to-view button.
4. **`timeline` (Chronology)**: Vertical clean timeline with date/stage label, title, collapsible detail body, add/reorder/delete events inline.
5. **`media` (Media & File Vault)**: Drag-and-drop images, PDFs, Excel, Word, Markdown directly onto the card. Images render in a clean rounded grid with click-to-open Lightbox viewer; documents render as sleek file rows with native QuickLook/Preview or open-with-system-app + automatic text extraction into FTS5/RAG.
6. **`accordion` (Structured Handbook)**: Collapsible grouped entries with numeric badges, inline monospace metric highlights, category filter pills, and optional external source link per item.
7. **`directory` (Key-Value / Contacts Grid)**: Clean structured items (e.g., Role / Primary / Backup or Label / Value) with one-click copy icon on hover.
8. **`metric` (KPI / Latency Tile)**: Large crisp tabular-numeral readout, short label, subtle sub-caption, optional hover citation tooltip.
9. **`bookmark` (Web Link Card)**: URL + title + short note + favicon/icon, opens in default browser on click.

---

## 5. Topbar Local Find (Word-Style, Free & Instant)
- Triggered by clicking topbar search pill or pressing `Cmd/Ctrl + F`.
- **In-Page Mode**:
  - Highlights every matching substring inside the current page's cards using soft rose mark (`#FCE8EE` background, `#2D2226` text) and marks the active occurrence with a crisp `#D96B88` outline.
  - Displays `3 / 12` counter + `Up` / `Down` buttons (`Enter` / `Shift+Enter` cycles matches and smoothly scrolls the matching card into view).
- **Cross-Page Instant Jump**:
  - Below the search pill, a clean floating popover displays top FTS5 matches from other pages/spaces (zero API calls). Clicking a result navigates to that page, scrolls to the card, and activates the keyword highlight.

---

## 6. Right AI Island — OpenRouter Hybrid RAG & Unified Ingestion

### 6.1 Header & History Management
- Top bar inside the AI island shows:
  - **History Dropdown / Strip**: Lists saved local chat sessions with title & timestamp.
  - **`+ New Chat`** icon button.
  - **Permanent Delete with 2-Step Confirmation**: Hovering a history session reveals a trash icon. Clicking opens a clean confirmation dialog (`Delete this conversation permanently? This cannot be undone.`). Confirming executes a hard `DELETE` from `chat_sessions` and `chat_messages` in SQLite.

### 6.2 Scope Control & OpenRouter Settings
- Above the chat input: Segmented pill toggle **`Current Page`** | **`Global`**.
- **Settings Modal (OpenRouter)**:
  - `API Key` (password-masked input with show/hide toggle)
  - `Chat Model` (editable combobox with sensible presets e.g. `google/gemini-2.5-flash`, `anthropic/claude-sonnet-4`, `openai/gpt-4o-mini`, plus free-text custom OpenRouter model ID)
  - `Embedding Model` (editable combobox e.g. `openai/text-embedding-3-small`, `qwen/qwen3-embedding-8b`, plus custom ID)
  - `Test Connection` button returning crisp latency/status feedback
  - `Re-index Knowledge Base` button (generates/updates embeddings for changed cards & files)

### 6.3 Hybrid RAG Retrieval
1. Query runs locally against SQLite **FTS5** (BM25 keyword ranking) AND embeds the query via OpenRouter Embedding API to compute cosine similarity against stored chunk embeddings in SQLite (filtered by `page_id` when Scope = `Current Page`, or unrestricted when Scope = `Global`).
2. Merge results via **Reciprocal Rank Fusion (RRF)**; fall back gracefully to pure FTS5 if no embedding model/index is configured yet.
3. Inject top chunks with `[card_id]` metadata into the LLM prompt. Render clickable inline citation chips `[1]` in the assistant response; clicking navigates to the target page/card and triggers a 1.5s rose glow pulse on that card.

### 6.4 Unified Chat + File Dropzone (Intent Router + Staging Preview)
- The chat input accepts both text prompts AND dragged/attached files (PDF, DOCX, XLSX, TXT, PNG/JPG).
- **Intent Classification** (via structured tool-calling / JSON mode):
  - **Query / Synthesize**: Answers directly with clickable citations.
  - **Ingest / Create / Edit Cards**: When the user drops files or asks to add/update/reorganize knowledge, the LLM outputs structured card operations (`create_card` / `update_card`) matching the 9 card schemas.
  - **Mandatory Human-in-the-Loop Staging Card**: Never mutate the canvas silently. Render a clean **Staging Preview Card** inside the AI chat listing exact planned changes (e.g., `Add Table Card: "API vs FIX"` and `Update Note Card: "Summary"`). Provide two buttons: **`Apply to Canvas`** (persists to SQLite, animates cards onto canvas, updates FTS5/embeddings) and **`Discard`**.

---

## 7. CI/CD & Auto-Updater
- **PR / Push CI (`.github/workflows/ci.yml`)**: Matrix build on `macos-latest` and `windows-latest` running frontend lint/typecheck/build + `cargo check` in `src-tauri`.
- **Release Pipeline (`.github/workflows/release.yml`)**: Triggered on tags `v*`. Uses `tauri-apps/tauri-action` to build macOS universal (or `aarch64` + `x86_64`) `.dmg` and Windows `.exe`/`.msi`, signs updater artifacts using `TAURI_SIGNING_PRIVATE_KEY`, and publishes `latest.json` + binaries to GitHub Releases.
- **In-App Updater**: Uses `tauri-plugin-updater` checking `https://github.com/WuChengzhe020627/petal-deck/releases/latest/download/latest.json` silently on launch. If an update exists, display a single subtle pill in the topbar (`Update available`). Clicking downloads, installs, and relaunches cleanly without touching `<app_data_dir>`.