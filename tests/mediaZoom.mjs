import assert from "node:assert/strict";
import { dismissOnFocus } from "./interruptedMotion.mjs";

export async function testMediaZoom(page) {
  await page.setViewportSize({ width: 1240, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const board = JSON.parse(localStorage.getItem(key));
    const card = board.cards.find(c => c.id === "media");
    card.data.items = ["Portrait", "Landscape"].map((name, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = i ? 1200 : 800;
      canvas.height = i ? 800 : 1200;
      const context = canvas.getContext("2d");
      context.fillStyle = i ? "#edcedb" : "#97546c";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return { id: name, name, mimeType: "image/png", sizeBytes: 0, previewUrl: canvas.toDataURL() };
    });
    localStorage.setItem(key, JSON.stringify(board));
  });
  await page.reload();
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards.find(c => c.id === "media").data.items);
  const before = await snapshot();
  const card = page.locator('[data-card-id="media"]');
  const dialog = page.getByRole("dialog");
  const closed = () => page.locator('[role="dialog"]').waitFor({ state: "detached" });
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const image = dialog.locator("img");
  const fit = button("Fit image");
  const settled = async () => {
    await image.evaluate(async el => {
      await el.decode();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // The dialog spring and the frame reveal also move the image bounds.
      const panel = el.closest('[role="dialog"]');
      await Promise.all([el, el.parentElement, panel].flatMap(node =>
        node.getAnimations().map(animation => animation.finished)));
    });
    await page.waitForFunction(panel => getComputedStyle(panel).transform === "none", await dialog.elementHandle());
    return image.boundingBox();
  };

  await card.getByRole("img", { name: "Portrait" }).click();
  await dialog.waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await button("Close").evaluate(el => document.activeElement === el));
  const first = await settled();
  await button("Zoom in").click();
  assert.equal(await fit.innerText(), "150%");
  await button("Next").click();
  await dialog.getByRole("img", { name: "Landscape" }).waitFor();
  const base = await settled();
  assert.ok(first.height > first.width && base.width > base.height);
  assert.equal(await fit.innerText(), "100%");
  assert.ok(await button("Zoom out").isDisabled());

  await image.dblclick();
  const enlarged = await settled();
  assert.equal(await fit.innerText(), "200%");
  assert.ok(Math.abs(enlarged.width - base.width * 2) < 2);
  const x = base.x + base.width / 2;
  const y = base.y + base.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 54, { steps: 6 });
  await page.mouse.up();
  const shifted = await settled();
  assert.ok(Math.abs(shifted.x - enlarged.x - 90) < 2);
  assert.ok(Math.abs(shifted.y - enlarged.y - 54) < 2);
  await fit.click();
  const reset = await settled();
  assert.ok(Math.abs(reset.x - base.x) < 2 && Math.abs(reset.y - base.y) < 2);

  await page.mouse.move(x + 120, y);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => document.querySelector('[aria-label="Fit image"]')?.textContent !== "100%");
  const wheel = await settled();
  assert.ok(wheel.width > base.width && wheel.x + wheel.width / 2 < x);
  await page.keyboard.press("0");
  assert.equal(await fit.innerText(), "100%");
  await page.keyboard.press("=");
  assert.equal(await fit.innerText(), "150%");
  await page.keyboard.press("ArrowLeft");
  await dialog.getByRole("img", { name: "Portrait" }).waitFor();
  assert.equal(await fit.innerText(), "100%");
  await page.keyboard.press("Escape");
  await closed();
  const search = page.getByRole("combobox").first();
  await search.fill("Landscape");
  await page.getByText("1 / 1", { exact: true }).waitFor();
  await search.press("Escape");
  await card.getByText("Landscape", { exact: true }).click();
  await dialog.getByRole("img", { name: "Landscape" }).waitFor();
  await page.keyboard.press("Escape");
  await closed();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const portrait = card.getByRole("button", { name: "Portrait", exact: true });
  await portrait.press("Enter");
  await dialog.getByRole("img", { name: "Portrait" }).waitFor();
  assert.ok(await dialog.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Escape");
  await closed();
  assert.ok(await portrait.evaluate(el => document.activeElement === el));

  await dismissOnFocus(page, "dialog", () => portrait.press("Enter"));
  assert.ok(await portrait.evaluate(el => document.activeElement === el));
  // Reopen during the fade. Navigation must use the live preview.
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(el => document.activeElement === el, await portrait.elementHandle());
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches('[role="dialog"]'));
  await page.keyboard.press("ArrowRight");
  await dialog.getByRole("img", { name: "Landscape" }).waitFor();
  await page.keyboard.press("Escape");
  await closed();
  assert.ok(await portrait.evaluate(el => document.activeElement === el));
  assert.deepEqual(await snapshot(), before);
}
