import assert from "node:assert/strict";

export async function testDragScroll(page) {
  const viewport = page.locator(".petal-canvas");
  const card = page.locator('[data-card-id="bookmark"]');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards);
  await page.setViewportSize({ width: 1120, height: 800 });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    snap.cards = snap.cards.filter(c => ["note", "bookmark"].includes(c.id));
    Object.assign(snap.cards[0], { x: 6, y: 0, w: 6, h: 12 });
    Object.assign(snap.cards[1], { x: 0, y: 72, w: 6, h: 14 });
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const origin = await viewport.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  const hold = async (handle) => {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    return async dy => {
      await page.mouse.move(x, y + dy, { steps: 3 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
  };
  const measure = () => viewport.evaluate(el => {
    const box = el.querySelector('[data-card-id="bookmark"]').getBoundingClientRect();
    return { scroll: el.scrollTop, gap: el.getBoundingClientRect().top + el.clientHeight - box.bottom };
  });
  const before = await saved();
  const grip = card.locator(".petal-card-grip");
  const drag = await hold(grip);
  for (const dy of [50, 157, 83, 0]) {
    await drag(dy);
    const { scroll, gap } = await measure();
    assert.ok(Math.abs(scroll - origin - dy) <= 1, "reveal scrolling must not amplify pointer movement");
    assert.ok(gap >= 12 && gap <= 20, "the foot stays visible above the page padding");
  }
  await page.mouse.wheel(0, 220);
  await page.waitForFunction(y => document.querySelector(".petal-canvas").scrollTop >= y + 219, origin);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal((await measure()).scroll, origin);
  assert.deepEqual(await saved(), before);

  // A real scroll offset must ease back with the grid. Both an immediate
  // scroll clamp and a visually animated grid with a stuck scrollbar fail.
  for (const handle of [grip, card.locator("..").locator('[data-resize="s"]')]) {
    const up = await hold(handle);
    await up(handle === grip ? -340 : -40);
    const from = (await measure()).scroll;
    await viewport.evaluate(el => {
      el.shrink = new Promise(resolve => {
        window.addEventListener("pointerup", () => {
          const grid = el.querySelector(".react-grid-layout");
          const trace = [];
          const until = performance.now() + 1500;
          function sample() {
            // Seek the real height effect once. On a busy WebKit host two
            // successive paints can be farther apart than a short snap.
            const effect = grid.getAnimations()[0];
            if (!trace.length && effect) {
              const { duration } = effect.effect.getTiming();
              if (duration >= 130 && duration <= 430) effect.currentTime = duration * .4;
            }
            trace.push([el.scrollTop, grid.offsetHeight]);
            if (!grid.getAnimations().length || performance.now() > until) resolve(trace);
            else requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }, { once: true });
      });
    });
    await page.mouse.up();
    const frames = await viewport.evaluate(el => el.shrink);
    const to = frames.at(-1)[0];
    assert.equal(from - to, handle === grip ? 340 : 40);
    assert.ok(frames.some(([top]) => top > to && top < from),
      "scroll offset must have intermediate frames " + JSON.stringify({ from, to, frames }));
    assert.ok(frames.every(([top, height], i) => !i ||
      (top <= frames[i - 1][0] && height <= frames[i - 1][1])));
  }
  await page.waitForFunction(() => {
    const item = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[1];
    return item.y === 55 && item.h === 12;
  });
  await page.reload();
  await card.waitFor();
  assert.equal(await card.locator("..").evaluate(el => el.offsetTop), 1100);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await viewport.evaluate(el => { el.scrollTop = el.scrollHeight - el.clientHeight - 125; });
  const clipped = await hold(grip);
  await clipped(90);
  assert.ok((await measure()).gap >= 12, "a partially hidden card must come back into view");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
  // Freeze the collapse at a known point. Re-grabbing with no movement
  // must not convert the unplayed scroll distance into a second layout edit.
  const move = await hold(grip);
  await move(-320);
  await page.evaluate(() => window.addEventListener("pointerup", () => {
    requestAnimationFrame(() => {
      const effect = document.querySelector(".react-grid-layout").getAnimations()[0];
      if (effect) {
        effect.pause();
        effect.currentTime = 80;
      }
    });
  }, { once: true }));
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector(".react-grid-layout")
    .getAnimations().some(a => a.playState === "paused"));
  const held = await measure();
  await hold(grip);
  assert.deepEqual(await measure(), held);
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector(".react-grid-layout").getAnimations().length);
  assert.equal(await card.locator("..").evaluate(el => el.offsetTop), 780);
  assert.equal((await saved())[1].y, 39);
}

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
