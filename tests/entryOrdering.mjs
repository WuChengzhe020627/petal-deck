import assert from "node:assert/strict";

const storage = "petaldeck.workspace.v1";

export async function testEntryOrdering(page) {
  await page.setViewportSize({ width: 1280, height: 1090 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate((key) => {
    const snap = JSON.parse(localStorage.getItem(key));
    const card = (type, x, y, data) => ({
      ...snap.cards.find(c => c.type === type), x, y, w: 6, h: y ? 18 : 24, data,
    });
    snap.cards = [
      card("bookmark", 0, 0, {
        title: "Alpha", url: "", note: "", extension: "primary",
        additional: [
          { id: "b", title: "Beta", url: "https://example.org/b", note: "Guide", extension: "second" },
          { id: "c", title: "Gamma", url: "https://example.org/c", note: "" },
        ],
      }),
      card("metric", 6, 0, {
        label: "North", value: "50", caption: "", citation: "",
        additional: [
          { id: "east", label: "East", value: "32", caption: "Monthly", citation: "" },
          { id: "blank", label: "", value: "", caption: "", citation: "", legacy: "keep" },
          { id: "west", label: "West", value: "17", caption: "", citation: "", legacy: true },
        ],
      }),
      card("timeline", 0, 24, {
        events: Array.from({ length: 12 }, (_, i) => ({
          id: "t" + i, date: "Day " + i, title: "Event " + i, detail: i ? "" : "Details\nLine 2\nLine 3",
        })),
      }),
    ];
    localStorage.setItem(key, JSON.stringify(snap));
  }, storage);
  await page.reload();
  const card = type => page.locator(`article[data-card-type="${type}"]`);
  const bookmarks = card("bookmark");
  const metrics = card("metric");
  const timeline = card("timeline");
  const grip = (root, index) => root.locator("[data-entry-grip]").nth(index);
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).cards, storage);
  const entries = root => root.locator("li:not([inert])");
  const rows = (root, label) => root.getByPlaceholder(label, { exact: true })
    .evaluateAll(elements => elements.map(element => element.value));
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await bookmarks.getByText("Alpha", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const initial = await saved();

  // Both the title-only link and the one with a URL have the same icon.
  const globes = bookmarks.locator("li svg.lucide-globe-2");
  assert.equal(await globes.count(), 3);
  const anchors = () => page.locator('[data-card-type="bookmark"], [data-card-type="metric"]')
    .evaluateAll(cards => cards.map(card => {
      const body = card.querySelector(".petal-card-body .petal-name-line").getBoundingClientRect();
      const box = card.getBoundingClientRect();
      return [body.x - box.x, body.y - box.y];
    }));
  const reading = await anchors();
  for (const mode of ["Edit", "Done", "Edit"]) {
    await button(mode).click();
    await settle();
    const now = await anchors();
    reading.forEach((point, i) => point.forEach((pos, axis) => {
      assert.ok(Math.abs(pos - now[i][axis]) < 1, mode + " moved the first entry");
    }));
    assert.equal(await globes.count(), 3);
  }

  // Newly opened blank fields must not be saved. Existing blank data stays intact.
  // Read the initial style synchronously after the render. This checks the
  // direction without assuming how many frames a busy WebKit run can paint.
  const entering = await button("Add link", bookmarks).evaluate(async add => {
    const root = add.closest("article");
    add.click();
    await Promise.resolve();
    const row = root.querySelector("li:last-child");
    const style = getComputedStyle(row);
    return {
      dy: new DOMMatrixReadOnly(style.transform).m42,
      opacity: Number(style.opacity),
      focused: row.contains(document.activeElement),
    };
  });
  assert.ok(entering.dy > 0 && entering.opacity < 1 && entering.focused);
  await bookmarks.getByPlaceholder("Link title", { exact: true }).last().fill("   ");
  await button("Add metric", metrics).click();
  await button("Done").click();
  await button("Edit").click();
  await bookmarks.locator("li[inert]").waitFor({ state: "detached" });
  await metrics.locator("li[inert]").waitFor({ state: "detached" });
  assert.equal(await entries(bookmarks).count(), 3);
  assert.equal(await entries(metrics).count(), 3);
  assert.deepEqual(await saved(), initial);

  async function start(root, index) {
    const handle = grip(root, index);
    await handle.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await handle.boundingBox();
    const cx = x + width / 2;
    await page.mouse.move(cx, y + height / 2);
    await page.mouse.down();
    return to => page.mouse.move(cx, to, { steps: 6 });
  }
  async function drag(root, from, to) {
    const move = await start(root, from);
    const target = await grip(root, to).boundingBox();
    await move(target.y + target.height / 2);
    await settle();
  }

  await drag(bookmarks, 0, 2);
  // Hold beyond the SaveQueue debounce. A preview must never reach storage.
  await page.waitForTimeout(340);
  assert.deepEqual(await saved(), initial);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await rows(bookmarks, "Link title"), ["Alpha", "Beta", "Gamma"]);
  await drag(bookmarks, 0, 2);
  await page.mouse.up();
  assert.deepEqual(await rows(bookmarks, "Link title"), ["Beta", "Gamma", "Alpha"]);
  const animated = await grip(bookmarks, 2).evaluate(handle => {
    handle.focus({ preventScroll: true });
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    return handle.closest("li").getAnimations().some(a => a.id === "entry-order");
  });
  assert.ok(animated);
  assert.deepEqual(await rows(bookmarks, "Link title"), ["Beta", "Alpha", "Gamma"]);
  assert.ok(await grip(bookmarks, 1).evaluate(el => document.activeElement === el));
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await rows(bookmarks, "Link title"), ["Beta", "Gamma", "Alpha"]);
  await page.keyboard.press("ArrowUp");
  await drag(metrics, 2, 0);
  await page.mouse.up();
  assert.deepEqual(await rows(metrics, "Label"), ["West", "North", "East"]);
  await button("Add metric", metrics).click();
  const restored = metrics.getByPlaceholder("Label", { exact: true }).last();
  assert.ok(await restored.evaluate(el => document.activeElement === el));
  await restored.fill("Restored");
  assert.deepEqual(await rows(metrics, "Label"), ["West", "North", "East", "Restored"]);
  assert.ok(await restored.evaluate(el => document.activeElement === el));

  // Keep the outer canvas stationary as the pointer scrolls the list.
  const scroller = timeline.locator(".petal-scroll").first();
  const canvas = page.locator(".petal-canvas");
  const first = await start(timeline, 0);
  const pageTop = await canvas.evaluate(el => el.scrollTop);
  const box = await scroller.boundingBox();
  await first(box.y + box.height - 2);
  await page.waitForFunction(el => el.scrollTop > 40, await scroller.elementHandle());
  assert.equal(await canvas.evaluate(el => el.scrollTop), pageTop);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await scroller.evaluate(el => el.scrollTop), 0);
  await settle();
  await drag(timeline, 0, 2);
  await page.mouse.up();
  assert.deepEqual(await timeline.locator("[data-entry]").evaluateAll(items =>
    items.slice(0, 4).map(item => item.dataset.entry)), ["t1", "t2", "t0", "t3"]);
  await button("Done").click();

  await page.waitForFunction(key => {
    const cards = JSON.parse(localStorage.getItem(key)).cards;
    return cards.find(c => c.id === "timeline").data.events[2].id === "t0";
  }, storage);
  const expected = structuredClone(initial);
  expected.find(c => c.id === "bookmark").data.primaryIndex = 1;
  const metric = expected.find(c => c.id === "metric").data;
  metric.primaryIndex = 1;
  metric.additional.unshift(metric.additional.pop());
  metric.additional[2].label = "Restored";
  const { events } = expected.find(c => c.id === "timeline").data;
  events.splice(2, 0, ...events.splice(0, 1));
  const stable = cards => cards.map(({ updatedAt, ...record }) => record).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(stable(await saved()), stable(expected));
  await page.reload();
  await bookmarks.getByText("Alpha", { exact: true }).waitFor();
  await entries(bookmarks).nth(1).getByText("Alpha", { exact: true }).waitFor();
  await entries(metrics).first().getByText("West", { exact: true }).waitFor();
  await entries(timeline).nth(2).getByText("Event 0", { exact: true }).waitFor();

  // Keep the destination of a keyboard move in view after the slide ends.
  await button("Edit").click();
  await grip(timeline, 2).focus();
  for (const [key, steps, index] of [["ArrowDown", 6, 8], ["ArrowUp", 8, 0]]) {
    for (let n = 0; n < steps; n++) await page.keyboard.press(key);
    const visible = await grip(timeline, index).evaluate(async handle => {
      const row = handle.closest("li");
      await Promise.allSettled(row.getAnimations().map(animation => animation.finished));
      const rect = handle.getBoundingClientRect();
      const viewport = handle.closest(".petal-scroll").getBoundingClientRect();
      return document.activeElement === handle && row.querySelector("[data-entry]").dataset.entry === "t0" &&
        rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom + 1;
    });
    assert.ok(visible, key + " should keep the reordered event in view");
  }
}
