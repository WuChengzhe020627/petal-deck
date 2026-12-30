# PetalDeck handoff

## Start a new session

Read [AGENT.md](../AGENT.md), [SPEC.md](../SPEC.md) and [README.md](../README.md) first. Check `git status -sb`, `git log -3 --oneline` and the user's latest request. The working tree and the actual workflow for the current commit determine delivery status.

PetalDeck is a local-first Tauri desktop workspace for Windows and macOS. The three milestones, bilingual interface and interaction refinements are in the same app. Keep the Sakura Porcelain palette, the concentric floating islands and the existing shell. Product copy lives in the two locale files. Keep model names, paths and user data as supplied. Use the repository's own [motion guide](MOTION.md) and [review checklist](QA.md).

## Where to look

| Concern | Entry points and invariants |
| --- | --- |
| Launch location | `src/lib/lastPage.ts`, `App.tsx`. Remember IDs only on this device. Reject a stale page owner. Start new profiles in English, keep reading and editing separate, and leave Lumen closed on launch. |
| Live edits and saves | `src/App.tsx`, `src/lib/saveQueue.ts`, `src/lib/storage.ts`. Read the latest in-memory card before accepting a change. Keep the serial save queue and transactional database writes. |
| Desktop lifecycle | `src-tauri/src/lib.rs`, `src-tauri/src/macos.rs`, `Topbar.tsx`, `CloseBehaviorModal.tsx`, `useUnsavedEdit.ts`. Keep native exit available during startup. Once ready, route Quit through the save queue and draft checks. Recheck the AppKit delegate when updating Tao. |
| Geometry and scrolling | `BentoGrid.tsx`, `MainCanvas.tsx`, `bentoLayout.ts`, `cardFade.ts`. Keep 12 columns, 20 px rows, reversible previews, collision checks and independent scroll regions. Distinguish pointer travel, wheel travel and automatic scrolling to reveal a card. Preserve the painted height when a drag interrupts a contraction. |
| Links, metrics and timeline | `EntryGrip.tsx`, `EntryList.tsx`, `TileList.tsx`, `tiles.ts`. Only the grip captures a pointer. Preserve the original root fields, optional `primaryIndex` and the IDs of entries in `additional`. A blank new link or metric is an editor draft. Timeline events retain their IDs in array order. |
| Matrix | `TableCard.tsx`, `TableOptions.tsx`, `TablePopover.tsx`, `useMatrixMotion.ts`, `tableStatus.ts`. Display Text, Option and Code while preserving persisted kinds `text`, `status` and `mono`. Preserve custom options, translations and color preferences. Use `EntryGrip` for whole rows. Reveal inserts between the sticky header and row tools. |
| Insertion and attachments | `EntryList.tsx`, `TileList.tsx`, `MediaCard.tsx`, `App.tsx`, `db/media.rs`. Insert at the intended neighbor, including under a handbook filter. Validate the optional media ID in the SQLite transaction. Keep file bytes on raw IPC. |
| Removing individual items | `useRemoval.tsx`, `TablePopover.tsx`, `FlowchartCard.tsx`. Tie each confirmation to the live record, selection and trigger. Default to Cancel. Cover pointer and keyboard removal, interruption and the last item. |
| External edits | `useOpenDocuments.ts`, `db/documents.rs`, `assetSearch.ts`. Check metadata for documents opened in this session. On explicit refresh, validate the version, update all owners in a transaction and invalidate stale search and citation caches. |
| Editing and search | `NoteCard.tsx`, `usePageFind.ts`, `workspaceSearch.ts`, `revealSearchResult.ts`, `assetSearch.ts`. Protect the caret, IME, rich marks and selection. Keep the displayed order and find targets consistent. |
| Multiword results | `workspaceSearch.ts`, `useIndexedMatches.ts`, `db/index.rs`. Keep literal matches ahead of matches across fields. Count exact occurrences only on the current page. Preserve lazy loading of native document excerpts. |
| Lumen and models | `useLumen.ts`, `LumenRail.tsx`, `useChatDrafts.ts`, `RecentChats.tsx`, `MorphingModelPicker.tsx`, `FilterOption.tsx`. Keep private context scoped, model search local until requested, and web search opt-in. Keep the editor mounted on collapse. Park unsent drafts only in memory. Test quit, restore and switching sessions. |
| Retrieval and cost | `lumenTerms.ts`, `knowledge.ts`, `db/{index,rag}.rs`. Keep page overviews read-only, bounded and disclosed in the composer. Share compatible work in `EmbeddingBatches`. Keep cached vectors on opt-out and invalidate pending writes on consent or key changes. Guard follow-up batches against scope changes in `useLumen.ts`. Test pending passages across Spaces with local vectors and mocked HTTP. Keep both paths independent of workspace planning. |
| Proposals and retrieval | `staging.ts`, `StagingPreview.tsx`, `src-tauri/src/db/{chat,index,rag}.rs`. Validate live baselines and stored state. Require explicit Apply. Preserve nested IDs and unknown fields, use a transaction and invalidate stale citations in `knowledge.ts`. Reload a fresh workspace when another window has already applied an edit. |
| Review drafts | `usePlanDrafts.ts`, `WorkspacePlanView.tsx`, `OrganizationView.tsx`. Retain edited proposals in memory across chat switches. Compare the original message and saved revision before restoring. Never include the editor cache in prompts or backups. |
| Existing page organization | `pageOrganization.ts`, `pageLabels.ts`, `OrganizationPicker.tsx`, `OrganizationView.tsx`, `db/chat/{organization,paths}.rs`. Scope the picker to one Space. Keep source identities local, review paths and repeated names before moving, and commit only new folders, page locations and the decision. See [QA](QA.md#organizing-existing-pages). |
| Optional semantic grouping | `usePageGroups.ts`, `pageGroups.ts`, `db/rag/groups.rs`. Compare cached vectors in a read-only worker. Treat card titles and groups as separate, combinable opt-ins. Recheck the selection before sending temporary group numbers. Keep ordinary background indexing and retrieval separate. |
| Files and backup | `src-tauri/src/vault.rs`, `src-tauri/src/db/{extract,media}.rs`, `src/lib/assetTypes.json`. Keep the seven snapshot tables backward compatible. Use temporary test folders. Protect the API key and preserve binary IPC, asset previews and worker search. |
| Vault integrity | `VaultSettings.tsx`, `vault.rs`, `db/config_file.rs`. Export only tracked assets from the snapshot and surface missing files. Keep picker paths in native import, local consent on restore, and owner-only permissions on Unix. |

## Operating notes

- Run `npm run tauri dev` for desktop development. A Rust change can restart a live development window. Keep unfinished changes in a separate worktree when needed.
- On macOS, Tauri starts Vite on `127.0.0.1:1420`. Use a separate test identifier for native fixture work. Keep `~/Library/Application Support/com.petaldeck.app/` for the real workspace.
- Run `node scripts/macos-icons.mjs` after changing the logo or menu bar SVG. It regenerates the padded Dock icon and the 44 px template with the project CLI. Check both in a fresh process.
- Validate with the commands in [AGENT.md](../AGENT.md) and [QA](QA.md). CI checks TypeScript, the production build, Rust tests, formatting and Clippy on Windows and macOS. Both run staging and localization tests. macOS also runs Chromium and WebKit on the production preview. Match the workflow to the pushed SHA and inspect failed job annotations before retrying.
- Update downloads and explicit restart are separate. Updater signing and OS distribution credentials are separate release tasks. Keep private keys and their passwords out of Git, logs, handoffs and ordinary vault backups.
- For a new machine, clone the repository and install the native toolchain and dependencies. Move personal data via a verified vault backup. Keep the original device and its backup until the restored workspace and attachments have been checked.
