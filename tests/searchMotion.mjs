import assert from "node:assert/strict";

export async function testSearchDuringResize(page) {
  // A lazy diagram can finish measuring while React commits the first
  // search. Reproduce that delivery order with a real, deep resize target.
  const categories = '[data-card-id="accordion"] .petal-scroll[data-find-ignore]';
  const measured = () => page.waitForFunction(selector =>
    !!document.querySelector(selector)?.style.getPropertyValue("--fade-end"), categories);
  await measured();
  const label = page.locator(".react-flow__node [data-find-text]").first();
  await label.waitFor();
  const field = page.getByRole("combobox").first();
  await field.evaluate(input => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Weekly");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const tick = new ResizeObserver(() => {
      tick.disconnect();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    });
    tick.observe(document.querySelector(".react-flow__node [data-find-text]"));
  });
  await page.getByRole("option", { name: /Weekly/ }).waitFor();
  await page.locator(categories).waitFor({ state: "detached" });
  await field.press("Escape");
  await measured();
  assert.equal(await field.inputValue(), "");
}

export async function testSearchMotion(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  const search = page.getByRole("combobox").first();
  const count = page.getByLabel("Find on this page");
  await search.focus();
  await page.waitForFunction(() => document.querySelector(".petal-search").offsetWidth === 240);

  const sizes = await search.evaluate(async input => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const type = async value => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    };
    const width = () => input.getBoundingClientRect().width;
    const widths = [width()];
    await type("o");
    widths.push(width());
    await type("or");
    const preliminary = document.getElementById("workspace-results");
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      widths.push(width());
    } while (performance.now() - start < 350);
    return { widths, premature: !!preliminary };
  });
  const { widths } = sizes;
  assert.ok(!sizes.premature, "Don't mount a menu for each intermediate keystroke");
  assert.ok(widths[0] > widths.at(-1) + 20);
  assert.ok(Math.min(...widths) >= widths.at(-1) - 2,
    "The input must not collapse and rebound when the counter appears");
  await page.getByText("1 / 3", { exact: true }).waitFor();
  assert.ok(await page.getByRole("option").count() < 20, "Mount only the first portion of long lists");
  await search.press("ArrowUp");
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-32");
  await page.locator("#workspace-result-32").waitFor();
  await search.press("ArrowDown");
  assert.equal(await search.getAttribute("aria-activedescendant"), "workspace-result-0");

  await search.fill("coral");
  await search.press("Enter");
  await page.getByText("1 / 1", { exact: true }).waitFor();
  assert.equal(await count.innerText(), "1 / 1");
  await page.getByRole("heading", { name: "Board", exact: true }).waitFor();
  await search.fill("Orbit 23");
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await search.fill("pending");
  await search.press("Escape");
  await page.waitForTimeout(250);
  assert.equal(await search.inputValue(), "");
  assert.equal(await page.locator(".petal-find-layer, #workspace-results").count(), 0);
}
