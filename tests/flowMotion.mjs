import assert from "node:assert/strict";

export async function testFlowMotion(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    window.resizeErrors = [];
    window.addEventListener("error", (e) => {
      if (e.message?.includes("ResizeObserver")) window.resizeErrors.push(e.message);
    });
  });
  await page.reload();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const flow = page.locator('[data-card-id="flowchart"]');
  const node = flow.locator('.react-flow__node[data-id="a"]');
  const grip = flow.locator("..").locator("[data-resize=s]");
  await button("Edit").click();
  await flow.scrollIntoViewIfNeeded();
  await node.click();
  await button("Remove node").waitFor();
  assert.equal(await flow.locator(".react-flow__attribution").count(), 0);

  // Exercise both fit-to-card and manual zoom while the inner viewport resizes.
  for (const zoom of [false, true]) {
    if (zoom) await button("Zoom in").click();
    await page.waitForTimeout(350);
    await grip.scrollIntoViewIfNeeded();
    const box = await grip.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const before = (await flow.boundingBox()).height;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 113, { steps: 18 });
    assert.ok((await flow.boundingBox()).height < before);
    await page.mouse.move(x, y + 2, { steps: 19 });
    await page.mouse.up();
    await page.waitForTimeout(310);
  }
  assert.deepEqual(await page.evaluate(() => window.resizeErrors), []);

  if (!(await button("Remove node").isVisible())) await node.click();
  await button("Remove node").evaluate((el) => {
    el.click();
  });
  const exit = flow.locator(".react-flow__node.petal-flow-exit");
  await exit.waitFor({ state: "attached" });
  assert.equal(await exit.getAttribute("aria-hidden"), "true");
  assert.equal(await exit.evaluate((el) => getComputedStyle(el).pointerEvents), "none");
  assert.equal(await flow.locator(".react-flow__edge.petal-flow-exit").count(), 1);
  await node.waitFor({ state: "detached" });
  await page.waitForFunction(() => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === "flowchart");
    return data.nodes.length === 1 && data.nodes[0].id === "b" && data.edges.length === 0;
  });
  assert.equal(await flow.locator(".react-flow__edge").count(), 0);
}
