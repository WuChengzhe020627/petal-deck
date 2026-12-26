import assert from "node:assert/strict";
import { start, ask, answer, button, snapshot } from "./lumen.mjs";

export async function testLegacyScope(open, t, data) {
  const session = { id: "legacy", title: "Earlier chat", scope: "page", pageId: "p", spaceId: "s", createdAt: 1, updatedAt: 8 };
  const valid = { scope: "page", pageId: "p", sources: [] };
  // The native reader can return [] for an older row with no metadata.
  const turns = [[[], []], [valid, {}], [{ scope: "other", pageId: "p" }, valid],
    [{ ...valid, pageId: "" }, { ...valid, pageId: "" }], [valid, valid]];
  data.chat = {
    sessions: [session],
    messages: turns.flatMap((pair, i) => pair.map((citations, j) => ({
      id: "m" + i + j, sessionId: "legacy", role: j ? "assistant" : "user", createdAt: i * 2 + j,
      content: (i === turns.length - 1 ? "Visible history " : "Private fragment ") + i + j,
      citations, stage: null,
    }))),
  };
  const page = await open(t, data);
  await start(page);
  await button(page, "Recent").click();
  await button(page, "Earlier chat").click();
  await page.getByRole("log").getByText("Private fragment 01").waitFor();
  for (const scope of ["Current Page", "Global"]) {
    await button(page, scope).click();
    await ask(page, "Next turn");
    const messages = await page.evaluate(() => window.requests.at(-1).messages);
    assert.deepEqual(messages.slice(1, 3).map(m => m.content), ["Visible history 40", "Visible history 41"]);
    assert.doesNotMatch(JSON.stringify(messages), /Private fragment/);
    await answer(page, { answer: "New response", operations: [] });
  }
}

export async function testPortableSources(open, t, data) {
  const media = data.cards.find(c => c.type === "media");
  media.title = "Portable";
  Object.assign(media.data.items[0], {
    previewUrl: "data:text/plain;base64," + Buffer.from("Quartz contents").toString("base64"),
    absPath: "E:/vault/files/example.txt", relPath: "files\\example.txt",
  });
  data.cards = [data.cards[0], media];
  const page = await open(t, data);
  await start(page);
  const title = "Quartz portable";
  await ask(page, title);
  await answer(page, { answer: "Reference one [1] and two [2]", operations: [] });
  const sources = (await snapshot(page)).chat.messages.at(-1).citations.sources;
  assert.deepEqual(new Set(sources.map(s => s.assetId)), new Set([null, "file"]));
  const reopen = async change => {
    await page.evaluate(patch => {
      const key = "petaldeck.workspace.v1";
      const state = JSON.parse(localStorage.getItem(key));
      Object.assign(state.cards.find(c => c.type === "media").data.items[0], patch);
      localStorage.setItem(key, JSON.stringify(state));
    }, change);
    await page.reload();
    await button(page, "Toggle Lumen").click();
    await button(page, "Recent").click();
    await button(page, title).click();
    await page.getByRole("log").getByText("Reference one", { exact: false }).waitFor();
  };
  await reopen({ absPath: "/Users/test/Library/files/example.txt", relPath: "files/example.txt" });
  for (const source of sources) {
    const path = "Home / Board / Portable" + (source.assetId ? " / example.txt" : "");
    await button(page, "[" + source.number + "] " + path).first().waitFor();
  }
  await reopen({ previewUrl: "data:text/plain;base64," + Buffer.from("Other contents").toString("base64") });
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole("log").getByRole("button", { name: /Home \/ Board/ }).count(), 0);
  for (const source of sources)
    assert.ok(await button(page, "[" + source.number + "] Source changed or removed").first().isDisabled());
}

export async function testLumenTextEdges(open, t, data) {
  data.cards = [data.cards[0]];
  data.cards[0].data.html = "<p>Quartz " + "a".repeat(147) + "𠀀 content</p>";
  const page = await open(t, data);
  await start(page);
  const title = "Quartz " + "x".repeat(52);
  const query = title + "𠀀" + "b".repeat(2338) + "𠀀";
  await ask(page, query);
  await answer(page, { answer: "Quartz evidence [1]", operations: [] });
  const { chat } = await snapshot(page);
  assert.equal(chat.sessions[0].title, title);
  assert.equal(chat.messages[1].citations.sources[0].content, "note\nQuartz " + "a".repeat(147));
  await ask(page, "Again");
  assert.equal(await page.evaluate(() => window.requests.at(-1).messages[1].content), query.slice(0, -2));
  await answer(page, { answer: "Done", operations: [] });
}
