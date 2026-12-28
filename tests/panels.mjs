import assert from "node:assert/strict";

export async function testPalette(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const background = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
  const card = page.locator('[data-card-id="card-gs-brief"]');
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    snap.spaces[0].accent = "sage";
    snap.cards[0].tint = "sage";
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  assert.equal(await background(card), "rgb(245, 250, 247)");
  await button("Getting Started").click();
  const dot = button("Change space color").first();
  assert.equal(await background(dot.locator("span")), "rgb(86, 138, 107)");
  for (const name of ["Petal", "Coral", "Rose", "Berry"]) {
    await button(name).waitFor();
  }
  await dot.click();
  await button("Apply").waitFor();
  await button("Berry").first().click();
  await button("Apply").click();
  await page.keyboard.press("Escape");
  await button("Edit").click();
  await card.getByRole("button", { name: "Card tint" }).click();
  for (const name of ["White", "Blush", "Sakura", "Peony", "Camellia"]) {
    await button(name).waitFor();
  }
  await button("Sakura").click();
  await page.waitForFunction(() => {
    const snap = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    return snap.spaces[0].accent === "berry" &&
      snap.cards.find((c) => c.id === "card-gs-brief").tint === "sakura";
  });
  await page.reload();
  assert.equal(await background(card), "rgb(252, 228, 235)");
  await button("Getting Started").click();
  assert.equal(await background(dot.locator("span")), "rgb(136, 39, 69)");
}

async function menuKeys(page, trigger, role) {
  await trigger.press("Enter");
  const rows = page.getByRole(role);
  await rows.first().waitFor();
  const focused = (row) => row.evaluate((el) => el === document.activeElement);
  assert.ok(await focused(rows.first()));
  await rows.first().hover();
  for (const key of ["ArrowUp", "ArrowDown", "End", "Home"]) {
    await page.keyboard.press(key);
    // Let WebKit deliver mouse events caused by scrolling under a fixed cursor.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.ok(await focused(key === "End" || key === "ArrowUp" ? rows.last() : rows.first()), key);
  }
  await page.keyboard.press("Escape");
  await rows.first().waitFor({ state: "detached" });
  assert.ok(await focused(trigger));
  await page.keyboard.press("ArrowUp");
  await rows.last().waitFor();
  assert.ok(await focused(rows.last()));
  await page.keyboard.press("Enter");
  await rows.first().waitFor({ state: "detached" });
}

async function resize(page, handle, initial, expected) {
  const width = () => handle.evaluate((el) => el.parentElement.querySelector("aside,section").offsetWidth);
  assert.equal(await width(), initial);
  await handle.dispatchEvent("mousedown", { button: 2, clientX: 500 });
  await page.mouse.move(601, 200);
  assert.equal(await width(), initial);
  await handle.dispatchEvent("mousedown", { button: 0, clientX: 500 });
  await page.evaluate(() => {
    // Some engines truncate clientX even on synthetic MouseEvents.
    const event = new MouseEvent("mousemove", { buttons: 1 });
    Object.defineProperty(event, "clientX", { value: 480.25 });
    window.dispatchEvent(event);
    window.dispatchEvent(new Event("blur"));
  });
  await page.mouse.move(630, 200);
  assert.equal(await width(), expected);
}

async function fullscreen(page) {
  // Exercise the frontend's Tauri resize handling without native window chrome.
  await page.addInitScript(() => {
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "macos" };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: (handler) => handler,
      invoke: async (cmd, args) => {
        if (cmd === "load_workspace") return JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
        if (cmd === "plugin:event|listen" && args.event === "tauri://resize") window.resizeApp = args.handler;
        if (cmd === "plugin:event|listen" && args.event === "petal:fullscreen-exit") window.fullscreenExit = args.handler;
        if (cmd === "plugin:window|is_fullscreen") return !!window.isFull;
        if (cmd.startsWith("plugin:")) return 1;
        throw new Error(cmd);
      },
    };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.resizeApp && !!window.fullscreenExit);
  const toggle = page.getByRole("button", { name: "Toggle sidebar" });
  const normal = await toggle.boundingBox();
  assert.equal(normal.y + normal.height / 2, 22);
  assert.equal(normal.x, 90);
  const aligned = async () => {
    const centers = await page.locator('header button[aria-label="Toggle sidebar"], header .petal-search .petal-field, header .petal-tool')
      .evaluateAll(controls => controls.map(el => [el, el.querySelector("svg")].map(node => {
        const rect = node.getBoundingClientRect();
        return rect.top + rect.height / 2;
      })));
    assert.deepEqual(centers, Array(5).fill([22, 22]));
  };
  await aligned();
  for (const full of [true, false]) {
    await page.evaluate((active) => {
      window.isFull = active;
      window.resizeApp({ payload: { width: innerWidth, height: innerHeight } });
    }, full);
    await page.waitForFunction((left) =>
      document.querySelector('header button').getBoundingClientRect().left === left,
      full ? 18 : 90,
    );
    await aligned();
  }
  await page.setViewportSize({ width: 980, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    window.isFull = true;
    window.resizeApp({ payload: { width: innerWidth, height: innerHeight } });
  });
  await page.waitForFunction(() => document.querySelector('header button').getBoundingClientRect().left === 18);
  // AppKit's exit notification precedes both the resize and isFullscreen
  // becoming false. A stale reply must never slide the toggle under the lights.
  const frames = await toggle.evaluate(async el => {
    window.fullscreenExit({ payload: true });
    const left = [];
    for (let i = 0; i < 6; i++) {
      await new Promise(requestAnimationFrame);
      left.push(el.getBoundingClientRect().left);
      if (i === 2) window.resizeApp({ payload: { width: innerWidth, height: innerHeight } });
    }
    return left;
  });
  assert.deepEqual(frames.slice(2), [90, 90, 90, 90]);
  await page.evaluate(() => {
    window.isFull = false;
    window.fullscreenExit({ payload: false });
  });
  await aligned();
}

export async function testPanels(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    snap.config.sidebarWidth = 401;
    snap.config.aiPanelWidth = 360.6;
    for (let i = 0; i < 12; i++) {
      snap.config.chatModels.splice(1, 0, { id: "m" + i, displayName: "Model " + i, modelId: "test/" + i });
    }
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  await page.locator(".petal-prosemirror").waitFor();
  await menuKeys(page, page.getByRole("button", { name: "Card", exact: true }), "menuitem");
  await page.locator('article[data-card-type="bookmark"]').waitFor();
  await page.getByRole("button", { name: "Toggle Lumen" }).click();
  const trigger = page.getByRole("region", { name: "Lumen" }).locator('form button[data-lumen-model][aria-haspopup="menu"]');
  await menuKeys(page, trigger, "menuitemradio");
  assert.equal(await trigger.innerText(), "GPT-4o Mini");

  const handles = page.getByRole("separator");
  await resize(page, handles.first(), 340, 320);
  // At 1000 px the right rail temporarily fits the available space. Its
  // rounded preference must survive a resize of the other rail.
  assert.equal((await page.locator("main").boundingBox()).width, 300);
  assert.ok((await page.getByRole("region", { name: "Lumen" }).boundingBox()).width < 361);
  await page.waitForFunction(() => {
    const { config } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    return config.sidebarWidth === 320 && config.aiPanelWidth === 361;
  });
  await page.setViewportSize({ width: 1120, height: 640 });
  await resize(page, handles.last(), 361, 381);
  await page.waitForFunction(() => {
    const { config } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    return config.sidebarWidth === 320 && config.aiPanelWidth === 381;
  });
  await fullscreen(page);
}
