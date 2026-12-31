import { testFlowSize } from "./flowSize.mjs";
import {
  organizationFixture, testOrganization, testOrganizationConflict, testOrganizationNavigation, testOrganizationPrivacy,
  testSemanticGrouping, testHeadingAnchor, testGroupingRace, testGroupingOff, blankPages, testGroupedTitles, testDuplicateMoves,
} from "./organization.mjs";
import {
  testWorkspacePlan, testPlanKeyboard, testPlanAppend, testPlanGuard, testPlanReplay, testPlanFolderChoice, testPlanFolderRestore,
  testPlanSubfolders, testPlanSubfolderConflict, testReviewRevision,
} from "./workspacePlan.mjs";
import { testMediaZoom } from "./mediaZoom.mjs";
import { testPageFolders } from "./pageFolders.mjs";
import { testMatrixSpan } from "./matrixSpan.mjs";
import { testPasteClipboard, testSafeClipboard } from "./pasteClipboard.mjs";
import { testDeferredMath, testNoteSlash } from "./noteSlash.mjs";
import { testNoteTable, testWideTable } from "./noteTable.mjs";
import { testInterruptedHandbook, testLongBranch, testSmallTableMenu } from "./interruptedMotion.mjs";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import { testAppendCards, testBento, testGridMigration, testHorizontalScroll, testResizeMotion } from "./bento.mjs";
import { testLumenLoading, testMissingLumen, testLiveMotion, testRails, testNarrowCanvas } from "./rails.mjs";
import { testPalette, testPanels } from "./panels.mjs";
import { testNote, testTypedTasks } from "./note.mjs";
import { testDesktopStartup, testDesktopExitFailures, testDraftExit, testExitEditing, testMacQuit, testStaleModule } from "./desktopStartup.mjs";
import { testLumenCjk } from "./cjk.mjs";
import { testDirectory, testEntryRemoval } from "./directory.mjs";
import { testWindowControls } from "./windowControls.mjs";
import { testNativeVault } from "./vault.mjs";
import { testOpenDocuments } from "./openDocuments.mjs";
import { overviewFixture, testIndexNavigation, testPageOverview, testQuickSummary, testReplacedPassage, testSharedIndex } from "./lumenScope.mjs";
import { testLastPage, withNestedPage } from "./lastPage.mjs";
import { testAttachmentBatch, testDesktopLumen, testIndexProgress, testVaultDuringChat, testWindowsPicker } from "./lumenDesktop.mjs";
import { testComposerMotion } from "./composerMotion.mjs";
import { testCanvasMotion } from "./canvasMotion.mjs";
import { testPolish, testSettingsMotion } from "./polish.mjs";
import { testLumenFollowup, testLumenStopEdit, testLumenPaused, testSessionDrafts } from "./lumenFollowup.mjs";
import { testLumenWeb } from "./lumenWeb.mjs";
import { testLegacyScope, testLumenTextEdges, testPortableSources } from "./lumenBoundaries.mjs";
import { testRichNotes } from "./richNotes.mjs";
import { testStreamMarkdown } from "./streamMarkdown.mjs";
import { testUpdater } from "./update.mjs";
import { testEditGeometry } from "./editGeometry.mjs";
import { testMultiEntries } from "./multiEntries.mjs";
import { testMatrixOptions } from "./matrixOptions.mjs";
import { testDragScroll, testResizeScroll } from "./resizeScroll.mjs";
import { testFlowInsertion, testFlowMotion, testRepeatedPlacement } from "./flowMotion.mjs";
import { testEntryOrdering } from "./entryOrdering.mjs";
import { testCompactTiles, testWideColumn } from "./narrowCards.mjs";
import { testPanelContinuity } from "./panelContinuity.mjs";
import { historyFixture, testMenuContinuity } from "./menuContinuity.mjs";
import { testRankedSearch, testSearchDuringResize, testSearchMotion, testSettingsRequests } from "./searchMotion.mjs";
import { testDenseFind } from "./denseFind.mjs";
import { testMatrixContinuity } from "./matrixContinuity.mjs";
import { testListInsert, testMatrixInsert, testNarrowMatrix } from "./insertion.mjs";
import { testLanguage, testRewrite } from "./m31.mjs";
import { testCitationVersions, testLumen, testLumenStaging, testLumenConflict, testLumenRecovery, testLumenRetry, testStageReplay } from "./lumen.mjs";
import { mediaFixture, testAssetSearch, testBrowserMedia, testMedia, testMediaFeedback, testMediaRemoval, testZipPicker } from "./media.mjs";
import { testMultiwordAssets, testMultiwordSearch } from "./multiwordSearch.mjs";

let server;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
});
after(() => server?.close());

function workspace() {
  const data = {
    note: { html: "<p>文<strong>本</strong>，文本</p>" },
    directory: { entries: [{ id: "d", primary: "文本", secondary: "文本" }] },
    table: {
      columns: [{ id: "k", label: "文本", kind: "text" }],
      rows: [{ id: "r", cells: { k: "文本" } }],
    },
    media: {
      items: [
        {
          id: "file",
          name: "example.txt",
          mimeType: "text/plain",
          sizeBytes: 13,
          previewUrl: "data:text/plain;base64," + Buffer.from("文本 文本").toString("base64"),
        },
      ],
    },
    flowchart: {
      nodes: [
        { id: "a", x: 0, y: 0, label: "文本", tint: "rose" },
        { id: "b", x: 220, y: 0, label: "End", tint: "white" },
      ],
      edges: [
        { id: "e", source: "a", target: "b", label: "文本", dashed: true, bidirectional: true },
      ],
    },
    timeline: {
      events: [
        { id: "t1", title: "Event", date: "2026", detail: "First" },
        { id: "t2", title: "文本", date: "2027", detail: "文本" },
      ],
    },
    accordion: {
      entries: [{ id: "h", title: "文本", category: "Work", detail: "文本 300ms", source: "" }],
    },
    metric: { value: "42%", label: "文本", caption: "Weekly", citation: "文本" },
    bookmark: { title: "文本", url: "https://example.org", note: "文本" },
  };
  const cards = Object.entries(data).map(([type, content], i) => ({
    id: type,
    type,
    data: content,
    pageId: "p",
    title: type,
    showTitle: true,
    tint: "white",
    x: (i % 2) * 6,
    y: Math.floor(i / 2) * 6,
    w: 6,
    h: 6,
    createdAt: 1,
    updatedAt: 1,
  }));
  cards.push({
    ...cards[0],
    id: "elsewhere",
    pageId: "q",
    title: "Hidden",
    showTitle: false,
    data: { html: "<p>Another space</p>" },
  });
  return {
    spaces: [
      { id: "s", name: "Home", accent: "plum", orderIndex: 0 },
      { id: "t", name: "Other", accent: "rose", orderIndex: 1 },
    ],
    pages: [
      { id: "p", title: "Board", spaceId: "s", orderIndex: 0 },
      { id: "q", title: "Remote", spaceId: "t", orderIndex: 0 },
    ],
    cards,
  };
}

for (const engine of [chromium, webkit]) {
  describe(engine.name(), () => {
    let browser;
    before(async () => {
      browser = await engine.launch(
        engine === chromium ? { channel: process.env.CHROME_CHANNEL } : {},
      );
    });
    after(() => browser?.close());

    async function open(t, data, desktop = false) {
      const page = await browser.newPage({
        viewport: { width: 1000, height: 640 },
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      t.after(async () => {
        await page.close();
        assert.deepEqual(errors, []);
      });
      page.setDefaultTimeout(8000);
      // WebKit starts a new process for each isolated page. Allow a cold
      // boot without extending the timeout for any interactive control.
      page.setDefaultNavigationTimeout(30000);
      if (desktop) {
        await page.addInitScript((snap) => {
          window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
          window.__TAURI_INTERNALS__ = {
            metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
            transformCallback: () => 1,
            unregisterCallback() {},
            invoke: async (cmd, args) => {
              if (cmd === "load_workspace") return { assets: [], ...snap, dataDir: "/vault" };
              if (cmd === "load_asset_text") {
                (window.assetReads ??= []).push(args.assetId);
                const body = args.assetId === "a"
                  ? "A".repeat(2 * 1024 * 1024) + " one Needle\n \tcase " + "needle case ".repeat(510) + "LAST Needle Case"
                  : "remote document content";
                return new TextEncoder().encode(body).buffer;
              }
              if (cmd === "search_cards") {
                if (args.query.toLowerCase().startsWith("needle")) return ["media", "duplicate"];
                if (args.query === "remote document") return ["other"];
                return [];
              }
              if (cmd === "export_vault") {
                window.exportOptions = args;
                return new Promise((resolve) => { window.finishExport = resolve; });
              }
              if (cmd.startsWith("plugin:")) return 1;
              throw new Error(cmd);
            },
          };
        }, {
          ...data,
          // The desktop command returns already migrated rows.
          cards: data.cards.map((c) => ({ ...c, y: c.y * 3, h: c.h * 3 })),
        });
      } else if (data) {
        await page.addInitScript((snap) => {
          if (!localStorage.getItem("petaldeck.workspace.v1")) {
            localStorage.setItem("petaldeck.workspace.v1", JSON.stringify(snap));
          }
        }, data);
      }
      await page.route("https://openrouter.ai/**", (route) =>
        route.fulfill({
          json: { data: route.request().url().endsWith("/key") ? { usage: 0 } : [] },
        }),
      );
      await page.goto(server.resolvedUrls.local[0]);
      await page.locator(".petal-prosemirror").first().waitFor({ timeout: 30000 });
      return page;
    }

    test("flowchart keeps its view through editing, wrapping and manual inspection", async (t) => {
      const data = workspace();
      const diagram = data.cards.find((c) => c.type === "flowchart");
      // A narrow saved card wraps its toolbar when selecting a node or edge.
      data.cards = [data.cards[0], { ...diagram, x: 6, y: 0, w: 4, h: 8 }];
      const page = await open(t, data);
      const plot = page.locator(".react-flow");
      const view = page.locator(".react-flow__viewport");
      const button = (name) => page.getByRole("button", { name, exact: true });
      const zoomChanged = (previous) => page.waitForFunction((value) => {
        const el = document.querySelector(".react-flow__viewport");
        return new DOMMatrix(getComputedStyle(el).transform).a !== value;
      }, previous);
      const transform = () => view.evaluate(async (el) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const { a, e, f } = new DOMMatrix(getComputedStyle(el).transform);
        return { zoom: a, x: e, y: f };
      });
      await plot.locator(".react-flow__node").first().waitFor();
      await zoomChanged(1);
      const initial = await transform();
      await button("Edit").click();
      await button("Add node").waitFor();
      assert.deepEqual(await transform(), initial);
      const height = (await plot.boundingBox()).height;
      await plot.locator(".react-flow__node").first().click();
      await page.getByRole("textbox", { name: "Node label" }).waitFor();
      assert.deepEqual(await transform(), initial);
      assert.ok((await plot.boundingBox()).height < height);
      await plot.locator(".react-flow__edgelabel-renderer [data-find-text]").click();
      await page.getByRole("textbox", { name: "Edge label" }).waitFor();
      assert.deepEqual(await transform(), initial);
      await button("Done").click();
      assert.deepEqual(await transform(), initial);

      await button("Zoom in").click();
      const zoomed = await transform();
      assert.ok(zoomed.zoom > initial.zoom);
      await page.setViewportSize({ width: 1200, height: 640 });
      assert.deepEqual(await transform(), zoomed);
      await button("Fit to view").click();
      await zoomChanged(zoomed.zoom);
      const fitted = await transform();
      await page.setViewportSize({ width: 1000, height: 640 });
      await zoomChanged(fitted.zoom);
      assert.deepEqual(await transform(), initial);

      const box = await plot.boundingBox();
      await page.mouse.move(box.x + 24, box.y + 30);
      await page.mouse.down();
      await page.mouse.move(box.x + 54, box.y + 50, { steps: 4 });
      await page.mouse.up();
      const panned = await transform();
      assert.ok(panned.x > initial.x + 20);
      await button("Edit").click();
      assert.deepEqual(await transform(), panned);
      await button("Done").click();
      await page.setViewportSize({ width: 1200, height: 640 });
      assert.deepEqual(await transform(), panned);
      const search = page.getByRole("combobox").first();
      await search.fill("End");
      await zoomChanged(panned.zoom);
      await search.press("Escape");
      assert.deepEqual(await transform(), panned);
      await button("Edit").click();
      await button("Add node").click();
      await plot.locator(".react-flow__node").nth(2).waitFor();
      assert.equal((await transform()).zoom, panned.zoom);
    });

    test("desktop startup recovers a missing app module and drains writes before quit", async (t) =>
      testDesktopStartup(t, browser, server.resolvedUrls.local[0], workspace()));
    test("desktop exit keeps unsaved changes until the user retries or confirms", async (t) =>
      testDesktopExitFailures(t, browser, server.resolvedUrls.local[0], workspace()));
    test("desktop quit warns about unsent drafts and minimize keeps them alive", async t =>
      testDraftExit(t, browser, server.resolvedUrls.local[0], workspace()));
    test("[motion] macOS quit keeps drafts and traps focus above a media preview", async t =>
      testMacQuit(t, browser, server.resolvedUrls.local[0], workspace()));
    test("desktop quit saves active renames and protects unconfirmed formulas", async t =>
      testExitEditing(t, browser, server.resolvedUrls.local[0], workspace()));
    test("Windows titlebar keeps drag and minimize available during modal work without bypassing close", async t =>
      testWindowControls(t, browser, server.resolvedUrls.local[0], workspace()));
    test("[motion] removing a directory, timeline or handbook entry protects nonempty content", async t =>
      testEntryRemoval(await open(t, workspace())));
    test("desktop vault reads and exports keep Lumen streaming and make restore cancelable", async t =>
      testVaultDuringChat(await open(t, workspace(), true)));
    if (engine === chromium) {
      test("Vite startup Retry refreshes a stale storage export", () => testStaleModule(browser));
    }
    test("desktop Lumen uses raw IPC, scoped semantic indexing and fallback", async (t) =>
      testDesktopLumen(await open(t, workspace(), true)));
    test("[motion] Lumen page overviews use bounded read-only excerpts without broadening unrelated turns", async t =>
      testPageOverview(await open(t, overviewFixture(workspace()))));
    test("Lumen quick summaries ignore matching file bodies and keep hidden titles out of citations", async t => {
      const data = overviewFixture(workspace());
      data.config = { aiPanelWidth: 300 };
      data.cards.find(c => c.id === "card3").title = "長".repeat(90);
      const gallery = data.cards.find(c => c.type === "media");
      gallery.showTitle = false;
      gallery.title = "private gallery";
      gallery.data.items[0].previewUrl = "data:text/plain;base64," + Buffer.from("page summary private file").toString("base64");
      await testQuickSummary(await open(t, data));
    });
    test("desktop Lumen shares an in-flight passage batch across edits and a question", async t =>
      testSharedIndex(await open(t, { ...workspace(), config: {
        openrouterApiKey: "mock-only-secret", semanticSearch: true, embeddingModel: "qwen/qwen3-embedding-8b",
      } }, true)));
    test("desktop Lumen retires further indexing on navigation while the original question finishes", async t => {
      const data = workspace();
      data.config = { openrouterApiKey: "mock-only-secret", semanticSearch: true, embeddingModel: "test/model" };
      data.pages.push({ id: "next", title: "Next page", spaceId: "s", orderIndex: 1 });
      await testIndexNavigation(await open(t, data, true));
    });
    for (const [nextId, expected] of [
      ["9:new", "indexes replacement text"],
      ["9:old", "never resubmits unchanged text on rejection"],
      ["10:new", "stops on a different index generation"],
    ]) {
      test("desktop Lumen " + expected + " after a slow embedding", async t =>
        testReplacedPassage(await open(t, { ...workspace(), config: {
          openrouterApiKey: "mock-only-secret", semanticSearch: true, embeddingModel: "test/model",
        } }, true), nextId));
    }
    test("desktop Lumen stops background embedding requests on a rejected batch", async (t) =>
      testIndexProgress(await open(t, { ...workspace(), config: {
        openrouterApiKey: "mock-only-secret", semanticSearch: true, embeddingModel: "test/model",
      } }, true)));
    test("background update waits for a clean, explicit restart", async (t) =>
      testUpdater(await open(t, workspace())));
    test("[motion] Note table merging, splitting and column sizing survive reload", async (t) =>
      testNoteTable(await open(t, workspace())));
    test("[motion] Short Note table menu keeps both removal choices visible and reachable", async t => {
      const data = workspace();
      const html = "<table><tbody><tr><th>Group</th><th>Cost</th></tr>" +
        "<tr><td>Tea</td><td>10</td></tr><tr><td>Milk</td><td>20</td></tr></tbody></table>";
      data.cards = [{ ...data.cards[0], y: 3, w: 12, data: { html } }];
      await testSmallTableMenu(await open(t, data));
    });
    test("[motion] Interrupted handbook filters leave entries free to grow", async t => {
      const data = workspace();
      const entries = Array.from({ length: 6 }, (_, i) => ({
        id: "item" + i, title: "Entry " + i, category: i % 2 ? "Home" : "Work",
        detail: "First line\nSecond line " + "with some detail ".repeat(5), source: "",
      }));
      data.cards = [data.cards[0], { ...data.cards.find(c => c.type === "accordion"), y: 0, x: 6, h: 10, data: { entries } }];
      await testInterruptedHandbook(await open(t, data));
    });
    test("[motion] Search reveals the last page of a deep and long branch", async t => {
      const data = workspace();
      data.cards = [data.cards[0]];
      data.spaces[0].folders = Array.from({ length: 22 }, (_, i) => ({
        id: "f" + i, name: "Shelf " + i, parentId: i ? "f" + (i - 1) : undefined,
      }));
      data.pages.push(...Array.from({ length: 135 }, (_, i) => ({
        id: "nested" + i, title: i === 134 ? "Lighthouse" : "Entry " + i,
        folderId: "f21", spaceId: "s", orderIndex: i + 1,
      })));
      await testLongBranch(await open(t, data));
    });
    test("[motion] Note slash commands insert tables and editable formulas", async (t) =>
      testNoteSlash(await open(t, workspace())));
    test("Note formulas keep the latest edit while the local typesetter loads", async (t) =>
      testDeferredMath(await open(t, workspace())));
    test("[motion] Note clipboard handles Markdown and rendered equations", async (t) =>
      testPasteClipboard(await open(t, workspace())));
    test("[motion] clipboard waits for a safe cut and pastes through matrix and Lumen handlers", async (t) =>
      testSafeClipboard(await open(t, workspace())));
    test("[motion] Matrix column widths and vertical merges retain values", async (t) =>
      testMatrixSpan(await open(t, workspace())));
    test("[motion] Nested page folders, sorting and search preserve the tree", async (t) =>
      testPageFolders(await open(t, workspace())));
    test("[motion] Flowchart resizing persists and respects the viewport", async (t) =>
      testFlowSize(await open(t, workspace())));
    test("[motion] double-click placement clears measured flowchart nodes at the current zoom", async t => {
      const data = workspace();
      const flow = data.cards.find(c => c.type === "flowchart");
      Object.assign(flow.data.nodes[1], { width: 160, label: "A final step with several lines of text to wrap" });
      data.cards = [{ ...flow, w: 12, h: 8, y: 0 }, { ...data.cards[0], y: 9 }];
      await testFlowInsertion(await open(t, data));
    });
    test("[motion] wide note tables reveal off-screen columns through rail, focus and preview changes", async t =>
      testWideTable(await open(t, workspace())));
    test("[motion] repeated placement uses visible flowchart gaps before panning", async t => {
      const data = workspace();
      const flow = data.cards.find(c => c.type === "flowchart");
      for (const node of flow.data.nodes) Object.assign(node, { width: 160, height: 65 });
      flow.data.edges = [];
      data.cards = [{ ...flow, x: 0, y: 0, w: 12, h: 8 }, { ...data.cards[0], y: 9 }];
      await testRepeatedPlacement(await open(t, data));
    });
    test("[motion] Media viewer zoom and panning leave the source intact", async (t) =>
      testMediaZoom(await open(t, workspace())));
    test("[motion] Edit, focus and Done keep reading geometry across all nine card types", async (t) =>
      testEditGeometry(await open(t, workspace())));
    test("[motion] multiple links, metrics and timeline insertion survive edits", async (t) =>
      testMultiEntries(await open(t, workspace())));
    test("[motion] matrix options and animated column moves preserve cell identities", async (t) =>
      testMatrixOptions(await open(t, workspace())));
    test("[motion] resizing at the bottom scrolls the canvas and supports wheel input", async (t) =>
      testResizeScroll(await open(t, workspace())));
    test("[motion] whole-card dragging follows the foot and both grips ease back on release", async (t) =>
      testDragScroll(await open(t, workspace())));
    test("[motion] flowchart resize stays stable and removal fades without delayed writes", async (t) =>
      testFlowMotion(await open(t, workspace())));
    test("[motion] entry order follows pointer and keyboard without saving drafts", async (t) =>
      testEntryOrdering(await open(t, workspace())));
    test("[motion] compact tiles keep confirmation controls inside each entry", async (t) =>
      testCompactTiles(await open(t, workspace())));
    test("[motion] wide matrix columns reveal focused controls and follow keyboard resizing", async (t) =>
      testWideColumn(await open(t, workspace())));
    test("[motion] note focus, model filtering and switching keep their anchors", async (t) =>
      testPanelContinuity(await open(t, workspace())));
    test("[motion] workspace files, Recent and chat models retain focus and scroll on cancel", async (t) =>
      testMenuContinuity(await open(t, historyFixture(workspace()))));
    test("[motion] search during diagram measurement releases removed category bars", async (t) =>
      testSearchDuringResize(await open(t, workspace())));
    test("[motion] search tools expand in sync and navigation uses the latest input", async (t) => {
      const data = workspace();
      const note = { ...data.cards[0], data: { html: "<p>orbit or coral</p>" } };
      data.cards = [note, ...Array.from({ length: 32 }, (_, i) => ({
        ...note, id: "remote-" + i, pageId: "q", title: "Orbit " + i,
        data: { html: "<p>Remote " + i + "</p>" }, y: i * 6,
      }))];
      await testSearchMotion(await open(t, data));
    });
    test("[motion] late search and model rankings preserve selection beyond the first screen", async (t) => {
      const data = workspace();
      data.pages.push({ id: "g", spaceId: "t", title: "Chosen", orderIndex: 1 });
      data.cards = [data.cards[0], ...Array.from({ length: 120 }, (_, i) => ({
        ...data.cards[0], id: "gem" + i, pageId: i ? "q" : "g", title: "Quartz " + i, y: i * 6,
      }))];
      await testRankedSearch(await open(t, data, true));
    });
    test("[motion] matrix menus, types, selections and confirmed removal remain continuous", async (t) =>
      testMatrixContinuity(await open(t, workspace())));
    test("[motion] matrix insertion and row reordering preserve complete records", async (t) =>
      testMatrixInsert(await open(t, workspace())));
    test("[motion] list insertion anchors drafts and respects hidden guide categories", async (t) =>
      testListInsert(await open(t, workspace())));
    test("[motion] narrow matrix controls, drop targets and validation stay visible", async (t) =>
      testNarrowMatrix(await open(t, workspace())));
    test("language changes preserve drafts, localize search and persist across reload", async (t) =>
      testLanguage(await open(t, workspace())));
    test("Lumen rewrites marked text and confirms exact deletions after reload", async (t) =>
      testRewrite(open, t, workspace()));
    test("Lumen retrieves Chinese terms and relevant long-document excerpts", async (t) =>
      testLumenCjk(open, t, workspace()));
    test("directory roles survive preview, copy, editing and search", async (t) =>
      testDirectory(await open(t, workspace())));
    test("[motion] Porcelain page edges, space confirmation and stable language controls", async (t) => {
      const data = workspace();
      for (let i = 1; i <= 20; i++) {
        data.pages.push({ id: "p" + i, title: "Long page title for the bottom of the list " + i,
          spaceId: "s", orderIndex: i });
      }
      await testPolish(await open(t, data));
    });
    test("[motion] Lumen file chooser, steady logo and expandable draft", async (t) =>
      testComposerMotion(await open(t, workspace())));
    test("Windows native Lumen picker preserves drafts and handles raw attachments", async (t) =>
      testWindowsPicker(await open(t, workspace(), true)));
    test("Lumen rejects a failed selection as a batch and keeps the earlier draft", async t =>
      testAttachmentBatch(await open(t, workspace())));
    test("[motion] Settings collapse follows scroll and both model lists animate live matches", async (t) =>
      testSettingsMotion(await open(t, workspace(), true)));
    test("[motion] Settings keep only current key checks and valid model choices during refresh", async (t) =>
      testSettingsRequests(await open(t, workspace())));
    test("[motion] Canvas transitions, cancellation and bottom-card removal", async (t) =>
      testCanvasMotion(await open(t, workspace())));
    function planningWorkspace() {
      const data = workspace();
      data.spaces = data.spaces.map(s => ({ ...s, createdAt: 1, updatedAt: 1 }));
      return data;
    }
    function groupingWorkspace() {
      const data = organizationFixture(planningWorkspace());
      data.config = { semanticSearch: true, embeddingModel: "private/embedding" };
      return data;
    }
    test("[motion] Semantic grouping previews local coverage and shares only titles and group numbers", async (t) =>
      testSemanticGrouping(await open(t, groupingWorkspace(), true)));
    test("[motion] Card headings keep the current row in view midway through a 100-page batch", async t => {
      const data = organizationFixture(planningWorkspace(), 100);
      data.cards = data.pages.map((p, i) => ({
        ...data.cards[0], id: "note-" + i, pageId: p.id, title: "Card heading " + i,
      }));
      await testHeadingAnchor(await open(t, data, true));
    });
    test("Semantic grouping ignores stale reads, falls back without groups and checks consent again before sending", async (t) =>
      testGroupingRace(await open(t, groupingWorkspace(), true)));
    test("Semantic grouping respects disabled indexing without changing the title-only request", async (t) =>
      testGroupingOff(await open(t, organizationFixture(planningWorkspace()), true)));
    test("Semantic grouping combines reviewed card titles with groups for same-named pages", async (t) =>
      testGroupedTitles(await open(t, blankPages(groupingWorkspace()), true)));
    test("Workspace organization moves duplicate titles as distinct pages and keeps local labels private", async (t) =>
      testDuplicateMoves(await open(t, blankPages(organizationFixture(planningWorkspace())))));
    test("[motion] Workspace organization reviews individual and group destinations before moving existing pages", async (t) =>
      testOrganization(await open(t, organizationFixture(planningWorkspace()))));
    test("Workspace organization catches live and stored conflicts, preserves edits and discards", async (t) =>
      testOrganizationConflict(await open(t, organizationFixture(planningWorkspace()))));
    test("Workspace organization stays in its source Space and updates existing citation paths", async (t) =>
      testOrganizationNavigation(await open(t, organizationFixture(planningWorkspace()))));
    test("Workspace organization limits private inputs, requires consent and fails closed on malformed groups", async (t) =>
      testOrganizationPrivacy(await open(t, organizationFixture(planningWorkspace(), 108))));
    test("Workspace plan keeps keyboard focus through limits, removing a page and canceling discard", async t =>
      testPlanKeyboard(await open(t, planningWorkspace())));
    test("[motion] Workspace plan edits, pauses and previews before creating a Space", async (t) =>
      testWorkspacePlan(await open(t, planningWorkspace())));
    test("Workspace plan appends pages and folders atomically", async (t) =>
      testPlanAppend(await open(t, planningWorkspace())));
    test("Workspace plan checks budgets, ownership and discard", async (t) =>
      testPlanGuard(await open(t, planningWorkspace())));
    test("Workspace plan honors an earlier application in another window", async (t) =>
      testPlanReplay(await open(t, planningWorkspace())));
    test("Workspace plan draft never overwrites a newer revision on chat switch", async t =>
      testReviewRevision(await open(t, planningWorkspace())));
    function folderWorkspace() {
      const data = planningWorkspace();
      data.spaces[0].folders = [
        { id: "lab", name: "Private / Lab" }, { id: "branch", parentId: "lab", name: "Spring" },
        { id: "logs", name: "Logs" }, { id: "other-branch", parentId: "logs", name: "Spring" },
        { id: "one", name: "Repeat" }, { id: "two", name: "Repeat" },
        { id: "literal", name: "Repeat · 1" }, { id: "ambiguous", name: "Top level" },
        { id: "archive", name: "Long notes on the history and principles of optics ".repeat(3).trim() },
        { id: "leaf", name: "Lenses", parentId: "archive" },
        ...Array.from({ length: 80 }, (_, n) => ({ id: "f-" + n, name: "Shelf " + n })),
      ];
      data.spaces[1].folders = [{ id: "foreign", name: "Other Space only" }];
      data.pages.push({ id: "earlier", title: "Kept", folderId: "branch", spaceId: "s", orderIndex: 1 });
      return data;
    }
    test("[motion] Workspace plan chooses a local folder, shares it and retargets without regenerating", async (t) =>
      testPlanFolderChoice(await open(t, folderWorkspace())));
    test("Workspace plan requires a fresh selection after a folder changes", async (t) =>
      testPlanFolderRestore(await open(t, folderWorkspace())));
    function subfolderWorkspace() {
      const data = folderWorkspace();
      data.spaces[0].folders.push({ id: "filed", name: "Filed", parentId: "branch" });
      for (let i = 1; i <= 64; i++) {
        data.spaces[0].folders.push({ id: "d" + i, name: "Depth" + i, parentId: i > 1 ? "d" + (i - 1) : undefined });
      }
      return data;
    }
    test("[motion] Workspace subfolders expand, undo and reparent generated pages locally", async (t) =>
      testPlanSubfolders(await open(t, subfolderWorkspace())));
    test("Workspace subfolders reject concurrent names and preserve generated cards", async (t) =>
      testPlanSubfolderConflict(await open(t, subfolderWorkspace())));
    test("Lumen Markdown notes preserve the preview through Apply, editing and reload", async (t) =>
      testRichNotes(await open(t, workspace())));
    test("[motion] Lumen stabilizes streaming Markdown, math and citations", async (t) =>
      testStreamMarkdown(await open(t, workspace())));
    test("Lumen keeps unknown legacy scopes out of both request histories", async t => testLegacyScope(open, t, workspace()));
    test("Lumen keeps portable citations across a vault move, not a changed file", async t => testPortableSources(open, t, workspace()));
    test("Lumen truncates titles, citations and request history without splitting ideographs", async t => testLumenTextEdges(open, t, workspace()));
    test("Lumen citation versions survive cosmetic edits and reject stale evidence after reload", async (t) => {
      const data = workspace();
      data.cards = [{ ...data.cards[0], data: { html: "<p>Quartz archive</p>" } }];
      await testCitationVersions(await open(t, data));
    });
    test("Lumen streams, stops, isolates scope, jumps to citations and manages local history", async (t) => {
      const data = workspace();
      data.spaces[1].folders = [{ id: "shelf", name: "Shelf" }, { id: "box", name: "Box", parentId: "shelf" }];
      data.pages[1].folderId = "box";
      await testLumen(await open(t, data));
    });
    test("Lumen retries failed turns once and never attributes uncited sources", async (t) =>
      testLumenRetry(await open(t, workspace())));
    test("Lumen isolates drafts, files and stopped requests across chats in memory", async t =>
      testSessionDrafts(await open(t, workspace())));
    test("Lumen queues a single editable follow-up and keeps attachments separate", async (t) =>
      testLumenFollowup(await open(t, workspace())));
    test("Lumen can revise a stopped question without resending files or losing a draft", async (t) =>
      testLumenStopEdit(await open(t, workspace())));
    test("Lumen pauses queued drafts on failure, preview, page change and collapse", async (t) =>
      testLumenPaused(await open(t, workspace())));
    test("Lumen isolates web searches from private context and validates links", async (t) =>
      testLumenWeb(await open(t, workspace())));
    test("Lumen attachment, Apply, Discard and reload", async (t) =>
      testLumenStaging(await open(t, workspace())));
    test("Lumen refreshes committed cards instead of replaying an applied preview", async (t) =>
      testStageReplay(await open(t, workspace())));
    test("Lumen blocks overwrites during streaming and inside the save debounce", async (t) =>
      testLumenConflict(await open(t, workspace())));
    test("Lumen validates document sources and restores pending previews after a failed write", async (t) =>
      testLumenRecovery(await open(t, workspace())));
    test("[motion] reversible drag, edge snapping, Esc, resize and persistence", async (t) => testBento(await open(t)));
    test("[motion] adding cards uses free width on the final row and reveals each new card", async t => {
      const data = workspace();
      data.gridScale = 3;
      data.cards = [{ ...data.cards[0], w: 6, h: 21 }];
      await testAppendCards(await open(t, data));
    });
    test("[motion] horizontal canvas scrolling keeps drag and resize previews under the pointer", async t => {
      const data = workspace();
      data.config = { sidebarWidth: 340, aiPanelWidth: 540 };
      data.cards = [{ ...data.cards[0], w: 4, h: 5 }, { ...data.cards[1], y: 12 }];
      await testHorizontalScroll(await open(t, data));
    });
    test("[motion] corner resize follows the pointer and eases into the grid", async (t) => testResizeMotion(await open(t)));
    test("legacy grid preserves exact pixels on reload", async (t) => testGridMigration(await open(t, workspace())));
    test("[motion] sidebar motion and vertical page reveal", async (t) => testRails(await open(t)));
    test("[motion] OS settings switch live for rails and language without resetting drafts", async t =>
      testLiveMotion(await open(t, workspace())));
    test("[motion] Lumen opens while loading and retains its draft after reopening", async (t) =>
      testLumenLoading(await open(t, workspace())));
    test("[motion] Lumen protects the canvas on a missing module", async (t) =>
      testMissingLumen(await open(t, workspace())));
    test("[motion] wide saved panels leave room for the page at minimum window size", async (t) =>
      testNarrowCanvas(await open(t)));
    test("[motion] keyboard menus, rail widths and fullscreen clearance", async (t) => testPanels(await open(t)));
    test("pink presets and preserved legacy Space and card colors", async (t) => testPalette(await open(t)));
    test("caret menu, external note changes and undo", async (t) => testNote(await open(t)));
    test("typed Markdown task markers keep neighboring bullets, undo and readable checkbox names", async t => {
      const data = workspace();
      const html = "<p></p><ul><li><p><strong>Before</strong></p></li><li><p>After</p></li></ul><p></p>";
      data.cards = [{ ...data.cards[0], w: 12, h: 9, data: { html } }];
      await testTypedTasks(await open(t, data));
    });

    test("all nine cards, repeated text, inline marks and a cross-space jump", async (t) => {
      const page = await open(t, workspace());
      await page.locator(".react-flow [data-find-text]").first().waitFor();
      const search = page.getByRole("combobox").first();
      const count = (value) =>
        page.waitForFunction(
          (text) =>
            document.querySelector('[aria-label="Find on this page"]')?.textContent === text,
          value,
        );
      await search.fill("文本");
      await count("1 / 18");
      assert.equal(await page.getByRole("option").count(), 9);
      await search.press("Shift+Enter");
      await count("18 / 18");
      for (let i = 1; i <= 18; i++) {
        await search.press("Enter");
        await count(i + " / 18");
        if (i === 7 || i === 8) {
          await page.waitForFunction(
            (index) =>
              document.querySelectorAll(".petal-file-hit")[index]?.dataset.selected === "true",
            i - 7,
          );
        }
      }
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await page.locator(".petal-find-mirror").first().waitFor();
      await count("18 / 18");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await search.fill("another space");
      await search.press("ArrowDown");
      await search.press("Enter");
      await page.getByRole("heading", { name: "Remote" }).waitFor();
      await count("1 / 1");
      await search.fill("hidden");
      await page.getByRole("heading", { name: "Hidden" }).waitFor();
      await search.press("Escape");
      await page.locator(".petal-find-layer").waitFor({ state: "detached" });
      assert.equal(await page.locator("[title],select,datalist").count(), 0);
    });

    test("[motion] multiword workspace matches preserve literal page find and reveal the chosen card", async t =>
      testMultiwordSearch(await open(t, workspace())));

    test("multiword file search stays lazy and preserves exact file counts", async t =>
      testMultiwordAssets(await open(t, mediaFixture(workspace()), true)));

    test("[motion] media removal confirms each file before saving", async t =>
      testMediaRemoval(await open(t, workspace())));

    test("dense notes paint visible highlights and retain full navigation", async (t) =>
      testDenseFind(await open(t)));

    test("lazy attachment search, shared references, cached navigation and reindex", async (t) => {
      await testAssetSearch(await open(t, mediaFixture(workspace()), true));
    });

    test("[motion] external document refresh checks only opened files and waits for consent", async t =>
      testOpenDocuments(await open(t, mediaFixture(workspace()), true)));

    test("media file picker, binary uploads, paste, path and unsafe drops", async (t) => {
      await testMedia(await open(t, mediaFixture(workspace(), true), true));
    });
    test("[motion] media feedback unfolds through busy, failed and retry states", async t => {
      const data = mediaFixture(workspace());
      Object.assign(data.cards[1], { x: 0, w: 3, h: 4 });
      data.cards[0].y = 4;
      await testMediaFeedback(await open(t, data, true));
    });

    test("browser file picker preserves source text with an ambiguous MIME type", async (t) => {
      await testBrowserMedia(await open(t, mediaFixture(workspace(), true)));
    });

    test("ZIP picker, large-file fallback and restore confirmation", async (t) => {
      await testZipPicker(await open(t, workspace(), true));
    });

    test("[motion] native ZIP selection preserves cancellation, backup location and explicit restore", async t =>
      testNativeVault(await open(t, workspace(), true)));

    test("Last page restores a nested selection in read mode without auto-opening Lumen", async t =>
      testLastPage(await open(t, withNestedPage(workspace()))));

    test("Escape stays locked during export and works as soon as the result appears", async (t) => {
      const page = await open(t, workspace(), true);
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Data Folder & Backups" }).click();
      const include = dialog.getByRole("checkbox", { name: "Include API key" });
      await include.waitFor();
      for (const checked of [false, true]) {
        if (checked) await include.click();
        const inset = await include.evaluate((box) => {
          const card = box.closest(".petal-settings-card");
          return card.getBoundingClientRect().bottom -
            box.parentElement.lastElementChild.getBoundingClientRect().bottom;
        });
        assert.ok(inset >= 13, "Leave space under the checkbox and its warning");
      }
      await include.click();
      await dialog.getByText("Export Vault (.zip)").click();
      await page.waitForFunction(() => !!window.finishExport);
      assert.deepEqual(await page.evaluate(() => window.exportOptions), { includeKey: false });
      await page.keyboard.press("Escape");
      assert.equal(await dialog.getAttribute("aria-busy"), "true");
      await dialog.evaluate((element) => {
        // Dispatch at the first observable completion, before another animation frame.
        const observer = new MutationObserver(() => {
          if (!element.textContent.includes("Saved to backups/test.zip")) return;
          observer.disconnect();
          document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        observer.observe(element, { subtree: true, childList: true, characterData: true });
        window.finishExport("test.zip");
      });
      await dialog.waitFor({ state: "detached" });
    });

    test("read-mode tasks persist and short settings pickers stay inside the dialog", async (t) => {
      const page = await open(t);
      const task = page.locator(".petal-prosemirror input[type=checkbox]").nth(1);
      await task.click();
      await page.waitForFunction(() => {
        const snap = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
        const html = snap?.cards.find((c) => c.id === "card-gs-brief")?.data.html;
        return html?.match(/data-checked="true"/g)?.length === 2;
      });
      await page.reload();
      assert.equal(await task.isChecked(), true);
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.locator("#settings-api-key").fill("mock-only");
      await dialog.getByText("Test Connection").click();
      await dialog.getByText("Connected", { exact: true }).waitFor();
      const widths = [];
      for (const mode of ["chat", "embedding"]) {
        await dialog.locator("#" + mode + "-trigger").click();
        const picker = dialog.locator("[data-model-picker=" + mode + "]");
        await picker.getByPlaceholder("Search by name or model ID…").waitFor();
        await page.waitForFunction((mode) => {
          const box = document
            .querySelector("[data-model-picker=" + mode + "]")
            .getBoundingClientRect();
          return (
            box.height > 160 &&
            box.bottom <= document.querySelector('[role="dialog"]').getBoundingClientRect().bottom
          );
        }, mode);
        widths.push((await picker.boundingBox()).width);
        await page.keyboard.press("Escape");
      }
      assert.equal(widths[0], widths[1]);
    });
  });
}
