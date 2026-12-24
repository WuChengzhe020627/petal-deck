import assert from "node:assert/strict";

export async function testResizeScroll(page) {
  const viewport = page.locator(".petal-canvas");
  const last = page.locator('[data-card-id="bookmark"]');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards);
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const measure = () => viewport.evaluate(el => {
    const box = el.querySelector('[data-card-id="bookmark"]').getBoundingClientRect();
    return { top: el.scrollTop, height: box.height, bottom: box.bottom };
  });
  const hold = async (card, axis) => {
    const grip = card.locator("..").locator(`[data-resize="${axis}"]`);
    const box = await grip.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    return x;
  };

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edge = await viewport.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.getBoundingClientRect().top + el.clientHeight;
  });
  const snapshot = await saved();
  const before = await measure();
  const x = await hold(last, "s");
  await page.mouse.move(x, edge - 2, { steps: 3 });
  // With no more pointer moves, the page and card must keep growing together.
  await page.waitForFunction(top => document.querySelector(".petal-canvas").scrollTop > top + 160, before.top);
  await page.mouse.move(x, edge - 90);
  await settle();
  const middle = await measure();
  assert.ok(middle.height > before.height + 60);
  await settle();
  assert.deepEqual(await measure(), middle);
  for (const distance of [140, -60]) {
    const previous = await measure();
    await page.mouse.wheel(0, distance);
    await page.waitForFunction(top => Math.abs(document.querySelector(".petal-canvas").scrollTop - top) < 1,
      previous.top + distance);
    const current = await measure();
    assert.equal(current.height, previous.height + distance);
    assert.equal(current.bottom, previous.bottom);
  }
  assert.deepEqual(await saved(), snapshot);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await settle();
  assert.deepEqual(await measure(), before);
  assert.deepEqual(await saved(), snapshot);

  // A wheel gesture on the corner can grow a card even at the scroll limit.
  await hold(last, "se");
  await page.mouse.wheel(0, 240);
  await page.waitForFunction(top => document.querySelector(".petal-canvas").scrollTop >= top + 239, before.top);
  await page.mouse.up();
  await settle();
  const after = await measure();
  assert.equal(after.height, before.height + 240);
  assert.equal(after.bottom, before.bottom);
  await page.reload();
  await last.waitFor();
  assert.equal((await measure()).height, after.height);

  // An occupied cell below a handle must not trigger runaway edge scrolling.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await viewport.evaluate(el => { el.scrollTop = 0; });
  const first = page.locator('[data-card-id="note"]');
  const original = await first.boundingBox();
  const blocked = await hold(first, "s");
  await page.mouse.move(blocked, edge - 2);
  await page.mouse.wheel(0, 200);
  await settle();
  await page.mouse.up();
  assert.equal(await viewport.evaluate(el => el.scrollTop), 0);
  assert.deepEqual(await first.boundingBox(), original);
}
