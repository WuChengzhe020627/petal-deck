import assert from "node:assert/strict";
import { answer, ask, button, snapshot, start } from "./lumen.mjs";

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
