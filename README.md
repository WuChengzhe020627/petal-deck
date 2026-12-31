# PetalDeck

PetalDeck is a local-first desktop knowledge workspace built with Tauri, React and SQLite. Each Space contains Pages with a free-placement, 12-column card grid.

In **Settings → Language**, choose **English** or **简体中文**. The interface changes immediately and remembers the choice. Existing pages, cards and conversations keep their original text.

PetalDeck starts in English on a new installation. Later launches reopen your last Space and Page on this device in reading mode, with Lumen closed. Choose **Edit** in the top bar to change card content.

## Organizing pages

Use **New Folder** beside **Pages** to start a folder. Choose **Folder actions → New Folder** or **New Page** inside it. Each level lists folders first and pages second. A Space supports up to 64 nested levels.

Drag a page onto a folder to put it there, above or below a sibling to reorder it, or onto **Pages** to return it to the top level. The actions menu also offers **Move up**, **Move down** and **Move to**. Deleting a folder moves its contents up one level after confirmation. Deleting a page or Space still deletes its contents.

Search results and Lumen citations show the current path. Selecting one reveals the page even inside a collapsed branch. Folders organize a Space locally. **Current Page** still addresses one page, and **Global** searches across Spaces.

To group many pages at once, try [Organize pages in Lumen](#organize-existing-pages). Review the proposed folder tree before moving anything.

## Working with cards

Choose **Card** to add a rich note, matrix, media vault, directory, flowchart, timeline, accordion handbook, metric or bookmark. Use **Edit** to arrange and change cards. **Done** returns to reading at your current position. Press **Escape** during a card drag or resize to cancel and return to the original scroll position. In a flowchart, double-click open space to add a node, drag between handles to connect nodes, and select a node or connection to edit it.

In **Edit**, hover over a card or focus it with the keyboard to reveal its tools. Choose **Delete card** and confirm, or use **Cancel** or **Escape** to keep the card. The upper and lower page edges fade while more content is available in that direction.

Removing a photo, document, flowchart node or connection asks for confirmation. A node’s prompt includes the number of affected connections. Removing the last reference to a file deletes PetalDeck’s managed copy. The original file you imported stays in place. Nonempty directory, timeline and handbook entries also ask before removal.

Use **+ Card** to add a card to the right of the last row when it fits. Otherwise it starts below the existing cards. Earlier gaps stay open. New cards start on white. Use the palette to change a card's background. Existing cards and duplicates keep their colors.

Drag the grip beside a card title to move the card. The canvas follows the lower edge of a card that fits in the window. For a taller card the grip stays in view. When moving a card or resizing from the bottom or lower-right corner, hold near the canvas edge or turn the wheel to scroll. In a narrow window, scroll sideways to reach the rest of the grid, even during a drag or resize. **Escape** restores the layout and both scroll positions.

- In **Rich Note**, type `- [ ] ` or `- [x] ` with a trailing space at the start of a line to make a task. Inside an existing bullet, either the full shortcut or just `[ ] ` works. You can also paste Markdown. Copy plain Markdown with headings, emphasis, lists, pipe tables or LaTeX and paste into an editable note. Many rendered tables and formulas also transfer when the clipboard includes HTML and TeX. For reliable results use the original Markdown. Press **Ctrl/Cmd + Shift + V** to preserve literal markup, or undo a formatted paste in one step. Type `/table`, `/inline` or `/math` to insert a table, inline equation or block equation.
- A faded table edge hints at more columns in a Note, Lumen reply or preview. In reading mode, tab to a wide table and use the left and right arrow keys to scroll it. To edit, click inside a Note table and choose **Table tools**. Merge down or right, or drag across a rectangular group and merge the selection. Headers stay separate from body cells. Split to restore the original blocks. If you change the number of blocks after merging, splitting keeps all current content in the first cell. Drag a column boundary to resize it. Use the menu to reset widths, insert a row or column on either side, or confirm removal.
- Select a **Flowchart** node, drag its lower-right grip or focus the grip and use the arrow keys. Hold Shift for a one-pixel step. Escape cancels a drag. Home or a double-click on the grip restores the default size. A long label can still grow vertically. Double-clicking near a node places the new step clear of its neighbors and keeps your zoom.
- Click a **Media** thumbnail or its filename to open the image. Zoom with the wheel, a double-click or **+** and **−**. Drag to pan and press **0** to fit. Switching images resets the view. The file is unchanged.
- **Bookmark** and **Metric Tile** can hold several items. Choose **Add link** or **Add metric** in Edit. The pencil reveals empty fields on a partially filled item. Choosing Done leaves an untouched new item out of the card.
- Use the **+** between entries to insert a link, metric, timeline event, directory entry or handbook section. The new entry opens for editing. The button at the bottom still appends to the end.
- In **Media & File Vault**, use the **+** on an image or file, or drop files on it, to insert before that item. Images and documents appear in separate groups. Files of the other kind go to the end of their group.
- To reorder links, metrics, timeline events or matrix rows, drag the dotted grip next to an item. Hold near a list edge to scroll. Press **Escape** to cancel. You can also focus the grip and press **Up** or **Down**.
- **Comparison Matrix** supports **Text**, **Code** and **Option**. Code uses fixed-width characters for paths and IDs. Option lets you pick one value per cell. Converting a City column keeps existing city names as choices. **Color dots** can be set separately for each list.
- Hover over a matrix cell in Edit and choose **Merge or split cells** to combine adjacent rows in just that column. Matching labels display once. Different values remain visible and individually editable. Splitting retains each row's stored value. Drag a header divider to resize the column and double-click it to restore automatic width.
- Use the **+** at the right of a matrix row to insert above or below it. The column menu offers insertion on either side. **Row** and **Column** at the bottom append to the end.
- In the column menu, use **Add option** to append a choice, or the **+** beside a choice to insert above it. Choose the pencil to rename a choice in place across the column. Press Enter to save or Escape to cancel. Removing a choice in use asks before clearing the affected cells. Removing a row or column also requires confirmation.

Flowcharts preserve manual zoom and pan while editing or resizing. Choose **Fit to view** to center the diagram and resume automatic fitting on card resize.

Press **Cmd/Ctrl+F** to search locally. **Enter** and **Shift+Enter** cycle through page matches. Use the arrow keys and **Enter** to jump to another item in the workspace. **Escape** clears the search. Search temporarily reveals matching collapsed entries, citations, hidden titles and document excerpts.

The workspace list ranks exact phrases first. A search for `Sakura Spec` also finds `Sakura Porcelain Spec`. Words can match different fields of the same card, including file names and indexed text. Page find counts only the full phrase. **0 on page** means the phrase has no exact occurrence here. You can still jump to a result and see a matching word.

## Lumen

Add an OpenRouter key in **Settings**, choose a chat model with JSON output support and open **Lumen**. Press **Enter** to send or **Shift+Enter** for a new line. **Recent** switches, renames and permanently deletes local conversations after confirmation.

The message box grows from two to six lines as you type. For longer drafts, choose **Expand message** when there is room in the panel. Use the paperclip to attach files, or drag them into Lumen. On Windows the paperclip opens the desktop file dialog. If one file fails to load, Lumen leaves the entire new selection out of the draft. Cancelling or retrying preserves earlier attachments.

Lumen saves the question and answer together. During a reply, type a follow-up and press **Enter** or **Queue message**. One message can wait. Edit or remove it before the current reply finishes. A successful reply sends the queued message with the updated conversation. A proposal, interruption, error, page change or closing the panel pauses it as **Not sent** for manual review.

**Stop streaming** saves a stopped turn and excludes it from later context. **Edit stopped request** brings back the text, attachments and web setting. If you already started a follow-up, **Resume draft** takes you back to it. A failed request returns to the editor or appears under **Edit failed request** when a draft is present.

Switch chats without losing work. **Recent** marks conversations with a **Draft**. **Resume unsent chat** brings back a draft started before its first message. Check the scope and the active page before sending. Drafts and their attachments stay in memory. Minimizing preserves them. Quitting, replacing your vault or deleting the conversation clears them.

**Web search** is off by default. Enable the globe for one question if you need current public information. Otherwise Lumen uses the supplied context and the model's knowledge. The [OpenRouter web tool](https://openrouter.ai/docs/guides/features/server-tools/web-search) uses your existing key and requires a compatible chat model. It adds a model request and can incur a search charge. Only the question goes to the search step. Avoid private details in the question. The separate answer request combines up to four web excerpts with your normal context. Click **[W1]** in the answer to inspect its domain under **Web sources**. Click that source to open the website. **[1]** reveals a workspace card. If search returns no usable sources, edit the draft or disable the globe and retry.

- **Current Page** uses the page active when you send, including its linked documents. It only reuses previous page-scoped messages for that page. **Global** searches every Space and can use the current conversation across pages. **Sources** lists only valid reference numbers in the answer. Click a citation to reveal its card or attachment. The path shows the Space and Page. Hidden card titles appear as **Untitled Card**. Moving, tinting or resizing a card preserves new citations. Changing the source text or removing its card or file makes the citation unavailable. Older citations use a stricter timestamp check.
- For a **Current Page** overview, ask “Summarize this page”, “Briefly recap this page” or “这页主要讲了什么要点？”. A notice above the composer tells you when Lumen will send one read-only excerpt from each of up to eight cards in canvas order. Long cards may be truncated. Attachment bodies are excluded. Attach a document separately to analyze it. An unrelated question with no matches does not trigger an overview.
- Desktop keyword search uses SQLite FTS5. **Settings → Semantic search** is off by default. When enabled, opening Lumen can start paid indexing without a question. OpenRouter receives unindexed text from cards and extracted documents in the selected scope. **Global** includes all Spaces. Vectors stay in SQLite. Ranking combines BM25 and cosine similarity with reciprocal rank fusion. If embeddings are unavailable, keyword search still works. Browser preview uses keyword matching only.
- Editing a short card typically queues one changed passage. Moving, resizing or recoloring it on the same page leaves the vectors intact. Passages contain up to 1,000 Unicode characters with overlap. An edit near the beginning of a long note can shift later boundaries. New copies have their own passages. Background work can also fill older gaps in the selected scope. Closing Lumen stops new background batches and lets an already submitted batch finish.
- New configurations use `qwen/qwen3-embedding-8b` for multilingual retrieval. Existing model choices are preserved. Turning **Semantic search** off pauses embedding requests and keeps saved vectors on this device. Requests already sent can still incur charges. Turning it back on reuses compatible vectors and resumes pending work in scope. Changing the embedding model ID or detecting a different vector dimension on a query clears incompatible vectors. Changing the chat model or a display name leaves vectors intact.
- For text without spaces, such as Chinese questions, keyword search and document excerpts also use overlapping character pairs and triples. Rare matches help distinguish the subject from common background terms. Directory roles are searchable alongside names, contact details and tags.
- A semantic question also embeds the query and can index up to two batches on **Current Page** or one on **Global**, each with up to 16 passages. A page overview uses the local reading order and skips the query embedding. If some sources are still pending, the answer shows a notice. Keep Lumen open in that scope and ask again once indexing finishes.
- The chat request includes up to ten recent messages, up to eight retrieved passages, identifiers needed for edits, grid positions for layout requests, and any material you attach. Drop or paste files, use **Attach file**, or choose **Workspace files**. Desktop supports text-based PDF, DOCX, XLSX and [supported text files](src/lib/assetTypes.json). Long materials use selected passages from across the document. PNG, JPEG, GIF and WebP attachments go to the chat model as images and require a vision model. Attach up to four files, each up to 128 MiB for documents or 5 MiB for images. Chat-only files are temporary. Reattach them for a new analysis.

### Format a reply or note

Ask Lumen to use headings, bold, italics, strikethrough, lists, quotes, inline or fenced code, pipe tables and LaTeX. For example, ask “Show a two-row price table and the formula $T=pq$. Propose the same content in a new Note.” Use `$…$` or `\(...\)` inline. Put `$$…$$` or `\[...\]` on separate lines for a display equation. Escape a pipe inside a table cell as `\|`. Tables inside notes are editable text grids. Ask for a separate Comparison Matrix for option columns and row controls.

While Lumen writes, a formula can wait for the closing delimiter and a table can wait for its header separator or next complete row. **Staging Preview** uses the note editor's schema to show the proposed content. In **Edit**, type in a table cell or click a formula to edit the original LaTeX with a live preview. Enter saves, Shift+Enter adds a line and Escape cancels. KaTeX runs locally. Unsupported expressions remain readable as source.

Lumen converts Markdown into rich text when it proposes a note. Existing notes keep their stored formatting. Pasting Markdown in Edit uses the same local parser and does not require an AI request. Raw HTML and external images in answers stay inert. Use verified citation buttons to navigate sources. Numbers in code and equations do not create citations.

### Review changes before applying

For a single board, open the target page and ask Lumen to extract a timeline, compare options in a matrix or reorganize cards. Enable the globe for a public web question. Web results provide excerpts and may omit content from a requested URL. **Staging Preview** lists the target page and up to 24 proposed changes on the page active when you sent the request. Review the before and after values and layout. Only **Apply to Canvas** writes these cards. **Discard** closes a proposal permanently. If a card changed or disappeared, discard and ask again.

- To update a note, quote the exact phrase and give its replacement. Lumen can append Markdown blocks, replace unique text within one formatting span or remove a complete top-level paragraph. Replacements accept single-line inline formatting. Split edits that cross formatting boundaries. Edit existing formula source manually.
- Lumen can remove individual table rows, directory or handbook entries, timeline events and flowchart nodes or connections. Removing a node also removes its connections. Review all listed deletions and check the acknowledgment before applying. Reopening the app requires a fresh acknowledgment.
- Retained entries keep their IDs. Media proposals can create empty containers or change titles and layout. Deleting cards or columns and changing files stay manual.

### Build a Space or add several pages

Choose **Plan pages** beside the new chat button in Lumen. **New Space** inserts `/space` and **In this Space** inserts `/pages`. You can also type a command directly. Try `/space Plan a study guide for birdwatching. Choose two pages and make one short card on each.` For an existing Space, try `/pages Add a new Field notes folder with two pages, Habitat and Calls. One note per page.`

1. **Plan**. Send the request and choose **Review plan**. Check the destination, page titles, briefs, card counts and price estimate. With `/pages`, use **Choose folder** to search the original Space by path. Pick a folder for each page or choose **Use for all pages**. You can undo the batch change immediately. An empty path puts a page at the top level. Type `Field notes/Spring` to create nested folders. Pages with the same new path share those folders. Use the arrows to reorder pages before the first attempt. Choose **Save changes** to keep edits for later.
2. **Generate**. Choose **Generate pages** to request one page at a time. Closing the review window lets the work continue. Choose **Stop generation** there or in the conversation to pause and keep completed pages. Open the saved conversation in **Recent** and choose **Resume generation** with the original model. You can also remove unfinished pages and save the shorter plan.
3. **Preview**. Select each page to inspect its destination, cards and layout. Use **Edit plan** to change the new title or destination and save. This keeps the completed cards without another generation request. If the wrong Space was targeted, discard and start again. Switching Spaces never retargets a saved plan.
4. **Apply**. **Apply plan** writes all reviewed pages together, then opens the first page. Existing pages and cards stay in place. **Discard plan** requires confirmation and leaves the workspace unchanged.

**Add pages under an existing folder.** Select the parent with **Choose folder**. Leave **New subfolder** blank to add pages directly, or enter a relative path such as `Spring/Photos`. **Reuse path** brings back the path proposed before you chose the parent. **Use for all pages** copies both the parent and the new path. Pages under the same parent share the new folders. An identical path under a different parent creates a separate branch. Preview counts each new folder once, including shared parents. The limit is 4 new levels and 64 total.

The picker works locally. Neither the folder list nor a selected branch and its new subpath are included in page generation. If the first new folder already exists, select that child explicitly or rename the proposed folder. If a selected folder or an ancestor moves, changes name or is replaced, choose the destination again. If the same page title already exists there, change the title or choose a different location. Nothing is created until **Apply plan**.

Each plan allows up to 8 pages, 4 new folder levels, 1–6 cards per page, 24 cards total and 16 page generation attempts including retries. The default $0.20 budget covers estimated page generation only. The initial planning turn, optional web search and semantic indexing are billed separately. The app checks the estimated cost of all remaining pages before each request. It reserves the estimate until reported usage arrives. An interrupted request may still cost money. Actual charges can differ. If prices are unavailable, try again later or explicitly choose **Use request limit only** to proceed without a dollar limit.

To use public sources, enable the globe before sending the initial request. Verify the domains and facts in the outline. Each page request uses its title, path, card count, brief and up to three relevant citation excerpts or web source labels. It does not repeat the search, upload the attachments again or include the full conversation. Treat briefs as data that will be sent to the selected model.

### Organize existing pages

Open the Space you want to tidy. In Lumen choose **Plan pages → Organize pages**, or type `/organize Group by topic. Use at most two levels. Leave ambiguous pages where they are.`

1. **Choose pages.** Send the draft to open the local picker. It starts with top-level pages, or the first batch if every page is already filed. Search by page title or folder, select up to 100 pages and check **Show selected**. Every opening starts with page titles only. **Include card titles** adds up to three distinct visible headings per page (48 characters each). You can also search those headings. On desktop you can enable **Semantic grouping** separately or together with card titles. Review the disclosure before sending.
2. **Suggest folders.** This button sends your instruction, numbered page titles (up to 120 characters each) and the optional hints you reviewed. The organizer makes one chat request with at most 4,096 output tokens. It excludes attachments, paths, permanent IDs, page bodies, vectors, retrieval excerpts and chat history. Turn off the globe and remove attachments first.
3. **Review moves.** Compare each original location with its proposed destination. The tree shows only checked pages. Uncheck anything you want to keep in place. Select a page to edit its path, point it at an existing folder or add up to four new levels beneath one. **Use for group** redirects the checked pages that shared its saved destination. Undo the group change or **Save changes** to keep a revised plan in **Recent**. All these edits are local.
4. **Move pages.** Check the count on the button and confirm. This creates only the needed folders and moves the checked pages together, preserving page IDs, titles, order, cards and attachments. The open page stays open and old citations follow the new paths. **Discard** leaves your workspace unchanged.

The proposal stays tied to the original Space even if you switch Spaces or use **Global**. If a page or its original path changed, uncheck it or request a new plan. If a folder name is already taken, select the existing folder explicitly or choose a different name. A conflict blocks the entire batch. No existing folder is merged or removed. Moving pages does not regenerate their contents or embeddings.

**Several pages named Blank?** Try both options. A group number tells Lumen which pages go together. Headings like “Lens tests” and “Aperture guide” can suggest a name like “Photography”. The picker prioritizes custom headings over untouched defaults. The sidebar, search, citation paths and review use the same local numbers to tell repeated page names apart. Numbers follow page order. Renaming edits the actual title. Two selected pages called Blank can move into the same folder without renaming or merging. An identically named page already there outside the move still blocks it.

#### Use existing embeddings

With **Semantic search** already enabled, select at least two pages and check **Semantic grouping**. Lumen compares saved vectors for the selected pages on your computer. The picker shows coverage and marks similar pages with the same group number. A blank page, an incomplete index or a page without a clear match uses just the titles you enabled. If no groups are found, **Suggest from titles** still works. If the reviewed groups change before sending, reopen the picker to check them.

Group membership reveals which pages appear related. For example, `[[1,3],[2,4]]` suggests pairing pages 1 and 3, and pages 2 and 4. OpenRouter receives these temporary relationships with the titles. The model can follow your instructions over these hints. Descriptive titles still help it name folders, especially for pages covering several topics.

The comparison needs no new embedding requests. Group numbers, instructions and any included card titles add chat input tokens. Regular background indexing pauses in the picker and can resume separately in the current search scope. It can send unindexed text to OpenRouter and incur charges. While **Semantic search** is off, grouping is unavailable even if cached vectors exist.

## Local data

The desktop app keeps `petal.db`, `files/`, `config.json` and `backups/` in the app data folder. Open it from **Settings → Data Folder & Backups**. The desktop configuration can contain the API key in plain text. On macOS the file has owner-only permissions (`0600`). Browser preview uses separate browser storage and keeps the API key in memory only.

On macOS, the folder is `~/Library/Application Support/com.petaldeck.app/`. The red close button and **Cmd+W** hide the window. Click the Dock or menu bar icon to bring it back. Use **Cmd+Q** to quit. **Hide Window** keeps unsent drafts, attachments and pending edits in memory.

You can switch chats while editing a workspace plan or reviewing page moves. Drafts stay in memory while the saved proposal is unchanged. Use **Save changes** to keep a revision across launches. Applying a proposal still requires confirmation.

If saving fails on quit, **Retry** saves again before quitting. **Cancel** keeps your work open. **Quit Anyway** discards unsaved changes. Minimizing to the tray keeps pending changes in memory. Browsing backups, opening the data folder or exporting a snapshot lets an active reply continue. Restoring a backup stops Lumen and clears in-memory drafts after confirmation.

- In Edit mode, click the empty media card or **Add files** to browse. You can also drop files, paste files into a focused card or use the clipboard button to enter a full path on desktop. The [supported file types](src/lib/assetTypes.json) include documents, images, plain text and source code. If some files fail, the card keeps the successful files in order and reports the number skipped. Dismiss the message or retry with just the skipped files.
- Images open in the lightbox. On desktop, source files such as `.ts` and `.rs` open as text in TextEdit on macOS or Notepad on Windows. Other documents such as `.txt` and `.md` open in their default app. Browser preview downloads documents.
- Text extraction runs locally for text-based PDFs, DOCX, XLSX, Markdown, plain text and supported source files. Scanned documents need a text layer. Extraction limits are 128 MiB per file, 256 MiB expanded Office content and 32 MiB of extracted text. Files without extracted text remain searchable by name. The desktop app loads text on demand for page matches and visible result previews.
- **Re-index Knowledge Base** rereads supported documents and rebuilds local passages and full-text search without an API key. Reindexing, restoring a backup or changing the embedding model clears cached vectors. Lumen rebuilds them incrementally when semantic search is enabled. Restoring keeps the local semantic search preference. **Test Connection** checks the configured OpenRouter key without sending workspace content.
- After you open a document from PetalDeck and save it in another app, returning to PetalDeck checks the managed copy’s size and modification time. Choose **Refresh index** to reread that file for every card using it. With semantic search enabled, changed passages in scope can incur embedding charges. For changes made while PetalDeck was closed, use **Re-index Knowledge Base**.
- **Export Vault (.zip)** saves a snapshot in `backups/`. Choose **Show in folder** and copy the ZIP to a separate location. A missing managed file stops export and identifies the affected file. The API key is excluded by default. Enabling **Include API key** stores it in plain text in the ZIP. Backups contain the database, including conversations, indexed text and any cached vectors. The last open page is a device preference and stays on this device. Refresh externally edited documents before exporting.
- **Import Vault (.zip)** accepts a local backup, **Choose ZIP**, a dropped ZIP or a full path. For ZIPs over 256 MiB on macOS or Windows, use **Choose ZIP** or paste the path. Check the filename or path in the confirmation before replacing the current workspace. Backups without a key preserve the local key. The archive limit is 32 GiB expanded and 100,000 entries. Compatible older backups use local defaults for missing optional fields and rebuild the search index on restore.

## Development

Install Node.js 22 or newer, Rust stable and the Tauri desktop prerequisites. Run `npm ci`, then `npm run tauri dev` for the desktop app or `npm run dev` for browser preview.

```sh
npx tsc --noEmit
npm run build
npm run test:ui
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

After building the frontend, run `npx playwright install chromium webkit` and `npm run test:ui` for isolated production-preview tests. Set `CHROME_CHANNEL=chrome` to use an installed Google Chrome for the Chromium suite.

For focused interaction checks, `npm run test:motion` builds and runs the motion scenarios in both engines. See the [motion patterns](docs/MOTION.md), [QA checklist](docs/QA.md) and [project handoff](docs/HANDOFF.md).

## Releases

The [release workflow](.github/workflows/release.yml) builds universal macOS and x64 Windows installers on version tags such as `v0.2.0`. Configure the repository variable `TAURI_SIGNING_PUBLIC_KEY` and the secrets `TAURI_SIGNING_PRIVATE_KEY` and, for password-protected keys, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep the same key pair across releases. The workflow verifies the updater manifest before publishing. Tauri signatures protect updater artifacts. Apple notarization and Windows Authenticode require separate certificates.

Builds without an embedded signing public key skip update checks. Configured builds check GitHub Releases on startup. Choose **Update available** to download in the background while you work. You can cancel or retry. The app holds the verified download in memory for this session. Finish any ongoing work and choose **Restart to update** when ready. If saving fails, the app stays open. Retry the save and choose restart again.
