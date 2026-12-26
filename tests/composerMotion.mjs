import assert from "node:assert/strict";
import { ask, button, editor, start } from "./lumen.mjs";

// Exercise every frame, not just the ending position. In particular a shared
// layout spring can lag behind a moving parent even if both settle correctly.
async function sample(panel, action) {
  const frames = await panel.evaluate(async (root, action) => {
    const button = (name) => root.querySelector(`button[aria-label="${name}"]`);
    const logo = root.querySelector('svg[viewBox="0 0 112 112"]');
    const scope = [...root.querySelectorAll("button")].find((el) => el.textContent === "Current Page");
    const white = scope.parentElement.parentElement.firstElementChild;
    const area = root.querySelector("textarea");
    const measure = () => ({
      logo: logo.getBoundingClientRect().top,
      scope: scope.getBoundingClientRect().top,
      white: white.getBoundingClientRect().top,
      height: area.clientHeight,
    });
    const frames = [measure()];
    if (action === "drop") {
      const data = new DataTransfer();
      data.items.add(new File(["Budget"], "outline.txt", { type: "text/plain" }));
      root.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
    } else {
      button(action).click();
    }
    // Check the actual CSS height transition in addition to sampling paints.
    // The white segment and the logo must be anchored even at mid-travel.
    await Promise.resolve();
    const sizing = area.parentElement.getAnimations().find(a => a.transitionProperty === "height");
    if (sizing) {
      sizing.currentTime = sizing.effect.getTiming().duration * .4;
      frames.push(measure());
    }
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      frames.push(measure());
    } while (performance.now() - start < 380);
    return frames;
  }, action);
  const first = frames[0];
  const last = frames.at(-1);
  const low = Math.min(first.scope, last.scope);
  const high = Math.max(first.scope, last.scope);
  assert.ok(high - low > 3, action + " changes composer height");
  assert.ok(frames.some((f) => f.scope > low && f.scope < high), action + " should animate");
  for (const frame of frames) {
    assert.ok(Math.abs(frame.logo - first.logo) < 1, "logo must stay anchored");
    assert.ok(Math.abs(frame.white - frame.scope) < 1, "selection must move with its scope strip");
  }
  return last;
}

export async function testComposerMotion(page) {
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    data.config = { ...data.config, aiPanelWidth: 300 };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await button(page, "Toggle Lumen").click();
  const panel = page.getByRole("region", { name: "Lumen" });
  const input = editor(page);
  const picker = panel.locator("input[type=file]");
  const attach = button(panel, "Attach file");
  const pick = async (action) => {
    const [dialog] = await Promise.all([page.waitForEvent("filechooser"), action()]);
    assert.ok(dialog.isMultiple());
    return dialog;
  };
  const text = { name: "brief.md", mimeType: "text/markdown", buffer: Buffer.from("hello") };
  const image = { name: "diagram.png", mimeType: "image/png", buffer: Buffer.from("local") };
  const dialog = await pick(() => attach.click());
  const accept = (await picker.getAttribute("accept")).split(",");
  assert.ok([".pdf", ".docx", ".xlsx", ".tsx", ".png"].every((ext) => accept.includes(ext)));
  assert.ok(!accept.includes(".svg"));
  await dialog.setFiles([text, image]);
  await button(panel, "Remove attachment brief.md").click();
  await button(panel, "Remove attachment diagram.png").click();
  assert.equal(await picker.inputValue(), "");

  await picker.evaluate((field) => { field.showPicker = undefined; });
  const fallback = await pick(() => attach.press("Enter"));
  await fallback.setFiles(text);
  await button(panel, "Remove attachment brief.md").click();
  await input.fill("Keep this draft");
  await picker.evaluate((field) => { field.click = () => { throw new Error("Picker blocked"); }; });
  await attach.click();
  await panel.getByRole("alert").getByText(/Drop or paste/).waitFor();
  assert.equal(await input.inputValue(), "Keep this draft");
  await button(panel, "Dismiss").click();
  await page.waitForTimeout(300);

  const web = await sample(panel, "Web search");
  const drop = await sample(panel, "drop");
  assert.ok(drop.scope < web.scope);
  await sample(panel, "Remove attachment outline.txt");
  await input.fill("A\nB\nC\nD");
  await page.waitForFunction(() => document.querySelector("section textarea").clientHeight === 84);
  const message = "A long draft that wraps naturally. ".repeat(48);
  await input.fill(message);
  await page.waitForFunction(() => document.querySelector("section textarea").clientHeight === 126);
  await input.evaluate((el) => el.setSelectionRange(20, 31));
  const expanded = await sample(panel, "Expand message");
  assert.ok(expanded.height > 126 && expanded.height % 21 === 0);
  assert.deepEqual(
    await input.evaluate((el) => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
    [true, 20, 31],
  );
  assert.equal((await sample(panel, "Collapse message")).height, 126);
  await button(panel, "Expand message").click();
  await button(panel, "Collapse message").waitFor();
  await input.press("Escape");
  await button(panel, "Expand message").waitFor();
  assert.equal(await input.inputValue(), message);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await input.fill("");
  await page.waitForFunction(() => document.querySelector("section textarea").clientHeight === 42);
  await button(panel, "Expand message").waitFor({ state: "hidden" });
  assert.equal(await input.evaluate((el) => getComputedStyle(el.parentElement).transitionProperty), "none");

  // The extra Queue action reduces the available width for the model name.
  // Its tooltip wrapper must not spill over the Web search hit target.
  await button(panel, "Web search").click();
  await button(page, "Toggle Lumen").click();
  await start(page);
  await page.setViewportSize({ width: 980, height: 640 });
  await ask(page, "First request");
  await input.fill("A follow-up");
  const checkButtons = async (queue, search) => {
    await button(panel, queue).waitFor();
    assert.equal((await panel.boundingBox()).width, 300);
    // The whole rail may still be moving. Read both edges in the same
    // animation frame, including the frames before the rail settles.
    const gaps = await button(panel, search).evaluate(async (globe) => {
      const model = globe.form.querySelector('button[data-lumen-model][aria-haspopup="menu"]');
      const start = performance.now();
      const gaps = [];
      do {
        gaps.push(globe.getBoundingClientRect().left - model.getBoundingClientRect().right);
        await new Promise(requestAnimationFrame);
      } while (performance.now() - start < 350);
      return gaps;
    });
    assert.ok(Math.min(...gaps) >= 0, "model must not cover web search");
    await button(panel, search).click();
    assert.equal(await button(panel, search).getAttribute("aria-pressed"), "true");
    await button(panel, search).click();
  };
  await checkButtons("Queue message", "Web search");
  await button(page, "Settings").click();
  await button(page, "简体中文").click();
  await page.keyboard.press("Escape");
  await checkButtons("加入发送队列", "联网搜索");
  await button(panel, "停止生成").click();
  await button(panel, "发送").waitFor();
}
