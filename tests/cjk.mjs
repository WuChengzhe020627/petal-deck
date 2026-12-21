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
  const media = workspace.cards.find((c) => c.type === "media");
  const background =
    "请根据过去三个月发给你的各项记录仔细分析各环节开支是否合理并告诉我年末是否还有足够的钱用于组织团队去其他城市参加大型行业交流活动";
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
    [background + "请给出最终预算是多少", "budget"],
    [background + "流程图怎么画才最清晰明了", "diagram"],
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

  // A common trigram must not crowd a rare subject out of the top eight,
  // even when it occurs in titles or in most windows of an attachment.
  const [budget] = workspace.cards;
  const noise = Array.from({ length: 8 }, (_, i) => ({
    ...note,
    id: "background-" + i,
    title: "工作区",
    x: (i % 2) * 6,
    y: Math.floor(i / 2) * 6,
    data: { html: "<p>工作区日常说明记录</p>" },
  }));
  const file = media.data.items[0];
  file.previewUrl = "data:text/plain;base64," + Buffer.from("合同截止日期").toString("base64");
  const crowded = await open(t, {
    ...workspace,
    cards: [...noise, { ...budget, y: 24 }, { ...media, x: 6, y: 24 }],
  });
  await start(crowded);
  const brief = Array.from({ length: 15 }, (_, i) =>
    ("空".repeat(300) + (i === 12 ? "年度预算三百万元" : "工作区日常说明")).padEnd(1400, "空"),
  ).join("");
  await crowded.locator("section input[type=file]").setInputFiles({
    name: "finance.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(brief),
  });
  await button(crowded, "Remove attachment finance.md").waitFor();
  await ask(crowded, "查看工作区里的预算");
  const ranked = await references(crowded);
  assert.equal(ranked.sources[0].cardId, "budget");
  assert.ok(ranked.documents[0].text.includes("年度预算三百万元"));
  await answer(crowded, { answer: "Found [1]", operations: [] });
  await ask(crowded, "请查工作区里的合同");
  const assets = await references(crowded);
  assert.equal(assets.sources[0].cardId, media.id);
  assert.match(assets.sources[0].content, /合同截止日期/);
  await answer(crowded, { answer: "Found [1]", operations: [] });
}
