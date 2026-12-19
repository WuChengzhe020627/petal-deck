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

export async function testDesktopStartup(t, browser, url, workspace) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript((snapshot) => {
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
        if (cmd === "load_workspace") return snapshot;
        if (cmd === "check_update") return false;
        if (cmd === "plugin:event|listen" && args.event.startsWith("petal:")) {
          if (args.event === "petal:quit-requested") await new Promise(resolve => { window.finishListen = resolve; });
          listeners.set(args.event, callbacks[args.handler]);
          trace.push(args.event);
          return args.handler;
        }
        if (cmd === "plugin:event|emit") { trace.push(args.event); return; }
        if (cmd.startsWith("plugin:")) return 1;
        if (cmd === "save_config") {
          await new Promise(resolve => { window.finishWrite = resolve; });
          trace.push(cmd);
          return args.config;
        }
        if (cmd === "quit_app") { trace.push(cmd); return; }
        throw new Error(cmd);
      },
    };
  }, { ...workspace, cards: [], assets: [], config: {}, dataDir: "/mock" });

  const appChunk = /\/assets\/App-[^/]+\.js(?:\?.*)?$/;
  await page.route(appChunk, route => route.abort());
  await page.goto(url);
  await button(page, "Retry").waitFor();
  await button(page, "Quit").click();
  assert.deepEqual(await page.evaluate(() => window.startupTrace.splice(0)), ["quit_app"]);
  await page.unroute(appChunk);
  await button(page, "Retry").click();

  // Deliver one acknowledgment late. Merely asking for both listeners is
  // insufficient to promise the desktop that the window can now be closed.
  await page.waitForFunction(() => !!window.finishListen);
  assert.deepEqual(await page.evaluate(() => window.startupTrace), ["petal:close-requested"]);
  await page.evaluate(() => window.finishListen());
  await page.waitForFunction(() => window.startupTrace.includes("petal:frontend-ready"));
  await page.getByRole("heading", { name: "Board" }).waitFor();
  const trace = () => page.evaluate(() => window.startupTrace);
  assert.deepEqual(await trace(), ["petal:close-requested", "petal:quit-requested", "petal:frontend-ready"]);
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
