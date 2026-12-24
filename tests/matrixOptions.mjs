import assert from "node:assert/strict";

export async function testMatrixOptions(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const matrix = snap.cards.find(card => card.type === "table");
    matrix.y = 0;
    matrix.data = {
      columns: [
        { id: "city", label: "City", kind: "text" },
        { id: "status", label: "Status", kind: "status" },
        { id: "notes", label: "Notes", kind: "text" },
      ],
      rows: [
        { id: "a", cells: { city: "Chengdu", status: "Active", notes: "First" } },
        { id: "b", cells: { city: "Shenzhen", status: "Ready", notes: "Second" } },
      ],
    };
    snap.cards = [matrix];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  const table = page.locator("table");
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const input = name => page.getByRole("textbox", { name, exact: true });
  const option = name => page.getByRole("option", { name, exact: true });
  const item = name => page.locator("[data-option]").filter({ hasText: name });

  // A narrow matrix should still allow a full, keyboard-accessible picker.
  await button("Edit").click();
  await button("Column · City").click();
  await button("Option").click();
  await item("Shenzhen").waitFor();
  await input("Add option").fill(" Chengdu ");
  await page.getByRole("alert").filter({ hasText: "Option already exists" }).waitFor();
  assert.equal(await button("Add option").isDisabled(), true);
  await input("Add option").fill("Paris");
  await input("Add option").press("Enter");
  await page.keyboard.press("Escape");
  await button("Chengdu").click();
  await option("Paris").waitFor();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  await button("Paris").click();
  await button("Edit options").click();
  await button("Rename option", item("Paris")).click();
  await input("Rename option").fill("London");
  await input("Rename option").press("Enter");
  await button("London").waitFor();
  await button("Remove option", item("London")).click();
  await button("Cancel").click();
  await button("London").waitFor();
  await button("Remove option", item("London")).click();
  await button("Remove").click();
  await page.keyboard.press("Escape");
  const empty = button("Choose an option", table);
  await empty.click();
  assert.equal(await option("London").count(), 0);
  await option("Chengdu").click();
  await button("Active").click();
  await option("Ready").waitFor();
  assert.equal(await option("Chengdu").count(), 0);
  await page.keyboard.press("Escape");

  // Pasted options extend only the column they belong to.
  await button("Chengdu").evaluate(el => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => "Beijing\tReady\nBeijing\tPaused" } });
    el.dispatchEvent(event);
  });
  await button("Beijing").first().click();
  await option("Beijing").waitFor();
  await page.keyboard.press("Escape");

  await button("Column · City").click();
  const animated = await button("Move right").evaluate(async el => {
    el.click();
    await Promise.resolve();
    return ["thead", "tbody"].map(selector =>
      document.querySelector(selector).getAnimations({ subtree: true }).some(animation => animation.id === "matrix-move"));
  });
  assert.deepEqual(animated, [true, true]);
  await button("Done").click();
  await page.waitForFunction(() => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0];
    return data.columns[1].id === "city";
  });
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data);
  assert.deepEqual(data.columns[1].options, ["Chengdu", "Shenzhen", "Beijing"]);
  assert.equal(data.columns[0].options, undefined);
  assert.deepEqual(data.rows[0], { id: "a", cells: { city: "Beijing", status: "Ready", notes: "First" } });
  await page.reload();
  await table.getByText("Beijing").first().waitFor();
  assert.deepEqual(await table.locator("thead th").allTextContents(), ["Status", "City", "Notes", ""]);
}
