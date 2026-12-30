import { lineEnd } from "./note.mjs";
import assert from "node:assert/strict";
import { button } from "./lumen.mjs";

export async function testNoteSlash(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const snap = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    const note = snap.cards.find(c => c.id === "note");
    snap.cards = [{ ...note, w: 9, h: 26, data: { html: "<p>Opening</p>" } }];
    localStorage.setItem("petaldeck.workspace.v1", JSON.stringify(snap));
  });
  await page.reload();
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  const formula = page.getByRole("textbox", { name: "LaTeX formula" });
  const table = note.locator("table");
  const dialog = page.getByRole("dialog", { name: "LaTeX formula" });
  const press = key => page.keyboard.press(key);
  const type = text => page.keyboard.type(text);
  const command = async (name, label) => {
    await type("/" + name);
    await button(page, label).waitFor();
    await press("Enter");
  };
  const focus = () => note.evaluate(el => document.activeElement === el);
  await note.locator("p").waitFor();
  await button(page, "Edit").click();
  await note.locator("p").click();
  await press(lineEnd);
  await press("Enter");
  await note.evaluate(el => {
    const observer = new MutationObserver(() => {
      const wrapper = el.querySelector(".petal-note-table");
      if (!wrapper) return;
      observer.disconnect();
      const animation = wrapper.getAnimations().find(a => a.id === "note-insert");
      window.tableFrames = animation?.effect.getKeyframes().map(frame => Number(frame.opacity));
    });
    observer.observe(el, { childList: true, subtree: true });
  });
  await command("table", "Table");
  await table.waitFor();
  assert.deepEqual(await page.evaluate(() => window.tableFrames), [0, 1]);
  assert.equal(await table.locator("th").count(), 3);
  assert.equal(await table.locator("td").count(), 6);
  assert.ok(await focus());
  await press("ControlOrMeta+z");
  await table.waitFor({ state: "detached" });
  assert.equal(await note.innerText().then(text => text.trim()), "Opening");
  await press("ControlOrMeta+Shift+z");
  await table.waitFor();
  await type("Item");
  await press("Tab");
  await type("Amount");
  assert.deepEqual(await table.locator("th").allTextContents(), ["Item", "Amount", ""]);

  // A standalone block at the end should not trap the caret.
  await note.locator(":scope > p").last().click();
  await type("Area ");
  await command("inline", "Inline Formula");
  await formula.waitFor();
  assert.ok(await button(dialog, "Save").isDisabled());
  await press("Shift+Tab");
  assert.ok(await button(dialog, "Cancel").evaluate(el => el === document.activeElement));
  await press("Tab");
  assert.ok(await formula.evaluate(el => el === document.activeElement));
  await formula.fill("discarded");
  await press("Shift+Tab");
  assert.ok(await button(dialog, "Save").evaluate(el => el === document.activeElement));
  await press("Tab");
  assert.ok(await formula.evaluate(el => el === document.activeElement));
  await press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await focus());
  assert.equal(await note.locator("[data-petal-math]").count(), 0);
  await type("/inline");
  await button(page, "Inline Formula").click();
  await formula.fill("x^2");
  await dialog.locator(".katex").waitFor();
  await press("Enter");
  await note.locator('[data-petal-math="inline"] .katex').waitFor();
  await type(" units");
  assert.ok(await note.locator(":scope > p").last().evaluate(p =>
    p.firstChild.textContent.trim() === "Area" && p.textContent.endsWith(" units")));
  await press("Enter");
  await command("math", "Block Formula");
  await formula.fill("\\frac{1}{2}");
  await button(dialog, "Save").click();
  await note.locator('[data-petal-math="block"] .katex').waitFor();
  await type("Finish");
  assert.equal(await note.locator(":scope > p").last().textContent(), "Finish");

  // An external revision invalidates the insertion point while a draft is open.
  await type(" ");
  await command("latex", "Block Formula");
  await formula.fill("stale");
  await note.evaluate(el => el.editor.commands.insertContent("revision"));
  await press("Enter");
  await dialog.getByRole("alert").waitFor();
  assert.equal(await formula.inputValue(), "stale");
  await press("Escape");
  await button(page, "Done").click();
  await page.waitForFunction(() => {
    const html = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data.html;
    return html.includes("revision") && html.includes("x^2") && html.includes("\\frac{1}{2}");
  });
  await page.reload();
  await table.waitFor();
  assert.equal(await note.locator(".katex").count(), 2);
  assert.equal(await table.locator("th").first().textContent(), "Item");
  assert.doesNotMatch(await note.textContent(), /discarded|stale|\/(?:inline|math|table|latex)/);
}

export async function testDeferredMath(page) {
  const loaded = await page.evaluate(() => performance.getEntriesByType("resource")
    .some(entry => /\/katex-.*\.js$/.test(entry.name)));
  assert.equal(loaded, false, "plain reading should not request KaTeX");
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(/\/katex-.*\.js$/, async route => {
    await gate;
    await route.continue();
  });
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  const dialog = page.getByRole("dialog", { name: "LaTeX formula" });
  const input = dialog.getByRole("textbox");
  try {
    await button(page, "Edit").click();
    await note.evaluate(el => el.editor.commands.setContent('<p>Area <span data-petal-math="inline">x</span></p>'));
    await note.locator("[data-math-pending]").click();
    await input.fill("old");
    await input.fill("x^3");
  } finally {
    release();
  }
  assert.equal(await dialog.locator(".katex annotation").textContent(), "x^3");
  assert.equal(await note.locator(".katex annotation").textContent(), "x");
  await button(dialog, "Save").click();
  await page.waitForFunction(() => document.querySelector(".petal-prosemirror annotation")?.textContent === "x^3");
  assert.equal(await note.locator("[data-math-pending]").count(), 0);
}
