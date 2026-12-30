import assert from "node:assert/strict";
import { answer, ask, button, editor, snapshot, start } from "./lumen.mjs";

const chip = (page, name) => button(page, "Remove attachment " + name);
const requests = (page) => page.evaluate(() => window.requests);

async function attach(page, name, text) {
  await page.locator("section input[type=file]").setInputFiles({
    name,
    mimeType: "text/markdown",
    buffer: Buffer.from(text),
  });
  await chip(page, name).waitFor();
}

export async function testSessionDrafts(page) {
  await start(page);
  const input = editor(page);
  const history = button(page, "Recent");
  const list = page.locator("[data-history-list]:visible");
  const pick = async name => {
    await history.click();
    await button(list, name).click();
    await list.waitFor({ state: "hidden" });
  };
  await ask(page, "Archive");
  await answer(page, { answer: "Stored", operations: [] });
  await button(page, "Global").click();
  await input.fill("Unsent idea");
  await attach(page, "private.md", "First chat material");
  await pick("Archive");
  assert.equal(await input.inputValue(), "Unsent idea", "Refreshing the active chat should preserve live input");
  assert.equal(await button(page, "Global").getAttribute("aria-pressed"), "true");
  await button(page, "New chat").click();
  assert.equal(await input.inputValue(), "");
  assert.equal(await chip(page, "private.md").count(), 0);
  assert.equal(await button(page, "Current Page").getAttribute("aria-pressed"), "true");

  await input.fill("Not yet sent");
  await attach(page, "next.md", "Different sample");
  await history.click();
  await list.getByText("Draft", { exact: true }).waitFor();
  await button(list, "Archive").click();
  await chip(page, "private.md").waitFor();
  assert.equal(await input.inputValue(), "Unsent idea");
  assert.equal(await chip(page, "next.md").count(), 0);
  assert.equal(await button(page, "Global").getAttribute("aria-pressed"), "true");
  assert.equal((await requests(page)).length, 1);
  assert.doesNotMatch(JSON.stringify((await snapshot(page)).chat), /private.md|Unsent idea|Not yet sent|next.md/);
  await pick("Resume unsent chat");
  await chip(page, "next.md").waitFor();
  assert.equal(await input.inputValue(), "Not yet sent");
  await input.press("Enter");
  await page.waitForFunction(() => !!window.sendPart);
  const sent = JSON.stringify((await requests(page)).at(-1));
  assert.match(sent, /Different sample/);
  assert.doesNotMatch(sent, /private.md|First chat material|Unsent idea|Archive/);
  await answer(page, { answer: "Done", operations: [] });
  await history.click();
  const row = list.locator("[data-chat-row]").filter({ hasText: "Archive" });
  await button(row, "Delete conversation").click();
  await page.getByRole("alertdialog").getByText(/unsent draft/).waitFor();
  await page.keyboard.press("Escape");
  await row.getByText("Draft", { exact: true }).waitFor();
  await button(row, "Delete conversation").click();
  await button(page.getByRole("alertdialog"), "Delete").click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat.sessions.length === 1);

  await attach(page, "stopped.md", "Retry material");
  await ask(page, "Interrupted question");
  await button(page, "Stop streaming").click();
  await button(page, "Edit stopped request").waitFor();
  await button(page, "New chat").click();
  await pick("Not yet sent");
  await button(page, "Edit stopped request").click();
  await chip(page, "stopped.md").waitFor();
  assert.equal(await input.inputValue(), "Interrupted question");
  assert.equal((await requests(page)).length, 3);
}

export async function testLumenFollowup(page) {
  await start(page);
  const input = editor(page);
  await attach(page, "first.md", "First private excerpt");
  await ask(page, "Read the first file");
  await page.evaluate(() => window.sendPart('{"answer":"First', false));
  await page.getByRole("log").getByText("First", { exact: true }).waitFor();
  assert.equal(await input.inputValue(), "");
  assert.equal(await chip(page, "first.md").count(), 0);

  await input.fill("Remove this follow-up");
  await button(page, "Queue message").click();
  await button(page, "Remove queued message").click();
  assert.equal(await input.inputValue(), "");
  await attach(page, "second.md", "Second private excerpt");
  await input.fill("Read this too");
  await input.press("Enter");
  const edit = button(page, "Edit queued message");
  await edit.waitFor();
  assert.equal(await input.isEditable(), false);
  await edit.click();
  assert.equal(await input.inputValue(), "Read this too");
  await input.fill("Compare the second file");
  await input.press("Enter");
  await edit.waitFor();
  await input.press("Enter");
  assert.equal((await requests(page)).length, 1);
  assert.ok(!(await page.evaluate(() => window.cancelled)));
  assert.equal((await snapshot(page)).chat?.messages.length ?? 0, 0);

  // Completing the first response must commit its turn before the follow-up starts.
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (url, options) => {
      if (String(url).endsWith("/chat/completions")) {
        window.savedAtSend = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat?.messages.length;
      }
      return fetch(url, options);
    };
    window.sendPart(' result","operations":[]}', true);
  });
  await page.waitForFunction(() => window.requests.length >= 2 && !!window.sendPart);
  assert.equal(await page.evaluate(() => window.savedAtSend), 2);
  const [first, second] = await requests(page);
  assert.match(JSON.stringify(first), /First private excerpt/);
  assert.doesNotMatch(JSON.stringify(first), /Second private excerpt/);
  assert.match(JSON.stringify(second), /Second private excerpt/);
  assert.doesNotMatch(JSON.stringify(second), /First private excerpt|Read this too|Remove this follow-up/);
  assert.deepEqual(second.messages.slice(1, -1), [
    { role: "user", content: "Read the first file" },
    { role: "assistant", content: "First result" },
  ]);
  await input.fill("Unsubmitted draft");
  await answer(page, { answer: "Second result", operations: [] });
  assert.equal(await input.inputValue(), "Unsubmitted draft");
  assert.equal((await requests(page)).length, 2);
  const { chat } = await snapshot(page);
  assert.equal(chat.sessions.length, 1);
  assert.deepEqual(
    chat.messages.map((m) => [m.role, m.content, m.citations.files ?? []]),
    [
      ["user", "Read the first file", ["first.md"]],
      ["assistant", "First result", []],
      ["user", "Compare the second file", ["second.md"]],
      ["assistant", "Second result", []],
    ],
  );
}

export async function testLumenStopEdit(page) {
  await start(page);
  const input = editor(page);
  const restore = button(page, "Edit stopped request");
  const stop = async () => {
    await button(page, "Stop streaming").click();
    await restore.waitFor();
    // Retire the canceled mock stream before waiting for the next request.
    await page.evaluate(() => {
      window.sendPart = undefined;
    });
  };
  await attach(page, "summary.md", "Original confidential material");
  await ask(page, "Summarize in two lines");
  await stop();
  await page.getByRole("log").getByText("Stopped", { exact: true }).waitFor();
  assert.equal(await input.inputValue(), "");
  assert.equal(await chip(page, "summary.md").count(), 0);
  await restore.click();
  assert.equal(await input.inputValue(), "Summarize in two lines");
  await chip(page, "summary.md").waitFor();
  await ask(page, "Summarize in three lines");
  const revised = (await requests(page)).at(-1);
  assert.equal(revised.messages.length, 2);
  assert.match(JSON.stringify(revised), /Original confidential material/);

  // Stopping with a queued request keeps both drafts and their files separate.
  await attach(page, "other.md", "Independent material");
  await input.fill("Review the new file");
  await input.press("Enter");
  await button(page, "Edit queued message").waitFor();
  await stop();
  assert.equal(await input.inputValue(), "Review the new file");
  assert.ok(await input.isEditable());
  await restore.click();
  assert.equal(await input.inputValue(), "Summarize in three lines");
  await chip(page, "summary.md").waitFor();
  assert.equal(await chip(page, "other.md").count(), 0);
  await button(page, "Resume draft").click();
  await chip(page, "other.md").waitFor();
  assert.equal(await input.inputValue(), "Review the new file");
  assert.equal((await requests(page)).length, 2);
  await input.press("Enter");
  await page.waitForFunction(() => !!window.sendPart);
  const next = (await requests(page)).at(-1);
  assert.equal(next.messages.length, 2);
  assert.match(JSON.stringify(next), /Independent material/);
  assert.doesNotMatch(JSON.stringify(next), /Original confidential material|summary\.md/);
  await answer(page, { answer: "Ready", operations: [] });
  const { chat } = await snapshot(page);
  assert.equal(chat.messages.length, 6);
  assert.ok(chat.messages[1].citations.stopped && chat.messages[3].citations.stopped);
  assert.deepEqual(chat.messages[4].citations.files, ["other.md"]);
  assert.doesNotMatch(JSON.stringify(chat), /Original confidential material|Independent material/);
}

export async function testLumenPaused(page) {
  await start(page);
  const input = editor(page);
  async function queue() {
    await input.fill("Wait for review");
    await input.press("Enter");
    await button(page, "Edit queued message").waitFor();
  }
  async function paused(count) {
    await page.getByText("Not sent", { exact: true }).waitFor();
    assert.equal(await input.inputValue(), "Wait for review");
    assert.ok(await input.isEditable());
    assert.equal((await requests(page)).length, count);
  }
  await attach(page, "failed.md", "Never mix drafts");
  await ask(page, "Invalid request");
  await queue();
  await answer(page, { answer: "Malformed", operations: [{ op: "delete_card", cardId: "note" }] });
  await paused(1);
  await button(page, "Edit failed request").click();
  assert.equal(await input.inputValue(), "Invalid request");
  await chip(page, "failed.md").waitFor();
  await button(page, "Resume draft").click();
  assert.equal(await chip(page, "failed.md").count(), 0);
  await ask(page, "Create note");
  await queue();
  await answer(page, {
    answer: "Ready",
    operations: [{ op: "create_card", type: "note", title: "Draft", data: { text: "Example" } }],
  });
  await paused(2);
  await button(page, "Discard").click();
  await page.getByText("Discarded", { exact: true }).waitFor();
  await button(page, "Global").click();
  await ask(page, "Another space");
  await answer(page, { answer: "There [1]", operations: [] });
  await ask(page, "Look here");
  await queue();
  await button(page, "[1] Other / Remote / Untitled Card").first().click();
  await page.getByRole("heading", { name: "Remote" }).waitFor();
  await answer(page, { answer: "Final", operations: [] });
  await paused(4);
  await ask(page, "One more");
  await queue();
  await button(page, "Toggle Lumen").click();
  await page.evaluate(() => window.sendPart('{"answer":"Done","operations":[]}', true));
  await button(page, "Toggle Lumen").click();
  await button(page, "Send").waitFor();
  await paused(5);
  assert.ok(!(await requests(page)).some((r) => JSON.stringify(r).includes("Wait for review")));
}
