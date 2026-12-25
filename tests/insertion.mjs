import assert from "node:assert/strict";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards);
const settle = root => root.evaluate(el => Promise.allSettled(
  el.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations !== Infinity)
    .map(a => a.finished),
));

export async function testListInsert(page) {
  await page.setViewportSize({ width: 1360, height: 1060 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const card = (type, x, y, data) => ({
      ...snap.cards.find(c => c.type === type), x, y, w: 6, h: 21, data,
    });
    snap.cards = [
      card("bookmark", 0, 0, {
        title: "Last link", url: "", note: "", primaryIndex: 1, extra: "root",
        additional: [{ id: "first-link", title: "First link", url: "", note: "" }],
      }),
      card("metric", 6, 0, {
        label: "North", value: "42", caption: "", citation: "",
        additional: [
          { id: "south", label: "South", value: "12", caption: "", citation: "" },
          { id: "unused", label: "", value: "", caption: "", citation: "", legacy: "preserve" },
        ],
      }),
      card("directory", 0, 21, { entries: [
        { id: "d1", primary: "First contact" }, { id: "d2", primary: "Last contact" },
      ] }),
      card("accordion", 6, 21, { entries: ["Work", "Other", "Work"].map((category, index) => ({
        id: "h" + index, title: "Step " + index, category, detail: "", source: "",
      })) }),
    ];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  const card = type => page.locator('[data-card-type="' + type + '"]');
  const bookmarks = card("bookmark");
  const metrics = card("metric");
  const directory = card("directory");
  const guide = card("accordion");
  const initial = await snapshot(page);
  await button(page, "Edit").click();
  const insertLink = button(bookmarks, "Insert link here");
  await insertLink.click();
  await bookmarks.locator("[data-tile-draft]").waitFor();
  await button(page, "Done").click();
  await bookmarks.locator("[data-tile-draft]").waitFor({ state: "detached" });
  assert.deepEqual(await snapshot(page), initial);
  await button(page, "Edit").click();
  for (const [root, name, text] of [[bookmarks, "link", "Between links"], [metrics, "metric", "Middle"]]) {
    const placement = await button(root, "Insert " + name + " here").evaluate(async trigger => {
      const card = trigger.closest("article");
      trigger.click();
      await Promise.resolve();
      const field = card.querySelector("[data-tile-draft]");
      const entry = field.closest("li");
      const css = getComputedStyle(entry);
      return {
        position: [...entry.parentElement.children].indexOf(entry),
        focused: field.contains(document.activeElement),
        entering: +css.opacity < 1 && new DOMMatrix(css.transform).f > 0,
      };
    });
    assert.deepEqual(placement, { position: 1, focused: true, entering: true });
    await root.locator(":focus").fill(text);
    await root.locator("[data-tile-draft]").waitFor({ state: "detached" });
  }
  await button(directory, "Insert entry here").click();
  const newContact = directory.locator("li").nth(1);
  assert.ok(await newContact.evaluate(el => el.contains(document.activeElement)));
  await newContact.getByPlaceholder("Primary value").fill("Middle contact");
  await button(guide, "Work").click();
  await guide.getByText("Step 1", { exact: true }).waitFor({ state: "detached" });
  await button(guide, "Insert entry here").click();
  assert.equal(await guide.getByPlaceholder("Category").inputValue(), "Work");
  await guide.getByPlaceholder("Title", { exact: true }).fill("Middle step");
  await page.waitForFunction(() => {
    const data = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.type === "accordion").data;
    return data.entries[2]?.title === "Middle step";
  });
  await button(page, "Done").click();
  const records = await snapshot(page);
  const saved = type => records.find(c => c.type === type).data;
  assert.equal(saved("bookmark").extra, "root");
  assert.equal(saved("bookmark").primaryIndex, 2);
  assert.deepEqual(saved("bookmark").additional.map(item => item.title), ["First link", "Between links"]);
  const metric = saved("metric");
  assert.deepEqual(metric.additional.map(item => item.id), ["unused", "south"]);
  assert.equal(metric.additional[0].legacy, "preserve");
  assert.equal(metric.additional[0].label, "Middle");
  assert.deepEqual(saved("directory").entries.map(item => item.primary), ["First contact", "Middle contact", "Last contact"]);
  assert.deepEqual(saved("accordion").entries.map(item => item.title), ["Step 0", "Step 1", "Middle step", "Step 2"]);
  await page.reload();
  await bookmarks.getByText("Between links").waitFor();
  assert.deepEqual(await snapshot(page), records);
}

export async function testMatrixInsert(page) {
  await page.setViewportSize({ width: 1320, height: 945 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const matrix = snap.cards.find(card => card.type === "table");
    snap.cards = [{ ...matrix, x: 0, y: 0, w: 12, h: 32, data: {
      columns: [{ id: "city", label: "City", kind: "text" }, { id: "state", label: "State", kind: "status" }],
      rows: [
        { id: "a", cells: { city: "Beijing", state: "Active" }, source: "Original" },
        { id: "b", cells: { city: "Kyoto", state: "Ready" } },
        { id: "c", cells: { city: "Osaka", state: "Paused" } },
      ],
    } }];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  await button(page, "Edit").click();
  const matrix = page.locator("table");
  const row = id => matrix.locator('[data-row="' + id + '"]');
  const header = name => button(matrix, "Column · " + name);
  const menu = page.locator(".petal-matrix-menu:not([inert])");
  const grip = id => button(row(id), "Reorder row");
  const order = () => matrix.locator("tbody tr").evaluateAll(rows => rows.map(r => r.dataset.row));
  const data = async () => (await snapshot(page))[0].data;
  const active = page.locator("table :focus");
  const close = () => page.locator(".petal-matrix-menu").waitFor({ state: "detached" });
  for (const [side, city] of [["above", "Chengdu"], ["below", "Nanjing"]]) {
    await button(row("b"), "Insert row").click();
    const insert = button(menu, "Insert row " + side);
    const moved = await insert.evaluate(async el => {
      const last = document.querySelector('[data-row="c"] td');
      el.click();
      await Promise.resolve();
      const animation = last.getAnimations().find(a => a.id === "matrix-move");
      return !!animation && animation.effect.getTiming().duration > 100;
    });
    assert.ok(moved, "The row below should ease out of the way");
    assert.equal(await active.evaluate(el => el.tagName), "TEXTAREA");
    await active.fill(city);
    await close();
    const frame = await matrix.evaluate(el => {
      const shell = el.closest(".petal-shell-bg");
      const rect = shell.getBoundingClientRect();
      const sidebar = shell.querySelector("aside nav");
      return { pan: shell.scrollLeft, sidebarVisible: sidebar.getBoundingClientRect().left >= rect.left };
    });
    assert.deepEqual(frame, { pan: 0, sidebarVisible: true });
  }
  const initial = await order();
  assert.deepEqual([initial[0], initial[2], initial[4]], ["a", "b", "c"]);
  assert.equal(new Set(initial).size, 5);

  for (const [name, side, label] of [["State", "left", "Middle"], ["City", "right", "Region"]]) {
    await header(name).click();
    await button(menu, "Insert column " + side).click();
    assert.ok(await active.evaluate(el => el.tagName === "INPUT" && el.selectionEnd === el.value.length));
    await active.fill(label);
    await close();
    await settle(matrix);
  }
  await header("State").click();
  const ready = menu.locator("[data-option]").filter({ hasText: "Ready" });
  const insert = button(ready, "Insert option above");
  const option = menu.getByRole("textbox", { name: "Insert option above" });
  await insert.click();
  await option.fill("Active");
  await option.press("Enter");
  assert.equal(await option.getAttribute("aria-invalid"), "true");
  await option.press("Escape");
  await option.waitFor({ state: "hidden" });
  await insert.click();
  await option.fill("Waiting");
  await insert.click();
  assert.equal(await option.inputValue(), "Waiting");
  assert.ok(await option.evaluate(el => document.activeElement === el));
  await option.press("Enter");
  await menu.getByText("Waiting", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await close();
  await settle(matrix);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards[0].data.columns[3]?.options?.[1] === "Waiting");
  const before = await data();
  assert.deepEqual(before.columns.map(col => col.label), ["City", "Region", "Middle", "State"]);
  assert.deepEqual(before.columns[3].options.slice(0, 3), ["Active", "Waiting", "Ready"]);
  assert.deepEqual(before.rows.map(row => row.cells.city), ["Beijing", "Chengdu", "Kyoto", "Nanjing", "Osaka"]);
  assert.equal(before.rows[0].source, "Original");
  for (const entry of before.rows) for (const col of before.columns.slice(1, 3)) assert.equal(entry.cells[col.id], "");

  // Dragging previews a permutation. Only release changes storage.
  const drag = async () => {
    const box = await grip("a").boundingBox();
    const dest = await row("b").boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, dest.y + dest.height / 2, { steps: 6 });
    await matrix.locator("tr[data-moving]").waitFor();
    assert.deepEqual(await data(), before);
    assert.ok(await row("b").evaluate(el => parseFloat(el.style.translate.split(" ")[1]) < 0));
  };
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await settle(matrix);
  assert.deepEqual(await order(), initial);
  assert.deepEqual(await data(), before);
  await drag();
  await page.mouse.up();
  await settle(matrix);
  assert.deepEqual(await order(), [initial[1], "b", "a", initial[3], "c"]);
  await grip("a").press("ArrowUp");
  assert.ok(await grip("a").evaluate(el => el === document.activeElement));
  await settle(matrix);
  assert.deepEqual(await order(), [initial[1], "a", "b", initial[3], "c"]);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards[0].data.rows[1].id === "a");
  const result = await data();
  assert.deepEqual(result.rows, [before.rows[1], before.rows[0], ...before.rows.slice(2)]);
  await page.reload();
  await matrix.waitFor();
  assert.deepEqual(await order(), result.rows.map(item => item.id));
  assert.deepEqual(await data(), result);
}

export async function testNarrowMatrix(page) {
  await page.setViewportSize({ width: 1000, height: 720 });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const matrix = snap.cards.find(c => c.type === "table");
    const columns = Array.from({ length: 7 }, (_, i) => ({
      id: "c" + i, kind: i === 1 ? "status" : "text", label: i === 0 ? "City" : i === 1 ? "State" : "Col " + i,
    }));
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: "r" + i, cells: { c0: "City " + i, c1: "Active", c2: i === 1 ? "Tall cell ".repeat(7) : "Short" },
    }));
    snap.cards = [{ ...matrix, x: 0, y: 0, w: 3, h: 12, data: { columns, rows } }];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  await button(page, "Edit").click();
  const matrix = page.locator("table");
  const menu = page.locator(".petal-matrix-menu:not([inert])");
  const first = matrix.locator('[data-row="r0"]');
  // A locator click would scroll the page for us and hide a covered control.
  const point = async locator => {
    const { x, y, width, height } = await locator.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    assert.ok(await locator.evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("button") === el;
    }), "The control must be a real pointer target at the initial scroll offset");
  };
  await point(button(matrix, "Column · City"));
  await point(button(first, "Reorder row"));
  await page.mouse.down();
  const next = await matrix.locator('[data-row="r1"]').boundingBox();
  const handle = await button(first, "Reorder row").boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, next.y + 6, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await matrix.locator("tr[data-row]").evaluateAll(rows =>
    rows.slice(0, 2).map(row => row.dataset.row)), ["r1", "r0"]);
  assert.ok(await button(first, "Reorder row").evaluate(el => {
    const box = el.getBoundingClientRect();
    const view = el.closest(".petal-scroll");
    return box.y >= el.closest("table").tHead.getBoundingClientRect().bottom &&
      box.bottom <= view.getBoundingClientRect().top + view.clientHeight;
  }));
  await point(button(first, "Insert row"));
  await page.mouse.down();
  await page.mouse.up();
  await button(menu, "Insert row below").click();
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
  const cell = matrix.locator("textarea:focus");
  await cell.fill("Added");
  assert.ok(await cell.evaluate(el => {
    const view = el.closest(".petal-scroll");
    const edge = el.closest("tr").lastElementChild.getBoundingClientRect().left;
    const rect = el.getBoundingClientRect();
    return rect.left >= view.getBoundingClientRect().left - 1 && rect.right <= edge + 1;
  }));
  await button(matrix, "Column · State").click();
  const last = menu.locator("[data-option]").filter({ hasText: "Paused" });
  await button(last, "Insert option above").click();
  // In reduced motion the very first frame must already include the warning.
  // Waiting for a locator alone can miss a zero-height first paint.
  await menu.evaluate(el => {
    const observer = new MutationObserver(() => {
      const alert = el.querySelector('[role="alert"]');
      if (!alert) return;
      observer.disconnect();
      el.dataset.firstWarningOverflow = String(alert.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    });
    observer.observe(el, { subtree: true, childList: true });
  });
  await menu.getByRole("textbox", { name: "Insert option above" }).fill("Ready");
  const warning = menu.getByRole("alert");
  await warning.waitFor();
  assert.ok(await menu.evaluate(el => Number(el.dataset.firstWarningOverflow) <= 1));
  assert.ok(await warning.evaluate(el => el.getBoundingClientRect().bottom <=
    el.closest(".petal-matrix-menu").getBoundingClientRect().bottom + 1));
}
