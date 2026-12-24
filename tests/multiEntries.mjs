import assert from "node:assert/strict";

export async function testMultiEntries(page) {
  const card = (type) => page.locator(`article[data-card-type="${type}"]`);
  const button = (container, name) => container.getByRole("button", { name, exact: true });
  const field = (container, name) => container.getByPlaceholder(name, { exact: true });
  const focused = (input) => input.evaluate((el) => el === document.activeElement);
  const bookmarks = card("bookmark");
  const metrics = card("metric");
  const timeline = card("timeline");
  const link = bookmarks.getByRole("listitem").last();
  const metric = metrics.getByRole("listitem").last();

  await button(page, "Edit").click();
  await button(bookmarks, "Add link").click();
  assert.equal(await bookmarks.getByRole("listitem").count(), 2);
  assert.ok(await focused(field(link, "Link title")));
  assert.equal(await button(link, "Hide empty fields").count(), 0);
  await field(link, "Link title").fill("Second link");
  await button(link, "Hide empty fields").click();
  await field(link, "Web address").waitFor({ state: "hidden" });
  assert.equal(await field(link, "Link title").inputValue(), "Second link");
  await button(link, "Show empty fields").click();
  await field(link, "Web address").fill("https://example.net/guide");
  await field(link, "Note").fill("Indexmarker in the second link");

  await button(metrics, "Add metric").click();
  assert.ok(await focused(field(metric, "Label")));
  await field(metric, "Label").fill("Completion");
  await field(metric, "Value").fill("78%");
  await field(metric, "Caption").fill("Monthly");
  await field(metric, "Citation").pressSequentially("Indexmarker in the source");
  assert.equal(await field(metric, "Citation").inputValue(), "Indexmarker in the source");

  await button(timeline, "Insert event here").click();
  assert.ok(await focused(field(timeline, "Date or stage")));
  await field(timeline, "Date or stage").fill("Midyear");
  await field(timeline, "Title").fill("Interim report");
  await button(timeline, "Finish editing entry").click();
  await button(page, "Done").click();

  await page.waitForFunction(() => {
    const snap = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    return snap.cards.find((c) => c.id === "timeline").data.events[1]?.title === "Interim report";
  });
  await page.reload();
  await bookmarks.getByRole("link", { name: /example\.net\/guide/ }).waitFor();
  assert.equal(await bookmarks.getByRole("link").count(), 2);
  await metrics.getByText("42%").waitFor();
  await metrics.getByText("78%").waitFor();
  const ids = await timeline.locator("[data-entry]").evaluateAll((rows) =>
    rows.map((row) => row.dataset.entry),
  );
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual([ids[0], ids[2]], ["t1", "t2"]);
  await timeline.locator("[data-entry]").nth(1).getByText("Interim report").waitFor();

  const search = page.getByRole("combobox").first();
  await search.fill("Indexmarker");
  await page.getByLabel("Find on this page").getByText("1 / 2").waitFor();
  assert.equal(await page.getByRole("option").count(), 2);
  await search.press("Escape");

  await button(page, "Edit").click();
  await button(link, "Remove link").click();
  await button(link, "Cancel").click();
  assert.equal(await bookmarks.getByRole("listitem").count(), 2);
  const first = bookmarks.getByRole("listitem").first();
  await button(first, "Remove link").click();
  await button(first, "Confirm removal").click();
  await button(metric, "Remove metric").click();
  await button(metric, "Confirm removal").click();
  await button(page, "Done").click();
  await bookmarks.locator("li[inert]").waitFor({ state: "detached" });
  await metrics.locator("li[inert]").waitFor({ state: "detached" });
  assert.equal(await bookmarks.getByRole("link").count(), 1);
  await bookmarks.getByRole("link", { name: /example\.net\/guide/ }).waitFor();
  assert.equal(await metrics.getByRole("listitem").count(), 1);
  await metrics.getByText("42%").waitFor();
}
