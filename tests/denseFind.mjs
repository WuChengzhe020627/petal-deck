import assert from "node:assert/strict";

export async function testDenseFind(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const workspace = JSON.parse(localStorage.getItem(key));
    const note = workspace.cards.find(card => card.id === "card-gs-brief");
    note.data.html = "<p>" + "needle ".repeat(3000) + "</p><p>margin margin</p>";
    workspace.cards = [note];
    localStorage.setItem(key, JSON.stringify(workspace));
  });
  await page.reload();
  const note = page.locator(".petal-prosemirror").first();
  await note.waitFor();
  const search = page.getByRole("combobox").first();
  const count = value => page.waitForFunction(
    text => document.querySelector('[aria-label="Find on this page"]')?.textContent === text,
    value,
  );
  const atStart = () => page.waitForFunction(() =>
    document.querySelector(".petal-prosemirror").closest(".petal-scroll").scrollTop < 2,
  );
  await search.fill("needle");
  await count("1 / 3000");
  const highlights = await page.evaluate(() => !!CSS.highlights);
  if (highlights) {
    const size = await page.evaluate(() => CSS.highlights.get("petal-find").size);
    assert.ok(size > 1 && size < 500, "only the visible part of the long paragraph needs paint");
    await note.evaluate(el => {
      const scroller = el.closest(".petal-scroll");
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) / 2;
    });
    await page.waitForFunction(() =>
      [...CSS.highlights.get("petal-find")].some(range =>
        range.startOffset > 1400 * 7 && range.startOffset < 1600 * 7),
    );
    await page.getByRole("option").filter({ hasText: "Workspace Brief" }).click();
    await atStart();
  }
  await search.press("Shift+Enter");
  await count("3000 / 3000");
  await page.waitForFunction(() => {
    const view = document.querySelector(".petal-prosemirror").closest(".petal-scroll");
    return view.scrollTop > 0.9 * (view.scrollHeight - view.clientHeight);
  });
  await search.press("Enter");
  await count("1 / 3000");
  await atStart();
  await search.fill("margin");
  await count("1 / 2");
  if (highlights) assert.equal(await page.evaluate(() => CSS.highlights.get("petal-find").size), 2);
  await search.press("Escape");
  await page.waitForFunction(() => !CSS.highlights?.has("petal-find"));
}
