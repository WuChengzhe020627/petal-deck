import assert from "node:assert/strict";

const count = (page, value) => page.waitForFunction(
  text => document.querySelector('[aria-label="Find on this page"]')?.textContent === text,
  value,
);

const revealed = (page, id, word) => page.waitForFunction(([id, word]) => {
  const card = document.querySelector('[data-card-id="' + id + '"]');
  const outline = document.querySelector(".petal-find-outline:not([hidden])");
  if (!card || !outline) return false;
  const rect = outline.getBoundingClientRect();
  const area = card.getBoundingClientRect();
  return rect.top > Math.max(area.top, 0) && rect.bottom < Math.min(area.bottom, innerHeight) &&
    (!CSS.highlights || [...CSS.highlights.get("petal-find")].some(range =>
      card.contains(range.startContainer) && range.toString().toLowerCase() === word));
}, [id, word]);

export async function testMultiwordSearch(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    const note = data.cards.find(card => card.type === "note");
    const accordion = data.cards.find(card => card.type === "accordion");
    data.cards = [
      { ...note, title: "Field notes", data: { html: "<p>Sakura Spec</p><p>Sakura Spec</p>" } },
      { ...note, id: "split", title: "Sakura Porcelain Spec", showTitle: false, y: 60 },
      { ...accordion, title: "Pricing", y: 90 },
      { ...note, id: "another", title: "Coffee", pageId: "q" },
      { ...note, id: "remote", title: "京都特集", pageId: "q", y: 60,
        data: { html: "<p>宇治独立书店，<strong>预算</strong>测算</p>" } },
    ];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-prosemirror").first().waitFor();
  const search = page.getByRole("combobox").first();
  const options = page.locator("#workspace-results [role=option]:not([inert])");
  await page.keyboard.press("ControlOrMeta+f");
  assert.ok(await search.evaluate(input => input === document.activeElement));
  await search.fill("Sakura   Spec");
  await count(page, "1 / 2");
  await page.getByLabel("Find on this page").hover();
  await page.getByRole("tooltip").filter({ hasText: "Exact matches on this page" }).waitFor();
  await options.nth(1).waitFor();
  assert.match(await options.first().innerText(), /Field notes/);
  assert.deepEqual(await options.nth(1).locator("mark").allTextContents(), ["Sakura", "Spec"]);
  await options.nth(1).click();
  await revealed(page, "split", "sakura");
  await count(page, "0 / 2");
  await search.press("Shift+Enter");
  await count(page, "2 / 2");
  await search.press("Enter");
  await count(page, "1 / 2");
  await revealed(page, "note", "sakura spec");

  for (const term of ["Sakura OR Spec", "coffee 预算"]) {
    await search.fill(term);
    await page.getByText("No results in any space").waitFor();
    await count(page, "0 / 0");
  }
  await search.evaluate(input => {
    window.searchWidths = [];
    const sample = () => {
      window.searchWidths.push(input.getBoundingClientRect().width);
      if (window.sampling) requestAnimationFrame(sample);
    };
    window.sampling = true;
    sample();
  });
  await search.fill("京都　预算");
  await count(page, "0 on page");
  await options.filter({ hasText: "京都特集" }).waitFor();
  assert.ok(await page.getByRole("button", { name: "Next match" }).isDisabled());
  assert.deepEqual(await options.first().locator("mark").allTextContents(), ["京都", "预算"]);
  await search.press("ArrowDown");
  await search.evaluate(input => input.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Enter", isComposing: true, bubbles: true, cancelable: true,
  })));
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-0");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await revealed(page, "remote", "预算");
  await count(page, "0 on page");
  const widths = await page.evaluate(() => {
    window.sampling = false;
    return window.searchWidths;
  });
  assert.ok(widths.length > 2 && Math.max(...widths) - Math.min(...widths) <= 1,
    "Page count changed the search input width across frames: " + widths.join(", "));
  assert.ok(await search.evaluate(input => input === document.activeElement));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await search.fill("算 宇");
  await search.press("Enter");
  await revealed(page, "remote", "算");
  await search.fill("Pricing 300ms");
  await search.press("Enter");
  await revealed(page, "accordion", "300ms");
  await search.press("Escape");
  await page.locator(".petal-find-layer, #workspace-results").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => CSS.highlights?.has("petal-find") ?? false), false);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.keyboard.press("ControlOrMeta+f");
  assert.ok(await search.evaluate(input => input !== document.activeElement));
  await dialog.getByRole("button", { name: "简体中文", exact: true }).click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await search.fill("京都 预算");
  await page.getByLabel("在当前页面查找").getByText("本页 0").waitFor();
  await page.getByText("全部空间 · 1", { exact: true }).waitFor();
  await search.press("Escape");
}

export async function testMultiwordAssets(page) {
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "load_asset_text" && args.assetId === "b") {
        const originalText = new TextDecoder().decode(await original(cmd, args));
        return new TextEncoder().encode(originalText + ". Media A").buffer;
      }
      if (cmd === "search_cards" && args.includeExactCount) {
        if (["needle LAST", "needle a.txt", "a LAST"].includes(args.query))
          return { ids: ["media", "duplicate"], exactCount: 0 };
        if (args.query === "content remote") {
          window.remoteQuery = true;
          return { ids: ["other"], exactCount: 0 };
        }
        if (args.query === "media a") {
          if (!window.releaseSearch) await new Promise(resolve => { window.releaseSearch = resolve; });
          return { ids: ["other", "media", "duplicate"], exactCount: 1 };
        }
      }
      return original(cmd, args);
    };
  });
  const search = page.getByRole("combobox").first();
  const reads = () => page.evaluate(() => window.assetReads);
  const excerpt = page.locator('[data-file-active="true"][data-file-matches="0"]');
  // The leading 'a' already matches the filename and occurs two million
  // times before LAST. Reveal the word that actually required the document.
  for (const query of ["needle LAST", "needle a.txt", "a LAST"]) {
    await search.fill(query);
    await search.press("Enter");
    await excerpt.waitFor();
    await count(page, "0 on page");
    assert.equal((await excerpt.locator("mark").innerText()).toLowerCase(),
      query === "a LAST" ? "last" : "needle");
    assert.ok((await excerpt.innerText()).length < 150);
  }
  await search.fill("needle case");
  await search.press("Shift+Enter");
  await count(page, "512 / 512");
  await page.locator('[data-file-matches="512"]').filter({ hasText: "LAST" }).waitFor();
  await search.fill("content remote");
  await search.blur();
  await page.waitForFunction(() => window.remoteQuery);
  assert.deepEqual(await reads(), ["a"]);
  await search.focus();
  await page.getByRole("option").filter({ hasText: "remote document content" }).waitFor();
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await excerpt.waitFor();
  assert.equal(await excerpt.locator("mark").innerText(), "content");
  await count(page, "0 on page");
  assert.deepEqual(await reads(), ["a", "b"]);

  // An immediate Enter must not choose a provisional local title hit while
  // SQLite is still ranking a literal phrase in a remote file.
  await search.fill("Board");
  await search.press("Enter");
  const board = page.getByRole("heading", { name: "Board", exact: true });
  await board.waitFor();
  await search.fill("media a");
  await search.press("Enter");
  await page.waitForFunction(() => !!window.releaseSearch);
  assert.ok(await board.isVisible());
  await page.evaluate(() => window.releaseSearch());
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await count(page, "1 / 1");
  await page.locator('[data-card-id="other"] [data-file-active="true"]').waitFor();
  assert.deepEqual(await reads(), ["a", "b"]);
  await search.press("Escape");
}
