import assert from "node:assert/strict";
import { dismissOnFocus } from "./interruptedMotion.mjs";

async function openModelDrawer(page, mode) {
  await page.locator("#" + mode + "-trigger").click();
  // Settings scrolls as the drawer expands. A pointer press and release
  // can land on different controls until the drawer is fully in view.
  await page.waitForFunction(mode => {
    const drawer = document.getElementById(mode + "-drawer");
    return drawer?.style.gridTemplateRows === "1fr" && drawer.clientHeight > 0 &&
      drawer.clientHeight === drawer.firstElementChild.scrollHeight &&
      drawer.getBoundingClientRect().bottom <= drawer.closest(".petal-scroll").getBoundingClientRect().bottom;
  }, mode);
}

export async function testRankedSearch(page) {
  await page.setViewportSize({ width: 1240, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (cmd, args) => {
      if (cmd !== "search_cards" || window.published) return original(cmd, args);
      return new Promise(resolve => {
        window.publish = () => {
          window.published = true;
          resolve(Array.from({ length: 120 }, (_, i) => "gem" + ((i + 1) % 120)));
        };
      });
    };
  });
  const search = page.getByRole("combobox").first();
  await search.fill("quartz");
  await search.press("ArrowDown");
  await page.waitForFunction(() => !!window.publish);
  const selected = page.locator('#workspace-results [aria-selected="true"]:not([inert])');
  const first = await selected.elementHandle();
  assert.match(await first.textContent(), /Quartz 0/);
  await page.evaluate(() => window.publish());
  await page.locator("#workspace-result-119").waitFor();
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-119");
  assert.match(await selected.innerText(), /Quartz 0/);
  const liveOptions = page.locator("#workspace-results [role=option]:not([inert])");
  assert.ok(await liveOptions.count() < 20);
  assert.ok(await selected.evaluate(el => {
    const view = el.closest("[role=listbox]");
    return el.offsetTop + el.offsetHeight <= view.scrollTop + view.clientHeight + 1;
  }));
  await search.press("ArrowDown");
  assert.match(await selected.innerText(), /Quartz 1\b/);
  await page.locator("#workspace-results").evaluate(el => { el.scrollTop = el.scrollHeight / 2; });
  await page.locator("#workspace-result-60").waitFor();
  assert.ok(await liveOptions.count() < 20);
  await search.press("ArrowUp");
  assert.match(await selected.innerText(), /Quartz 0/);
  await search.press("Enter");
  await page.getByRole("heading", { name: "Chosen", exact: true }).waitFor();
  await search.press("Escape");

  // Opening Fetch must not repurpose the active option while it is in flight.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.evaluate(() => {
    window.fetch = () => new Promise(resolve => {
      window.catalog = () => resolve(Response.json({ data: [
        ...Array.from({ length: 128 }, (_, i) => ({ id: "demo/catalog-" + i })),
        { id: "openai/text-embedding-3-small", name: "Remembered" },
      ] }));
    });
  });
  const picker = page.locator("[data-model-picker=embedding]");
  await openModelDrawer(page, "embedding");
  await picker.getByRole("button", { name: "Fetch", exact: true }).click();
  const input = picker.getByRole("combobox");
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"), "embedding-options-0");
  await page.evaluate(() => window.catalog());
  await page.waitForFunction(() => {
    const key = document.querySelector("[data-model-picker=embedding] input[role=combobox]")?.getAttribute("aria-activedescendant");
    return key && document.getElementById(key)?.textContent.includes("Remembered");
  });
  assert.ok(await picker.getByRole("option").count() < 20);
  await input.press("Enter");
  await input.waitFor({ state: "hidden" });
  assert.match(await picker.locator("#embedding-trigger").innerText(), /Remembered/);
}

export async function testSettingsRequests(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await dismissOnFocus(page, "dialog", () => settings.press("Enter"));
  assert.ok(await settings.evaluate(el => document.activeElement === el));
  await settings.click();
  const dialog = page.getByRole("dialog");
  const key = dialog.locator("#settings-api-key");
  const test = dialog.getByRole("button", { name: "Test Connection" });
  await key.fill("mock-alpha");
  // A delayed provider can finish even after cancellation.
  await page.evaluate(() => {
    window.calls = [];
    window.fetch = (url, options) => new Promise(resolve => {
      window.calls.push({ url, options, complete: (data, status = 200) => resolve(Response.json({ data }, { status })) });
    });
  });
  await test.click();
  await dialog.getByText("Testing…").waitFor();
  await key.fill("mock-beta");
  await test.click();
  assert.ok(await page.evaluate(() => window.calls[0].options.signal.aborted));
  await page.evaluate(() => window.calls[1].complete({}, 401));
  await dialog.getByText("Key rejected").waitFor();
  await page.evaluate(() => window.calls[0].complete({ usage: 0 }));
  assert.equal(await dialog.getByText("Connected", { exact: true }).count(), 0);
  await key.fill("");
  await dialog.getByText("Key rejected").waitFor({ state: "detached" });
  for (const mode of ["chat", "embedding"]) {
    const endpoint = "https://openrouter.ai/api/v1/" + (mode === "chat" ? "models" : "embeddings/models");
    const picker = dialog.locator("[data-model-picker=" + mode + "]");
    const fetchCatalog = async () => {
      const before = await page.evaluate(() => window.calls.length);
      await picker.getByRole("button", { name: "Fetch", exact: true }).click();
      assert.equal(await page.evaluate(() => window.calls.length), before + 1, mode + " Fetch request count");
    };
    await openModelDrawer(page, mode);
    const field = picker.getByRole("combobox");
    const width = (await field.boundingBox()).width;
    await fetchCatalog();
    assert.ok(await page.evaluate(url => {
      const call = window.calls.at(-1);
      return call.url === url && !call.options.headers && !call.options.body;
    }, endpoint));
    await field.press("Escape");
    await field.waitFor({ state: "detached" });
    assert.ok(await page.evaluate(() => window.calls.at(-1).options.signal.aborted));
    await key.fill("mock-catalog");
    await openModelDrawer(page, mode);
    await fetchCatalog();
    assert.ok(await page.evaluate(url => {
      const call = window.calls.at(-1);
      return call.url === url && call.options.headers?.Authorization === "Bearer mock-catalog" &&
        !call.options.body && call.options.referrerPolicy === "no-referrer";
    }, endpoint));
    await page.evaluate(() => window.calls.at(-1).complete([
      null, { id: 1 }, { id: "  " }, { id: " demo/stable ", name: "Stable" },
      { id: "demo/stable", name: "Duplicate" }, { id: "demo/fallback", name: 17 },
    ]));
    await picker.getByText("2 models", { exact: true }).waitFor();
    await page.evaluate(() => window.calls.at(-2).complete([{ id: "demo/late" }]));
    await fetchCatalog();
    await page.evaluate(() => window.calls.at(-1).complete(null, 500));
    await picker.getByText("Refresh failed", { exact: true }).waitFor();
    assert.equal((await field.boundingBox()).width, width);
    assert.equal(await picker.getByText("Stable", { exact: true }).count(), 1);
    assert.equal(await picker.getByText("Duplicate", { exact: true }).count(), 0);
    assert.ok(await page.evaluate(() => window.calls.every(({ options }) =>
      options.redirect === "error" && options.cache === "no-store" && options.credentials === "omit")));
    await field.press("Escape");
    await field.waitFor({ state: "detached" });
    await key.fill("");
  }
}

export async function testSearchDuringResize(page) {
  // A lazy diagram can finish measuring while React commits the first
  // search. Reproduce that delivery order with a real, deep resize target.
  const categories = '[data-card-id="accordion"] .petal-scroll[data-find-ignore]';
  const measured = () => page.waitForFunction(selector =>
    !!document.querySelector(selector)?.style.getPropertyValue("--fade-end"), categories);
  await measured();
  const label = page.locator(".react-flow__node [data-find-text]").first();
  await label.waitFor();
  const field = page.getByRole("combobox").first();
  await field.evaluate(input => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Weekly");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const tick = new ResizeObserver(() => {
      tick.disconnect();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    });
    tick.observe(document.querySelector(".react-flow__node [data-find-text]"));
  });
  await page.getByRole("option", { name: /Weekly/ }).waitFor();
  await page.locator(categories).waitFor({ state: "detached" });
  await field.press("Escape");
  await measured();
  assert.equal(await field.inputValue(), "");
}

export async function testSearchMotion(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  const search = page.getByRole("combobox").first();
  const count = page.getByLabel("Find on this page");
  await search.focus();
  await page.waitForFunction(() => document.querySelector(".petal-search").offsetWidth === 240);

  const sizes = await search.evaluate(async input => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const type = async value => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    };
    const width = () => input.getBoundingClientRect().width;
    const widths = [width()];
    await type("o");
    widths.push(width());
    await type("or");
    const preliminary = document.getElementById("workspace-results");
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      widths.push(width());
    } while (performance.now() - start < 350);
    return { widths, premature: !!preliminary };
  });
  const { widths } = sizes;
  assert.ok(!sizes.premature, "Don't mount a menu for each intermediate keystroke");
  assert.ok(widths[0] > widths.at(-1) + 20);
  assert.ok(Math.min(...widths) >= widths.at(-1) - 2,
    "The input must not collapse and rebound when the counter appears");
  await page.getByText("1 / 3", { exact: true }).waitFor();
  assert.ok(await page.getByRole("option").count() < 20, "Mount only the first portion of long lists");
  await search.press("ArrowUp");
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-32");
  await page.locator("#workspace-result-32").waitFor();
  await search.press("ArrowDown");
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-0");

  await search.fill("coral");
  await search.press("Enter");
  await page.getByText("1 / 1", { exact: true }).waitFor();
  assert.equal(await count.innerText(), "1 / 1");
  await page.getByRole("heading", { name: "Board", exact: true }).waitFor();
  await search.fill("Orbit 23");
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await search.fill("pending");
  await search.press("Escape");
  await page.waitForTimeout(250);
  assert.equal(await search.inputValue(), "");
  assert.equal(await page.locator(".petal-find-layer, #workspace-results").count(), 0);
}
