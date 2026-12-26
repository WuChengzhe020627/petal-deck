import assert from "node:assert/strict";
import { createServer } from "vite";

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

async function desktopPage(t, browser, workspace) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript((snapshot) => {
    const failure = new URL(location.href).searchParams.get("failure");
    window.denyWrites = !!failure;
    const callbacks = [];
    const listeners = new Map();
    const trace = window.startupTrace = [];
    window.dispatchPetal = event => listeners.get(event)({ event, payload: null });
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
        if (cmd === "save_config" || cmd === "upsert_card") {
          if (window.denyWrites) {
            trace.push("fail:" + cmd);
            throw new Error("Storage unavailable");
          }
          if (!failure) await new Promise(resolve => { window.finishWrite = resolve; });
          trace.push(cmd);
          return args.config ?? args.card;
        }
        if (cmd === "quit_app" || cmd === "hide_to_tray") { trace.push(cmd); return; }
        throw new Error(cmd);
      },
    };
  }, { ...workspace, cards: [], assets: [], config: {}, dataDir: "/mock" });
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

export async function testDraftExit(t, browser, url, workspace) {
  const page = await desktopPage(t, browser, workspace);
  await page.goto(url + "?failure=controlled");
  await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
  await page.evaluate(() => {
    window.denyWrites = false;
    const api = window.__TAURI_INTERNALS__;
    const call = api.invoke;
    api.invoke = (cmd, ...args) => cmd === "chat_sessions" ? [] : call(cmd, ...args);
  });
  await button(page, "Toggle Lumen").click();
  const input = page.getByPlaceholder("Ask Lumen…");
  await input.fill("Unsent");
  const quit = () => page.evaluate(() => window.dispatchPetal("petal:quit-requested"));
  const warning = page.getByRole("alertdialog", { name: "Close PetalDeck" });
  await quit();
  await warning.getByText(/clears unsent drafts/).waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  assert.ok(await page.evaluate(() => window.startupTrace.includes("petal:exit-blocked") && !window.startupTrace.includes("quit_app")));
  await page.keyboard.press("Escape");
  await warning.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.value === "Unsent");
  await quit();
  await button(warning, "Minimize to Tray").click();
  await page.waitForFunction(() => window.startupTrace.includes("hide_to_tray"));
  assert.equal(await input.inputValue(), "Unsent");
  await quit();
  await button(warning, "Quit Anyway").click();
  await page.waitForFunction(() => window.startupTrace.includes("quit_app"));
  assert.equal(await page.evaluate(() => window.startupTrace.filter(x => x === "quit_app").length), 1);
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
