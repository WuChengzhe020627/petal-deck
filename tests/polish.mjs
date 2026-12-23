import assert from "node:assert/strict";

export async function testPolish(page) {
  const btn = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  const canvas = page.locator(".petal-canvas");
  await canvas.waitFor();
  const verifyFade = async (top, bottom) => {
    await page.waitForFunction(([a, b]) => {
      const el = document.querySelector(".petal-canvas");
      return el?.hasAttribute("data-fade") &&
        el.style.getPropertyValue("--fade-start") === a &&
        el.style.getPropertyValue("--fade-end") === b;
    }, [top + "px", bottom + "px"]);
    assert.match(await canvas.evaluate(el => getComputedStyle(el).maskImage), /linear-gradient/);
  };
  await verifyFade(0, 32);
  await canvas.evaluate(el => { el.scrollTop = 90; });
  await verifyFade(32, 32);
  await canvas.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await verifyFade(32, 0);

  const menu = page.locator("[data-spaces]");
  await btn("Home").click();
  await menu.waitFor();
  const active = menu.locator('.petal-space-dot[data-selected="true"]');
  assert.equal(await active.count(), 1);
  const remove = btn("Delete space", menu);
  assert.equal(await remove.count(), 2);
  await remove.first().click();
  await btn("Cancel", menu).click();
  await btn("Cancel", menu).waitFor({ state: "detached" });
  await remove.last().click();
  await btn("Delete", menu).click();
  await menu.locator(".petal-space-dot").nth(1).waitFor({ state: "detached" });
  assert.equal(await active.count(), 1);
  await page.keyboard.press("Escape");

  await btn("Settings").click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(await dialog.locator(".petal-settings-group").count(), 3);
  const language = btn("简体中文", dialog);
  await language.scrollIntoViewIfNeeded();
  await page.waitForTimeout(440);
  const rect = await language.boundingBox();
  await language.click();
  await page.locator('html[lang="zh-CN"]').waitFor();
  await page.waitForTimeout(360);
  const translated = await language.boundingBox();
  for (const dim of ["x", "y", "width", "height"]) {
    assert.ok(Math.abs(rect[dim] - translated[dim]) < 2, "Language control moved on " + dim);
  }
  await btn("English", dialog).click();
  await page.locator('html[lang="en"]').waitFor();
}
