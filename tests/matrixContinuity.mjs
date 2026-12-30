import assert from "node:assert/strict";

// Start the menu in the lower half of the viewport. The card below its
// header still has room, so a viewport midpoint heuristic would be wrong.
export async function testMatrixContinuity(page) {
  await page.setViewportSize({ width: 1200, height: 960 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const note = snap.cards.find(card => card.type === "note");
    const matrix = snap.cards.find(card => card.type === "table");
    snap.gridScale = 3;
    snap.cards = [
      { ...note, x: 0, y: 0, w: 10, h: 18 },
      { ...matrix, x: 0, y: 18, w: 10, h: 24, data: {
        columns: [
          { id: "city", label: "City", kind: "text" },
          { id: "status", label: "Status", kind: "status" },
          { id: "notes", label: "Notes", kind: "text" },
        ],
        rows: [
          { id: "a", cells: { city: "Kyoto", status: "Active", notes: "First" } },
          { id: "b", cells: { city: "Paris", status: "Paused", notes: "Second" } },
        ],
      } },
    ];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  const card = page.locator('[data-card-id="table"]');
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const header = name => button("Column · " + name);
  const menu = page.locator(".petal-popover").filter({ has: button("Remove column") });
  const row = name => menu.locator("[data-option]").filter({ hasText: name });
  const dots = page.getByRole("switch", { name: "Color dots" });
  const cell = (index, col) => card.locator("tbody tr").nth(index).locator("td").nth(col);
  const colors = () => card.locator("tbody tr td:nth-child(2) [data-option-dot]")
    .evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor));
  const close = async () => {
    await page.keyboard.press("Escape");
    // The popover leaves the accessibility tree before its exit finishes.
    await page.locator(".petal-matrix-menu").first().waitFor({ state: "detached" });
  };
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  async function cancelByKeyboard(trigger) {
    await trigger.press("Enter");
    const cancel = button("Cancel", page.getByRole("alertdialog"));
    await cancel.waitFor();
    assert.ok(await focused(cancel), "Confirmation should focus Cancel");
    await page.keyboard.press("Escape");
    await cancel.waitFor({ state: "hidden" });
    assert.ok(await focused(trigger), "Escape should restore focus to the initiating action");
  }

  // A different renderer may change intrinsic widths. The column to its
  // right must either stay still or traverse an intermediate position.
  async function watchNotes(trigger) {
    const frames = await trigger.evaluate(async el => {
      const notes = document.querySelector('th[data-column="notes"]');
      const position = () => notes.getBoundingClientRect().left;
      const values = [position()];
      el.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        values.push(position());
      } while (performance.now() - start < 500);
      return values;
    });
    const low = Math.min(...frames);
    const high = Math.max(...frames);
    assert.ok(high - low < 3 || frames.some(x => x > low + 1 && x < high - 1),
      "An adjacent column jumped " + Math.round(high - low) + "px");
  }
  const dividers = () => card.locator("tbody tr").evaluateAll(async rows => {
    const track = rows[0].lastElementChild;
    await Promise.all(track.getAnimations().map(a => a.finished));
    // Compare with a real CSS pixel in this engine. WebKit can report a
    // 1px border as 0.666667px at 150% scale.
    const probe = document.createElement("span");
    probe.style.borderBottom = "1px solid var(--card-border)";
    document.body.append(probe);
    const { borderBottomWidth } = getComputedStyle(probe);
    probe.remove();
    const line = node => {
      const style = getComputedStyle(node);
      if (style.backgroundImage === "none") return null;
      return style.backgroundOrigin === "border-box" ? style.backgroundSize : "misaligned";
    };
    return rows.map(row => {
      const cells = [...row.querySelectorAll("td[data-column]")];
      return {
        columns: cells.map(line),
        spacing: cells.map(cell => getComputedStyle(cell).borderBottomWidth === borderBottomWidth
          ? "hairline" : getComputedStyle(cell).borderBottomWidth),
        end: line(row),
        tools: line(row.lastElementChild),
        opacity: getComputedStyle(row.lastElementChild).opacity,
      };
    });
  });
  await card.locator("tbody tr").last().waitFor();
  const expectedDividers = opacity => [
    { columns: Array(3).fill("100% 1px"), spacing: Array(3).fill("hairline"),
      end: "44px 1px", tools: "100% 1px", opacity },
    { columns: Array(3).fill(null), spacing: Array(3).fill("0px"),
      end: null, tools: null, opacity },
  ];
  assert.deepEqual(await dividers(), expectedDividers("0"));
  await button("Edit").click();
  assert.deepEqual(await dividers(), expectedDividers("1"));
  await header("Status").click();
  await row("Active").waitFor();
  const box = await menu.boundingBox();
  const trigger = await header("Status").boundingBox();
  const bounds = await card.boundingBox();
  assert.ok(box.y >= trigger.y + trigger.height - 1, "Column actions should open below the header");
  assert.ok(box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width);
  assert.equal(await dots.getAttribute("aria-checked"), "true");
  const initialColors = await colors();
  assert.equal(new Set(initialColors).size, 2);

  // Rename in place without reusing or overwriting the add field.
  const add = menu.getByRole("textbox", { name: "Add option" });
  const rename = button("Rename option", row("Active"));
  await rename.press("Enter");
  const edit = menu.getByRole("textbox", { name: "Rename option" });
  await edit.waitFor();
  assert.ok(await edit.evaluate(el => !!el.closest("[data-option]")));
  assert.equal(await add.inputValue(), "");
  await edit.fill("Draft");
  await edit.press("Escape");
  await rename.waitFor();
  assert.ok(await focused(rename), "Escape should restore focus to the active option's rename control");
  assert.equal(await button("Active", card).count(), 1);

  // Activate removal on the first frame of the menu entrance. A scale
  // animation on the outer menu would also shift the unchanged label.
  await close();
  const change = await header("Status").evaluate(async header => {
    header.click();
    await new Promise(requestAnimationFrame);
    const line = document.querySelector(".petal-matrix-menu [data-option]");
    const el = line.querySelector('[data-action="remove"]');
    const label = [...line.querySelectorAll("span")].find(node => node.textContent === "Active" && !node.children.length);
    const measure = () => {
      const { x, y } = label.getBoundingClientRect();
      return { x, y, font: getComputedStyle(label).fontSize, height: line.getBoundingClientRect().height, time: performance.now() };
    };
    const frames = [measure()];
    el.click();
    await Promise.resolve();
    const mounted = !!line.querySelector('[role="alertdialog"]');
    frames.push(measure());
    const start = performance.now();
    while (line.isConnected && performance.now() - start < 500) {
      await new Promise(requestAnimationFrame);
      frames.push(measure());
    }
    return { frames, mounted, retained: label.isConnected };
  });
  assert.ok(change.retained, "Keep the selected label mounted throughout confirmation");
  const first = change.frames[0];
  const last = change.frames.at(-1);
  assert.ok(change.frames.every(frame => Math.abs(frame.x - first.x) <= 1 && Math.abs(frame.y - first.y) <= 1 &&
    frame.font === first.font), "The option label moved during expansion");
  assert.ok(change.mounted && change.frames[1].height <= first.height + 1,
    "The confirmation must mount collapsed");
  assert.ok(last.height > first.height + 1, "The confirmation must expand");
  // WebKit may miss the entire short transition under heavy load. Require
  // intermediate geometry whenever the browser actually delivered frames.
  const expanded = change.frames.findIndex(frame => frame.height >= last.height - 1);
  const opening = change.frames.slice(1, expanded + 1);
  if (opening.every((frame, i) => i === 0 || frame.time - opening[i - 1].time < 80)) {
    assert.ok(opening.some(frame => frame.height > first.height + 1 && frame.height < last.height - 1),
      "Expand the confirmation smoothly");
  }
  await button("Cancel", menu).click();

  await add.fill("Archived");
  await add.press("Enter");
  await row("Archived").waitFor();
  assert.deepEqual(await colors(), initialColors, "Extending the status list changed existing colors");
  await close();

  await header("City").click();
  await watchNotes(button("Code", menu));
  await watchNotes(button("Option", menu));
  await row("Kyoto").waitFor();
  assert.equal(await dots.getAttribute("aria-checked"), "false");
  assert.equal(await cell(0, 0).locator("[data-option-dot]").count(), 0);
  await dots.click();
  await cell(0, 0).locator("[data-option-dot]").waitFor();
  await dots.click();
  await close();

  // A new selection should animate its content even when the pointer is still.
  await button("Kyoto", card).click();
  const selection = page.getByRole("option", { name: "Paris", exact: true });
  const faded = await selection.evaluate(async el => {
    const cell = document.querySelector("tbody tr td");
    el.click();
    // Read the actual animation on the new label before a busy renderer
    // can skip past the intermediate frames of this brief fade.
    await Promise.resolve();
    return cell.getAnimations({ subtree: true }).some(({ effect }) =>
      effect.target.textContent.includes("Paris") && effect.getComputedTiming().activeDuration > 0 &&
      effect.getKeyframes().some(frame => Number(frame.opacity) < 1));
  });
  assert.ok(faded, "Changing the selected value should fade its label");

  // This path starts with a cell. Switching to Code replaces that button,
  // but the editor should stay on the header with its unused choices intact.
  await button("Paris", card).first().click();
  await button("Edit options").click();
  await button("Code", menu).click();
  await button("Option", menu).click();
  await row("Kyoto").waitFor();
  // WebKit may leave the body focused after a pointer click. Exercise
  // this path on both engines rather than relying on platform defaults.
  await page.evaluate(() => document.activeElement?.blur());
  await close();
  assert.ok(await focused(header("City")));

  const removeRow = button("Remove row", card).first();
  await cancelByKeyboard(removeRow);
  await removeRow.click();
  await button("Cancel").click();
  assert.equal(await card.locator("tbody tr").count(), 2);
  await removeRow.click();
  await button("Delete").click();
  await card.locator("tbody tr").nth(1).waitFor({ state: "detached" });
  await header("City").click();
  await cancelByKeyboard(button("Remove column"));
  await button("Remove column").click();
  await button("Cancel").click();
  assert.equal(await card.locator("th[data-column]").count(), 3);
  if (!(await button("Remove column").isVisible())) await header("City").click();
  await button("Remove column").click();
  await watchNotes(button("Delete"));
  await page.waitForFunction(() => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === "table");
    return data.rows.length === 1 && data.columns.length === 2;
  });
  // A canvas scroll that revealed the trigger can arrive after the click.
  // Keep the menu anchored during automatic reveal, then dismiss on a
  // subsequent deliberate scroll.
  await page.setViewportSize({ width: 1200, height: 620 });
  const bottom = await header("Status").evaluate(async el => {
    const view = el.closest(".petal-canvas");
    view.scrollTop = 5;
    const start = view.scrollTop;
    el.click();
    await new Promise(requestAnimationFrame);
    const panel = document.querySelector(".petal-matrix-menu:not([inert])");
    if (!panel) return null;
    // Deliver a previously queued resize deterministically, even in a
    // browser that already sent its native event before the opening click.
    window.dispatchEvent(new Event("resize"));
    const gaps = [];
    const began = performance.now();
    do {
      gaps.push(panel.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
      await new Promise(requestAnimationFrame);
    } while (performance.now() - began < 400);
    return {
      start, end: view.scrollTop, gaps, open: panel.isConnected && !panel.inert,
      inside: panel.getBoundingClientRect().bottom <= view.getBoundingClientRect().bottom + 1,
    };
  });
  assert.ok(bottom?.open && bottom.inside && bottom.end > bottom.start + 60,
    "Make space for column actions near the bottom of the page");
  assert.ok(bottom.gaps.every(gap => Math.abs(gap - 5) <= 2), "The menu should follow the header");
  await card.evaluate(el => { el.closest(".petal-canvas").scrollTop -= 24; });
  await page.locator(".petal-matrix-menu").first().waitFor({ state: "detached" });

  // A minimum-size card should keep confirmation actions accessible even
  // when a small window cannot fit the column editor inside the card.
  await page.setViewportSize({ width: 860, height: 440 });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const matrix = snap.cards.find(c => c.id === "table");
    snap.cards = [{ ...matrix, x: 0, y: 0, w: 3, h: 12 }];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await button("Edit").click();
  await button("Paused", card).waitFor();
  await header("Status").click();
  await row("Archived").waitFor();
  assert.equal(await dots.getAttribute("aria-checked"), "true");
  await button("Remove option", row("Paused")).click();
  // Playwright scrolls a target into view before clicking, so check that
  // the app itself revealed the focused action before we try to press it.
  await page.waitForFunction(() => {
    const action = document.activeElement;
    const menu = action.closest('[role="alertdialog"]')?.closest(".petal-matrix-menu");
    if (!menu) return false;
    const view = menu.getBoundingClientRect();
    const box = action.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  });
  await button("Cancel", menu).click();
  await row("Paused").waitFor();
  await cancelByKeyboard(button("Remove option", row("Paused")));
  await close();
  await header("Notes").click();
  await button("Code", menu).click();
  await close();
  assert.deepEqual(await card.locator("th[data-column]").allTextContents(), ["Status", "Notes"]);
  assert.equal(await cell(0, 1).locator("textarea").inputValue(), "Second");
}
