import assert from "node:assert/strict";

async function measure(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const groups = [
      "article .petal-card-title",
      ".petal-prosemirror p",
      "[data-entry]",
      ".petal-card-body [data-entry] .petal-name-line",
      "article table, article th, article td",
      "article [data-media-id] > button:first-child",
      ".react-flow__node",
      '[data-card-type="metric"] .petal-card-body .petal-name-line',
      '[data-card-type="bookmark"] .petal-card-body .petal-name-line:has(span)',
    ];
    return Object.fromEntries(
      groups.map((query) => [
        query,
        Array.from(document.querySelectorAll(query), (el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [x, y, width, height].map((n) => Math.round(n * 10) / 10);
        }),
      ]),
    );
  });
}

export async function testEditGeometry(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const card = (id) => snap.cards.find((record) => record.id === id);
    card("note").title = "One long note title · An editable heading";
    card("note").data.html = "<p>Note body with a line long enough to wrap on a narrow card.</p>";
    card("directory").data.entries = [
      {
        id: "legacy",
        label: "Repeated title",
        primary: "Repeated title",
        secondary: "Local storage",
        tag: "DB",
      },
      {
        id: "second",
        label: "Project contact",
        primary: "A long name that wraps",
        secondary: "Support in two languages 中文",
        tag: "Staff",
      },
      { id: "third", primary: "Name only" },
    ];
    card("table").data = {
      columns: [
        { id: "name", label: "Name", kind: "text" },
        { id: "status", label: "Status", kind: "status" },
        { id: "engine", label: "Engine", kind: "mono" },
        { id: "note", label: "Description", kind: "text" },
      ],
      rows: Array.from({ length: 4 }, (_, i) => ({
        id: "row" + i,
        cells: {
          name: "Entry " + i,
          status: "Ready",
          engine: "TipTap v3",
          note: "A specification and its supporting documents",
        },
      })),
    };
    card("media").showTitle = false;
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  await page.locator(".petal-prosemirror").first().waitFor();
  await page.locator(".react-flow__node").first().waitFor();
  const button = (name) => page.getByRole("button", { name, exact: true });
  // Include all nine cards and a title-less one, without auto-scrolling during clicks.
  for (const width of [1440, 964]) {
    await page.setViewportSize({ width, height: 1980 });
    await measure(page);
    const initial = await measure(page);
    assert.equal(initial["article .petal-card-title"].length, 8);
    await button("Edit").click();
    assert.deepEqual(await measure(page), initial);
    await page.locator(".petal-prosemirror p").first().click();
    await page.locator(".petal-note-tools").waitFor();
    assert.deepEqual(await measure(page), initial);
    await page.getByPlaceholder("Role or label").click();
    assert.deepEqual(await measure(page), initial);
    await button("Done").click();
    assert.deepEqual(await measure(page), initial);
  }

  await button("Edit").click();
  const directory = page.locator('[data-entry="third"]');
  await directory.getByRole("button", { name: "Show details" }).click();
  await directory.getByPlaceholder("Role or label").fill("Operations");
  const firstColumn = page.locator("thead th").first();
  await firstColumn.hover();
  const remove = firstColumn.getByRole("button", { name: "Remove column" });
  assert.equal(await remove.count(), 0);
  await firstColumn.locator("button[aria-expanded]").click();
  await remove.waitFor();
  await page.keyboard.press("Escape");
  await remove.waitFor({ state: "hidden" });
  const cell = page.locator("tbody tr").first().locator("textarea").first();
  await cell.fill("A modified entry that wraps over multiple lines");
  const timeline = page.locator('[data-entry="t2"]');
  await timeline.getByRole("button", { name: "Edit entry" }).click();
  await timeline.getByPlaceholder("Title", { exact: true }).fill("A revised event");
  await timeline.getByRole("button", { name: "Finish editing entry" }).click();
  await button("Done").click();
  await timeline.getByText("A revised event").waitFor();
  await directory.getByText("Operations").waitFor();
  await page.getByText("A modified entry that wraps over multiple lines").waitFor();
}
