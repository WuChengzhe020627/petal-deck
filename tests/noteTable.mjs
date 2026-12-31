import assert from "node:assert/strict";
import { answer, ask, button, snapshot, start } from "./lumen.mjs";

export async function testWideTable(page) {
  await start(page);
  const markdown = "| Name | Time | Room | Limit |\n|---|---|---|---|\n| Batch | Noon | Hall | 24°C |";
  const wide = ["Case", "---", "Test"].map(cell => "|" + (cell + "|").repeat(10)).join("\n");
  await ask(page, "Make a reference table");
  await answer(page, {
    answer: markdown + "\n\n" + wide,
    operations: [{ op: "create_card", type: "note", title: "Sheet", data: { text: markdown } }],
  });
  const scroll = async table => {
    await table.waitFor();
    assert.ok(await table.evaluate(el => el.scrollWidth > el.clientWidth));
    await table.and(page.locator('[tabindex="0"]')).waitFor();
    const edges = () => table.evaluate(el => ({
      left: parseFloat(el.style.getPropertyValue("--fade-left")),
      right: parseFloat(el.style.getPropertyValue("--fade-right")),
      mask: getComputedStyle(el).maskImage !== "none",
    }));
    assert.deepEqual(await edges(), { left: 0, right: 22, mask: true });
    await table.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => {
      const el = document.activeElement;
      return el.scrollLeft > 0 && el.style.getPropertyValue("--fade-right") === "0px";
    });
    assert.deepEqual(await edges(), { left: 22, right: 0, mask: true });
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => document.activeElement?.scrollLeft === 0);
  };
  const replies = page.getByRole("log").locator(".petal-markdown .petal-note-table");
  await scroll(replies.first());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await replies.nth(1).focus();
  for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(key);
  await page.waitForFunction(() => document.activeElement.scrollLeft === 176, null, { timeout: 3000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await scroll(page.locator("[data-note-preview] .petal-note-table"));
  await button(page, "Apply to Canvas").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  const table = page.locator("[data-card-id] .petal-note-table");
  await scroll(table);
  const height = await table.evaluate(el => el.offsetHeight);
  const toggle = button(page, "Toggle Lumen");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await toggle.click();
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-card-id] .petal-note-table");
    return el.scrollWidth === el.clientWidth && el.tabIndex === -1 && getComputedStyle(el).maskImage === "none";
  });
  assert.equal(await table.evaluate(el => el.offsetHeight), height);
  await toggle.click();
  await table.and(page.locator('[tabindex="0"]')).waitFor();
  await button(page, "Edit").click();
  await table.locator("td").first().click();
  assert.equal(await table.getAttribute("tabindex"), null);
  assert.equal(await table.evaluate(el => getComputedStyle(el).maskImage), "none");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => getSelection().anchorNode.parentElement.closest("td").textContent), "Noon");
  await button(page, "Done").click();
  await table.and(page.locator('[tabindex="0"]')).waitFor();
  await page.reload();
  await table.waitFor();
  const html = (await snapshot(page)).cards.find(c => c.title === "Sheet").data.html;
  assert.doesNotMatch(html, /tabindex|data-fade|--fade-/);
}

export async function testNoteTable(page) {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const note = snap.cards.find(card => card.id === "note");
    note.w = 10;
    note.h = 24;
    note.data.html = '<table><tbody><tr><th><p>Group</p></th><th><p>Cost</p></th></tr>' +
      '<tr><td><p><strong>Tea</strong></p></td><td><p>10</p></td></tr>' +
      '<tr><td><p>Milk <span data-petal-math="inline">x^2</span></p></td><td><p>20</p></td></tr>' +
      '</tbody></table><p>End</p>';
    snap.cards = [note];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  const cells = note.locator("td");
  const menu = page.locator("[data-note-table-tools]");
  const tools = button(page, "Table tools");
  async function run(name) {
    await tools.click();
    await button(page, name).click();
    await menu.waitFor({ state: "hidden" });
  }
  await cells.first().waitFor();
  await button(page, "Edit").click();
  await cells.first().click();
  await run("Merge with cell below");
  assert.equal(await cells.count(), 3);
  assert.equal(await cells.first().getAttribute("rowspan"), "2");
  assert.equal(await cells.first().locator("strong").textContent(), "Tea");
  assert.equal(await cells.first().locator("[data-latex]").getAttribute("data-latex"), "x^2");
  assert.deepEqual(await cells.allTextContents().then(text => text.slice(1)), ["10", "20"]);
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await cells.count(), 4);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.equal(await cells.count(), 3);

  const first = await note.locator("th").first().boundingBox();
  const boundary = first.x + first.width - 2;
  const y = first.y + first.height / 2;
  await page.mouse.move(boundary, y);
  await note.locator(".column-resize-handle").first().waitFor();
  await page.mouse.down();
  await page.mouse.move(boundary - 52, y, { steps: 6 });
  await page.mouse.up();
  await button(page, "Done").click();
  await page.waitForFunction(() => {
    const html = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data.html;
    return html.includes('rowspan="2"') && html.includes("colwidth=");
  });
  const saved = (await snapshot(page)).cards[0].data.html;
  assert.match(saved, /data-petal-parts="1,1"/);
  await page.reload();
  await cells.first().waitFor();
  assert.equal(await cells.count(), 3);
  assert.ok((await note.locator("th").first().boundingBox()).width < first.width - 42);
  await button(page, "Edit").click();
  await cells.first().click();
  await run("Reset column widths");
  await cells.first().click();
  await run("Split cell");
  assert.equal(await cells.count(), 4);
  assert.equal(await cells.first().textContent(), "Tea");
  assert.equal(await cells.nth(2).locator("[data-latex]").getAttribute("data-latex"), "x^2");
  // Two pre-existing vertical groups must split back in row-major order.
  await cells.first().click();
  await run("Merge with cell below");
  await cells.nth(1).click();
  await run("Merge with cell below");
  await cells.first().click();
  await run("Merge with cell on right");
  assert.equal(await cells.count(), 1);
  await cells.first().click();
  await run("Split cell");
  assert.equal(await cells.count(), 4);
  assert.equal(await cells.nth(1).textContent(), "10");
  assert.equal(await cells.nth(2).locator("[data-latex]").getAttribute("data-latex"), "x^2");
  await cells.first().click();
  await run("Merge with cell on right");
  assert.equal(await cells.first().getAttribute("colspan"), "2");
  await cells.first().click();
  await run("Split cell");
  assert.equal(await cells.nth(1).textContent(), "10");
  // Insert through a spanning cell from the adjacent, unmerged column.
  // A later split must still pair Milk and its formula with the 20 row.
  await cells.first().click();
  await run("Merge with cell below");
  await cells.nth(1).click();
  await run("Insert row below");
  assert.equal(await cells.first().getAttribute("rowspan"), "3");
  assert.equal(await cells.first().getAttribute("data-petal-parts"), "1,0,1");
  await cells.first().click();
  await run("Split cell");
  assert.equal(await cells.count(), 6);
  assert.equal(await cells.nth(2).textContent(), "");
  assert.equal(await cells.nth(4).locator("[data-latex]").getAttribute("data-latex"), "x^2");
  assert.equal(await cells.nth(5).textContent(), "20");
  await cells.nth(2).click();
  await tools.click();
  await button(page, "Remove selected rows").click();
  await menu.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await cells.count(), 6);
  await button(page, "Remove selected rows").click();
  await menu.getByRole("button", { name: "Remove", exact: true }).click();
  await menu.waitFor({ state: "hidden" });
  assert.equal(await cells.count(), 4);
  assert.equal(await cells.last().textContent(), "20");

  // CellSelection.replace would empty the rest of the selection and nest
  // the entire table in the last cell. Exercise the real paste event.
  await cells.first().click();
  const pasteRange = source => note.evaluate((root, markdown) => {
    const { editor } = root;
    const positions = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell") positions.push(pos);
    });
    editor.commands.setCellSelection({ anchorCell: positions[0], headCell: positions[3] });
    const data = new DataTransfer();
    data.setData("text/plain", markdown);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    root.dispatchEvent(event);
  }, source);
  const values = table => table.locator("tr").evaluateAll(rows =>
    rows.map(row => Array.from(row.cells, cell => cell.textContent)));
  const tables = note.locator("table");
  const original = await values(tables.first());
  const grid = "| A | B |\n| --- | --- |\n| C | D |";
  await pasteRange(grid);
  assert.equal(await tables.count(), 1);
  assert.deepEqual(await values(tables.first()), [["Group", "Cost"], ["A", "B"], ["C", "D"]]);
  await page.keyboard.press("ControlOrMeta+z");
  assert.deepEqual(await values(tables.first()), original);

  // A source larger than the selected rectangle must not be silently clipped.
  // Mixed content also belongs after the original table, before its next sibling.
  for (const source of [grid + "\n| E | F |", "## Intro\n\n" + grid + "\n\n**Tail**"]) {
    await pasteRange(source);
    assert.equal(await tables.count(), 2);
    assert.equal(await note.locator("table table").count(), 0);
    assert.deepEqual(await values(tables.first()), original);
    const expected = [["A", "B"], ["C", "D"]];
    if (source.startsWith("#")) {
      assert.equal(await note.locator(":scope > h2").textContent(), "Intro");
      assert.equal(await note.locator(":scope > p > strong").textContent(), "Tail");
    } else expected.push(["E", "F"]);
    assert.deepEqual(await values(tables.last()), expected);
    assert.equal(await note.locator(":scope > p").last().textContent(), "End");
    await page.keyboard.press("ControlOrMeta+z");
    assert.equal(await tables.count(), 1);
    assert.deepEqual(await values(tables.first()), original);
  }
}
