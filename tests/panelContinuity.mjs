import { lineEnd } from "./note.mjs";
import assert from "node:assert/strict";

async function checkNote(page, button) {
  await button("Edit").click();
  const note = page.locator(".petal-prosemirror").first();
  await note.click();
  await page.keyboard.press(lineEnd);
  const before = await note.evaluate(el => {
    const style = getComputedStyle(el);
    // Resolve any CSS color notation against the default white card surface.
    const color = getComputedStyle(el, "::selection").backgroundColor;
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return {
      frame: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
      selection: [...ctx.getImageData(0, 0, 1, 1).data],
      top: el.getBoundingClientRect().top,
    };
  });
  assert.equal(before.frame, false, "The note must not acquire a square editing frame");
  const [red, green, blue] = before.selection;
  assert.ok(red > blue && blue > green && green > 210, "Selection should be lighter than the old rose fill");
  const text = "Keep the caret with the words. ".repeat(4).trim();
  await page.keyboard.press("Enter");
  await page.keyboard.insertText(text);
  const after = await note.evaluate(el => {
    const selection = window.getSelection();
    const line = el.lastElementChild;
    return {
      text: line.textContent,
      wrapped: line.clientHeight > parseFloat(getComputedStyle(line).lineHeight) * 1.5,
      active: document.activeElement === el && selection.isCollapsed && line.contains(selection.anchorNode),
      top: el.getBoundingClientRect().top,
    };
  });
  assert.equal(after.text, text);
  assert.ok(after.wrapped && after.active);
  assert.ok(Math.abs(before.top - after.top) < 1);
  // Wrap the paragraph above this one. Observe at layout delivery so a
  // slow test host cannot miss a short effect between Playwright calls.
  await note.locator("p").first().click();
  await page.keyboard.press(lineEnd);
  await note.evaluate(el => {
    const height = el.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (el.offsetHeight <= height) return;
      const moving = item => item.getAnimations().some(animation =>
        animation.id === "note-wrap" && animation.effect.getKeyframes().some(frame => frame.translate));
      window.wrapMotion = {
        caret: el.firstElementChild.contains(window.getSelection().anchorNode),
        movingInput: moving(el.firstElementChild),
        movingBelow: moving(el.lastElementChild),
      };
      observer.disconnect();
    });
    observer.observe(el);
  });
  await page.keyboard.insertText(" Extend this line without shifting the caret. ".repeat(2));
  await page.waitForFunction(() => window.wrapMotion);
  assert.deepEqual(await page.evaluate(() => window.wrapMotion),
    { caret: true, movingInput: false, movingBelow: true });
  await button("Done").click();
  await page.waitForFunction(text => {
    const snapshot = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    return snapshot.cards.find(card => card.id === "note").data.html.includes(text);
  }, text);
}

async function checkModelSwitch(page, button) {
  await button("Toggle Lumen").click();
  const panel = page.getByRole("region", { name: "Lumen" });
  const trigger = panel.locator('form button[data-lumen-model][aria-haspopup="menu"]');
  const arrow = trigger.locator("svg").last();
  const facing = async (up) => page.waitForFunction(({ icon, up }) => {
    const transform = getComputedStyle(icon).transform;
    return Math.abs(new DOMMatrix(transform).a - (up ? -1 : 1)) < 0.001;
  }, { icon: await arrow.elementHandle(), up });
  await arrow.evaluate(icon => {
    window.modelTurns = 0;
    icon.addEventListener("transitionstart", event => {
      if (event.propertyName === "transform") window.modelTurns++;
    });
  });
  await trigger.click();
  await facing(true);
  await page.keyboard.press("Escape");
  await facing(false);
  assert.ok(await page.evaluate(() => window.modelTurns >= 2), "The model arrow should animate both ways");
  await trigger.click();
  await facing(true);
  const option = panel.getByRole("menuitemradio", { name: /GPT-4o Mini/ });
  const stable = await option.evaluate(async item => {
    const panel = item.closest("section");
    const hint = [...panel.querySelectorAll("p")].find(p => p.textContent.includes("OpenRouter key"));
    const text = hint.firstElementChild ?? hint;
    const logo = panel.querySelector('svg[viewBox="0 0 112 112"]');
    const y = el => el.getBoundingClientRect().top;
    const hintY = y(hint);
    const logoY = y(logo);
    item.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      if (!text.isConnected || !logo.isConnected || Number(getComputedStyle(text).opacity) < 0.99 ||
        Math.abs(y(hint) - hintY) >= 1 || Math.abs(y(logo) - logoY) >= 1) return false;
    } while (performance.now() - start < 350);
    return true;
  });
  assert.ok(stable, "An unchanged setup hint must not replay its entrance when the model changes");
  await button("GPT-4o Mini").waitFor();
  await facing(false);
  await button("Toggle Lumen").click();
}

// Filter the first two rows, then remove only the first. A surviving model
// should stay visible and move from its own position, even during fast edits.
async function filter(input, query, model) {
  return input.evaluate(async (field, { query, model }) => {
    const list = () => document.getElementById(field.getAttribute("aria-controls"));
    const visible = () => [...list().querySelectorAll('[role="option"]')].filter(el =>
      !el.closest('[inert], [aria-hidden="true"]') && !el.disabled);
    const old = visible();
    const row = old.find(el => el.textContent.includes(model));
    const y = () => row.getBoundingClientRect().top;
    const frames = [y()];
    let stale = false;
    let minOpacity = 1;
    let animated = false;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setValue.call(field, query);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      frames.push(y());
      for (const previous of old) {
        if (previous.textContent.toLowerCase().includes(query)) continue;
        if (previous.isConnected && !previous.closest("[inert]") && !previous.disabled &&
          previous.getClientRects().length && getComputedStyle(previous).pointerEvents !== "none") stale = true;
      }
      for (let el = row; el && el !== list().parentElement; el = el.parentElement) {
        minOpacity = Math.min(minOpacity, Number(getComputedStyle(el).opacity));
        // A busy WebKit host can miss an intermediate frame. Check the
        // compositor's keyframes as a fallback for that case.
        animated ||= el.getAnimations().some(a =>
          a.effect?.getKeyframes().some(frame => frame.transform || frame.translate));
      }
    } while (performance.now() - start < 350);
    return { frames, animated, minOpacity, stale, kept: visible().includes(row), focused: field === document.activeElement };
  }, { query, model });
}

async function checkPicker(page, mode, query, first, second) {
  const picker = page.locator("[data-model-picker=" + mode + "]");
  await picker.locator("#" + mode + "-trigger").click();
  const input = picker.getByRole("combobox");
  await input.waitFor();
  await page.waitForTimeout(420);
  const stationary = await filter(input, query, first);
  assert.ok(stationary.kept && stationary.focused && !stationary.stale);
  assert.ok(stationary.minOpacity > 0.95, "An unchanged first result should not blink");
  assert.ok(stationary.frames.every(y => Math.abs(y - stationary.frames[0]) < 1));
  const moving = await filter(input, second, second);
  assert.ok(moving.kept && moving.focused && !moving.stale);
  const a = moving.frames[0];
  const b = moving.frames.at(-1);
  assert.ok(a - b > 20 && moving.minOpacity > 0.5);
  assert.ok(moving.animated || moving.frames.some(y => y < a - 1 && y > b + 1), "A retained result should move up smoothly");
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"), mode + "-options-0");
  assert.ok(await input.evaluate((field, expected) => {
    const rows = document.querySelectorAll("#" + field.getAttribute("aria-activedescendant"));
    return rows.length === 1 && !rows[0].closest("[inert]") && rows[0].textContent.includes(expected);
  }, second), "Keyboard focus should identify only the retained result");
  await input.fill("");
  await page.waitForTimeout(330);
  const far = mode === "chat" ? "deepseek" : "embed-english";
  const offscreen = await filter(input, far, far);
  assert.ok(offscreen.kept && offscreen.focused && !offscreen.stale);
  assert.ok(offscreen.frames[0] - offscreen.frames.at(-1) > 120);
  assert.ok(offscreen.frames.slice(1).every(y => Math.abs(y - offscreen.frames.at(-1)) <= 7),
    "A filtered result from outside the visible rows should arrive close to its destination");
  await input.press("Escape");
  await input.waitFor({ state: "hidden" });
  const ring = () => page.locator("#" + mode + "-trigger").evaluate(trigger => {
    const wrapper = getComputedStyle(trigger.parentElement);
    return trigger === document.activeElement && getComputedStyle(trigger).outlineStyle === "none" &&
      parseFloat(wrapper.borderRadius) > 0 && wrapper.boxShadow !== "none";
  });
  assert.ok(await ring(), "Only the rounded picker should draw the keyboard focus ring");
  if (mode === "embedding") {
    for (const method of ["pointer", "keyboard"]) {
      await page.locator("#embedding-trigger").click();
      await input.fill("text-embedding-3-small");
      if (method === "pointer") await page.locator("#embedding-options-0").click();
      else await input.press("Enter");
      await input.waitFor({ state: "hidden" });
      assert.ok(await ring(), method + " model selection returned a square focus outline");
    }
  }
}

export async function testPanelContinuity(page) {
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    window.resizeIssues = [];
    window.addEventListener("error", e => {
      if (e.message?.includes("ResizeObserver")) window.resizeIssues.push(e.message);
    });
  });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  const button = name => page.getByRole("button", { name, exact: true });
  await checkNote(page, button);
  const search = page.getByRole("combobox").first();
  await search.fill("文本");
  const suggestion = page.getByRole("option").first();
  const width = () => suggestion.evaluate(el => el.firstElementChild.offsetWidth);
  const beforeHover = await width();
  await suggestion.hover();
  assert.equal(await width(), beforeHover, "An arrow should not squeeze the search result on hover");
  await search.press("Escape");
  await checkModelSwitch(page, button);
  await button("Settings").click();
  await checkPicker(page, "chat", "google", "gemini-2.5-flash", "pro");
  await checkPicker(page, "embedding", "openai", "text-embedding-3-small", "large");
  assert.deepEqual(await page.evaluate(() => window.resizeIssues), []);
}
