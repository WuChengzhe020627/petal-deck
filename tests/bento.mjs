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

export async function testAppendCards(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  await page.getByRole("button", { name: "Toggle Lumen" }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).cards, key);
  const first = (await saved())[0];
  for (const [name, x, y, w] of [[/Rich Note/, 6, 0, 6], [/Matrix Table/, 0, 21, 7], [/Media & Files/, 7, 21, 5]]) {
    const count = (await saved()).length;
    await page.getByRole("button", { name: "Card", exact: true }).click();
    await page.getByRole("menuitem", { name }).click();
    await page.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k)).cards.length === n, [key, count + 1]);
    const next = (await saved()).at(-1);
    assert.deepEqual([next.x, next.y, next.w], [x, y, w]);
    await page.waitForFunction(id => {
      const target = document.querySelector('[data-card-id="' + id + '"]');
      if (!target) return false;
      const card = target.getBoundingClientRect();
      const view = target.closest(".petal-canvas").getBoundingClientRect();
      return Math.min(card.right, view.right) - Math.max(card.left, view.left) > 200 &&
        Math.min(card.bottom, view.bottom) - Math.max(card.top, view.top) > 200;
    }, next.id);
  }
  const final = await saved();
  assert.deepEqual(final[0], first);
  await page.reload();
  await page.locator("[data-grid-index]").nth(3).waitFor();
  assert.deepEqual(await saved(), final);
}

export async function testHorizontalScroll(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Toggle Lumen").click();
  await page.waitForFunction(() => document.querySelector("main").getBoundingClientRect().width === 300);
  await button("Edit").click();
  const view = page.locator(".petal-canvas");
  const cell = view.locator("[data-grid-index]").first();
  const left = () => view.evaluate(el => el.scrollLeft);
  const fades = () => view.evaluate(el => ["left", "right"].map(side =>
    parseFloat(el.style.getPropertyValue("--fade-" + side))));
  const initial = await boxes(page);
  const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).cards[0], key);
  const original = await saved();
  const pitch = await view.locator(".react-grid-layout").evaluate(el => (el.clientWidth + 16) / 12);
  for (const [action, release] of [["drag", false], ["e", false], ["se", false], ["drag", true]]) {
    const drag = action === "drag";
    const handle = cell.locator(drag ? ".petal-card-grip" : '[data-resize="' + action + '"]');
    const origin = drag ? 0 : 48;
    const top = action === "e" ? 23 : 0;
    await view.evaluate((el, [x, y]) => el.scrollTo(x, y), [origin, top]);
    await boxes(page);
    assert.equal(await view.evaluate(el => el.scrollTop), top);
    const move = await start(page, handle);
    await move(34, 0, 3);
    await boxes(page);
    const before = await handle.boundingBox();
    await page.mouse.wheel(114, 0);
    await page.waitForFunction(start => document.querySelector(".petal-canvas").scrollLeft > start + 100, origin);
    const preview = await boxes(page);
    const offset = await left() - origin;
    const shift = (await handle.boundingBox()).x - before.x;
    assert.ok(Math.abs(shift) <= 1, action + " lost the stationary pointer by " + shift + " px");
    const column = Math.round((34 + offset) / pitch);
    if (drag) assert.equal(preview.at(-1)[0], Math.round(column * pitch));
    else assert.ok(Math.abs(preview[0][2] - initial[0][2] - 34 - offset) <= 1);
    assert.ok((await fades()).every(size => size > 0));
    if (release) {
      await page.mouse.up();
      await page.waitForFunction(([k, x]) => JSON.parse(localStorage.getItem(k)).cards[0].x === x, [key, column]);
      await page.waitForFunction(x => document.querySelector("[data-grid-index]").offsetLeft === x, preview.at(-1)[0]);
    } else {
      // A trackpad can scroll vertically even on a width-only resize.
      await view.evaluate(el => el.scrollBy(0, 40));
      assert.equal(await view.evaluate(el => el.scrollTop), top + 40);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert.deepEqual(await boxes(page), initial);
      assert.equal(await left(), origin);
      assert.equal(await view.evaluate(el => el.scrollTop), top);
      assert.deepEqual(await saved(), original);
    }
    await page.emulateMedia({ reducedMotion: action === "e" ? "reduce" : "no-preference" });
  }

  // At either boundary fade only the side that still has content.
  for (const x of [9999, 7, 0]) {
    await view.evaluate((el, x) => { el.scrollLeft = x; }, x);
    await boxes(page);
    const [start, end] = await fades();
    if (x === 9999) assert.ok(start > 0 && end === 0);
    else assert.ok(start === x && end > 0);
  }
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

export async function testResizeMotion(page) {
  await page.setViewportSize({ width: 1360, height: 1080 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const grid = page.locator(".react-grid-layout");
  await grid.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const card = grid.locator("[data-grid-index]").first();
  const before = await boxes(page);
  const [, , w, h] = before[0];
  const move = await start(page, card.locator('[data-resize="se"]'));
  // Even motion smaller than half a grid step must move the live corner.
  for (const [dx, dy] of [[-18, -6], [-57, -53]]) {
    await move(dx, dy);
    const live = await boxes(page);
    assert.deepEqual(live[0], [0, 0, w + dx, h + dy]);
    assert.deepEqual(live.slice(1), before.slice(1));
  }

  // On a busy runner the first paint can arrive after the whole snap would
  // normally have elapsed. Follow the actual CSS transitions from pointerup.
  await card.evaluate((el) => {
    window.addEventListener("pointerup", () => {
      const snap = el.getAnimations().filter(a => ["--grid-span", "--grid-height"].includes(a.transitionProperty));
      const timing = snap.map(a => {
        const { duration, delay } = a.effect.getTiming();
        return [a.transitionProperty, duration, delay];
      }).sort();
      const frames = [];
      const measure = () => {
        const { width, height } = el.getBoundingClientRect();
        frames.push([width, height]);
      };
      // Sample both dimensions at the same instant even if a paint is
      // skipped, then restore their clocks and record the natural release.
      const times = snap.map(a => a.currentTime);
      for (const a of snap) a.currentTime = a.effect.getTiming().duration * .4;
      measure();
      snap.forEach((a, i) => { a.currentTime = times[i]; });
      function sample() {
        measure();
        if (snap.every(a => a.playState === "finished")) el.samples = { timing, frames };
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }, { once: true });
  });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("[data-grid-index]")?.samples);
  const { timing, frames } = await card.evaluate((el) => el.samples);
  assert.deepEqual(timing, [["--grid-height", 130, 0], ["--grid-span", 130, 0]]);
  const [width, height] = frames.at(-1);
  const pitch = await grid.evaluate((el) => (el.clientWidth + 16) / 12);
  assert.equal(width, Math.round(6 * pitch) - 16);
  assert.equal(height, h - 60);
  assert.ok(frames.some(([x, y]) => x > width && x < w - 57 && y > height && y < h - 53),
    "both dimensions must ease into the final cell together");
  const expand = await start(page, card.locator('[data-resize="se"]'));
  await expand(23, 13);
  assert.deepEqual((await boxes(page))[0].slice(2), [width + 23, height + 13]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual((await boxes(page))[0].slice(2), [width, height]);
  await page.reload();
  await card.waitFor();
  assert.deepEqual((await boxes(page))[0].slice(2), [width, height]);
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
