import assert from "node:assert/strict";
import { answer, ask, button, start } from "./lumen.mjs";

async function references(page) {
  return page.evaluate(() => {
    const payload = window.requests.at(-1).messages.at(-1).content[0].text;
    return JSON.parse(payload.split("\n").at(-1));
  });
}

export async function testLumenCjk(open, t, workspace) {
  const note = workspace.cards[0];
  workspace.cards = [
    ["budget", "2026 Q1 预算上限为 50 万"],
    ["meeting", "今日会议纪要：确定发布节奏"],
    ["diagram", "流程图"],
    ["noise", "我的总结"],
    ["elsewhere", "我的预算，帮我找预算，总结会议，流程图"],
  ].map(([id, text], i) => ({
    ...note,
    id,
    pageId: id === "elsewhere" ? "q" : "p",
    x: (i % 2) * 6,
    y: Math.floor(i / 2) * 6,
    data: { html: "<p>" + text + "</p>" },
  }));
  const page = await open(t, workspace);
  await start(page);
  for (const [question, expected] of [
    ["我的预算", "budget"],
    ["帮我找预算", "budget"],
    ["帮我找Q1的预算", "budget"],
    ["总结会议", "meeting"],
    ["请你仔细阅读当前工作区里的所有笔记与文档材料然后告诉我流程图是怎么保存视角的", "diagram"],
  ]) {
    await ask(page, question);
    const { sources } = await references(page);
    assert.deepEqual(sources.map((s) => s.cardId), [expected], question);
    await answer(page, { answer: "Found [1]", operations: [] });
  }

  // Window 12 of 15 is outside the worker's fixed coverage and first four ties.
  const text = "空".repeat(1400 * 12 + 300) + "核心设计结论：关键恢复策略参数为七十二小时。" + "空".repeat(3600);
  await page.locator("section input[type=file]").setInputFiles({
    name: "brief.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(text),
  });
  await button(page, "Remove attachment brief.md").waitFor();
  await ask(page, "这份文档里关于关键恢复策略参数的核心设计结论是什么");
  const { documents } = await references(page);
  assert.ok(documents[0].text.includes("七十二小时"));
  assert.ok(documents[0].text.length < text.length);
  await answer(page, { answer: "72 hours.", operations: [] });
}
