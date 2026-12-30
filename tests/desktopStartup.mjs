import assert from "node:assert/strict";
import { createServer } from "vite";
import { dismissOnFocus } from "./interruptedMotion.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });

// Simulate a missed file-watcher event without changing a working-tree file
// or interacting with an existing Tauri dev server.
export async function testStaleModule(browser) {
  let transforms = 0;
  const server = await createServer({
    cacheDir: "node_modules/.vite-startup-test",
    server: { host: "127.0.0.1", port: 0, strictPort: false, watch: null },
    plugins: [{
      name: "simulate-stale-storage",
      enforce: "pre",
      transform(source, id) {
        if (id.endsWith("/src/lib/storage.ts") && ++transforms === 1) {
          return source.replace("export function readLocalSnapshot", "function readLocalSnapshot");
        }
      },
    }],
  });
  try {
    await server.listen();
    const page = await browser.newPage({ reducedMotion: "reduce" });
    try {
      page.setDefaultTimeout(15000);
      await page.goto(server.resolvedUrls.local[0]);
      await button(page, "Retry").click();
      await page.locator(".petal-canvas").waitFor();
      assert.ok(transforms >= 2);
    } finally {
      await page.close();
    }
  } finally {
    await server.close();
  }
}

async function desktopPage(t, browser, workspace, platform = "windows", cards = []) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(({ snapshot, platform }) => {
    const failure = new URL(location.href).searchParams.get("failure");
    window.denyWrites = !!failure;
    const callbacks = [];
    const listeners = new Map();
    const trace = window.startupTrace = [];
    window.dispatchPetal = event => listeners.get(event)({ event, payload: null });
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: event => listeners.delete(event) };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: callback => callbacks.push(callback) - 1,
      unregisterCallback() {},
      invoke: async (cmd, args) => {
        if (cmd === "load_workspace") {
          if (failure === "load") {
            trace.push("load_failed");
            throw new Error("Load failed");
          }
          return snapshot;
        }
        if (cmd === "check_update") return false;
        if (cmd === "plugin:event|listen" && args.event.startsWith("petal:")) {
          if (!failure && args.event === "petal:quit-requested") {
            await new Promise(resolve => { window.finishListen = resolve; });
          }
          listeners.set(args.event, callbacks[args.handler]);
          trace.push(args.event);
          return args.handler;
        }
        if (cmd === "plugin:event|emit") { trace.push(args.event); return; }
        if (cmd.startsWith("plugin:")) return 1;
        if (cmd === "chat_sessions") return [];
        if (cmd === "save_config" || cmd === "upsert_card" || cmd === "upsert_page") {
          if (window.denyWrites) {
            trace.push("fail:" + cmd);
            throw new Error("Storage unavailable");
          }
          if (!failure) await new Promise(resolve => { window.finishWrite = resolve; });
          if (args.config) window.lastConfig = args.config;
          if (args.page) window.lastPage = args.page;
          trace.push(cmd);
          return args.config ?? args.card;
        }
        if (cmd === "hide_to_tray" && window.denyHide) {
          trace.push("fail:hide_to_tray");
          throw new Error("Couldn't hide the window");
        }
        if (cmd === "quit_app" || cmd === "hide_to_tray") { trace.push(cmd); return; }
        throw new Error(cmd);
      },
    };
  }, { platform, snapshot: { ...workspace, cards, assets: [], config: {}, dataDir: "/mock" } });
  return page;
}

export async function testDesktopStartup(t, browser, url, workspace) {
  const page = await desktopPage(t, browser, workspace);

  const appChunk = /\/assets\/App-[^/]+\.js(?:\?.*)?$/;
  await page.addInitScript(() => localStorage.setItem("petaldeck.locale", "zh-CN"));
  await page.route(appChunk, route => route.abort());
  await page.goto(url);
  await button(page, "重试").waitFor();
  await button(page, "退出").click();
  assert.deepEqual(await page.evaluate(() => window.startupTrace.splice(0)), ["quit_app"]);
  await page.unroute(appChunk);
  await button(page, "重试").click();

  // Deliver one acknowledgment late. Merely asking for both listeners is
  // insufficient to promise the desktop that the window can now be closed.
  await page.waitForFunction(() => !!window.finishListen);
  assert.deepEqual(await page.evaluate(() => window.startupTrace), ["petal:close-requested"]);
  await page.evaluate(() => window.finishListen());
  await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
  await page.getByRole("heading", { name: "Board" }).waitFor();
  const trace = () => page.evaluate(() => window.startupTrace);
  await page.waitForFunction(() => window.startupTrace.includes("petal:locale"));
  assert.deepEqual(await trace(), ["petal:close-requested", "petal:quit-requested", "petal:frontend-ready", "petal:locale"]);
  await page.evaluate(() => window.dispatchPetal("petal:close-requested"));
  const modal = page.getByRole("dialog", { name: "Close PetalDeck" });
  await button(modal, "Minimize to Tray").waitFor();
  await button(modal, "Close").click();
  await modal.waitFor({ state: "hidden" });

  // Trigger quit in the same turn as an edit, inside the debounce window.
  await button(page, "Toggle sidebar").evaluate(el => {
    el.click();
    window.dispatchPetal("petal:quit-requested");
  });
  await page.waitForFunction(() => !!window.finishWrite);
  assert.ok(!(await trace()).includes("quit_app"));
  await page.evaluate(() => window.finishWrite());
  await page.waitForFunction(() => window.startupTrace.includes("quit_app"));
  assert.deepEqual((await trace()).slice(-2), ["save_config", "quit_app"]);
}

async function rejectHide(page, warning, label, expected) {
  await page.evaluate(() => { window.denyHide = true; });
  await button(warning, label).click();
  await page.getByText(/PetalDeck couldn’t close/).waitFor();
  assert.equal(await warning.count(), 1, "A failed hide must keep the draft warning");
  assert.match(await warning.innerText(), expected);
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  assert.equal(await button(warning, "Quit Anyway").count(), 1);
  assert.equal(await button(warning, "Quit").count(), 0);
  assert.ok(await page.evaluate(() => window.startupTrace.includes("fail:hide_to_tray") &&
    !window.startupTrace.includes("quit_app")));
  await page.evaluate(() => { window.denyHide = false; });
}

export async function testDraftExit(t, browser, url, workspace) {
  const page = await desktopPage(t, browser, workspace);
  await page.goto(url + "?failure=controlled");
  await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
  await page.evaluate(() => { window.denyWrites = false; });
  await button(page, "Toggle Lumen").click();
  const input = page.getByPlaceholder("Ask Lumen…");
  await input.fill("Unsent");
  const quit = () => page.evaluate(() => window.dispatchPetal("petal:quit-requested"));
  const warning = page.getByRole("alertdialog", { name: "Close PetalDeck" });
  await quit();
  await warning.getByText(/clears unsent drafts/).waitFor();
  await button(warning, "Remember my choice").waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  assert.ok(await page.evaluate(() => window.startupTrace.includes("petal:exit-blocked") && !window.startupTrace.includes("quit_app")));
  await page.keyboard.press("Escape");
  await warning.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.value === "Unsent");
  await quit();
  await rejectHide(page, warning, "Minimize to Tray", /clears unsent drafts/);
  await button(warning, "Minimize to Tray").click();
  await page.waitForFunction(() => window.startupTrace.includes("hide_to_tray"));
  assert.equal(await input.inputValue(), "Unsent");
  await quit();
  await button(warning, "Quit Anyway").click();
  await page.waitForFunction(() => window.startupTrace.includes("quit_app"));
  assert.equal(await page.evaluate(() => window.startupTrace.filter(x => x === "quit_app").length), 1);
}

export async function testMacQuit(t, browser, url, workspace) {
  const media = workspace.cards.find(card => card.type === "media");
  media.x = media.y = 0;
  media.data.items = ["First", "Second"].map(name => ({
    id: name, name, mimeType: "image/svg+xml", sizeBytes: 0,
    previewUrl: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>'),
  }));
  const page = await desktopPage(t, browser, workspace, "macos", [media]);
  await page.goto(url + "?failure=controlled");
  await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
  await page.evaluate(() => { window.denyWrites = false; });
  const search = page.getByRole("combobox", { name: "Search all spaces" });
  const fullScreen = await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", {
    key: "f", metaKey: true, ctrlKey: true, bubbles: true, cancelable: true,
  })));
  assert.ok(fullScreen, "Control-Command-F must reach the macOS Full Screen menu item");
  assert.ok(await search.evaluate(el => el !== document.activeElement));
  await page.keyboard.press("Meta+f");
  assert.ok(await search.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  await button(page, "Toggle Lumen").click();
  const draft = page.getByPlaceholder("Ask Lumen…");
  await draft.fill("未发送的草稿");
  await page.getByRole("img", { name: "First" }).click();
  const viewer = page.getByRole("dialog", { name: "First" });
  await viewer.waitFor();
  const quit = () => page.evaluate(() => window.dispatchPetal("petal:quit-requested"));
  const warning = page.getByRole("alertdialog", { name: "Close PetalDeck" });
  await quit();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  assert.equal(await button(warning, "Remember my choice").count(), 0);
  await button(warning, "Hide Window").waitFor();
  await page.keyboard.press("Tab");
  assert.ok(await warning.evaluate(el => el.contains(document.activeElement)));
  assert.ok(await button(warning, "Hide Window").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await button(warning, "Cancel").evaluate(el => el === document.activeElement));
  await page.keyboard.press("ArrowRight");
  // A hidden warning must still be reachable via a subsequent Dock Quit.
  await quit();
  assert.equal(await page.evaluate(() => window.startupTrace.filter(x => x === "petal:exit-blocked").length), 2);
  await page.keyboard.press("Escape");
  await warning.waitFor({ state: "hidden" });
  await viewer.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "First");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("dialog", { name: "Second" }).waitFor();
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Deliver the live media query change and finish the previous dialog exit.
  await page.waitForFunction(() => !matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.querySelector('[role="dialog"], [role="alertdialog"]'));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await draft.focus();
  await draft.evaluate(el => el.setSelectionRange(1, 4));
  await dismissOnFocus(page, "alertdialog", quit);
  assert.ok(await draft.evaluate(el => document.activeElement === el));
  assert.deepEqual(await draft.evaluate(el => [el.selectionStart, el.selectionEnd]), [1, 4]);
  const fades = await page.evaluate(async () => {
    window.dispatchPetal("petal:quit-requested");
    const start = performance.now(), frames = [];
    do {
      await new Promise(requestAnimationFrame);
      const mask = document.querySelector('[role="alertdialog"]')?.parentElement;
      if (!mask) continue;
      const alpha = Number(getComputedStyle(mask).opacity);
      frames.push(alpha);
      if (alpha === 1) break;
    } while (performance.now() - start < 1000);
    return frames;
  });
  assert.ok(fades.some(a => a > 0 && a < 1) && fades.at(-1) === 1, JSON.stringify(fades));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.placeholder === "Ask Lumen…");
  // Reopen before the mask has finished leaving.
  await quit();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  await warning.evaluate(el => {
    const content = el.querySelector("#close-description").parentElement;
    const clip = content.parentElement;
    const heights = window.warningHeights = [clip.offsetHeight];
    const sample = () => {
      heights.push(clip.offsetHeight);
      if (heights.at(-1) > heights[0] && heights.at(-1) === content.offsetHeight) return;
      if (heights.length < 240) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await rejectHide(page, warning, "Hide Window", /clears unsent drafts/);
  await page.waitForFunction(() => {
    const content = document.querySelector("#close-description").parentElement;
    const heights = window.warningHeights;
    return heights.at(-1) > heights[0] && heights.at(-1) === content.offsetHeight;
  });
  const heights = await page.evaluate(() => window.warningHeights);
  assert.ok(heights.some(v => v > heights[0] && v < heights.at(-1)), JSON.stringify(heights));
  // A hidden WKWebView can receive another Quit before a new animation frame.
  await draft.evaluate(el => {
    const shield = el.closest("[inert]");
    const observer = new MutationObserver(() => {
      if (el.closest("[inert]")) return;
      window.focusBeforePaint = document.activeElement === el;
      observer.disconnect();
    });
    observer.observe(shield, { attributes: true, attributeFilter: ["inert"] });
  });
  await button(warning, "Hide Window").click();
  await page.waitForFunction(() => window.startupTrace.includes("hide_to_tray") &&
    typeof window.focusBeforePaint === "boolean");
  assert.equal(await page.evaluate(() => window.focusBeforePaint), true);
  await page.waitForFunction(() => document.activeElement?.placeholder === "Ask Lumen…");
  assert.deepEqual(await draft.evaluate(el => [el.selectionStart, el.selectionEnd]), [1, 4]);
  assert.equal(await draft.inputValue(), "未发送的草稿");
  await quit();
  await button(warning, "Quit Anyway").click();
  await page.waitForFunction(() => window.startupTrace.includes("quit_app"));
  assert.equal(await page.evaluate(() => window.lastConfig.closeBehavior), "minimize");
}

export async function testExitEditing(t, browser, url, workspace) {
  const note = workspace.cards.find(card => card.type === "note");
  const page = await desktopPage(t, browser, workspace, "macos", [note]);
  const load = async () => {
    await page.goto(url + "?failure=controlled");
    await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
    await page.evaluate(() => { window.denyWrites = false; });
  };
  const quit = () => page.evaluate(() => window.dispatchPetal("petal:quit-requested"));
  const writes = async () => {
    await page.waitForFunction(() => window.startupTrace.includes("quit_app"));
    return page.evaluate(() => window.startupTrace.slice(-2));
  };
  await load();
  await button(page, "Board").dblclick();
  await page.getByRole("textbox", { name: "Rename" }).fill("草稿 Edit");
  await quit();
  assert.deepEqual(await writes(), ["upsert_page", "quit_app"]);
  assert.equal(await page.evaluate(() => window.lastPage.title), "草稿 Edit");

  await load();
  await button(page, "Settings").click();
  await button(page, "Rename model").first().click();
  await page.getByRole("textbox", { name: "Display name" }).fill("中文名");
  await quit();
  assert.deepEqual(await writes(), ["save_config", "quit_app"]);
  assert.equal(await page.evaluate(() => window.lastConfig.chatModels[0].displayName), "中文名");

  await load();
  await button(page, "Edit").click();
  await page.locator(".petal-prosemirror p").first().click();
  await page.keyboard.type(" /inline");
  await button(page, "Inline Formula").click();
  const formula = page.getByRole("textbox", { name: "LaTeX formula" });
  await formula.fill("x^{23}");
  await formula.evaluate(el => el.setSelectionRange(3, 5));
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      readText: async () => "",
      writeText: () => new Promise(resolve => { window.finishCut = resolve; }),
    } });
  });
  const context = () => formula.evaluate(el => {
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: rect.left + 12, clientY: rect.top + 12,
    }));
  });
  const cut = page.getByRole("menuitem", { name: "Cut" });
  await context();
  await cut.waitFor();
  await quit();
  const warning = page.getByRole("alertdialog");
  await button(warning, "Cancel").waitFor();
  assert.equal(await cut.count(), 0);
  assert.ok(!await page.evaluate(() => window.startupTrace.includes("quit_app")));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.value === "x^{23}");
  assert.deepEqual(await formula.evaluate(el => [el.selectionStart, el.selectionEnd]), [3, 5]);
  await context();
  await cut.click();
  await page.waitForFunction(() => !!window.finishCut);
  await quit();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  await page.evaluate(() => window.finishCut());
  assert.equal(await formula.inputValue(), "x^{23}");
  assert.ok(await warning.evaluate(el => el.contains(document.activeElement)));
  await rejectHide(page, warning, "Hide Window", /discards edits/);
  await button(warning, "Cancel").click();
  await page.waitForFunction(() => document.activeElement?.value === "x^{23}");
  assert.deepEqual(await formula.evaluate(el => [el.selectionStart, el.selectionEnd]), [3, 5]);
  await quit();
  await button(warning, "Hide Window").click();
  await page.waitForFunction(() => window.startupTrace.includes("hide_to_tray") &&
    document.activeElement?.value === "x^{23}");
  assert.deepEqual(await formula.evaluate(el => [el.selectionStart, el.selectionEnd]), [3, 5]);
  assert.equal(await page.locator(".petal-prosemirror [data-petal-math]").count(), 0);
  await formula.press("Enter");
  await page.locator(".petal-prosemirror [data-petal-math]").waitFor();
  await quit();
  assert.deepEqual(await writes(), ["upsert_card", "quit_app"]);
}

export async function testDesktopExitFailures(t, browser, url, workspace) {
  const page = await desktopPage(t, browser, workspace);
  const trace = () => page.evaluate(() => window.startupTrace);
  const modal = page.getByRole("dialog", { name: "Close PetalDeck" });
  const warning = page.getByRole("alertdialog", { name: "Unsaved changes" });
  const ask = () => page.evaluate(() => window.dispatchPetal("petal:close-requested"));
  const writeError = page.getByText("Changes couldn’t be saved");

  // Native close must stay available until the actual workspace is ready.
  await page.goto(url + "?failure=load");
  const loadError = page.getByRole("alert");
  await loadError.waitFor();
  // A stale canvas must not accept shortcuts, new cards or config writes.
  for (const name of ["Toggle sidebar", "Card", "Edit"]) {
    assert.equal(await button(page, name).count(), 0);
  }
  await page.keyboard.press("ControlOrMeta+[");
  await button(loadError, "Quit").click();
  assert.deepEqual(await trace(), ["load_failed", "quit_app"]);

  await page.goto(url + "?failure=write");
  await page.getByRole("heading", { name: "Board" }).waitFor();
  await button(page, "Card").click();
  await page.getByRole("menuitem", { name: /Rich Note/ }).click();
  await writeError.waitFor();
  await ask();
  await button(modal, "Minimize to Tray").click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual((await trace()).slice(-2), ["fail:upsert_card", "hide_to_tray"]);

  // Two simultaneous native requests coalesce. Reveal the hidden window
  // before asking whether to discard. Cancel must retain the failed write.
  await page.evaluate(() => {
    window.dispatchPetal("petal:quit-requested");
    window.dispatchPetal("petal:quit-requested");
  });
  await warning.waitFor();
  assert.equal((await trace()).filter(x => x === "petal:exit-blocked").length, 1);
  assert.ok(!(await trace()).includes("quit_app"));
  await button(warning, "Cancel").click();
  await warning.waitFor({ state: "hidden" });
  await writeError.waitFor();

  await ask();
  await button(modal, "Remember my choice").click();
  await button(modal, "Quit").click();
  await button(warning, "Retry").click();
  assert.deepEqual((await trace()).slice(-2), ["fail:upsert_card", "petal:exit-blocked"]);
  assert.ok(!(await trace()).includes("quit_app"));
  await page.evaluate(() => { window.denyWrites = false; });
  await button(warning, "Retry").click();
  await warning.waitFor({ state: "hidden" });
  assert.deepEqual((await trace()).slice(-3), ["upsert_card", "save_config", "quit_app"]);

  // The mock keeps running after quit. Fail a different save and exercise
  // the explicit opt-out, without retrying or silently dropping that write.
  await button(page, "Toggle sidebar").evaluate(el => {
    window.startupTrace.length = 0;
    window.denyWrites = true;
    el.click();
    window.dispatchPetal("petal:quit-requested");
  });
  await warning.waitFor();
  assert.deepEqual(await trace(), ["fail:save_config", "petal:exit-blocked"]);
  await button(warning, "Quit Anyway").click();
  assert.deepEqual(await trace(), ["fail:save_config", "petal:exit-blocked", "quit_app"]);
}
