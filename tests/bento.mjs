import assert from "node:assert/strict";

const key = "petaldeck.workspace.v1";

async function boxes(page) {
  // Pointer moves are continuous events. WebKit can resolve mouse.move
  // before React has painted the corresponding preview.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.locator(".react-grid-layout").evaluate((grid) => {
    const origin = grid.getBoundingClientRect();
    return Array.from(grid.children, (item) => {
      const rect = item.getBoundingClientRect();
      return [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height];
    });
  });
}

async function start(page, handle) {
  const { x, y, width, height } = await handle.boundingBox();
  const move = (dx, dy, steps = 1) => page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps });
  await move(0, 0);
  await page.mouse.down();
  return move;
}

export async function testBento(page) {
  await page.setViewportSize({ width: 1360, height: 1080 });
  const cards = page.locator(".react-grid-item[data-grid-index]");
  const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).cards, key);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const initial = await boxes(page);
  assert.deepEqual(initial.map(([, y, , h]) => [y, h]), [[0, 404], [0, 404], [420, 344], [420, 344]]);
  const step = (await page.locator(".react-grid-layout").evaluate((el) => el.clientWidth) + 16) / 12;
  const dots = await page.locator(".petal-grid-dots > span").evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      const origin = node.parentElement.getBoundingClientRect();
      return [rect.x + 2 - origin.x, rect.y + 2 - origin.y, getComputedStyle(node).backgroundSize];
    }),
  );
  assert.equal(dots.length, 12);
  dots.forEach(([x, y, size], n) => {
    assert.ok(Math.abs(x - n * step) <= 0.51);
    assert.equal(y, 0);
    assert.equal(size, "4px 20px");
  });

  // Pull all three handles well through existing neighbors. Neither the live
  // rectangle nor the saved layout may cover another card.
  for (const [side, dx, dy] of [["e", 180, 0], ["s", 0, 110], ["se", 170, 120]]) {
    const move = await start(page, cards.first().locator(`[data-resize="${side}"]`));
    await move(dx, dy, 4);
    assert.deepEqual(await boxes(page), initial);
    await page.mouse.up();
    assert.deepEqual(await boxes(page), initial);
  }
  const shrink = await start(page, cards.first().locator('[data-resize="s"]'));
  await shrink(0, -20);
  assert.equal((await boxes(page))[0][3], 384);
  await shrink(0, -330);
  assert.equal((await boxes(page))[0][3], 224);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await boxes(page), initial);

  const side = await start(page, cards.first().locator(".petal-card-grip"));
  await side(1.4 * step, 0);
  let preview = await boxes(page);
  assert.deepEqual(preview[1], initial[1]);
  assert.deepEqual(preview.at(-1), initial[0]);
  assert.ok(preview[0][0] + preview[0][2] < initial[1][0]);
  await side(4 * step, 0);
  assert.equal((await boxes(page))[1][0], 0);
  await side(0, 0);
  await page.mouse.up();
  assert.deepEqual(await boxes(page), initial);

  // Exercise the real add-card path and its automatic scroll to the bottom.
  await page.getByRole("button", { name: "Card", exact: true }).click();
  await page.getByRole("menuitem", { name: /Rich Note/ }).click();
  await cards.nth(4).waitFor();
  const grip = cards.nth(4).locator(".petal-card-grip");
  const descend = await start(page, grip);
  await descend(0, 80, 5);
  await page.mouse.up();
  const below = await boxes(page);
  assert.equal(below[4][1], 860);
  // A new bottom card can introduce a non-overlay scrollbar in WebKit.
  const neighbors = below.slice(0, 4);
  const pitch = (await page.locator(".react-grid-layout").evaluate((el) => el.clientWidth) + 16) / 12;
  const snapshot = await stored();
  const rise = await start(page, grip);
  for (const overshoot of [42, 115, 160]) {
    await rise(0, -80 - overshoot);
    preview = await boxes(page);
    assert.deepEqual(preview.slice(0, 4), neighbors);
    assert.equal(preview.at(-1)[1], 780);
    assert.ok(preview[4][1] >= 772 && preview[4][1] <= 780);
  }
  for (const n of [1, 2, 4]) {
    await rise(n * pitch, -180);
    assert.deepEqual((await boxes(page)).at(-1).slice(0, 2), [Math.round(n * pitch), 780]);
  }
  await rise(0, -350);
  preview = await boxes(page);
  assert.equal(preview[2][1], 840);
  assert.equal(preview.at(-1)[1], 420);
  assert.deepEqual(await stored(), snapshot);
  await rise(0, -80);
  assert.deepEqual((await boxes(page)).slice(0, 4), neighbors);
  await rise(0, -350);
  await page.keyboard.press("Escape");
  await rise(0, -100);
  await page.mouse.up();
  assert.deepEqual(await boxes(page), below);
  assert.deepEqual(await stored(), snapshot);

  const drop = await start(page, grip);
  await drop(0, -180);
  await page.mouse.up();
  assert.equal((await boxes(page))[4][1], 780);
  const swap = await start(page, grip);
  await swap(0, -260);
  await page.mouse.up();
  const committed = await boxes(page);
  assert.equal(committed[2][1], 840);
  assert.equal(committed[4][1], 420);
  await page.reload();
  await cards.nth(4).waitFor();
  assert.deepEqual(await boxes(page), committed);
}

export async function testGridMigration(page) {
  // This fixture intentionally predates the 20 px pitch.
  const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const snapshot = await read();
  assert.equal(snapshot.gridScale, 3);
  assert.equal(snapshot.cards[2].y, 18);
  assert.equal(snapshot.cards[2].h, 18);
  const before = await boxes(page);
  assert.equal(before[2][1], 360);
  assert.equal(before[2][3], 344);
  await page.reload();
  await page.locator(".petal-prosemirror").waitFor();
  assert.deepEqual((await read()).cards, snapshot.cards);
  assert.deepEqual(await boxes(page), before);
}
