# SPEC.md — PetalDeck Product & Technical Specification

## 1. Product Identity
- **App Name**: PetalDeck
- **Bundle Identifier**: `com.petaldeck.app`
- **Repository**: `https://github.com/WuChengzhe020627/petal-deck`
- **Concept**: A local-first, modular Bento-canvas personal knowledge workspace with an integrated AI copilot. Built for extreme visual elegance, zero clutter, and high extensibility across arbitrary knowledge domains.
- **UI language**. English (`en`) is the default. Keep copy in `src/i18n/en.ts` and `src/i18n/zh-CN.ts` and use `useI18n()`. The **English** and **简体中文** choices keep their own names. Apply the selected language immediately and persist it across launches. Preserve existing content, drafts and model names.
- **Startup**. Remember only the Space and Page IDs for navigation on this device. Validate ownership before reopening a Page. Fall back to the first Page in the selected Space, or the first Space if needed. Start in Read mode with Lumen collapsed. Selecting or double-clicking text must leave Read mode intact. Use the topbar **Edit** action to begin editing.

---

## 2. Visual Design System — Sakura Porcelain Pink & Concentric Floating Islands

### 2.1 Strict Anti-Clutter Aesthetics
- **No emojis anywhere in the UI.** Use 1.5px stroke `lucide-react` icons only.
- **No permanent "Edit" buttons cluttering cards.** Cards stay completely calm and read-only in Default Read mode; editing controls, inline inputs, drag handles, color tint, and delete appear cleanly in **Edit** mode.
- **No visual seam between Topbar and Left Sidebar.** Use the soft pinks of the app icon in one uninterrupted gradient. White content islands catch a fine highlight at the top edge.
- **Zero native OS popups/tooltips/selects/right-click menus.** All tooltips, dropdowns, select menus, dialogs, and context menus use custom concentric rounded components (`PetalContextMenu` renders text-only actions on editable fields and text selections, disabling browser context menus on non-interactive chrome); internal dividers never touch outer card borders; scrollbars remain invisible until active scrolling or pointer proximity to the scrollbar edge, with zero directional arrow buttons.
- **No in-app changelog, tour popups, or wordy empty-state essays.**

### 2.2 Color Palette
| Token | Hex / Value | Usage |
|---|---|---|
| `--shell-bg` | `#FFF9F9` | Native and HTML startup background |
| `--shell-gradient` | `145deg, #FFF9F9, #FBF1F2 60%, #FAE9ED` with a translucent `#F5D4DF3D` lower-left wash | One continuous frame |
| `--shell-hover` | `rgba(255, 255, 255, 0.58)` | Sidebar item hover state |
| `--shell-active` | `#FFFFFF` | Active sidebar pill with `--shadow-active-pill` |
| `--island-bg` | `rgba(255, 253, 253, 0.94)` | Frosted Main Canvas island & Right Lumen AI island background |
| `--island-border` | `rgba(255, 255, 255, 0.86)` | Crisp 1px hairline border around floating islands |
| `--card-bg` | `#FFFFFF` | Default Bento card surface |
| `--card-border` | `rgba(80, 44, 57, 0.105)` | Subtle 1px card border (no heavy nested inner card borders) |
| `--card-tint-rose` | `#FFF7F9` | Optional card background tint: Blush |
| `cardTints.sakura` | `#FCE4EB` | Sakura, sampled from the logo gradient |
| `cardTints.peony` | `#F6CBD8` | Peony, the deeper end of the logo gradient |
| `cardTints.camellia` | `#F2A7B5` | Camellia, the strongest card tint |
| Space dots | `#F5ADC3`, `#EE7180`, `#C2436B`, `#882745` | Petal, Coral, Rose and Berry |
| `--accent` | `#C2436B` | Primary Deep Rose buttons, active switches, focus rings, highlight borders |
| `--accent-hover` | `#AD355B` | Hover state for primary controls |
| `--accent-soft` | `#FEF1F5` | Soft badge fills, search match highlights, selected chips |
| `--ink-primary` | `#2E252A` | Headings and primary emphasis (warm plum-charcoal) |
| `--ink-body` | `#493F44` | Body copy & table values |
| `--ink-secondary` | `#71636D` | Secondary text, metadata, placeholders |
| `--ink-muted` | `#897780` | Subtle captions, disabled states |
| `--danger` | `#D1435B` | Destructive confirmation actions |

### 2.3 Apple Concentric Corner Geometry
Follow R_outer = R_inner + gap strictly so every nested corner aligns visually:
- **Outer App Window**: Native macOS rounded window corners (`~12-20px` OS chrome).
- **Shell Frame Padding**: `8px` outer gap around floating islands (`8px` gap between Main Canvas island and Right AI island).
- **Floating Islands (Main Canvas & Right AI Panel)**: `border-radius: 20px`, `1px solid var(--island-border)`, layered `--shadow-island`. The shell already has a smooth gradient. Use translucent fill on the islands and reserve live blur for small overlays.
- **Canvas Inner Padding**: `16px–24px`.
- **Bento Cards**: `border-radius: 14px` (3-layer hierarchy: Shell -> Island -> Card; interior lists/tables use delicate hairline dividers rather than extra card borders).
- **Inner Controls (inputs, secondary buttons, popovers)**: `border-radius: 9px`–`12px`.
- **Pills (active sidebar item, topbar search, segmented toggles, update pill)**: `border-radius: 9999px`.

### 2.4 Window Chrome & Layout Shell
- **Topbar (`44px` height, integrated seamlessly into Sakura frame, draggable region)**:
  - Reserve 76 px for macOS traffic lights, reducing to 4 px in native fullscreen. With 8 px padding and a 6 px gap, the sidebar toggle (`Cmd+[`) starts at 90 px or 18 px. Keep its 28 px hit area and show the background only on hover. Center both sides of the toolbar at y = 22 pt. On macOS 27, 14 pt controls with a 9 pt bottom inset and `trafficLightPosition` at (16, 24) have measured centers of (23, 22), (46, 22) and (69, 22). This leaves a 14 pt gap before the toggle.
  - Right: Subtle Update pill (only shown when update available) + spring-expanding workspace search pill (`Search for…`, `Cmd/Ctrl+F`, free & local) + calm light **Edit** mode toggle (`Edit` / `Done` — turns Deep Rose when editing) + calm light `+ Card` trigger + labeled **`Lumen`** AI Panel toggle pill (collapsed by default on launch for maximum canvas area, Deep Rose when open, `Cmd+]`) + Windows min/max/close controls (Windows only).
- **Left Sidebar (`236px` default, resizable `196px-340px`, collapsible with a 260 ms ease-out)**:
  - Top: **Space Switcher** pill morphing cleanly into a space selector/creator popover (unlimited independent Spaces with dot accents). Mark the active dot with a concentric ring. Reserve the same area for Rename and Delete on all rows.
  - Middle: A folder tree for the active Space with iconless Page rows and a sliding selection pill. At each level show folders first, then Pages. Allow nested creation, inline rename, drag or menu moves and confirmed deletion. Removing a folder promotes its contents. Reveal the full branch on search and citation jumps.
  - Blur and fade only the edges that have hidden rows. Keep the scrollbar and its pointer area clear. Collapse a deleted row smoothly and keep the adjacent selection in view.
  - Slide the entire drawer with its divider. Keep the clipping container at zero horizontal scroll throughout the transition. Reveal the active Page by changing only the list's vertical scroll.
  - Show two overlapping cherry blossoms, drifting petals and music notes on a five-line staff that curves down at the right above Settings when at least 140 px remain below Pages. Keep it independent of the sample gallery. It must never receive input, cover a page or increase scroll height.
  - Bottom: Inset hairline divider + minimal `Settings` gear button.
- **Main Canvas Island**: Flexible center area hosting the 12-column Bento grid for the active page. Maintain a 640 px minimum grid width when cards are present. Allow horizontal scrolling inside the canvas at narrower sizes. Keep card positions synchronized with rail resizing. Fade edges with more content, tapering from 32 px vertically or 22 px horizontally to zero at the boundary. Keep scrollbars clear. Fade out the previous page over 105 ms, then ease the incoming page up 11 px over 320 ms.
- **Right Lumen AI Island (`360px` default, resizable `300px-540px`, collapsible with unified animation)**:
  - Fully enclosed rounded frosted white island matching the main canvas height, featuring the luminous lightbulb mark (`Lumen`).
- At supported window sizes, reserve at least 300 px for the main canvas when both rails are open. Temporarily fit Lumen to the remaining width, restore the saved width as space returns and start drags at the visible edge.
- Round and clamp rail widths before saving. End resizing on mouse release or window blur. Delay configuration writes by 340 ms and run database and configuration writes off the UI thread.
- The Card and Lumen model menus use wrapping arrow navigation, Home, End and Enter. Escape returns focus to the trigger.
- **Desktop Background & Tray Lifecycle**:
  - Windows close asks whether to Minimize to System Tray or Quit (with optional "Remember my choice").
  - The macOS close button and `Cmd+W` hide the loaded workspace. Reopen from the Dock (`RunEvent::Reopen`) or menu bar. Route Quit through the frontend save and draft checks, including `Cmd+Q` and Dock Quit. Preserve the Windows close preference across platforms.
  - Keep the pink Dock tile centered at 824 px on the 1024 px canvas. Use the three overlapping cards alone as a transparent menu bar template. AppKit supplies the foreground color.

### 2.5 Typography & Splash Micro-Animation
- Use Source Serif 4 for page, card and dialog titles and the Lumen wordmark. Keep editable titles at their reading size. Use the macOS system face for controls and body text, and Inter on Windows. Prefer Songti SC or Source Han Serif SC for Chinese titles. Use PingFang SC, MiSans or Source Han Sans SC for body text with Noto and Microsoft YaHei UI fallbacks. Use the same sans serif face at 11.5 px and regular weight for secondary model IDs in Settings and Lumen. Reserve monospace for paths, shortcuts and technical counters.
- Bundle Latin variable WOFF2 files and their OFL notices in `public/fonts/`. The files come from the Latin standard normal builds of `@fontsource-variable/source-serif-4` and `@fontsource-variable/inter` 5.3.2. Keep text available offline.
- Share selection and panel springs from `src/lib/motion.ts`. Slide the page dot with its background. Scale radio dots inside stationary rings. Use the same restrained selection motion for scope, search and future conversation switches. Respect reduced motion in CSS and Motion. Ignore shortcut keys while an input method is composing.
- Follow the [motion patterns](docs/MOTION.md) and [interaction checks](docs/QA.md). Keep unchanged labels mounted when filtering or switching models. Text selection uses pale porcelain pink. Rich notes keep a visible caret without drawing a rectangle around the active paragraph.
- Draw a fine rose underline from left to right when editing names. Retract it toward the left on save or cancel. Space, Page and model rename controls offer a rose checkmark, Enter to confirm and Escape to cancel.
- Play the three-petal splash once per cold launch. Balance a few falling petals above the logo with a wider staff below it. Mount the measured grid and editors underneath it, then fade the overlay with a single 1.2 s CSS timeline. Animate only transform and opacity. Remove the overlay on its own animation end and skip the sequence for reduced motion.
- The Getting Started gallery contains First Bloom and First Phrase. Only seed empty workspaces. Resolve the bundled illustration previews without overwriting existing cards or files. Keep the staff decorative and free of song excerpts.

---

## 3. Data Storage & Architecture

### 3.1 Tech Stack
- **Desktop Runtime**: Tauri v2 (Rust backend).
- **Frontend**: React 18/19 + TypeScript + Tailwind CSS v4 + Framer Motion (subtle spring transitions) + `lucide-react`.
- Use `react-grid-layout/core` for grid geometry and collisions. Resolve column boundaries in CSS so the grid follows rail motion within the same frame.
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
- `config.json` — User settings (`openrouterApiKey`, `llmModel`, `embeddingModel`, `embeddingModelNames`, `locale`, sidebar/AI panel widths).

Data rules:
- **Security**. Keep `openrouterApiKey` in local `config.json`. Restrict the file and its temporary copies to the owner on Unix (`0600`). Never log or commit the key. Backups omit the key unless the user explicitly includes it.
- **Backup**. Export a consistent database snapshot, its tracked files and configuration. Identify missing files and stop before publishing an incomplete archive. Show the saved location and offer to reveal the ZIP. Preserve older vaults and local consent for semantic search during restore. On macOS and Windows, pass the selected ZIP path to Rust. Keep the 256 MiB limit on uploads through the webview and offer the native picker or a full path for larger files. Require confirmation before replacing a workspace.

### 3.3 Core SQLite Schema

Store ordered folder records in `spaces.folders_json` with an empty array by default. A null `pages.folder_id` places a page at the top level. Validate tree membership, unique IDs, acyclicity and a maximum depth of 64 on transactional arrangement changes and restore. Keep page and card IDs stable.

- `spaces (id, name, icon, accent, order_index, created_at, updated_at, folders_json)`
- `pages (id, space_id, title, icon, order_index, created_at, updated_at, folder_id)`
- `cards (id, page_id, type, title, show_title, x, y, w, h, tint, data_json, created_at, updated_at)`
- `assets (id, space_id, page_id, card_id, original_name, mime_type, rel_path, extracted_text, created_at)`
- `fts_index` (SQLite FTS5 virtual table indexing `card_id`, `page_id`, `space_id`, `title`, `plain_text`)
- `chunks (id, space_id, page_id, card_id, asset_id, content, embedding_blob, model, updated_at)`
- `chat_sessions (id, title, scope, space_id, page_id, created_at, updated_at)`
- `chat_messages (id, session_id, role, content, citations_json, staging_payload_json, created_at)`

---

## 4. Modular Bento Canvas & 9 Atomic Card Types

### 4.1 Interaction Modes
- **Default Mode (Calm Read Mode)**: Zero clutter, clean text selection and copy, interactive checkboxes, lightbox previews, and one-click directory copy without accidental edits or card drags.
- **Edit Mode** (`Edit` / `Done` in the topbar) reveals handles, tint, title, duplicate, delete and inline editing controls. Debounce content saves to SQLite. Keep free placement and intentional gaps. Add a manual card after the rightmost card intersecting the last starting row if it fits. Otherwise start a row below all cards. Align the rose dots to the actual 12 column starts and the 20 px row pitch (4 px row plus 16 px gap). Minimum heights are 12 rows or 15 for flowcharts.
- Keep the pointer-down layout immutable. Derive each preview from this snapshot. Snap the drop outline to the facing edge until the leading edge crosses 60% of the neighbor. Allow sliding along the edge and a 150 ms ease-out for displaced cards. Escape, lost capture and window blur cancel. Commit changed rectangles together on release. East, south and southeast resizing stop at neighbors.
- Resize continuously between grid lines. On release, save whole cells and ease both dimensions into place over 130 ms. Cancel immediately and skip the easing for reduced motion.
- During vertical drags, extend the canvas to keep the bottom edge in view when the card fits. Keep the grip reachable on taller cards. Accept edge scrolling and wheel input. Track horizontal scroll during drags and resizes. On cancellation restore both scroll offsets. Ease away excess height on drop. Starting a second drag mid-contraction must preserve the visible height and the new pointer origin.
- SQLite `user_version` 3 and browser `gridScale` 3 mark the finer grid. Multiply only the outer card `y` and `h` by three when migrating legacy rows, including during restore. Preserve internal diagram coordinates and all existing pixel heights.
- Recognize `- [ ] ` and `- [x] ` on a fresh line as tasks without changing adjacent list items. Anchor the rich note slash menu to the caret in a viewport-clamped portal. Dismiss on scroll, blur or Done. Apply external HTML changes as editor transactions outside the local undo history.
- Animate handles and toolbars in both directions, including narrow cards and hidden titles. Keep reading geometry, text wrapping and line spacing stable on Edit, focus and Done. Overlay editing controls without displacing content. Controls become inert immediately on Done. Honor reduced motion and allow the transition to reverse mid-flight.
- On pointer devices show card tools on hover, keyboard focus and open actions. Offer explicit Delete and Cancel actions and support Escape. Fade the card away before shrinking the grid. Avoid moving the surviving cards.
- Use one custom color picker for Space accents and card tints. Keep named presets and accept an opaque color via the palette, RGB triplet or hex input. Preview changes, restore the previous color on cancel and save valid custom values as `#RRGGBB` in the existing fields. Adapt card text contrast to the background.
- **Page Templates**: When creating a new page, offer clean starter layouts (`Blank`, `Architecture Board`, `Comparison Sheet`, `Research Wall`).
- Start newly created cards on white across templates, manual creation and Lumen proposals. Duplicates inherit their original tint. During bottom and corner resizes, scroll at the viewport edges and accept wheel input. Stop at collisions and restore the scroll position on cancellation.

### 4.2 The 9 Built-in Card Types
1. **`note` (Rich Text)**: TipTap editor with Markdown shortcuts, headings, bullet/todo lists, blockquotes, subtle rose callout box, code, editable in-note tables and LaTeX atoms with editable source. Paste Markdown as a single undoable edit and support literal paste. Offer tables and both equation styles in the slash menu. Keep table spans, column widths and block boundaries on save and preview.
2. **`table` (Dynamic Matrix)** supports Text, Code (monospaced) and Option (single choice). Keep widths stable across type changes. Open column actions inside the card where possible. Rename choices in place. Confirm row and column deletion and clearing choices in use. Animate reordering, removal and selection while keeping surviving cell identities. For `kind: "status"`, missing `options` retain localized presets. Optional `presetLabels`, `showDots` and `dotTones` preserve localized labels, column display preferences and colors independently. Custom names remain verbatim. Optional column widths and per-row `mergeKeys` combine adjacent cells in the same column without discarding individual values.
3. **`flowchart` (Interactive Diagram)**: React Flow canvas inside card. Double-click to add node, drag handles to connect (bidirectional/directional arrows), editable edge labels, dashed/solid line toggle, node color picker, fit-to-view button. Store optional node width and minimum height in diagram coordinates.
4. **`timeline` (Chronology)**: Vertical clean timeline with date/stage label, title, collapsible detail body and inline event editing. Append or insert between events and focus the new date.
5. **`media` (Media & File Vault)**: Drag-and-drop images, PDFs, Excel, Word, Markdown directly onto the card. Images render in a clean rounded grid with click-to-open Lightbox viewer with local pan and zoom; documents render as sleek file rows with native QuickLook/Preview or open-with-system-app + automatic text extraction into FTS5/RAG.
6. **`accordion` (Structured Handbook)**: Collapsible grouped entries with numeric badges, inline monospace metric highlights, category filter pills, and optional external source link per item.
7. **`directory` (Key-Value / Contacts Grid)**: Clean structured items (e.g., Role / Primary / Backup or Label / Value) with one-click copy icon on hover.
8. **`metric` (KPI / Latency Tile)**: One or more tabular-numeral readouts with short labels, captions and optional citations.
9. **`bookmark` (Web Link Card)**: One or more links with a title, address, note and icon. Open each link separately in the default browser.

For metrics and bookmarks keep the original item's fields at the root and store further items with stable IDs in an optional `additional` array. Optional `primaryIndex` gives the root item's position, defaulting to zero. Keep display, local search, retrieval and Staging Preview in the same order. In Edit, only partially filled items need a toggle to show or hide empty fields. Keep untouched added items out of storage.

For bookmarks, metrics, timeline events and matrix rows, drag a handle or use its arrow keys to reorder. Scroll the list at its edges. Preview changes until drop, preserve stored IDs and extension fields, and cancel on Escape, pointer cancellation or blur.

In Edit, offer insertion between links, metrics, timeline events, directory entries and handbook sections. Matrices support insertion above or below a row, to either side of a column and above a choice. Focus and reveal the new editor inside its own scroller. Anchor media insertion to an existing item ID within the same display group. Validate the anchor when writing the attachment and preserve selection order.

Confirm removal of a media item, diagram node or connection, and populated directory, timeline and handbook entries. Anchor the confirmation to the selected item, default to Cancel and disclose how many connections will be lost with a node. Reject stale targets. An empty entry can be dismissed directly.

After a managed document opens externally, check size and modification time when the window regains focus. Require **Refresh index** before re-reading a changed document. Update every live reference to that file together. Keep unrelated passages and vectors intact.

---

## 5. Topbar Workspace Search

### 5.1 M1 local navigation
- Click the search pill or press `Cmd/Ctrl + F` to search all loaded Spaces, Pages, card titles and content, including file names and available extracted text. Search stays on the device.
- Rank literal phrases first. For ordinary multiword queries also include results matching every word within one item. A card can match across its title, body, file names and extracted text. Keep quoted queries, explicit search operators and queries with more than 16 distinct terms literal. Count each result once. Prefer titles and the current page for ties.
- Click or use the arrow keys and Enter to jump. After the target page mounts, scroll the canvas and the card's own viewport to reveal the match. Keep highlighting separate from the editor's document. Escape clears the search.

### 5.2 M2 indexed search and per-occurrence navigation
- **In-Page Mode**:
  - Highlights every matching substring inside the current page's cards using soft rose mark (`#FCE8EE` background, `#2D2226` text) and marks the active occurrence with a crisp `#D96B88` outline.
  - Displays `3 / 12` counter + `Up` / `Down` buttons (`Enter` / `Shift+Enter` cycles matches and smoothly scrolls the matching card into view).
  - Count only occurrences of the whole query. When there are workspace results but no exact local occurrence, show **0 on page**. Let a workspace jump reveal an actual matching word even when the full phrase is absent.
- **Cross-Page Instant Jump**:
  - Below the search pill, a clean floating popover displays top FTS5 matches from other pages/spaces (zero API calls). Clicking a result navigates to that page, scrolls to the card, and activates the keyword highlight.

---

## 6. Right Lumen AI Island — OpenRouter Hybrid RAG & Unified Ingestion

### 6.1 Header & History Management
- Top bar inside the Lumen island shows:
  - **History Dropdown / Strip**: Lists saved local chat sessions with title & timestamp.
  - **`+ New Chat`** icon button.
  - **Permanent Delete with 2-Step Confirmation**: Hovering a history session reveals a trash icon. Clicking opens a clean confirmation dialog (`Delete this conversation permanently? This cannot be undone.`). Confirming executes a hard `DELETE` from `chat_sessions` and `chat_messages` in SQLite.

### 6.2 Scope Control, Multi-Model Switcher & Lumen Settings
- Above the chat input: Spring segmented pill toggle **`Current Page`** | **`Global`**, plus an inline Chat Model selector pill showing the active model's custom display name.
- Let the draft grow from two to six lines. Offer **Expand message** when space permits. Move the entire scope switch with the composer and anchor the idle Lumen mark independently.
- **Settings Modal** groups Lumen, general preferences and storage in one scrolling pane.
  - `OpenRouter API Key` (password-masked input with show/hide toggle)
  - `Chat Models` (click row to activate with spring pill indicator; hover right-aligned Edit pencil & Trash delete buttons; add multiple OpenRouter models via live `/api/v1/models` search, 2-step delete confirmation)
  - `Embedding Model` uses the catalog display name or a local name saved by model ID in `embeddingModelNames`. Support inline renaming and search by display name or ID, including previously selected models offline. Only changing the actual ID requires the inline re-index confirmation. Fetch live options from OpenRouter `/api/v1/embeddings/models`.
  - Both custom pickers expand downward in place. Keep the header, fields and list widths stable across scrollbar modes. Show three complete results, or two in short windows. Keep the open drawer visible. Arrow keys highlight results, Enter selects and Escape dismisses the picker first.
  - General holds the `Language` and Windows `Close` capsules. Keep the widths stable across language changes and crossfade the app in place. Keep the collapsible `Data Folder & Backups` under storage with the folder path and `Open Folder`.
  - M2/M3 additions: `Test Connection`, `Re-index Knowledge Base`, and Vault `.zip` Export/Import inside the expanded storage drawer.

### 6.3 Hybrid RAG Retrieval
1. Run keyword retrieval locally with SQLite **FTS5** and BM25. Desktop semantic search is off by default. When enabled, disclose the selected scope and potential OpenRouter costs before background indexing. Filter by `page_id` for `Current Page`. `Global` covers all Spaces. Use a separate query embedding for cosine similarity against the stored vectors.
2. Merge results via **Reciprocal Rank Fusion (RRF)**; fall back gracefully to pure FTS5 if no embedding model/index is configured yet.
3. Send only bounded, numbered evidence for the active request. Render valid inline citation chips such as `[1]`. Keep each number intact at narrow widths. Use the untitled label for hidden card titles in citation paths, tooltips and accessible names. Resolve each reference against its original page, card, optional file and live chunk ownership before revealing it. A content fingerprint computed locally in a worker tolerates cosmetic changes and a complete undo. Keep legacy timestamp checks for old conversations. Exclude turns with missing scope from outgoing context.
4. **Empty-State Dissolve & Typewriter Streaming**: In a fresh empty conversation, render the backgroundless `LumenMark` bulb icon centrally; gently fade it away once the first prompt is submitted, and stream assistant answers with crisp typewriter pacing.
5. Continue background embedding only when storage confirms progress. Reject late, malformed or incompatible batch results without destroying usable vectors. Disable semantic retrieval and grouping when the user turns off semantic search. Preserve compatible cached vectors across toggles and key changes, and reject late writes from previous settings. A model ID change or confirmed query dimension change invalidates the incompatible cache.
6. Index only pending passages in scope, up to 16 per batch. Reuse unchanged passages across ordinary saves. Share in-flight work between compatible background and question requests. Recheck scope, model, authorization and storage generation before using results. Changing scope prevents an in-flight question from starting more indexing batches for its old scope. Opening Lumen can incur embedding charges before the user sends a question.
7. For a clear **Current Page** overview request without web search or attachments, disclose a bounded sample before sending. Use the first passage of up to eight cards in canvas order, with live citations. Exclude extracted file contents and suppress edit tools and proposals for this answer. Only a first turn may imply the page. Keep unrelated questions, ambiguous follow-ups and Global retrieval on their usual path.

### 6.4 Unified Chat + File Dropzone (Intent Router + Staging Preview)
- Use an owner-bound file picker on Windows. Accept only a remaining attachment count from the renderer and return the selected basenames with extracted text or image bytes via raw IPC. Do not store picker selections in the vault. Keep the WebKit file input, paste and drop paths available.
- Render assistant replies and proposed note additions with one restricted Markdown grammar. Support three heading levels, emphasis, lists, quotes, rules, code, rectangular pipe tables and inline or display math. Render formulas locally with KaTeX. Store source only. Leave model HTML, images and arbitrary links inert. Match citations in prose only.
- Keep completed streaming blocks mounted. Buffer partial table rows and incomplete equations. Never persist a synthetic closing delimiter. Use the same TipTap schema for the preview and the canvas. Replay inline replacements and validate new markup independently in the webview and SQLite transaction. Never address a formula's source through text replacement.
- While streaming, keep one follow-up draft separate from the active request. Enter queues it. Edit or remove it before dispatch. Only a successfully saved answer without a new preview may trigger automatic dispatch. Stop, failure, a change of page or model, or closing the panel returns the queue to a draft.
- Offer **Edit stopped request** to restore the text and attachments from memory. Never attach them to another turn automatically. Keep temporary files out of saved history. Preserve one composer per conversation and one new-chat draft in memory. Never send on switching chats. Warn on destructive exit or import. Let a read-only backup operation coexist with streaming.
- **Web search** is off by default and applies to one draft. Use a separate OpenRouter request with only the current question, a one-search budget and up to four excerpts. Send those excerpts as untrusted evidence to the ordinary answer request. An inline **[W1]** pill focuses the corresponding HTTPS source and its domain. Only activating that source may open a URL.
- The chat input accepts both text prompts AND dragged/attached files (PDF, DOCX, XLSX, TXT, PNG/JPG).
- **Intent Classification** (via structured tool-calling / JSON mode):
  - **Query / Synthesize**: Answers directly with clickable citations.
  - **Ingest / Create / Edit Cards**: When the user drops files or asks to add/update/reorganize knowledge, the LLM outputs structured card operations (`create_card` / `update_card`) matching the 9 card schemas.
  - **Staging Preview**. Show the destination, before and after values, layout and all removals, including edges incident to a removed node. Require a fresh acknowledgment for deletions before **Apply to Canvas**. **Discard** permanently closes the proposal.
  - **Safe edits**. Use source-matched text and structured IDs for edits. Layout permission grants no content access. Preserve existing rich marks, untouched fields and surviving IDs. Accept only a unique note match with changes inside one text run. Allow deletion of whole top-level paragraphs and individual structured entries. Keep card, column and file deletion manual. A citation for one entry cannot authorize changes to its siblings. Do not erase bookmark or metric entries by blanking every field. Carry a merged topic into a surviving empty cell when removing rows.
  - Check live edits before applying. Recheck the saved baseline, operation list and removal count in the same SQLite transaction that writes the cards, updates indexes and resolves the proposal.

### 6.5 Workspace plans

- Offer **Plan pages** and explicit `/space` and `/pages` commands alongside natural language requests. Bind the target and model at send time. Accept one outline operation with new page titles, folder paths, briefs and card counts. Assign IDs locally. Reject mixed operations, model-supplied IDs, edits to existing pages and invalid destinations.
- Keep the outline, progress, generated cards and decision in the chat proposal. Show **Plan**, **Generate**, **Preview** and **Apply**. Allow review and editing before generation. Use the canvas card renderers for read-only previews. Require explicit confirmation to discard. Reopening a conversation or importing a backup must never start generation.
- For the original Space, let the user choose an existing folder per page or for the whole plan during review. Search the local tree in sidebar order. Store the full branch of IDs and names in the proposal. Never accept a model-selected branch. A selected parent receives pages directly or under an optional relative path of new subfolders. Keep the chosen parent and its subpath out of generation requests and cost estimates. Applying the same destination to multiple pages must be reversible.
- Limit relative paths to four new levels and 64 levels overall. Share planned children by parent ID and name within this proposal only. Never match existing children by name. Require explicit selection or a new name after a collision. Recheck the target Space, selected ancestors, first new child and sibling titles on placement changes, before dispatch and inside Apply. Preserve completed cards and spending when the user reselects a destination after a conflict.
- Limit a plan to 8 pages, 4 new folder levels, 1–6 cards per page, 24 cards total and 16 generation attempts. Use one bounded request per page with its brief and at most three relevant references. Keep web search under the user's initial control. Exclude prior chat history and raw attachments from page generation.
- Show the model, request count, output token limit, remaining estimate and spent or reserved amount. Default to a $0.20 estimate for page generation alone. Require an explicit opt-out to proceed without dollar checks. Preflight all remaining pages, limit provider rates, persist a reservation before dispatch and account for reported costs or outstanding estimates. Keep completed pages after interruption. Never retry automatically.
- Only **Apply plan** may publish the new structure. Serialize it with pending saves. Verify the persisted proposal and destination again in SQLite, insert new content, index cards and record the decision in one transaction. Never merge a conflicting folder or overwrite an existing card. Reject incomplete or stale proposals. A replay must neither duplicate data nor replace subsequent edits.

### 6.6 Organizing existing pages

- Route `/organize` and clear requests to classify existing pages to a local picker, including queued requests. Bind the selection to the active Space independently of retrieval scope. Require explicit consent for up to 100 page titles. Default to titles alone on every opening. Offer two independent opt-ins. Include up to three distinct visible card titles per page, preferring named cards over template defaults. On desktop, also offer local semantic groups. Show the exact enabled inputs and let people filter by the displayed headings.
- With semantic search enabled, compare only saved, live, same-model body embeddings for selected pages in a read-only snapshot after flushing pending writes. Skip empty and incomplete pages. Balance samples across cards and documents, compare equal dimensions and require every pair in a group to be similar. Run comparisons off the UI thread. The organizer must never request embeddings, fill missing passages, change the index or expand background indexing scope.
- Preview coverage and numbered groups locally. Invalidate them immediately on selection or source changes. Recheck nonempty groups before sending and stop if they differ or cannot be verified. Allow explicit title-only fallback. Keep the groups as optional classification hints, separate from the saved proposal and move permissions.
- Limit the instruction to 1,200 characters, page labels to 120 and card labels to 48. Send one isolated request with a 4,096 token output cap. Use temporary ordinals. Only disjoint sets of two or more in-range ordinals can describe semantic relationships externally. Exclude vectors, similarity scores, coverage, stable IDs, folder paths, previous turns, bodies, attachments, retrieval and web tools. Exclude organizing turns from future chat context.
- Accept one `organize_pages` operation with unique, in-range integer ordinals and paths of one to four new levels. Treat omitted pages as skipped. Keep source identities, creation times and full source branches immutable throughout review. Allow local inclusion changes, manual folder selection, reversible destination changes by group, and an explicit saved revision.
- Show original and proposed paths, a tree of checked pages, new and existing destinations, counts and actionable conflicts. Never infer an existing folder from a name. Preserve the current Space, page and live editor on confirmation. Keep recorded decisions readable without replay. Disambiguate repeated titles with local ordinals and visible headings. Preserve the IDs and names of same-titled pages reviewed together. Reject collisions with destination pages outside the move or with folders.
- Serialize confirmation with pending writes. Recheck the stored proposal, original Space, selected pages and branches, destination ancestry, name collisions and depth limits in one SQLite transaction. Update only folder membership, any newly required folder records and the chat decision. Preserve order, content, timestamps, indexes and attachments. Fail the entire batch on conflict or write error. Discard must remain possible after a source disappears.

---

## 7. CI/CD & Auto-Updater
- **PR / Push CI (`.github/workflows/ci.yml`)**: Matrix build on `macos-latest` and `windows-latest` running the frontend typecheck and build, then `cargo check` and `cargo test` against `src-tauri/Cargo.toml`.
- **Release Pipeline (`.github/workflows/release.yml`)**: Triggered on tags `v*`. Uses `tauri-apps/tauri-action` to build macOS universal (or `aarch64` + `x86_64`) `.dmg` and Windows `.exe`/`.msi`, signs updater artifacts using `TAURI_SIGNING_PRIVATE_KEY`, and publishes `latest.json` + binaries to GitHub Releases.
- **In-App Updater**. Builds with an embedded public key use `tauri-plugin-updater` to check `https://github.com/WuChengzhe020627/petal-deck/releases/latest/download/latest.json` on launch. **Update available** starts a cancellable background download with progress. Keep verified bytes in memory. Only **Restart to update** may start installation. Block restart while work is in progress and flush pending saves first. Failed saves must leave the workspace open. A save retry must never trigger an automatic installation.
