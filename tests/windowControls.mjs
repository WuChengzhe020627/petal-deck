import assert from "node:assert/strict";

const button = (root, name) => root.getByRole("button", { name, exact: true });

// Exercise real pointer targeting through the modal backdrops. A DOM click alone
// would pass even with a full-screen overlay above all three titlebar buttons.
export async function testWindowControls(t, browser, url, workspace) {
  const page = await browser.newPage({ viewport: { width: 980, height: 640 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(snapshot => {
    const callbacks = [];
    const listeners = new Map();
    const calls = window.windowCalls = [];
    let maximized = false;
    window.sendNative = (event, payload = null) => listeners.get(event)({ event, payload });
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "windows" };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: callback => callbacks.push(callback) - 1,
      unregisterCallback() {},
      invoke: async (cmd, args) => {
        if (cmd === "load_workspace") return snapshot;
        if (cmd === "check_update") return false;
        if (cmd === "search_cards") return [];
        if (cmd === "plugin:event|listen") {
          listeners.set(args.event, callbacks[args.handler]);
          return args.handler;
        }
        if (cmd === "export_vault") return new Promise(resolve => { window.finishExport = resolve; });
        if (cmd === "plugin:window|is_maximized") return maximized;
        if (cmd === "plugin:window|toggle_maximize") {
          maximized = !maximized;
          window.sendNative("tauri://resize", { width: innerWidth, height: innerHeight });
        }
        if (cmd === "plugin:window|close") window.sendNative("petal:close-requested");
        if (cmd.startsWith("plugin:window|") || ["quit_app", "hide_to_tray"].includes(cmd)) {
          calls.push(cmd);
        }
      },
    };
  }, { ...workspace, cards: [], assets: [], config: {}, dataDir: "/mock" });
  await page.goto(url, { timeout: 30000 });
  await page.getByRole("heading", { name: "Board" }).waitFor();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  const header = page.locator("header").first();
  const minimize = button(header, "Minimize");
  const close = button(header, "Close");
  const trace = () => page.evaluate(() => window.windowCalls);
  async function checkLocked() {
    assert.deepEqual(await header.evaluate(el => {
      const min = el.querySelector('[aria-label="Minimize"]');
      const rect = min.getBoundingClientRect();
      const drag = document.elementFromPoint(innerWidth / 4, rect.y + rect.height / 2);
      const tools = Array.from(el.querySelectorAll("button")).filter(button =>
        ["Edit", "Toggle sidebar", "Toggle Lumen"].includes(button.ariaLabel || button.textContent.trim()));
      return {
        minimize: !min.closest("[inert]") && min.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
        drag: drag.hasAttribute("data-tauri-drag-region") && !drag.closest("[inert]"),
        blocked: tools.length === 3 && tools.every(tool => tool.closest("[inert]")),
      };
    }), { minimize: true, drag: true, blocked: true });
    assert.equal(await close.isDisabled(), true);
    assert.equal(await minimize.evaluate(el => el.tabIndex), -1);
    const idle = await minimize.evaluate(el => getComputedStyle(el).backgroundColor);
    await minimize.hover();
    await page.waitForFunction(color =>
      getComputedStyle(document.querySelector('header [aria-label="Minimize"]')).backgroundColor !== color, idle);
    await minimize.click();
    await button(header, "Maximize").click();
    await button(header, "Restore").click();
    const rect = await close.boundingBox();
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    assert.equal(await close.evaluate(el => el.matches(":hover")), false);
  }

  await button(page, "Settings").click();
  const settings = page.locator('[role="dialog"][aria-labelledby="settings-title"]');
  await button(settings, "Data Folder & Backups").click();
  await button(settings, "Export Vault (.zip)").click();
  await page.waitForFunction(() => !!window.finishExport);
  await checkLocked();
  await page.evaluate(() => window.sendNative("petal:quit-requested"));
  await page.keyboard.press("Escape");
  assert.equal(await settings.getAttribute("aria-busy"), "true");
  await page.evaluate(() => window.finishExport("test.zip"));
  await page.locator('[aria-labelledby="settings-title"][aria-busy="false"]').waitFor();
  const key = settings.locator("#settings-api-key");
  await key.focus();
  await page.keyboard.press("Tab");
  assert.ok(await button(settings, "Show key").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await key.evaluate(el => el === document.activeElement));
  await minimize.click();
  assert.ok(await key.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });

  await page.emulateMedia({ reducedMotion: "reduce" });
  const edit = button(header, "Edit");
  await edit.focus();
  await close.click();
  const dialog = page.getByRole("dialog", { name: "Close PetalDeck" });
  await dialog.waitFor();
  await checkLocked();
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press("Tab");
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.ok(await edit.evaluate(el => el === document.activeElement));

  // An OS close request does not click outside the open search popover.
  const search = header.getByPlaceholder("Search for…");
  await search.fill("Board");
  await page.locator("#workspace-results").waitFor();
  await page.evaluate(() => window.sendNative("petal:close-requested"));
  await dialog.waitFor();
  await page.locator("#workspace-results").waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.inputValue(), "Board");
  const sequence = ["minimize", "toggle_maximize", "toggle_maximize"];
  assert.deepEqual(await trace(), [...sequence, "minimize", "close", ...sequence]
    .map(action => "plugin:window|" + action));
}
