import assert from "node:assert/strict";

export async function testMatrixSpan(page) {
  await page.setViewportSize({ width: 1260, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const matrix = snap.cards.find(card => card.type === "table");
    snap.cards = [{ ...matrix, x: 0, y: 0, w: 12, h: 25, data: {
      columns: [
        { id: "topic", label: "Topic", kind: "text", source: "Original" },
        { id: "city", label: "City", kind: "text" },
        { id: "state", label: "State", kind: "status" },
      ],
      rows: [
        { id: "a", cells: { topic: "East", city: "Kyoto", state: "Active" }, source: "Original" },
        { id: "b", cells: { topic: "East", city: "Tokyo", state: "Active" } },
        { id: "c", cells: { topic: "West", city: "Lyon", state: "Ready" } },
        { id: "d", cells: { topic: "", city: "Nice", state: "Paused" } },
      ],
    } }];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const grid = page.locator("table");
  const row = id => grid.locator('[data-row="' + id + '"]');
  const cell = (id, column = "topic") => row(id).locator('td[data-column="' + column + '"]');
  const menu = page.locator(".petal-matrix-menu:not([inert])");
  const settle = async () => {
    await page.locator(".petal-matrix-menu").waitFor({ state: "detached" });
    await grid.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)).then(() => {}));
  };
  const actions = target => button("Merge or split cells", target);
  const change = async (target, action) => {
    await actions(target).click();
    await button(action, menu).click();
    await settle();
  };
  const down = "Merge with cell below";
  const up = "Merge with cell above";
  await button("Edit").click();
  await actions(cell("a")).click();
  const motion = await button(down, menu).evaluate(async el => {
    el.click();
    await Promise.resolve();
    const cell = document.querySelector('td[rowspan="2"]');
    return cell?.getAnimations().some(a => a.id === "matrix-move");
  });
  assert.ok(motion, "The upper value eases to the middle of its new span");
  await settle();
  assert.equal(await cell("b").count(), 0);
  assert.equal(await cell("a").locator("textarea").count(), 1);
  const height = async target => (await target.boundingBox()).height;
  assert.ok(Math.abs(await height(cell("a")) - await height(cell("a", "city")) - await height(cell("b", "city"))) < 1);
  await cell("b", "city").locator("textarea").fill("Osaka");
  await cell("a").locator("textarea").fill("Asia");
  await change(cell("b", "state"), up);
  await button("Active", cell("a", "state")).click();
  await page.getByRole("option", { name: "Planned", exact: true }).click();
  await settle();
  await change(cell("c"), up);
  assert.equal(await cell("a").getAttribute("rowspan"), "3");
  // Distinct labels coexist without silently discarding one. Editing through
  // an empty or identical value must not unmount the second textarea.
  const west = cell("a").locator("textarea").nth(1);
  await west.fill("");
  await west.pressSequentially("Asia Pacific");
  assert.equal(await west.inputValue(), "Asia Pacific");
  await button("Done").click();
  await cell("a").getByText("Asia Pacific", { exact: true }).waitFor();
  await button("Edit").click();

  const resize = page.getByRole("separator", { name: "Resize column · City", exact: true });
  const header = grid.locator('th[data-column="city"]');
  const width = async () => (await header.boundingBox()).width;
  const initial = await width();
  const drag = async () => {
    const box = await resize.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 53, y, { steps: 4 });
    assert.ok(Math.abs(await width() - initial - 53) <= 1);
  };
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.ok(Math.abs(await width() - initial) <= 1);
  await drag();
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data.columns[1].width);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await grid.waitFor();
  assert.equal(await cell("a").getAttribute("rowspan"), "3");
  assert.ok(Math.abs(await width() - initial - 53) <= 1);
  await button("Edit").click();
  await resize.press("ArrowLeft");
  assert.ok(Math.abs(await width() - initial - 45) <= 1);
  await button("Column · City").click();
  await button("Reset column width", menu).click();
  await settle();
  assert.ok(Math.abs(await width() - initial) <= 1);
  await change(cell("a"), "Split cell");
  await change(cell("a", "state"), "Split cell");
  await page.waitForFunction(() => {
    const data = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data;
    return !data.rows.some(r => r.mergeKeys) && !data.columns[1].width;
  });
  const result = await page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data);
  assert.deepEqual(result.rows.map(row => Object.values(row.cells)), [
    ["Asia", "Kyoto", "Planned"], ["Asia", "Osaka", "Planned"], ["Asia Pacific", "Lyon", "Ready"], ["", "Nice", "Paused"],
  ]);
  assert.equal(result.rows[0].source, "Original");
  assert.equal(result.columns[0].source, "Original");

  // A row inserted in the middle extends only the selected column. Deleting
  // the top row must preserve the sole visible label on the remaining member.
  await change(cell("c"), down);
  await button("Insert row", row("c")).click();
  await button("Insert row below", menu).click();
  await settle();
  assert.equal(await cell("c").getAttribute("rowspan"), "3");
  assert.equal(await grid.locator("textarea:focus").evaluate(el => el.closest("td").dataset.column), "city");
  await button("Remove row", row("c")).click();
  await button("Delete", menu).click();
  await settle();
  const transferred = grid.locator('td[rowspan="2"] textarea');
  assert.equal(await transferred.inputValue(), "Asia Pacific");
  await button("Reorder row", row("b")).press("ArrowDown");
  assert.equal(await grid.locator('td[rowspan="2"]').count(), 0);
  assert.equal(await cell("b").locator("textarea").inputValue(), "Asia");
}
