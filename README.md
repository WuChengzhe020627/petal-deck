# PetalDeck

PetalDeck is a local-first desktop knowledge workspace built with Tauri, React and SQLite. Each Space contains Pages with a free-placement, 12-column card grid.

## Working with cards

Choose **Card** to add a rich note, matrix, media vault, directory, flowchart, timeline, accordion handbook, metric or bookmark. Use **Edit** to arrange and change cards. **Done** returns to reading. In a flowchart, double-click open space to add a node, drag between handles to connect nodes, and select a node or connection to edit it.

Press **Cmd/Ctrl+F** to search locally. **Enter** and **Shift+Enter** cycle through page matches. Use the arrow keys and **Enter** to jump to another item in the workspace. **Escape** clears the search. Search temporarily reveals matching collapsed entries, citations, hidden titles and document excerpts.

## Local data

The desktop app keeps `petal.db`, `files/`, `config.json` and `backups/` in the app data folder. Open it from **Settings → Data Folder**. Browser preview uses separate browser storage and keeps the API key in memory only.

- Drop files into a media card in Edit mode or paste a full path with **Add files**. Text extraction runs locally for text-based PDFs, DOCX, XLSX, Markdown and plain text. Scanned documents need a text layer. Extraction limits are 128 MiB per file, 256 MiB expanded Office content and 32 MiB of extracted text. If extraction fails, the file remains available by name.
- **Re-index Knowledge Base** rereads supported documents and rebuilds local full-text search. No API key is needed. **Test Connection** checks the configured OpenRouter key without sending workspace content.
- **Export Vault (.zip)** saves a snapshot in `backups/`. The API key is excluded by default. Enabling **Include API key** stores it in plain text in the ZIP.
- **Import Vault (.zip)** accepts a local backup, a dropped ZIP or a full path. Use a path for ZIPs over 256 MiB. Import replaces the current workspace after confirmation. Backups without a key preserve the local key. The archive limit is 32 GiB expanded and 100,000 entries.

## Development

Install Node.js 22 or newer, Rust stable and the Tauri desktop prerequisites. Run `npm ci`, then `npm run tauri dev` for the desktop app or `npm run dev` for browser preview.

```sh
npx tsc --noEmit
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

After building the frontend, run `npx playwright install chromium webkit` and `npm run test:ui` for isolated production-preview tests. Set `CHROME_CHANNEL=chrome` to use an installed Google Chrome for the Chromium suite.
