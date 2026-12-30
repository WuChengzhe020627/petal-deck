import assert from "node:assert/strict";

export async function testLiveMotion(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  const button = name => page.getByRole("button", { name, exact: true });
  const input = page.getByPlaceholder("Ask Lumen…");
  await button("Toggle Lumen").click();
  await input.fill("Preserve my text and selection");
  await input.evaluate(el => {
    window.originalDraft = el;
    window.originalNote = document.querySelector(".petal-prosemirror");
    window.viewSwaps = 0;
    document.startViewTransition = apply => { window.viewSwaps++; apply(); };
  });
  const prefer = async reducedMotion => {
    await page.emulateMedia({ reducedMotion });
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
  };
  const exercise = async expected => {
    const frames = await button("Toggle sidebar").evaluate(async button => {
      const rail = document.querySelector("aside").parentElement;
      const original = rail.offsetWidth;
      button.click();
      const samples = [];
      const start = performance.now();
      while (performance.now() - start < 660) {
        await new Promise(requestAnimationFrame);
        const width = rail.offsetWidth;
        samples.push(width);
        if (width === 0) break;
      }
      button.click();
      return { samples, original };
    });
    assert.equal(frames.samples.at(-1), 0);
    assert.equal(frames.samples.some(x => x > 0 && x < frames.original), expected, JSON.stringify(frames));
    await page.waitForFunction(width => document.querySelector("aside").parentElement.offsetWidth === width, frames.original);
    await page.waitForTimeout(80);
  };
  // Change preferences on an already mounted window, in both directions.
  await prefer("no-preference");
  await exercise(true);
  await prefer("reduce");
  await exercise(false);
  await button("Settings").click();
  await button("简体中文").click();
  await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
  assert.equal(await page.evaluate(() => window.viewSwaps), 0);
  await prefer("no-preference");
  await button("English").click();
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.equal(await page.evaluate(() => window.viewSwaps), 1);
  await page.keyboard.press("Escape");
  await exercise(true);
  assert.equal(await input.inputValue(), "Preserve my text and selection");
  assert.ok(await input.evaluate(el => el === window.originalDraft && window.originalNote.isConnected));
}

const panelScript = /\/assets\/LumenPanel-[^/]+\.js$/;

export async function testLumenLoading(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const toggle = page.getByRole("button", { name: "Toggle Lumen" });
  const field = page.getByPlaceholder("Ask Lumen…");
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(panelScript, async route => {
    await gate;
    await route.continue();
  });
  const requested = page.waitForRequest(panelScript);
  try {
    await toggle.click();
    await requested;
    await page.waitForFunction(() => document.querySelector("main").nextElementSibling.offsetWidth > 100);
    assert.equal(await field.count(), 0);
    await toggle.click();
    await page.waitForFunction(() => document.querySelector("main").nextElementSibling.offsetWidth === 0);
    await toggle.click();
  } finally {
    release();
  }
  await field.fill("Keep my draft");
  await toggle.click();
  await toggle.click();
  assert.equal(await field.inputValue(), "Keep my draft");
  await page.unroute(panelScript);
}

export async function testMissingLumen(page) {
  // WebKit can serve a previously imported module from memory after reload,
  // bypassing interception. Exercise the failure in a fresh browser context.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const toggle = page.getByRole("button", { name: "Toggle Lumen" });
  let blocked = false;
  await page.route(panelScript, route => {
    blocked = true;
    return route.abort();
  });
  await page.reload();
  await toggle.click();
  await page.getByRole("alert").filter({ hasText: "Lumen couldn’t load" }).waitFor();
  assert.ok(blocked, "The browser must actually request the missing Lumen module");
  assert.equal(await page.getByPlaceholder("Ask Lumen…").count(), 0);
  await toggle.click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).waitFor();
}

export async function testNarrowCanvas(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snapshot = JSON.parse(localStorage.getItem(key));
    Object.assign(snapshot.config, { sidebarWidth: 340, aiPanelWidth: 540, sidebarCollapsed: false });
    localStorage.setItem(key, JSON.stringify(snapshot));
  });
  await page.setViewportSize({ width: 980, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Toggle Lumen" }).click();
  const panel = page.getByRole("region", { name: "Lumen" });
  await panel.waitFor();
  await page.waitForFunction(() => document.querySelector("main").getBoundingClientRect().width === 300);
  assert.ok((await page.locator("main h1").boundingBox()).width >= 240);
  const narrow = (await panel.boundingBox()).width;
  assert.ok(narrow >= 300 && narrow < 340);

  // Follow both dividers on every frame, including the point at which the
  // saved width fits again. Closing Lumen should clip, not squeeze, its body.
  for (const [name, open] of [["Toggle sidebar", false], ["Toggle sidebar", true],
    ["Toggle Lumen", false], ["Toggle Lumen", true]]) {
    const frames = await page.getByRole("button", { name, exact: true }).evaluate(async button => {
      const main = document.querySelector("main");
      const drawer = main.nextElementSibling;
      const panel = drawer.querySelector("section");
      const sample = () => [main, drawer, panel].map(el => el.getBoundingClientRect().width);
      const frames = [sample()];
      const start = performance.now();
      // Closing the sidebar releases enough space for the full Lumen width
      // in the first ~60 ms. Limit Motion's clock step on a busy host while
      // still measuring real layout on every native animation frame.
      const now = performance.now;
      let previous = start;
      performance.now = () => Math.min(now.call(performance), previous + 20);
      try {
        button.click();
        do {
          await new Promise(requestAnimationFrame);
          frames.push(sample());
          previous = performance.now();
        } while (previous - start < 500);
      } finally {
        performance.now = now;
      }
      return frames;
    });
    assert.ok(frames.every(([canvas]) => canvas >= 299), "canvas squeezed during motion");
    const [from, to] = [frames[0][1], frames.at(-1)[1]].sort((a, b) => a - b);
    assert.ok(frames.some(([, drawer]) => drawer > from + 1 && drawer < to - 1),
      JSON.stringify({ name, open, frames }));
    if (name === "Toggle Lumen") {
      assert.ok(frames.every(([, , width]) => width === narrow));
      assert.equal(frames.at(-1)[1], open ? narrow + 8 : 0);
    } else {
      assert.ok(frames.every(([, drawer, width]) => Math.abs(drawer - width - 8) < 1));
      assert.equal(frames.at(-1)[2], open ? narrow : 540);
    }
  }

  // A drag starts at the visible edge, even if the preferred width is much
  // larger. Dragging into the limit alone must not rewrite that preference.
  await page.setViewportSize({ width: 1040, height: 640 });
  const handle = panel.locator("..").getByRole("separator");
  const drag = async dx => {
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + 4, 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 4 + dx, 150);
    await page.mouse.up();
  };
  const width = (await panel.boundingBox()).width;
  await drag(-30);
  await page.setViewportSize({ width: 1360, height: 860 });
  assert.equal((await panel.boundingBox()).width, 540);
  await page.setViewportSize({ width: 1040, height: 640 });
  await drag(24);
  await page.waitForFunction(expected =>
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).config.aiPanelWidth === expected, width - 24);
  assert.equal((await panel.boundingBox()).width, width - 24);
}

// Sampling only the end state misses the browser clamping a nonzero scrollLeft
// back to zero during the last few pixels of expansion.
async function toggleDrawer(page, opening) {
  const frames = await page.getByRole("button", { name: "Toggle sidebar" }).evaluate(
    async (button, opening) => {
      const aside = document.querySelector("aside");
      const rail = aside.parentElement;
      const row = aside.querySelector('[aria-current="page"]').parentElement;
      const pill = row.firstElementChild;
      const grid = document.querySelector(".react-grid-layout");
      const target = opening ? aside.offsetWidth + 8 : 0;
      const samples = [];
      button.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        const bounds = rail.getBoundingClientRect();
        const canvas = grid?.getBoundingClientRect();
        const right = grid?.children[1]?.getBoundingClientRect();
        samples.push({
          width: bounds.width,
          scrollLeft: rail.scrollLeft,
          gap: bounds.right - aside.getBoundingClientRect().right,
          offset: pill.getBoundingClientRect().left - row.getBoundingClientRect().left,
          columnError: right ? right.right - canvas.right : 0,
        });
        if (bounds.width === target && performance.now() - start > 300) break;
      } while (performance.now() - start < 2000);
      return samples;
    },
    opening,
  );
  const width = await page.locator("aside").evaluate((el) => el.offsetWidth + 8);
  assert.equal(frames.at(-1).width, opening ? width : 0);
  assert.ok(frames.some((f) => f.width > 0 && f.width < width), "expected an animated drawer");
  for (const [index, frame] of frames.entries()) {
    assert.equal(frame.scrollLeft, 0);
    assert.ok(Math.abs(frame.gap - 8) < 1, "drawer and divider must move together");
    assert.ok(Math.abs(frame.offset) < 1, "active pill must track its row");
    assert.ok(Math.abs(frame.columnError) < 1, "card must track canvas width in the same frame");
    if (index) {
      const dx = frame.width - frames[index - 1].width;
      assert.ok(opening ? dx >= 0 : dx <= 0, "drawer reversed direction");
    }
  }
}

export async function testRails(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const workspace = JSON.parse(localStorage.getItem(key));
    for (let i = 1; i <= 40; i++) {
      workspace.pages.push({
        ...workspace.pages[0],
        id: "page-" + i,
        title: "Library " + i,
        orderIndex: workspace.pages.length,
      });
    }
    localStorage.setItem(key, JSON.stringify(workspace));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator('aside [aria-current="page"]').waitFor();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await toggleDrawer(page, false);
  await toggleDrawer(page, true);
  await toggleDrawer(page, false);

  // Activate a distant page through search while the drawer is hidden.
  const search = page.getByRole("combobox").first();
  await search.fill("Library 40");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Library 40" }).waitFor();
  await toggleDrawer(page, true);
  const nav = page.locator("aside nav");
  assert.ok(await nav.evaluate((el) => el.scrollTop > 0 && el.scrollLeft === 0));
  await page.locator('aside [aria-current="page"]').evaluate((el) => {
    const bounds = el.closest("nav").getBoundingClientRect();
    const row = el.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom) throw Error("Active page is clipped");
  });
}
