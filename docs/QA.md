# Interaction review

Use this checklist as part of each UI change. Choose the closest existing pattern from [Motion](MOTION.md) before implementation. Include neighboring controls that share the same component.

## Run locally

Install project dependencies with `npm ci` and browser binaries with `npx playwright install chromium webkit`. Use a separate worktree if a developer is editing in a live Tauri window.

- `npm run test:motion` builds the current frontend and runs the scenarios marked `[motion]` in both browser engines.
- `npm run build` followed by `npm run test:ui` runs the full suite against the production preview, with isolated browser storage. It includes the motion scenarios, localization and staging checks.
- For native changes, run the complete checks in [AGENT.md](../AGENT.md). Use temporary directories for databases, file extraction, backup and destructive operations. Use synthetic fixtures and intercepted network requests. Keep secrets and user workspaces out of fixtures, images and logs.

### Motion pass

| Try | Look for |
| --- | --- |
| Edit, focus, Done, repeat before the motion finishes | Stable baselines, line breaks, caret and scroll position. No stale hit targets or extra outlines. |
| Add a row, open and cancel a confirmation, rename and press Escape | Visible intermediate sizes in both directions. The selected label stays in place. The underline retracts and the initiating button regains focus. |
| Drag a short row past a tall one and back. Repeat with the keyboard. | Only the intended list scrolls. No crossed rows, duplicate saves or jumps on release. Escape and blur restore the preview. |
| Drag the bottom card down and back up. Try a clipped card, a tall card and a new drag during contraction. | Keep the bottom edge or the grip visible. Catch any single-frame scroll jumps on release. An immediate re-grab must leave the saved position intact. |
| Zoom out of a diagram and rapidly resize a step. Press Escape mid-drag, then resize again and release. | Connections track the step. No late preview or resize observer warning appears. Only the released size survives a reload. |
| Open a media preview from the keyboard and press Escape as focus enters. Repeat while editing and with a quit warning above it. | The topmost dialog handles the key. The preview leaves the DOM after its exit animation and focus returns to the image button without scrolling. |
| Insert a row, column, choice or list item between two neighbors. Repeat in a narrow card or filtered handbook. | Unchanged records keep their order and IDs. Check the focused editor and hit-test the center of each nearby control before automation can scroll the viewport. |
| Switch a column type, then move or delete a column | Type changes retain widths. Surviving cells move continuously on structural edits. Removed content immediately leaves search and keyboard navigation. |
| Filter slowly, paste, erase quickly and filter to one previously hidden result | Matching rows stay mounted. The selected row stays readable. No duplicate IDs or stale click handlers. Empty results and recovery work. |
| Focus search, type `o` then `or`, clear and repeat with a long note | The input never collapses and rebounds. Results stay separated. Check counts, off-screen highlights and immediate Shift+Enter on an attachment. |
| Save maximum rail widths, resize to 980 × 640 and apply a plan with Lumen open | The canvas stays at least 300 px wide. Toggle both rails and restore the window. The right rail returns to its preferred width. Drag from the visible edge and check the saved preference. |
| Open the Lumen model menu and dismiss it mid-turn | The chevron follows the open state on selection, Escape and outside click. With reduced motion, it changes direction immediately. |
| Switch Lumen models, toggle web search, attach and remove a file, resize a long draft | Stable setup text, logo and scope. Only the changing surfaces move. Typing and stopping remain responsive. |
| Repeat in short windows, narrow cards, both languages and reduced motion | Every action remains reachable. Check the last item before clicking it. Browser automation can scroll invisible buttons into view. |

Exercise mouse, keyboard and touch-capable layouts when applicable. Test at 100% and 150% scale for clipping, thin lines and scroll boundaries. Compare the two browser engines. For native window, tray, picker or protocol changes add an isolated Tauri check on the affected OS and identify anything still unverified.

### Native macOS checks

- Test Tab and Shift+Tab both with and without macOS Keyboard Navigation. Use separate test process preferences and leave the user's system defaults intact. In Settings, a formula, a plan and a close warning, verify the exact next control, reverse direction and wrap. Skip disabled controls, hidden file inputs and departing overlays. Cancel should restore the previous focus and selection.
- From a selected node, tab to its resize grip. Traverse the column menu, width handle and cell actions in a wide matrix. Move from a workspace file menu to the attachment button. In a removal confirmation, Tab from Cancel to Remove and Shift+Tab back before dismissal.
- Keep the pointer stationary over a scrolling folder list. Press End while the picker is expanding, wait for the last virtual row to settle and press Enter. Verify the selected folder matches the keyboard highlight. Reopen and move the pointer to another item to check hover selection.
- Use a unique test identifier and synthetic data. Open the actual Tauri window at minimum size and at Retina scale. Check the menu bar template against light and dark backgrounds and compare the Dock tile with adjacent system apps.
- Zoom, share and unshare the window, then cycle **Control+Cmd+F** with both panels open. Check the first frame after fullscreen. Compare the native buttons, sidebar icon, search, Edit, Card and Lumen against the 22 pt centerline. Verify **Cmd+F** still opens search.
- In a rich note with a formula after a table, press **Cmd+Right** twice in the last cell, then **Shift+Cmd+Left**. The selection should stay on that line. Append text and verify the cell and the formula after reload.
- Close, minimize and reopen, then quit with an active rename, unsent attachment or unsaved formula. Try Cancel, Hide Window, Dock Quit and an immediate reversal. Verify the focus and selected text. Pending clipboard work must not edit a field behind a warning.
- Reject the hide request in the desktop mock. The error should expand inside the existing warning with Cancel focused. Retry, then request Quit while hidden and cancel. The original editor selection should survive even when the WebView has suspended animation frames.
- Reverse a language change during the fade. Try a Chinese candidate confirmation in a ZIP path, ordinary Enter, and a temporary file with spaces and Chinese characters. Verify the picker and text path separately.
- Edit a plan and a page move, reselect their chat and switch away and back. Test a saved revision with reordered JSON keys, a concurrent change, deletion and quit. Confirm that draft recovery triggers no model calls or canvas writes.

### Functional pass

1. Identify the source of truth and the first action that should save. Check the displayed state, the underlying record, the view after switching pages and the view after reload.
2. Check blank and partially filled items, Unicode and IME input, a long unbroken value, duplicates and a legacy record with extra fields. Exercise both English and 简体中文. User text must survive language switches.
3. Try cancel, Escape, repeated activation, outside click, an interrupted transition and loss of focus. Check that destructive changes require the intended confirmation and that cancelled drafts write nothing.
4. Follow changed data through local search, page find, Lumen, Staging Preview, export and restore where relevant. Verify IDs, unknown fields and current citations. A pending proposal cannot overwrite an edit made in the save debounce window.
5. Inspect browser and native errors, including resize observer warnings. Fix the loop or unsafe write at its origin. Keep error listeners and assertions active.
6. Reload a page with a diagram and Handbook categories. Start a search while the diagram initializes, navigate with the keyboard, then clear with Escape. The category bar should return with its fade observer active. [The search regression](../tests/searchMotion.mjs) exercises this ordering inside resize delivery.
7. Paste Markdown and spreadsheet rows through the custom menu. Deny clipboard access or change the selection before a delayed cut completes. The document must remain untouched. Check Undo and an astral character at the input limit.
8. Switch away from a draft with a file, then back. Test a new unsent chat, deleting a different conversation, cancelling quit and immediately opening it again. Minimize must keep drafts. Export and opening the folder must leave a running reply alone. Only a confirmed vault replacement clears the drafts.
9. Resize and recolor a cited card, change one character before debounce, undo, then reload. Compare citation availability with file replacement, a tampered owner and a legacy citation. Replay an applied stage from a second window after deleting the affected card. Nothing may restore or overwrite it.
10. Alternate embedding widths in a mock and return stale writes. Assert that an unproductive batch stops without a paid retry loop. Switch the model and verify the normal rebuild independently.

### Navigation, removal and indexing

- Add three cards to a page with a half-width card. Check available width on the final row, the first wrap and visibility with both rails open. Keep earlier gaps and existing card coordinates intact. Drag and resize while scrolling horizontally, then try Escape and release separately.
- Type `- [ ] ` and `- [x] ` on fresh lines beside ordinary bullets. Check undo, a single accessible label per checkbox and persistence. Compare table hairlines before and after Edit, including a scrolled matrix with merged cells.
- Open a photo from its filename and from the thumbnail. Search for the filename and verify a single hit. Remove a shared file and then the final reference in an isolated profile. Check the confirmation text against the actual files on disk.

- Launch with an empty profile and a Chinese system locale. Check English, Read mode and collapsed Lumen. Double-click reading text, then use the topbar Edit control. Reopen a nested page, then repeat with a missing page, wrong Space and unreadable preference.
- Cancel removal of a media item, populated entry and connected node. Inspect the opening and closing frames. Try Escape, Delete, rapid reopen, changing the selection, leaving Edit and clicking an exiting action. Confirm once and reload. Keep the original source file intact and retain any other references to the managed copy.
- Search for `Sakura Spec` with an exact result, a separated phrase and the words split between a title and two documents. Count a card once. Verify literal page counts, **0 on page**, jump targets and the highlighted excerpt. Repeat in both browser engines and against SQLite.
- Ask for “Give me a quick summary of this page” with keyword search only. Include a hidden title and a document containing the words `page summary`. Check the outgoing body, source labels, accessible names and tooltips for those markers. Inspect the disclosure, canvas order, eight-card limit and live citations. Return a malicious edit proposal from the mock. No preview or write should occur. Check that an unrelated miss, attachment, web search or ambiguous follow-up cannot trigger the overview.
- Seed a second Space and fully index both with fake vectors. Change tint or position, then a short body, then the last line of a long card. Inspect actual pending text and verify reuse after restart. Hold one response during an edit, collapse, reopen and ask a question. Separate the query from the body batch when counting requests.
- Turn semantic search off with 12 indexed passages in two Spaces. Check that keyword search still works and no embedding is sent. Change one short card, restart and turn search back on. Only its changed passage should need embedding. Repeat without an edit and expect none. Reject late writes from the old key and old consent state.
- Delay the original query vector until the first body batch finishes. Switch pages and release the query. Check the original answer and ensure no second body batch starts for the old page. Mock a local Apply error and retry the retained proposal without a credential warning or duplicate writes.
- Hold a response past the next save and indexing delay. When SQLite accepts no rows, only a superseding edit with new passage IDs in the same generation may resume indexing. Reject a retry of the same text and any jump to a new generation. Check model changes, loss of consent and restore separately.

### Managed files and backups

- In a temporary vault, open a supported document, replace the managed copy externally and return to PetalDeck. Verify the metadata check alone sends no text. Refresh explicitly, including with two owners and a same-size edit. Try a second replacement before confirming and verify stale data cannot win.
- Export with missing and unrelated files present. Confirm that the error identifies the missing item and that the repaired ZIP omits unrelated files and the key. Locate the ZIP from Settings. Test an older backup and one over 256 MiB through the native picker or a full path containing spaces and Chinese characters. Cancel first, then confirm in a disposable vault.
- On Unix, verify `0600` on new, upgraded and restored configuration files and check link rejection. In Windows busy states test dragging, minimizing and maximizing. Closing must still respect pending saves and draft protection.

## Add evidence

Register relevant tests in [ui.test.mjs](../tests/ui.test.mjs) with a `[motion]` prefix. Use real pointer and keyboard input. Sample positions and opacity with `requestAnimationFrame` around the triggering action. When the renderer skips a short intermediate frame, inspect the running effect and its keyframes. Assert the final state and focus separately. A fixed delay or final screenshot alone cannot verify motion.

Use [entryOrdering.mjs](../tests/entryOrdering.mjs) for drag, rollback and persistence, [insertion.mjs](../tests/insertion.mjs) for relative insertion and row order, and [resizeScroll.mjs](../tests/resizeScroll.mjs) for the canvas edges. [matrixContinuity.mjs](../tests/matrixContinuity.mjs) covers stable anchors and short menus. [panelContinuity.mjs](../tests/panelContinuity.mjs) covers model focus, filtering and typing. Reproduce a defect before fixing it where feasible and retain a small regression case. See [interrupted motion](../tests/interruptedMotion.mjs), [short menus](../tests/menuContinuity.mjs), [narrow layouts](../tests/narrowCards.mjs) and [chat boundaries](../tests/lumenBoundaries.mjs) for additional cases.

When independent reviewers are available and authorized, give one reviewer the motion pass and another the functional pass. Ask for reproduction steps, the failing frame or data assertion and the affected engine. The implementer owns fixes and reruns. Without reviewers, run both passes locally.

## Lumen formatting

- Split a streamed answer across UTF-8, JSON escapes, bold delimiters, numbered lists, table separators and equations. Check the same heading node and column widths across frames and on save. Stop halfway through an equation and reopen the session. Only received text may survive. See [streamMarkdown.mjs](../tests/streamMarkdown.mjs).
- Compare heading sizes, marks, cell values and formula source in the preview, applied note and reloaded note. Edit a cell and a formula. Cancel an edit. Check narrow cards and the formula editor's keyboard controls. Verify keyword search finds the source once. See [richNotes.mjs](../tests/richNotes.mjs).
- Attempt a forged stored plan, inline HTML, an image request and unsafe TeX. Confirm no external loads, raw HTML activation or phantom citations in math or code. Verify the original rich text survives a rejected edit. Open an old plan with literal Markdown and check its replay. Run native tests in isolated vaults.

## Page trees and manual editing

- Create three nested folders and two pages with matching names in different branches. Test pointer drops, keyboard menus, keyboard rename, moving to the top level, cycle prevention and promotion on folder removal. Open search and citation hits inside a collapsed branch. Reopen a new vault and a backup without folder columns. Verify page IDs, order and documents. See [pageFolders.mjs](../tests/pageFolders.mjs) and [lumen.mjs](../tests/lumen.mjs).
- Try plain Markdown, rendered HTML with KaTeX annotations, a literal paste and a context-menu paste in a Note. Undo and redo, then use `/table`, `/inline` and `/math`. Check cancellation, fast reopening and loss of focus. See [pasteClipboard.mjs](../tests/pasteClipboard.mjs) and [noteSlash.mjs](../tests/noteSlash.mjs).
- In both tables merge the first two body cells vertically, edit the right column, drag a divider, reload and split. In Note try a rectangle with a formula and formatted text. In Matrix try equal and different labels, insertion, reordering and option lists. Inspect the intermediate frames and confirm that AI edits preserve manual dimensions and spans. See [noteTable.mjs](../tests/noteTable.mjs) and [matrixSpan.mjs](../tests/matrixSpan.mjs).
- Resize a node after changing the viewport scale. Check live connections, Escape, keyboard adjustment, reset and long labels. Zoom a photo at a corner, pan, switch images and reset. Repeat with reduced motion. Check that the media record and attachment bytes remain unchanged. See [flowSize.mjs](../tests/flowSize.mjs) and [mediaZoom.mjs](../tests/mediaZoom.mjs).

## Lumen workspace plans

- With `/pages`, choose folded, nested, same-named and long paths, including names containing slashes. Test short windows, keyboard selection, Escape, no results, returning to the top level, a typed path, bulk selection and undo. Check intermediate frames in both directions. Only the original Space is searchable. Inspect the requests for leaked folder names or IDs. Reselect after generation and verify the requests, cost and cards stay unchanged.
- Include folders literally named **Top level** and **New folder path**. Test a long list with Home, End, fast wheel scrolling and a pointer click at a fixed screen coordinate. Reopen the selection, rapidly narrow and clear the results and verify the active option remains visible. Use a large expanded sidebar to catch WebKit style recalculation on list exits.
- Try a sibling title collision, a typed path matching an existing folder, a moved or renamed ancestor and a deleted branch recreated under the same name. Require an explicit correction. Check backup restoration, an in-flight edit, mixed destinations, a double Apply and an unrelated concurrent edit. When no new folders are planned, verify that the original Space, folders, pages and cards are never rewritten.
- Pick a parent, reuse the suggested path, clear it and try Escape mid-edit. Check the child field expanding and closing separately from the picker. Test paths with empty segments, four new levels, the last available level and a parent already at depth 64. Share a new path across pages and undo. Verify that the folder count in Preview counts shared prefixes once. Create equal paths under different parents, redirect a completed page, and simulate another window creating a matching child before Apply. Check for complete rollback, preservation of folder metadata and zero additional model requests on correction.
- Intercept the public catalog and model requests. Exercise both destinations, a new nested path shared by two pages and an existing name conflict. Check that the command changes the draft only. Review edits and estimates, reorder and remove a page, then switch Spaces before applying. Inspect the dialog in both languages, keyboard focus, progress, scroll boundaries, page transitions and reduced motion.
- Test an unavailable price, an insufficient budget, a stopped request, a missing cost and a failed page. Count calls and inspect their payloads. Verify that retries require an action, completed pages survive reload and no raw attachment, unrelated history or second search reaches page generation. Check that removing all unfinished pages still permits review of the completed subset.
- Confirm that the preview cannot edit data or follow a link. Discard and reload. Try a forged operation, a deleted destination, concurrent edits, duplicate Apply and a simulated write failure. Inspect the actual database, full-text hits, chunks, chat decision and ZIP round-trip in an isolated directory. See [workspacePlan.mjs](../tests/workspacePlan.mjs), [staging.test.mjs](../tests/staging.test.mjs) and [native tests](../src-tauri/src/db/chat/tests/workspace.rs).

## Organizing existing pages

- Try `/organize` directly, from **Plan pages** and as a queued follow-up. Filter across batches, clear the filter with Escape and review hidden selections. Check request count before and after **Suggest folders**. Inspect the numbered labels and optional headings. Exercise Stop, retry, malformed groups, repeated ordinals and mixed operations.
- Test all four settings for **Include card titles** and **Semantic grouping**. Open, opt in, dismiss and immediately reopen. Both must be off. Change selection while comparison is pending and toggle titles without re-running comparisons. Check mixed coverage, unavailable indexing, fallback, and a changed or malformed result at send time. Inspect the single chat payload for numbered page labels, the instruction, locale and only the enabled headings and relations for selected pages. The organizer must send no embedding requests, scores, bodies, coverage, paths, cache model IDs or stable references.
- Name several pages Blank, hide one heading and put default names above custom ones. Confirm visible titles are distinct, bounded and searchable. Group two checked pages in one folder and verify separate IDs, unchanged titles and independent content on reload. Check that a stationary namesake still blocks placement. Compare the numbers in the picker, sidebar, search and citations. Check a literal title ending in “ · 1”. Rename and revert without persisting a display number.
- Run the [isolated grouping tests](../src-tauri/src/db/persistence_tests/page_groups.rs). Cover same-named pages, missing bodies, mixed topics, long documents, stale and malformed vectors, model changes, rebuilding, cross-Space selection, a concurrent writer and the 100-page limit. Avoid switching the embedding model or toggling indexing on a real profile.
- Compare the tree and both paths. Sample intermediate frames while checking and unchecking a row, showing and hiding the destination editor, and switching between details and overview. Test reduced motion. Edit one path, redirect a group under a selected parent, undo, save and reopen. A hidden selection in filtered details must be reviewable before confirmation.
- Switch Spaces while waiting, follow an earlier citation after moving and check the original editor stays mounted when its page moves. Rename a source, change an ancestor, collide with a saved page, remove a destination and edit a note in the debounce window. Verify the whole batch, replay, rollback and restored ZIP in [browser tests](../tests/organization.mjs) and [isolated native tests](../src-tauri/src/db/chat/tests/organization.rs).

## Delivery

Record what passed, the actual test scope, unresolved risks, the pushed commit and the matching workflow run. Check both platform jobs. Retry genuine infrastructure failures on the same run. Investigate a code or test failure before retrying. Keep this review separate from publishing a release or changing signing credentials.
