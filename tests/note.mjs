import assert from "node:assert/strict";

// On macOS End scrolls the viewport, even inside a contenteditable.
export const lineEnd = process.platform === "darwin" ? "Meta+ArrowRight" : "End";

export async function testTypedTasks(page) {
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  const button = name => page.getByRole("button", { name, exact: true });
  const tasks = note.getByRole("checkbox");
  const list = note.locator("ul:not([data-type]) > li > p");
  await button("Edit").click();
  await note.locator("p").first().click();
  await page.keyboard.type("- [ ] ");
  assert.equal(await tasks.count(), 1);
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await tasks.count(), 0);
  assert.equal((await list.first().innerText()).trim(), "[ ]");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.equal(await tasks.count(), 1);
  await page.keyboard.insertText("待办 A");
  const first = note.getByRole("checkbox", { name: "待办 A", exact: true });
  assert.equal(await first.isChecked(), false);
  assert.ok(await first.evaluate(el => el.nextElementSibling.getAttribute("aria-hidden") === "true"));

  // Only convert the middle item. Preserve both siblings and their marks.
  await list.first().click();
  await page.keyboard.press(lineEnd);
  await page.keyboard.press("Enter");
  await page.keyboard.type("[x] Completed");
  assert.equal(await tasks.count(), 2);
  assert.equal(await note.getByRole("checkbox", { name: "Completed", exact: true }).isChecked(), true);
  assert.deepEqual(await list.allTextContents(), ["Before", "After"]);
  assert.equal(await note.locator("strong").textContent(), "Before");
  // A new bullet can also receive the complete Markdown marker.
  await list.last().click();
  await page.keyboard.press(lineEnd);
  await page.keyboard.press("Enter");
  await page.keyboard.type("- [ ] ");
  assert.equal(await tasks.count(), 3);
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await tasks.count(), 2);
  assert.equal((await list.last().innerText()).trim(), "- [ ]");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.insertText("待办 B");
  const added = note.getByRole("checkbox", { name: "待办 B", exact: true });
  assert.equal(await added.isChecked(), false);
  assert.deepEqual(await list.allTextContents(), ["Before", "After"]);
  await note.locator("p").last().click();
  await page.keyboard.type("- ordinary [ ] text");
  assert.equal(await tasks.count(), 3);
  assert.equal(await list.last().innerText(), "ordinary [ ] text");
  await button("Done").click();
  await first.click();
  await page.waitForFunction(() => {
    const html = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data.html;
    return html.includes("待办 A") && html.match(/data-checked="true"/g)?.length === 2;
  });
  await page.reload();
  await first.waitFor();
  assert.ok(await first.isChecked());
  assert.equal(await tasks.count(), 3);
  assert.equal(await added.isChecked(), false);
  assert.equal(await note.locator("strong").textContent(), "Before");
  assert.deepEqual(await list.allTextContents(), ["Before", "After", "ordinary [ ] text"]);
}

export async function testNote(page) {
  // A re-index refresh sends new props to the existing editor, unlike a vault
  // restore, which deliberately remounts the entire canvas.
  const snapshot = await page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")));
  const note = snapshot.cards.find((card) => card.id === "card-gs-brief");
  snapshot.cards = [
    { ...note, w: 6, h: 12, data: { html: "<p>Opening</p>" } },
    { ...note, id: "lower", x: 6, y: 15, w: 6, h: 12, data: { html: "<p>Ending</p>" } },
  ];
  await page.addInitScript((snap) => {
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: () => 1,
      unregisterCallback() {},
      invoke: async (cmd, args) => {
        if (cmd.startsWith("plugin:")) return 1;
        if (cmd === "load_workspace") return structuredClone(snap);
        if (cmd === "upsert_card") {
          snap.cards = snap.cards.map((card) => card.id === args.card.id ? args.card : card);
          return;
        }
        if (cmd === "reindex") {
          snap.cards[1].data.html += "<p>External <strong>revision</strong></p>";
          return;
        }
        throw new Error(cmd);
      },
    };
  }, snapshot);
  await page.reload();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const upper = page.locator('[data-card-id="card-gs-brief"] .petal-prosemirror');
  const lower = page.locator('[data-card-id="lower"] .petal-prosemirror');
  const menu = page.locator(".petal-popover").filter({ has: button("Heading 2") });
  const openSlash = async (editor, above) => {
    await editor.locator("p").first().click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.type(" /");
    await menu.waitFor();
    const box = await menu.boundingBox();
    const caret = await editor.evaluate((el) => el.editor.view.coordsAtPos(el.editor.state.selection.from));
    assert.ok(await menu.evaluate((el) => el.parentElement === document.body));
    assert.ok(box.x >= 8 && box.x + box.width <= page.viewportSize().width - 8);
    assert.ok(box.y >= 8 && box.y + box.height <= page.viewportSize().height - 8);
    const gap = above ? caret.top - box.y - box.height : box.y - caret.bottom;
    assert.ok(gap > 0 && gap < 10, "menu should anchor to the caret");
  };

  await button("Edit").click();
  await openSlash(upper, false);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  await page.keyboard.press("Backspace");
  await page.keyboard.type("/");
  await menu.waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await upper.locator("h3").waitFor();
  await openSlash(lower, true);
  await page.locator(".petal-canvas").evaluate((el) => { el.scrollTop = el.scrollTop ? 0 : 20; });
  await menu.waitFor({ state: "detached" });
  await page.keyboard.press("Backspace");
  await page.keyboard.type("note");
  assert.equal(await lower.textContent(), "Ending note");

  await button("Settings").click();
  await button("Data Folder & Backups").click();
  await button("Re-index Knowledge Base").click();
  await lower.locator("strong").waitFor();
  await page.keyboard.press("Escape");
  await lower.locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+z");
  // The browser may group the first slash and the new text into one undo step.
  assert.notEqual(await lower.locator("p").first().textContent(), "Ending note");
  assert.equal(await lower.locator("strong").textContent(), "revision");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.equal(await lower.locator("p").first().textContent(), "Ending note");
  assert.equal(await lower.locator("strong").textContent(), "revision");
}
