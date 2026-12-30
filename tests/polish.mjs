import assert from "node:assert/strict";

export async function testPolish(page) {
  const btn = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  const canvas = page.locator(".petal-canvas");
  await canvas.waitFor();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  const verifyFade = async (top, bottom) => {
    await page.waitForFunction(([a, b]) => {
      const el = document.querySelector(".petal-canvas");
      return el?.hasAttribute("data-fade") &&
        el.style.getPropertyValue("--fade-start") === a &&
        el.style.getPropertyValue("--fade-end") === b;
    }, [top + "px", bottom + "px"]);
    assert.match(await canvas.evaluate(el => getComputedStyle(el).maskImage), /linear-gradient/);
  };
  await verifyFade(0, 32);
  await canvas.evaluate(el => { el.scrollTop = 90; });
  await verifyFade(32, 32);
  await canvas.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await verifyFade(32, 0);

  const row = page.locator("nav .petal-sidebar-row").first();
  // The panel starts at the row height until its first ResizeObserver
  // delivery. Wait for the measured contents before testing the reverse.
  const expanded = () => page.waitForFunction(() => {
    const panel = document.querySelector("nav .petal-delete-panel");
    return panel && panel.clientHeight >= panel.firstElementChild.offsetHeight &&
      getComputedStyle(panel).opacity === "1";
  });
  const normal = await row.evaluate(el => el.getBoundingClientRect().height);
  const title = await btn("Board", row).locator(".truncate").boundingBox();
  await row.hover();
  await btn("Delete page", row).click();
  const cancel = btn("Cancel", row);
  await cancel.waitFor();
  await expanded();
  const question = await row.getByText('Delete "Board"?', { exact: true }).boundingBox();
  assert.ok(Math.abs(title.x - question.x) <= 1, "Confirmation should align with the page name");
  const frames = await cancel.evaluate(async (button) => {
    const panel = button.closest(".petal-delete-panel");
    const row = button.closest(".petal-sidebar-row");
    const measure = () => ({
      height: row.getBoundingClientRect().height,
      opacity: Number(getComputedStyle(panel).opacity),
      border: parseFloat(getComputedStyle(panel).borderBottomWidth),
    });
    const result = [measure()];
    button.click();
    const start = performance.now();
    while (panel.isConnected && performance.now() - start < 900) {
      await new Promise(requestAnimationFrame);
      result.push(measure());
    }
    return result;
  });
  assert.ok(frames[0].height > normal + 10);
  assert.ok(frames.some(f => f.height < frames[0].height - 1 && f.height > normal + 1 &&
    f.opacity > 0 && f.border > 0), "the visible bottom border should follow the collapsing row");
  assert.equal(frames.at(-1).height, normal);
  await btn("Delete page", row).waitFor();

  const lastRow = page.locator("nav .petal-sidebar-row").last();
  await lastRow.hover();
  await btn("Delete page", lastRow).click();
  await btn("Cancel", lastRow).waitFor();
  await expanded();
  const drift = await btn("Cancel", lastRow).evaluate(async button => {
    const row = button.closest(".petal-sidebar-row");
    const bottom = row.getBoundingClientRect().bottom;
    let max = 0;
    const start = performance.now();
    button.click();
    while (button.isConnected && performance.now() - start < 900) {
      await new Promise(requestAnimationFrame);
      max = Math.max(max, Math.abs(row.getBoundingClientRect().bottom - bottom));
    }
    return max;
  });
  assert.ok(drift < 2, "The last row jumped by " + drift + "px while closing");

  const menu = page.locator("[data-spaces]");
  await btn("Home").click();
  await menu.waitFor();
  const active = menu.locator('.petal-space-dot[data-selected="true"]');
  assert.equal(await active.count(), 1);
  const remove = btn("Delete space", menu);
  assert.equal(await remove.count(), 2);
  await remove.first().click();
  await btn("Cancel", menu).click();
  await btn("Cancel", menu).waitFor({ state: "detached" });
  await remove.last().click();
  await btn("Delete", menu).click();
  await menu.locator(".petal-space-dot").nth(1).waitFor({ state: "detached" });
  assert.equal(await active.count(), 1);
  await page.keyboard.press("Escape");

  await btn("Settings").click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(await dialog.locator(".petal-settings-group").count(), 3);
  const language = btn("简体中文", dialog);
  await language.scrollIntoViewIfNeeded();
  await page.waitForTimeout(440);
  const rect = await language.boundingBox();
  await language.click();
  await page.locator('html[lang="zh-CN"]').waitFor();
  await page.waitForTimeout(360);
  const translated = await language.boundingBox();
  for (const dim of ["x", "y", "width", "height"]) {
    assert.ok(Math.abs(rect[dim] - translated[dim]) < 2, "Language control moved on " + dim);
  }
  await btn("English", dialog).click();
  await page.locator('html[lang="en"]').waitFor();
  // Pin the old screen mid-fade. A locator click would wait for interception
  // to end and miss a lost second click on the live language selector.
  const english = btn("English", dialog);
  const point = await english.evaluate(async el => {
    await Promise.all(document.getAnimations().filter(a => a.effect?.pseudoElement?.startsWith("::view-transition"))
      .map(a => a.finished.catch(() => {})));
    const box = el.getBoundingClientRect();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    el.parentElement.querySelector('[aria-pressed="false"]').click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const fade = document.getAnimations().find(a => a.effect?.pseudoElement === "::view-transition-old(root)");
      if (fade) {
        fade.pause();
        fade.currentTime = fade.effect.getTiming().duration * 0.4;
        return {
          x, y, hit: document.elementFromPoint(x, y)?.closest("button") === el,
          opacity: +getComputedStyle(document.documentElement, "::view-transition-old(root)").opacity,
        };
      }
    } while (performance.now() - start < 1000);
    throw new Error("Missing language crossfade");
  });
  assert.ok(point.opacity > 0 && point.opacity < 1 && point.hit, JSON.stringify(point));
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction(() => document.documentElement.lang === "en" &&
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).config.locale === "en");
  assert.equal(await english.getAttribute("aria-pressed"), "true");
}

export async function testSettingsMotion(page) {
  const btn = name => page.getByRole("button", { name, exact: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const invoke = api.invoke;
    api.invoke = (cmd, args, opts) => cmd === "save_config"
      ? Promise.resolve(args.config)
      : invoke(cmd, args, opts);
  });
  await btn("Settings").click();
  const folder = btn("Data Folder & Backups");
  await folder.click();
  await page.getByRole("checkbox", { name: "Include API key" }).waitFor();
  await page.waitForTimeout(500);
  const frames = await folder.evaluate(async button => {
    const drawer = button.nextElementSibling;
    const top = () => button.getBoundingClientRect().top;
    const result = [top()];
    const start = performance.now();
    button.click();
    while (drawer.isConnected && performance.now() - start < 1000) {
      await new Promise(requestAnimationFrame);
      result.push(top());
    }
    return result;
  });
  assert.ok(frames.at(-1) - frames[0] > 50);
  assert.ok(frames.some(y => y > frames[0] + 1 && y < frames.at(-1) - 1),
    "The heading should follow the drawer instead of jumping to its final position");

  for (const mode of ["chat", "embedding"]) {
    const picker = page.locator("[data-model-picker=" + mode + "]");
    await picker.locator("#" + mode + "-trigger").click();
    const input = picker.getByRole("combobox");
    await input.waitFor();
    await page.waitForTimeout(440);
    const top = (await input.boundingBox()).y;
    const list = picker.getByRole("listbox");
    const transitions = await input.evaluate(async field => {
      const id = field.getAttribute("aria-controls");
      const old = document.getElementById(id);
      const previous = [...old.querySelectorAll('[role="option"]')];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "openai");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
      const current = document.getElementById(id);
      return {
        active: document.activeElement === field,
        stable: old === current,
        stale: previous.some(row => !/openai/i.test(row.textContent) && row.isConnected && !row.inert),
        opacity: Number(getComputedStyle(current).opacity),
      };
    });
    assert.ok(transitions.active && transitions.stable && !transitions.stale && transitions.opacity === 1);
    await input.fill("nothing-matches-here");
    await input.fill(mode === "chat" ? "anthropic" : "cohere");
    await input.fill("openai");
    await input.press("ArrowDown");
    assert.equal(await input.getAttribute("aria-activedescendant"), mode + "-options-0");
    await page.waitForTimeout(300);
    assert.equal(await list.count(), 1);
    assert.equal(await list.getByRole("option").count(), 2);
    assert.ok((await list.getByRole("option").allTextContents()).every(text => /openai/i.test(text)));
    assert.ok(Math.abs((await input.boundingBox()).y - top) <= 1);
    await input.press("ArrowDown");
    assert.equal(await input.getAttribute("aria-activedescendant"), mode + "-options-1");
    await input.press("Enter");
    await input.waitFor({ state: "hidden" });
    if (mode === "chat") {
      await page.getByRole("dialog").getByText("openai/gpt-4.1", { exact: true }).waitFor();
    } else {
      await page.getByRole("alert").getByText("Switch embedding model?").waitFor();
      await page.keyboard.press("Escape");
    }
  }
}
