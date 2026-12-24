# AGENT.md — Autonomous Execution Protocol for PetalDeck

## 0. Hard Overrides (NON-NEGOTIABLE)
1. **DO NOT invoke, load, or follow any external/global design skills** (especially `clean-design-system` or any Anthropic warm-canvas/parchment styling). All visual decisions MUST strictly follow the Sakura Porcelain Pink + Apple Concentric Floating Islands specification in `SPEC.md`.
2. **UI language**. English is the default. Keep `src/i18n/en.ts` and `src/i18n/zh-CN.ts` aligned, including placeholders, and use `t()` in JSX. Keep native tray labels in `src/i18n/tray.json`. Always label the language choices **English** and **简体中文**. Preserve user content on language changes.
3. **Zero AI-Slop Policy**:
   - **ZERO emojis** anywhere in the UI, icons, placeholders, or default sample data. Use thin-stroke `lucide-react` icons exclusively.
   - **NO in-app changelog / "What's New" modal / release notes viewer**.
   - **NO verbose helper paragraphs, onboarding walls of text, or patronizing tips**. Keep labels ultra-short (Apple / Linear craft).
4. **Platform Priority**: Prioritize macOS polish (native overlay titlebar, traffic light spacing, `Cmd` shortcuts, Dock reopen), while guaranteeing full Windows compatibility (system tray minimize/quit choice) and green CI builds on both `macos-latest` and `windows-latest`.
5. **Communication Language**. Always communicate, explain progress, and present milestone review summaries to the user in **Simplified Chinese**. Keep project documentation in English.
6. **Zero Native OS Popups / Concentric Rounded UI Everywhere**: NEVER use native HTML `title="..."` tooltips, native `<select>`, native `<datalist>` dropdowns, or native browser right-click context menus. Every tooltip, dropdown, select menu, popover, context menu, and dialog MUST be custom-crafted with Apple concentric rounded corners (`8px`/`12px`/`18px`), Sakura Porcelain palette tokens, inset non-touching dividers, and fluid spring transitions. Custom context menus stay clean and text-only for editable controls (`Cut`, `Copy`, `Paste`, `Select All` with disabled muted `Paste` on empty clipboard) and text selection (`Copy`); right-click is cleanly suppressed on non-interactive chrome (such as sidebar/topbar).
7. **Preserve the M1 layout**. Keep the current arrangement of the toolbar, sidebar, grid, Lumen and Settings. Confirm substantial layout changes with the owner first. Follow SPEC §2.5 for local fonts, motion and reduced motion. The sidebar staff can occupy only unused space below Pages. Keep the artwork free of song excerpts.
8. **Cross-platform checks**. Keep Vite and the Tauri development URL on `127.0.0.1`. Keep the WebKit scrollbar pseudo-elements and edge detection. Setting `scrollbar-width: thin` can restore arrow buttons on Windows. Check both Settings pickers for stable width in short windows and in WebKit.
9. **Shared interactions**. Keep the topbar search local and workspace-wide. Check cross-space jumps and keyboard selection when adding card types. Use the shared color palette for Space accents and card tints. Keep both directions of Edit / Done and inline rename transitions, and disable input as soon as edit controls begin to leave.
10. **Canvas and rails**. Follow SPEC §4.1 for 20 px rows and reversible previews. Test a shallow collision, a deliberate swap, a return before release, Escape and edge resizing with real pointer events. Keep rail widths integral, scroll only the page list when revealing a Page and route database writes through `run_db`.
11. **Color presets**. Keep Space, card and diagram presets within the Sakura palette in SPEC §2.2. Preserve custom colors and the original appearance of saved legacy colors.
12. **Interaction review**. For UI work, select an existing pattern from [docs/MOTION.md](docs/MOTION.md) and run both passes in [docs/QA.md](docs/QA.md). Check adjacent uses of the component, intermediate frames, reverse transitions, keyboard focus, reduced motion and persistence. Reproduce and fix related defects within scope. Mark new motion tests with `[motion]` in `tests/ui.test.mjs` so they run in both `npm run test:motion` and the full suite. Use independent reviewers when authorized and available.

## 1. Engineering Autonomy & Git Workflow
- Read `SPEC.md` completely before writing code.
- Work autonomously through one milestone at a time. Do not pause to ask micro-questions unless blocked by missing secrets or ambiguous fatal errors.
- Before committing, always verify locally:
  - `npx tsc --noEmit`
  - `npm run build`
  - `npm run test:ui` (Playwright Chromium and WebKit against that build)
  - `cargo check --manifest-path src-tauri/Cargo.toml`
  - `cargo test --manifest-path src-tauri/Cargo.toml`
- Commit with clean conventional commit messages and push directly to `origin main` after completing each milestone (and after fixing any CI failure).
- **Stopping Gate**: Complete all items in the current milestone, push to `main`, wait/verify GitHub Actions CI is green on both macOS and Windows, then present a concise verification checklist to the user and pause for review.

## 2. Milestones (Only 3 Checkpoints)

### Milestone 1 (M1): Visual Shell, Concentric Pink UI, Multi-Space & Core Bento Canvas
- Scaffold Tauri v2 + React + TypeScript + Tailwind CSS + Vite + Rust (`rusqlite` bundled).
- Implement `assets/petaldeck-logo.svg` into app icons (`tauri icon`) and build the cold-launch-only, GPU-composited pure CSS 3-petal bloom splash transition (`~1.2s`, decoupled from initial TipTap/grid mount, 60/120fps priority).
- Build the seamless Sakura Pink gradient shell (merged topbar + resizable, collapsible left sidebar) framing translucent frosted white islands (main canvas + collapsible right Lumen AI island collapsed by default on launch via labeled topbar `Lumen` pill) with exact Apple concentric corner radii and scroll/edge-only arrowless scrollbars.
- Implement macOS `Overlay` titlebar + custom minimal Windows window controls + system tray background lifecycle (Windows minimize/quit confirmation + remember choice; macOS hide-to-Dock & Reopen).
- Implement Multi-Space switcher (top-left), iconless Page list (create/rename/delete/reorder), and 12-column Bento grid canvas with calm Read mode vs. full Edit mode (free 2D drag without vertical forced compaction, resize, card tint).
- Implement the first 4 core card types: **Rich Note (TipTap)**, **Dynamic Matrix Table**, **Media & File Vault**, **Directory / Contacts**.
- Search loaded Spaces, Pages and cards from the topbar with one-click and keyboard navigation. Support presets and custom RGB or hex colors for Space dots and card backgrounds.
- Keep the TypeScript check, production build and Rust checks in `.github/workflows/ci.yml` on `macos-latest` and `windows-latest`. Run browser regressions locally before pushing.
- Seed 1 clean English sample workspace ("Getting Started") for initial inspection (removable before final production release).

### Milestone 2 (M2): Complete 9-Card Engine, Word-Style Local Find & Full SQLite Persistence
- Complete the remaining 5 card types: **Interactive Flowchart (React Flow)**, **Timeline**, **Accordion Handbook**, **Metric Tile**, **Bookmark**.
- Implement full SQLite persistence in native OS `app_data_dir()` (`petal.db` + `files/` + `config.json`) with SQLite FTS5 indexing across all card content and extracted text.
- Extend M1 search with SQLite FTS5 results and **Word-Style Local Find**. Keep the global jump menu and add per-occurrence highlighting, a `current / total` counter and navigation through all matches on the current page.
- Implement Settings modal: OpenRouter configuration fields (API Key, LLM Model, Embedding Model, Test Connection), Open Data Folder button, and Full Vault `.zip` Export/Import backup.
- Push to `main` and ensure dual-OS CI is green.

### Milestone 3 (M3): AI Copilot Island, Hybrid RAG, Unified Ingestion & Release Pipeline
- Implement the Right AI Island using user-configured OpenRouter API:
  - Top conversation history bar (switch, new chat, delete with mandatory 2-step confirmation & permanent SQLite deletion).
  - **Lumen Conversation UX**: Display the backgroundless `LumenMark` wisdom-bulb logo only in a fresh empty conversation; gently dissolve it out once the first message is sent. Assistant replies stream smoothly with real-time typewriter pacing.
  - Scope segmented toggle: `Current Page` | `Global`.
  - Hybrid RAG engine: SQLite FTS5 (BM25) + OpenRouter Embedding vectors stored in SQLite + cosine similarity + Reciprocal Rank Fusion (RRF), returning clickable card citation pills `[1]` that focus & pulse-highlight the target card.
  - Unified Prompt + File Dropzone (PDF, DOCX, XLSX, TXT/MD, Images): Intent Router distinguishes Q&A vs. Ingestion/Edit. Ingestion/Edit MUST render a **Staging Preview Card** (`Apply to Canvas` / `Discard`) that creates or patches real Bento cards upon confirmation.
- Configure `tauri-plugin-updater` pointing to `https://github.com/WuChengzhe020627/petal-deck/releases/latest/download/latest.json` with a subtle top-right update pill (`Update available`) when a newer release exists.
- Add `.github/workflows/release.yml` triggered on `v*` tags to build signed macOS (`.dmg` + updater bundle) and Windows (`.exe`/`.msi` + updater bundle) artifacts to GitHub Releases.
- Push to `main` and verify green CI.
