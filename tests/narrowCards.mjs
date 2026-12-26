import assert from "node:assert/strict";

const storage = "petaldeck.workspace.v1";
const button = (root, name) => root.getByRole("button", { name, exact: true });

// A locator click can scroll the card or wait for another control to move
// away. Check actual hit targets before allowing Playwright to help.
async function reachable(locator) {
  const info = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const row = el.closest("li");
    const inside = !row || row.getBoundingClientRect().bottom >= r.bottom;
    return inside && el.contains(hit) ? "" : [el.ariaLabel, r.toJSON(), hit?.closest("button")?.ariaLabel];
  });
  assert.equal(info, "");
}

export async function testCompactTiles(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(key => {
    const snap = JSON.parse(localStorage.getItem(key));
    snap.cards = ["bookmark", "metric"].map((type, i) => {
      const entry = j => i === 0 ? { title: "L" + j, url: "", note: "" }
        : { value: String(j), label: "", citation: "", caption: "" };
      return {
        ...snap.cards.find(c => c.type === type), x: i * 3, y: 0, w: 3, h: 22,
        data: { ...entry(1), additional: [2, 3, 4, 5].map(j => ({ id: "key" + j, ...entry(j) })) },
      };
    });
    localStorage.setItem(key, JSON.stringify(snap));
  }, storage);
  await page.reload();
  await button(page, "Edit").click();
  for (const name of ["Remove link", "Remove metric"]) {
    const remove = button(page, name);
    await remove.first().waitFor();
    assert.equal(await remove.count(), 5);
    for (const control of await remove.all()) await reachable(control);
    const origin = remove.nth(1);
    const row = origin.locator("xpath=ancestor::li[1]");
    const confirm = button(page, "Confirm removal");
    await reachable(button(row, "Reorder entry"));
    await reachable(button(row, "Show empty fields"));
    await origin.click();
    await confirm.waitFor();
    await reachable(confirm);
    await reachable(button(page, "Cancel"));
    await page.keyboard.press("Escape");
    await confirm.waitFor({ state: "hidden" });
    assert.ok(await origin.evaluate(el => el === document.activeElement));
    await origin.click();
    await confirm.click();
    await page.waitForFunction(({ key, type }) => {
      const entry = JSON.parse(localStorage.getItem(key)).cards.find(c => c.type === type).data;
      return entry.additional.length === 3;
    }, { key: storage, type: name === "Remove link" ? "bookmark" : "metric" });
    await remove.nth(4).waitFor({ state: "detached" });
    assert.equal(await remove.count(), 4);
  }
  const left = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).cards
    .map(c => c.data.additional.map(a => a.id)), storage);
  assert.deepEqual(left, Array(2).fill(["key3", "key4", "key5"]));
}

export async function testWideColumn(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  await page.evaluate(key => {
    const snap = JSON.parse(localStorage.getItem(key));
    const table = snap.cards.find(c => c.type === "table");
    snap.cards = [{ ...table, x: 0, y: 0, w: 4, h: 18, data: {
      columns: [{ id: "a", label: "City", kind: "text", width: 260 }, { id: "b", label: "Time", kind: "text" }],
      rows: ["Osaka", "Kyoto"].map((a, i) => ({ id: "r" + i, cells: { a, b: "noon" } })),
    } }];
    localStorage.setItem(key, JSON.stringify(snap));
  }, storage);
  await page.reload();
  await button(page, "Edit").click();
  const table = page.locator("table");
  const handle = table.getByRole("separator").first();
  await table.locator("input").first().focus();
  await page.keyboard.press("Tab");
  const menu = button(table, "Column · City");
  assert.ok(await menu.evaluate(el => el === document.activeElement));
  await reachable(menu);
  await page.keyboard.press("Tab");
  assert.ok(await handle.evaluate(el => el === document.activeElement));
  await reachable(handle);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await reachable(handle);
  assert.equal(await handle.getAttribute("aria-valuenow"), "300");
  await table.locator("textarea").first().focus();
  await page.keyboard.press("Tab");
  const merge = table.locator("[data-merge]").first();
  assert.ok(await merge.evaluate(el => el === document.activeElement));
  await reachable(merge);
}
