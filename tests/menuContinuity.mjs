import assert from "node:assert/strict";
import { button, snapshot } from "./lumen.mjs";

export function historyFixture(data) {
  data.chat = { messages: [], sessions: Array.from({ length: 23 }, (_, i) => ({
    id: "session-" + i, scope: "page", pageId: "p", spaceId: "s",
    title: "Field journal " + i, createdAt: 1, updatedAt: 100 - i,
  })) };
  const files = data.cards.find(c => c.type === "media").data;
  files.items = Array.from({ length: 12 }, (_, i) => ({ ...files.items[0], id: "f" + i, name: "memo-" + i + ".txt" }));
  return data;
}

export async function testMenuContinuity(page) {
  await page.setViewportSize({ width: 1200, height: 660 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const focused = async locator => {
    await locator.waitFor();
    await page.waitForFunction(el => el === document.activeElement, await locator.elementHandle());
  };
  await button(page, "Toggle Lumen").click();
  const files = button(page, "Workspace files");
  await files.click();
  const entries = page.getByRole("menuitem");
  await focused(entries.first());
  await page.keyboard.press("End");
  await focused(entries.last());
  assert.ok(await entries.last().evaluate(el => {
    const view = el.parentElement;
    return view.scrollTop > 0 && el.offsetTop + el.offsetHeight <= view.scrollTop + view.clientHeight + 1;
  }));
  const exit = await entries.last().evaluate(async el => {
    const panel = el.closest(".petal-popover");
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }));
    await new Promise(requestAnimationFrame);
    return panel.isConnected && panel.inert && panel.getAttribute("aria-hidden") === "true";
  });
  assert.ok(exit, "Workspace files must be inert while fading out");
  await focused(files);
  await page.keyboard.press("ArrowUp");
  await focused(entries.last());
  await page.keyboard.press("Tab");
  await focused(button(page, "Attach file"));
  assert.equal(await files.getAttribute("aria-expanded"), "false");

  const draft = page.getByPlaceholder("Ask Lumen…");
  await draft.fill("Keep this draft");
  const input = await draft.elementHandle();
  await files.click();
  await focused(entries.first());
  const trigger = await files.elementHandle();
  const panel = await entries.first().evaluateHandle(el => el.closest(".petal-popover"));
  await page.keyboard.press("ControlOrMeta+]");
  await page.waitForFunction(el => el.closest("[inert]"), trigger);
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.ok(await panel.evaluate(el => !el.isConnected || (el.inert && el.getAttribute("aria-hidden") === "true")));
  await page.keyboard.press("ControlOrMeta+]");
  await files.waitFor();
  await page.waitForFunction(el => !el.isConnected, panel);
  assert.equal(await files.getAttribute("aria-expanded"), "false");
  assert.equal(await entries.count(), 0);
  assert.ok(await draft.evaluate((el, previous) => el === previous, input));
  assert.equal(await draft.inputValue(), "Keep this draft");
  await draft.fill("");

  const recent = button(page, "Recent");
  await recent.click();
  const list = page.locator("[data-history-list]");
  await list.waitFor();
  await page.waitForFunction(() => {
    const icon = document.querySelector('button[aria-label="Recent"] svg');
    return icon && new DOMMatrix(getComputedStyle(icon).transform).a < -0.95;
  });
  const remove = button(list, "Delete conversation").nth(19);
  await remove.scrollIntoViewIfNeeded();
  await remove.hover();
  const top = await list.evaluate(el => el.scrollTop);
  assert.ok(top > 400);
  for (const key of ["Escape", "Enter"]) {
    await remove.click();
    const confirm = page.getByRole("alertdialog", { name: "Field journal 19" });
    await focused(button(confirm, "Cancel"));
    await page.keyboard.press(key);
    await focused(remove);
    assert.equal(await list.evaluate(el => el.scrollTop), top);
    // Focus returns before the list finishes expanding. Clicking a clipped
    // button would make Playwright scroll the list on the user's behalf.
    await page.waitForFunction(el => {
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      return [rect.top + 1, rect.bottom - 1].every(y => el.contains(document.elementFromPoint(x, y)));
    }, await remove.elementHandle());
    assert.equal(await list.evaluate(el => el.scrollTop), top);
    assert.equal((await snapshot(page)).chat.sessions.length, 23);
  }
  await button(list, "Rename conversation").nth(19).click();
  await list.getByRole("textbox").fill("Stay here");
  await page.keyboard.press("Escape");
  await focused(button(list, "Rename conversation").nth(19));
  assert.equal(await list.evaluate(el => el.scrollTop), top);
  await page.keyboard.press("Escape");
  await focused(recent);

  await button(page, "Settings").click();
  const rows = page.locator("[data-chat-model]:not([inert])");
  const second = rows.nth(1);
  const erase = button(second, "Remove model");
  await second.hover();
  const y = (await erase.boundingBox()).y;
  for (const key of ["Escape", "Enter"]) {
    await erase.click();
    const cancel = button(second, "Cancel");
    await focused(cancel);
    assert.ok(Math.abs((await cancel.boundingBox()).y - y) <= 1);
    await page.keyboard.press(key);
    await focused(erase);
  }
  await button(second, "Rename model").click();
  const field = page.getByRole("textbox", { name: "Display name" });
  await field.fill("Notebook");
  await field.press("Enter");
  await focused(button(second, "Rename model"));
  await button(second, "Notebook").click();
  await erase.click();
  await button(second, "Remove?").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-chat-model]").length === 2);
  await focused(rows.first().locator("[aria-pressed=true]"));
  const { chatModels, activeChatModelId } = (await snapshot(page)).config;
  assert.equal(chatModels.length, 2);
  assert.equal(activeChatModelId, chatModels[0].id);
}
