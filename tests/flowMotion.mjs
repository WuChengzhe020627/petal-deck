import assert from "node:assert/strict";

export async function testFlowInsertion(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  const flow = page.locator('[data-card-id="flowchart"]');
  const nodes = flow.locator(".react-flow__node");
  const camera = flow.locator(".react-flow__viewport");
  const transform = () => camera.evaluate(el => getComputedStyle(el).transform);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards.find(c => c.id === "flowchart").data);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await nodes.nth(1).waitFor();
  const initial = await saved();
  const original = await transform();
  await flow.getByRole("button", { name: "Zoom out" }).click();
  await page.waitForFunction(before => getComputedStyle(document.querySelector(".react-flow__viewport")).transform !== before, original);
  const view = await transform();
  const end = await nodes.nth(1).boundingBox();
  const zoom = end.width / 160;
  assert.ok(end.height > 42 * zoom);
  const x = end.x + end.width / 2;
  // The pointer is on empty space but the area of a centered step is not.
  await page.mouse.dblclick(x, end.y + end.height + 12 * zoom);
  await nodes.nth(2).waitFor();
  const added = await nodes.nth(2).boundingBox();
  assert.ok(added.y >= end.y + end.height + 11 * zoom, "leave clearance for both connection handles");
  assert.ok(Math.abs(added.x + added.width / 2 - x) < 2);
  const label = page.getByRole("textbox", { name: "Node label" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Node label");
  await label.fill("Follow-up");
  assert.equal(await transform(), view);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards.find(c => c.id === "flowchart").data.nodes[2]?.label === "Follow-up");
  const result = await saved();
  assert.deepEqual(result.nodes.slice(0, 2), initial.nodes);
  assert.deepEqual(result.edges, initial.edges);
  await page.reload();
  await nodes.nth(2).waitFor();
  assert.deepEqual(await saved(), result);
}

export async function testRepeatedPlacement(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  const flow = page.locator('[data-card-id="flowchart"]');
  const nodes = flow.locator(".react-flow__node");
  const camera = flow.locator(".react-flow__viewport");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await nodes.nth(1).waitFor();
  await flow.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForFunction(() => {
    const camera = document.querySelector(".react-flow__viewport");
    return new DOMMatrix(getComputedStyle(camera).transform).a > 1.3;
  });
  const view = await camera.evaluate(el => getComputedStyle(el).transform);
  const a = await nodes.first().boundingBox();
  const b = await nodes.nth(1).boundingBox();
  const x = (a.x + a.width + b.x) / 2;
  const y = b.y + b.height / 2;
  for (let i = 0; i < 6; i++) {
    await page.mouse.dblclick(x, y);
    await nodes.nth(i + 2).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Node label");
    await page.getByRole("textbox", { name: "Node label" }).fill("Item " + i);
    assert.equal(await camera.evaluate(el => getComputedStyle(el).transform), view);
  }
  const boxes = await nodes.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()));
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    }
  }
}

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
  const dialog = page.getByRole("alertdialog");
  const focused = target => target.evaluate(el => el === document.activeElement);
  await flow.locator('.react-flow__node[data-id="b"]').press("Delete");
  assert.equal(await dialog.count(), 0, "never ask to delete a different, still-selected node");
  await node.dispatchEvent("keydown", { key: "Backspace", keyCode: 229 });
  assert.equal(await dialog.count(), 0);
  // Leave the selected node in view with the toolbar below the window.
  await node.evaluate(el => {
    const canvas = el.closest(".petal-canvas");
    canvas.scrollTop += el.getBoundingClientRect().bottom - canvas.getBoundingClientRect().bottom + 32;
  });
  assert.ok(await button("Remove node").evaluate(el => el.getBoundingClientRect().top > innerHeight));
  for (const key of ["Backspace", "Delete"]) {
    await node.press(key);
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /connections \(1\)/);
    assert.ok(await focused(button("Cancel")));
    assert.ok(await dialog.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    }));
    assert.equal(await flow.locator(".petal-flow-exit").count(), 0);
    await page.keyboard.press("Escape");
    assert.ok(await focused(node));
  }
  // The connection shares the same toolbar position. Cancelling one
  // target must never authorize deleting a newly selected one.
  await flow.locator(".react-flow__edgelabel-renderer [data-find-text]").click();
  await button("Remove connection").click();
  await dialog.getByText("Remove this connection?").waitFor();
  await button("Cancel").click();
  assert.ok(await focused(button("Remove connection")));
  await node.click();
  // Capture both surfaces in the same frame. A remote assertion per
  // property can take longer than the complete 170 ms fade.
  await flow.evaluate(el => {
    window.flowExit = null;
    const observer = new MutationObserver(() => {
      const node = el.querySelector(".react-flow__node.petal-flow-exit");
      const edges = el.querySelectorAll(".react-flow__edge.petal-flow-exit");
      if (!node || !edges.length) return;
      window.flowExit = {
        hidden: node.getAttribute("aria-hidden"),
        pointer: getComputedStyle(node).pointerEvents,
        fade: getComputedStyle(node).animationName,
        edges: edges.length,
        edgeFade: getComputedStyle(edges[0]).animationName,
      };
      observer.disconnect();
    });
    observer.observe(el, { subtree: true, attributes: true, childList: true });
  });
  await button("Remove node").click();
  await dialog.waitFor();
  assert.equal(await flow.locator(".react-flow__node").count(), 2);
  assert.equal(await flow.locator(".react-flow__edge").count(), 1);
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await page.waitForFunction(() => window.flowExit);
  assert.deepEqual(await page.evaluate(() => window.flowExit), {
    hidden: "true", pointer: "none", fade: "petal-flow-fade", edges: 1, edgeFade: "petal-flow-fade",
  });
  await node.waitFor({ state: "detached" });
  assert.ok(await focused(button("Add node")));
  await page.waitForFunction(() => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === "flowchart");
    return data.nodes.length === 1 && data.nodes[0].id === "b" && data.edges.length === 0;
  });
  assert.equal(await flow.locator(".react-flow__edge").count(), 0);

  // Check the inner step so the entrance cannot replace React Flow's
  // positioning transform or replay the animation on an existing node.
  await flow.evaluate(el => {
    window.enteringSteps = [];
    el.addEventListener("animationstart", event => {
      if (event.animationName === "petal-step-enter") {
        window.enteringSteps.push(event.target.parentElement.dataset.id);
      }
    });
  });
  await button("Add node").click();
  const entering = flow.locator(".react-flow__node.petal-flow-enter");
  await entering.waitFor();
  const id = await entering.getAttribute("data-id");
  assert.ok(id && id !== "b");
  await page.waitForFunction(() => window.enteringSteps.length);
  assert.deepEqual(await page.evaluate(() => window.enteringSteps), [id]);
  await page.waitForFunction(id => {
    const { data } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === "flowchart");
    return data.nodes.length === 2 && data.nodes[1].id === id && data.edges.length === 0;
  }, id);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button("Remove node").click();
  await dialog.getByText("Remove this node?").waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await entering.waitFor({ state: "detached" });
  assert.equal(await flow.locator(".react-flow__node").count(), 1);
  assert.deepEqual(await page.evaluate(() => window.resizeErrors), []);
}
