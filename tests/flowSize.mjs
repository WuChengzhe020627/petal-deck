import assert from "node:assert/strict";

export async function testFlowSize(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const card = page.locator('[data-card-id="flowchart"]');
  const node = card.locator('.react-flow__node[data-id="a"]');
  const grip = button("Resize node");
  const reset = button("Reset node size");
  const viewport = card.locator(".react-flow__viewport");
  const edge = card.locator(".react-flow__edge-path");
  const saved = (width, height) => page.waitForFunction(([w, h]) => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === "flowchart");
    const [a, b] = data.nodes;
    return a.width === w && a.height === h && a.x === 0 && a.y === 0 &&
      b.width === undefined && b.height === undefined && data.edges[0]?.id === "e";
  }, [width, height]);
  const size = () => node.evaluate(el => [el.offsetWidth, el.offsetHeight]);
  const settled = () => node.evaluate(async el => {
    const step = el.querySelector(".petal-flow-step");
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.allSettled(step.getAnimations().map(animation => animation.finished));
    return [el.offsetWidth, el.offsetHeight];
  });
  const drag = async (dx, dy) => {
    const box = await grip.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 9 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };

  await button("Edit").click();
  await card.scrollIntoViewIfNeeded();
  await node.click();
  await grip.waitFor();
  assert.equal(await reset.isDisabled(), true);
  assert.deepEqual(await size(), [128, 42]);
  const initialZoom = await viewport.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  await button("Zoom out").click();
  // React Flow animates a 1.2x step directly, outside the CSS animation list.
  await page.waitForFunction(initial => {
    const el = document.querySelector('[data-card-id="flowchart"] .react-flow__viewport');
    const current = new DOMMatrix(getComputedStyle(el).transform).a;
    return Math.abs(current - initial / 1.2) < 0.00001;
  }, initialZoom);
  // Queue one last move in the same task as Escape. Neither the displayed
  // preview nor the not-yet-painted move may survive cancellation.
  await grip.evaluate(el => {
    el.addEventListener("pointerdown", ({ pointerId, clientX, clientY }) => {
      el.addEventListener("keydown", () => {
        el.dispatchEvent(new PointerEvent("pointermove", {
          bubbles: true, pointerId, clientX: clientX + 32, clientY,
        }));
      }, { once: true });
    }, { once: true });
  });
  await drag(-105, -34);
  assert.deepEqual(await node.locator(".petal-flow-step").evaluate(el =>
    [el.style.width, el.style.minHeight]), ["80px", "36px"]);
  assert.ok(await grip.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await settled(), [128, 42]);
  assert.equal(await node.locator("[data-resizing]").count(), 0);
  assert.equal(await reset.isDisabled(), true);

  const view = await viewport.evaluate(el => getComputedStyle(el).transform);
  const zoom = await viewport.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  const beforePath = await edge.getAttribute("d");
  await drag(46, 30);
  const [width, height] = await size();
  assert.ok(Math.abs(width - 128 - 46 / zoom) < 2);
  assert.ok(Math.abs(height - 42 - 30 / zoom) < 2);
  await saved(undefined, undefined);
  await page.mouse.up();
  await saved(width, height);
  assert.notEqual(await edge.getAttribute("d"), beforePath);
  assert.equal(await viewport.evaluate(el => getComputedStyle(el).transform), view);
  await button("Done").click();
  await grip.waitFor({ state: "detached" });
  await page.reload();
  await node.waitFor();
  assert.deepEqual(await size(), [width, height]);

  await button("Edit").click();
  await card.scrollIntoViewIfNeeded();
  await node.focus();
  await page.keyboard.press("Enter");
  await grip.waitFor();
  await page.keyboard.press("Tab");
  assert.ok(await grip.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await saved(width - 1, height + 8);
  assert.deepEqual(await settled(), [width - 1, height + 8]);

  // Height is a minimum, so a long label cannot be cropped by manual sizing.
  const label = page.getByRole("textbox", { name: "Node label", exact: true });
  await label.fill("A longer label that needs wrapping. ".repeat(6));
  assert.ok((await size())[1] > height + 8);
  await label.fill("Short");
  assert.deepEqual(await size(), [width - 1, height + 8]);
  await node.evaluate(el => {
    el.addEventListener("transitionrun", event => {
      if (event.propertyName === "width") el.dataset.sizeTransition = "yes";
    });
  });
  await reset.click();
  await saved(undefined, undefined);
  assert.deepEqual(await settled(), [128, 42]);
  assert.equal(await node.getAttribute("data-size-transition"), "yes");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await node.evaluate(el => delete el.dataset.sizeTransition);
  await grip.focus();
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await size(), [136, 42]);
  await page.keyboard.press("Home");
  assert.deepEqual(await settled(), [128, 42]);
  assert.equal(await node.getAttribute("data-size-transition"), null);
  await saved(undefined, undefined);
}
