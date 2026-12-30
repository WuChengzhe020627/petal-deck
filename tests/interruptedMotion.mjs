import assert from "node:assert/strict";
import { button } from "./lumen.mjs";

// Interrupt the first focus event, before waiting for even one paint.
// The departing dialog must leave the DOM, including any inert mask.
export async function dismissOnFocus(page, role, open) {
  await page.evaluate(role => {
    window.firstEscape = null;
    function interrupt(event) {
      const dialog = event.target.closest("[role=" + role + "]");
      if (!dialog) return;
      document.removeEventListener("focusin", interrupt, true);
      const mask = dialog.parentElement;
      const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      window.firstEscape = { handled: !event.target.dispatchEvent(key), mask };
    }
    document.addEventListener("focusin", interrupt, true);
  }, role);
  await open();
  await page.waitForFunction(() => window.firstEscape !== null);
  assert.equal(await page.evaluate(() => window.firstEscape.handled), true);
  await page.waitForFunction(() => !window.firstEscape.mask.isConnected);
  await page.locator("[role=" + role + "]").waitFor({ state: "detached" });
}

export async function testSmallTableMenu(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const note = page.locator(".petal-prosemirror");
  const tools = button(page, "Table tools");
  const menu = page.locator("[data-note-table-tools]");
  const selected = button(menu, "Remove selected columns");
  const cancel = button(menu, "Cancel");
  const confirm = button(menu, "Remove");
  const focused = target => target.evaluate(el => document.activeElement === el);
  await button(page, "Edit").click();
  await note.locator("td").first().click();
  await tools.click();
  await selected.click();
  await cancel.waitFor();
  // Do not let Playwright auto-scroll to a clipped button for the user.
  await page.waitForTimeout(460);
  for (const control of [cancel, confirm]) {
    assert.ok(await control.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), "the complete confirmation must follow its unfolding row into view");
  }
  assert.ok(await focused(cancel));
  await page.keyboard.press("Tab");
  assert.ok(await focused(confirm));
  await page.keyboard.press("Escape");
  await cancel.waitFor({ state: "hidden" });
  assert.ok(await focused(selected));
  await page.keyboard.press("Enter");
  await cancel.click();
  await cancel.waitFor({ state: "hidden" });
  assert.ok(await focused(selected));
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.ok(await focused(tools));
  assert.equal(await note.locator("td").count(), 4);
}

export async function testInterruptedHandbook(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const card = page.locator('[data-card-id="accordion"]');
  const list = card.locator("li");
  const work = button(card, "Work");
  await work.evaluate(async button => {
    const all = button.previousElementSibling;
    button.click();
    await new Promise(resolve => setTimeout(resolve, 100));
    all.click();
  });
  await page.waitForTimeout(480);
  assert.equal(await list.count(), 6);
  await list.nth(1).locator("button[aria-expanded]").click();
  await page.waitForTimeout(410);
  for (const width of [1000, 1290]) {
    await page.setViewportSize({ width, height: 650 });
    await page.waitForTimeout(250);
    const edges = await list.evaluateAll(rows => [
      rows[1].querySelector(".whitespace-pre-wrap").getBoundingClientRect().bottom,
      rows[2].getBoundingClientRect().top,
    ]);
    assert.ok(edges[0] <= edges[1], "the next row overlaps the restored multi-line detail " + edges);
  }
}

export async function testLongBranch(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const field = page.getByRole("combobox").first();
  await field.fill("Lighthouse");
  await field.press("Enter");
  await page.getByRole("heading", { name: "Lighthouse", exact: true }).waitFor();
  const selected = page.locator('nav [aria-current="page"]');
  await selected.waitFor();
  await page.waitForFunction(() => {
    const row = document.querySelector('nav [aria-current="page"]');
    if (!row) return false;
    const nav = row.closest("nav").getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    return bounds.top >= nav.top && bounds.bottom <= nav.bottom + 0.5;
  });
  await page.waitForTimeout(600);
  const result = await selected.evaluate(row => {
    const nav = row.closest("nav");
    const bounds = nav.getBoundingClientRect();
    const active = row.getBoundingClientRect();
    return { top: active.top - bounds.top, bottom: bounds.bottom - active.bottom, scroll: nav.scrollTop };
  });
  assert.ok(result.scroll > 1000 && result.top >= 0 && result.bottom >= -0.5, JSON.stringify(result));
  assert.ok(await field.evaluate(el => document.activeElement === el));
}
