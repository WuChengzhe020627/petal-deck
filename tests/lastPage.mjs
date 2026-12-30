import assert from "node:assert/strict";
import { button, editor } from "./lumen.mjs";

export function withNestedPage(data) {
  data.spaces[1].folders = [{ id: "f", name: "Archive" }, { id: "g", parentId: "f", name: "Reports" }];
  data.pages.push({ id: "nested", spaceId: "t", title: "Second report", folderId: "g", orderIndex: 2 });
  data.cards.push({ ...data.cards[0], id: "nested-card", pageId: "nested", data: { html: "<p>Calypso journal</p>" } });
  return data;
}

export async function testLastPage(page) {
  const search = page.getByRole("combobox").first();
  const heading = title => page.getByRole("heading", { name: title, exact: true }).first().waitFor();
  await heading("Board");
  await search.fill("Calypso journal");
  await search.press("Enter");
  await heading("Second report");
  await search.press("Escape");
  await button(page, "Edit").click();
  await button(page, "Toggle Lumen").click();
  await editor(page).waitFor();
  const location = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.lastPage.v1")));
  assert.deepEqual(await location(), { spaceId: "t", pageId: "nested" });
  await page.reload();
  await heading("Second report");
  await button(page, "Edit").waitFor();
  assert.equal(await editor(page).isVisible(), false);
  const note = page.locator(".petal-prosemirror").first();
  await note.dblclick();
  assert.equal(await note.evaluate(el => el.isContentEditable), false);
  assert.equal(await button(page, "Done").count(), 0);
  // A deleted destination, foreign page, lost space or malformed local
  // preference must not open a page from a different owner or block startup.
  for (const [value, title] of [
    [{ spaceId: "t", pageId: "gone" }, "Remote"],
    [{ spaceId: "t", pageId: "p" }, "Remote"],
    [{ spaceId: "gone", pageId: "nested" }, "Board"],
    [null, "Board"],
  ]) {
    await page.evaluate(value => localStorage.setItem("petaldeck.lastPage.v1", value ? JSON.stringify(value) : "{"), value);
    await page.reload();
    await heading(title);
    assert.deepEqual(await location(), title === "Remote" ? { spaceId: "t", pageId: "q" } : { spaceId: "s", pageId: "p" });
  }
}
