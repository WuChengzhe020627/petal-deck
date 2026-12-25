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
| Insert a row, column, choice or list item between two neighbors. Repeat in a narrow card or filtered handbook. | Unchanged records keep their order and IDs. Check the focused editor and hit-test the center of each nearby control before automation can scroll the viewport. |
| Switch a column type, then move or delete a column | Type changes retain widths. Surviving cells move continuously on structural edits. Removed content immediately leaves search and keyboard navigation. |
| Filter slowly, paste, erase quickly and filter to one previously hidden result | Matching rows stay mounted. The selected row stays readable. No duplicate IDs or stale click handlers. Empty results and recovery work. |
| Focus search, type `o` then `or`, clear and repeat with a long note | The input never collapses and rebounds. Results stay separated. Check counts, off-screen highlights and immediate Shift+Enter on an attachment. |
| Open the Lumen model menu and dismiss it mid-turn | The chevron follows the open state on selection, Escape and outside click. With reduced motion, it changes direction immediately. |
| Switch Lumen models, toggle web search, attach and remove a file, resize a long draft | Stable setup text, logo and scope. Only the changing surfaces move. Typing and stopping remain responsive. |
| Repeat in short windows, narrow cards, both languages and reduced motion | Every action remains reachable. Check the last item before clicking it. Browser automation can scroll invisible buttons into view. |

Exercise mouse, keyboard and touch-capable layouts when applicable. Test at 100% and 150% scale for clipping, thin lines and scroll boundaries. Compare the two browser engines. For native window, tray, picker or protocol changes add an isolated Tauri check on the affected OS and identify anything still unverified.

### Functional pass

1. Identify the source of truth and the first action that should save. Check the displayed state, the underlying record, the view after switching pages and the view after reload.
2. Check blank and partially filled items, Unicode and IME input, a long unbroken value, duplicates and a legacy record with extra fields. Exercise both English and 简体中文. User text must survive language switches.
3. Try cancel, Escape, repeated activation, outside click, an interrupted transition and loss of focus. Check that destructive changes require the intended confirmation and that cancelled drafts write nothing.
4. Follow changed data through local search, page find, Lumen, Staging Preview, export and restore where relevant. Verify IDs, unknown fields and current citations. A pending proposal cannot overwrite an edit made in the save debounce window.
5. Inspect browser and native errors, including resize observer warnings. Fix the loop or unsafe write at its origin. Keep error listeners and assertions active.

## Add evidence

Register relevant tests in [ui.test.mjs](../tests/ui.test.mjs) with a `[motion]` prefix. Use real pointer and keyboard input. Sample positions and opacity with `requestAnimationFrame` around the triggering action. When the renderer skips a short intermediate frame, inspect the running effect and its keyframes. Assert the final state and focus separately. A fixed delay or final screenshot alone cannot verify motion.

Use [entryOrdering.mjs](../tests/entryOrdering.mjs) for drag, rollback and persistence, [insertion.mjs](../tests/insertion.mjs) for relative insertion and row order, and [resizeScroll.mjs](../tests/resizeScroll.mjs) for the canvas edges. [matrixContinuity.mjs](../tests/matrixContinuity.mjs) covers stable anchors and short menus. [panelContinuity.mjs](../tests/panelContinuity.mjs) covers model focus, filtering and typing. Reproduce a defect before fixing it where feasible and retain a small regression case.

When independent reviewers are available and authorized, give one reviewer the motion pass and another the functional pass. Ask for reproduction steps, the failing frame or data assertion and the affected engine. The implementer owns fixes and reruns. Without reviewers, run both passes locally.

## Lumen formatting

- Split a streamed answer across UTF-8, JSON escapes, bold delimiters, numbered lists, table separators and equations. Check the same heading node and column widths across frames and on save. Stop halfway through an equation and reopen the session. Only received text may survive. See [streamMarkdown.mjs](../tests/streamMarkdown.mjs).
- Compare heading sizes, marks, cell values and formula source in the preview, applied note and reloaded note. Edit a cell and a formula. Cancel an edit. Check narrow cards and the formula editor's keyboard controls. Verify keyword search finds the source once. See [richNotes.mjs](../tests/richNotes.mjs).
- Attempt a forged stored plan, inline HTML, an image request and unsafe TeX. Confirm no external loads, raw HTML activation or phantom citations in math or code. Verify the original rich text survives a rejected edit. Open an old plan with literal Markdown and check its replay. Run native tests in isolated vaults.

## Delivery

Record what passed, the actual test scope, unresolved risks, the pushed commit and the matching workflow run. Check both platform jobs. Retry genuine infrastructure failures on the same run. Investigate a code or test failure before retrying. Keep this review separate from publishing a release or changing signing credentials.
