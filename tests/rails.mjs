import assert from "node:assert/strict";

// Sampling only the end state misses the browser clamping a nonzero scrollLeft
// back to zero during the last few pixels of expansion.
async function toggleDrawer(page, opening) {
  const frames = await page.getByRole("button", { name: "Toggle sidebar" }).evaluate(
    async (button, opening) => {
      const aside = document.querySelector("aside");
      const rail = aside.parentElement;
      const row = aside.querySelector('[aria-current="page"]').parentElement;
      const pill = row.firstElementChild;
      const grid = document.querySelector(".react-grid-layout");
      const target = opening ? aside.offsetWidth + 8 : 0;
      const samples = [];
      button.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        const bounds = rail.getBoundingClientRect();
        const canvas = grid?.getBoundingClientRect();
        const right = grid?.children[1]?.getBoundingClientRect();
        samples.push({
          width: bounds.width,
          scrollLeft: rail.scrollLeft,
          gap: bounds.right - aside.getBoundingClientRect().right,
          offset: pill.getBoundingClientRect().left - row.getBoundingClientRect().left,
          columnError: right ? right.right - canvas.right : 0,
        });
        if (bounds.width === target && performance.now() - start > 300) break;
      } while (performance.now() - start < 2000);
      return samples;
    },
    opening,
  );
  const width = await page.locator("aside").evaluate((el) => el.offsetWidth + 8);
  assert.equal(frames.at(-1).width, opening ? width : 0);
  assert.ok(frames.some((f) => f.width > 0 && f.width < width), "expected an animated drawer");
  for (const [index, frame] of frames.entries()) {
    assert.equal(frame.scrollLeft, 0);
    assert.ok(Math.abs(frame.gap - 8) < 1, "drawer and divider must move together");
    assert.ok(Math.abs(frame.offset) < 1, "active pill must track its row");
    assert.ok(Math.abs(frame.columnError) < 1, "card must track canvas width in the same frame");
    if (index) {
      const dx = frame.width - frames[index - 1].width;
      assert.ok(opening ? dx >= 0 : dx <= 0, "drawer reversed direction");
    }
  }
}

export async function testRails(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const workspace = JSON.parse(localStorage.getItem(key));
    for (let i = 1; i <= 40; i++) {
      workspace.pages.push({
        ...workspace.pages[0],
        id: "page-" + i,
        title: "Library " + i,
        orderIndex: workspace.pages.length,
      });
    }
    localStorage.setItem(key, JSON.stringify(workspace));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator('aside [aria-current="page"]').waitFor();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await toggleDrawer(page, false);
  await toggleDrawer(page, true);
  await toggleDrawer(page, false);

  // Activate a distant page through search while the drawer is hidden.
  const search = page.getByRole("combobox").first();
  await search.fill("Library 40");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Library 40" }).waitFor();
  await toggleDrawer(page, true);
  const nav = page.locator("aside nav");
  assert.ok(await nav.evaluate((el) => el.scrollTop > 0 && el.scrollLeft === 0));
  await page.locator('aside [aria-current="page"]').evaluate((el) => {
    const bounds = el.closest("nav").getBoundingClientRect();
    const row = el.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom) throw Error("Active page is clipped");
  });
}
