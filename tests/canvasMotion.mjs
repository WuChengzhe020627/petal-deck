import assert from "node:assert/strict";

export async function testCanvasMotion(page) {
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const note = page.locator('[data-card-id="note"]');
  const lower = page.locator('[data-card-id="bookmark"]');
  const trash = button("Delete card", note);
  const nav = page.locator("aside nav");

  // A keyboard user must be able to uncover a hidden toolbar. Put focus on
  // the safe option and keep an accidental double-click non-destructive.
  await button("Edit").click();
  await trash.press("Enter");
  assert.ok(await button("Cancel", note).evaluate((el) => document.activeElement === el));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Delete card");
  await trash.dblclick();
  assert.equal(await note.count(), 1);
  if (await button("Cancel", note).count()) await button("Cancel", note).click();
  await trash.click();
  await button("Cancel", note).click();
  await trash.click();
  await note.locator(".petal-prosemirror").click();
  assert.equal(await button("Delete?", note).count(), 0);

  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    snap.config.locale = "zh-CN";
    snap.cards = snap.cards.filter((card) => ["note", "bookmark"].includes(card.id));
    snap.cards.find((card) => card.id === "bookmark").y = 26;
    snap.pages.push({ ...snap.pages[0], title: "Reading list", id: "reading", orderIndex: 1 });
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await note.waitFor();
  await page.locator(".petal-splash").waitFor({ state: "detached" });

  const pages = await button("Reading list", nav).evaluate(async (trigger) => {
    const frames = [];
    trigger.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const current = document.querySelector("[data-canvas-page]");
      if (!current) continue;
      const style = getComputedStyle(current);
      const y = new DOMMatrix(style.transform).f;
      frames.push({ page: current.dataset.canvasPage, inert: current.inert, alpha: +style.opacity, y });
      if (current.dataset.canvasPage === "reading" && y === 0 && +style.opacity === 1) break;
    } while (performance.now() - start < 1800);
    return frames;
  });
  assert.ok(pages.some((f) => f.page === "p" && f.inert && f.alpha < 1));
  assert.ok(pages.some((f) => f.page === "reading" && f.alpha > 0 && f.alpha < 1 && f.y > 0));
  assert.deepEqual(pages.at(-1), { page: "reading", inert: false, alpha: 1, y: 0 });

  await button("Board", nav).click();
  await lower.waitFor();
  await button("编辑").click();
  await page.locator(".petal-canvas").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await lower.hover();
  await page.waitForFunction(() => {
    const bars = document.querySelectorAll(".petal-card-actions");
    return bars.length === 2 && getComputedStyle(bars[0]).opacity === "0" &&
      getComputedStyle(bars[1]).opacity === "1";
  });
  await button("删除卡片", lower).click();
  const confirm = button("确认删除？", lower);
  assert.ok(await confirm.evaluate((el) =>
    el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
  ));

  // Sample the actual scroll offset in addition to the height. A smooth
  // height animation alone can still hide an instant clamp to the new end.
  const frames = await confirm.evaluate(async (trigger) => {
    const cell = trigger.closest(".react-grid-item");
    const grid = cell.parentElement;
    const viewport = grid.closest(".petal-canvas");
    viewport.scrollTop = viewport.scrollHeight;
    const sample = () => ({
      height: grid.offsetHeight,
      top: viewport.scrollTop,
      inert: cell.inert,
      alpha: cell.isConnected ? +getComputedStyle(cell).opacity : 0,
      width: grid.firstElementChild.offsetWidth,
    });
    const samples = [sample()];
    trigger.click();
    const start = performance.now();
    let checkedFade = false;
    do {
      await new Promise(requestAnimationFrame);
      // Inspect the real fade before the delayed grid contraction starts,
      // even if the next paint would skip the entire opacity transition.
      if (!checkedFade && cell.inert) {
        const fade = cell.getAnimations().find(a =>
          a.effect.getKeyframes().some(frame => Number(frame.opacity) === 0));
        if (fade) {
          checkedFade = true;
          const time = fade.currentTime;
          fade.currentTime = fade.effect.getTiming().duration * .4;
          samples.push(sample());
          fade.currentTime = time;
        }
      }
      samples.push(sample());
      if (!cell.isConnected && viewport.scrollTop === 0 && !grid.getAnimations().length) break;
    } while (performance.now() - start < 1800);
    return samples;
  });
  const first = frames[0];
  assert.ok(first.top > 0);
  assert.ok(frames.some((f) => f.inert && f.alpha > 0 && f.alpha < 1 && f.height === first.height));
  assert.ok(frames.some((f) => f.top > 0 && f.top < first.top && f.height < first.height));
  assert.ok(frames.every((f, i) => f.width === first.width && (!i || f.top <= frames[i - 1].top)));
  assert.equal(frames.at(-1).top, 0);
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.length === 1,
  );
  await note.waitFor();
}
