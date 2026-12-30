import assert from "node:assert/strict";
import { answer, ask, button, snapshot, start } from "./lumen.mjs";

export async function testEntryRemoval(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const card = id => page.locator(`article[data-card-id="${id}"]`);
  const dialog = page.getByRole("alertdialog");
  const focused = target => target.evaluate(el => document.activeElement === el);
  const before = (await snapshot(page)).cards;
  await button(page, "Edit").click();
  const guide = card("accordion");
  await button(guide, "Work").click();
  // Inheriting a category isn't a user edit. An untouched insertion in
  // either a filtered list or a directory should be easy to cancel.
  for (const [root, name] of [[guide, "Remove entry"], [card("directory"), "Remove"]]) {
    await button(root, "Add entry").click();
    await button(root, name).last().click();
    assert.equal(await dialog.count(), 0);
    await root.locator("li[inert]").waitFor({ state: "detached" });
    assert.equal(await root.locator("li").count(), 1);
  }

  for (const [id, action, title] of [
    ["directory", "Remove", "文本"], ["timeline", "Remove event", "Event"], ["accordion", "Remove entry", "文本"],
  ]) {
    const root = card(id);
    if (id !== "directory") await button(root, "Edit entry").first().click();
    const trash = button(root, action).first();
    await trash.click();
    await dialog.getByText("Remove “" + title + "”?").waitFor();
    assert.ok(await focused(button(dialog, "Cancel")));
    await page.keyboard.press("Escape");
    assert.ok(await focused(trash));
    await page.keyboard.press("Enter");
    await button(dialog, "Remove").click();
    await root.locator("li[inert]").waitFor({ state: "detached" });
    const next = id === "timeline" ? "Edit entry" : "Add entry";
    // restoreFocus yields one frame for a competing click or Tab, even
    // when reduced motion removes the departing row synchronously.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.ok(await focused(button(root, next)));
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await page.waitForFunction(() => {
    const cards = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards;
    return !cards.find(c => c.id === "accordion").data.entries.length;
  });
  await page.reload();
  await guide.getByText("No entries").waitFor();
  const after = (await snapshot(page)).cards;
  assert.deepEqual(after.find(c => c.id === "directory").data.entries, []);
  assert.deepEqual(after.find(c => c.id === "timeline").data.events,
    before.find(c => c.id === "timeline").data.events.slice(1));
}

export async function testDirectory(page) {
  await start(page);
  const title = "Engineering Contacts";
  const entry = {
    id: "dir-1",
    label: "Principal Architect",
    primary: "Linus Example",
    secondary: "linus@example.org",
    tag: "Platform",
  };
  await ask(page, "Create a directory of engineering contacts");
  await answer(page, {
    answer: "Review this directory.",
    operations: [{ op: "create_card", type: "directory", title, data: { entries: [entry] } }],
  });
  await page.getByRole("log").getByText(entry.label, { exact: false }).waitFor();
  await button(page, "Apply to Canvas").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  const { id } = (await snapshot(page)).cards.find((c) => c.title === title);
  const card = page.locator(`article[data-card-id="${id}"]`);
  const values = [entry.label, entry.primary, entry.secondary, entry.tag];
  for (const value of values) await card.getByText(value, { exact: true }).waitFor();

  // Keep the system clipboard untouched in both browser engines.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(text) {
          window.copiedDirectory = text;
        },
      },
    });
  });
  await button(card, "Copy").click();
  assert.equal(await page.evaluate(() => window.copiedDirectory), values.join(" — "));
  const search = page.getByRole("combobox").first();
  await search.fill(entry.label);
  await page.getByRole("option").filter({ hasText: title }).waitFor();
  await search.press("Escape");

  await button(page, "Edit").click();
  await card.getByPlaceholder("Role or label").fill("Systems Lead");
  await button(page, "Done").click();
  await card.getByText("Systems Lead", { exact: true }).waitFor();
  await ask(page, "Systems Lead");
  const references = await page.evaluate(() => window.requests.at(-1).messages.at(-1).content[0].text);
  assert.ok(references.includes("Systems Lead") && references.includes(entry.primary));
  assert.ok(!references.includes(entry.label));
  await answer(page, { answer: "Linus Example [1]", operations: [] });
  const updated = (await snapshot(page)).cards.find((c) => c.id === id);
  assert.deepEqual(updated.data.entries, [{ ...entry, label: "Systems Lead" }]);
}
