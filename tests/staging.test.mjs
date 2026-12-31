import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

// Load the same TS and grid implementation used by the app, including its
// aliases and seed assets. No listener, webview, localStorage or vault.
const vite = await createServer({
  cacheDir: "node_modules/.vite-staging-test",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
const { makeStage, validStage, stageMatches, mergeStage, deletionCount, noteDiff, NoteMatchError } =
  await vite.ssrLoadModule("/src/lib/staging.ts");
const { buildRequest, planMode } = await vite.ssrLoadModule("/src/lib/lumenStream.ts");
const { asksForPageOverview } = await vite.ssrLoadModule("/src/lib/lumenTerms.ts");
const { planFromResponse, canRevisePlan, validWorkspacePlan, planConflict, appendWorkspace, dropPlanPage } =
  await vite.ssrLoadModule("/src/lib/workspacePlan.ts");
const { newFolderCount, placementIndex, placementIssues } = await vite.ssrLoadModule("/src/lib/planFolders.ts");
const {
  organizeIntent, organizationRequest, organizationSources, organizationFromResponse, validOrganization,
  canReviewOrganization, organizationIssues, movePages,
} = await vite.ssrLoadModule("/src/lib/pageOrganization.ts");
const { cardHints, pageLabels } = await vite.ssrLoadModule("/src/lib/pageLabels.ts");
const { generatePages, pageRequest } = await vite.ssrLoadModule("/src/lib/planGeneration.ts");
const { remainingMicros } = await vite.ssrLoadModule("/src/lib/planCost.ts");
const { markdownBlocks } = await vite.ssrLoadModule("/src/lib/markdown.ts");
const { parseFragment } = await vite.ssrLoadModule("/src/lib/noteMarkup.ts");
const { orderedTiles, setTileOrder } = await vite.ssrLoadModule("/src/lib/tiles.ts");
const { columnOptions, dotColor, showsDots, tableStatus, withOptions } =
  await vite.ssrLoadModule("/src/lib/tableStatus.ts");
const { createDefaultCardPayload } = await vite.ssrLoadModule("/src/data/cardDefaults.ts");
const { appendPosition } = await vite.ssrLoadModule("/src/lib/bentoLayout.ts");
const { buildCardsFromTemplate } = await vite.ssrLoadModule("/src/data/seed.ts");
const { SaveQueue } = await vite.ssrLoadModule("/src/lib/saveQueue.ts").finally(() => vite.close());

test("manual additions use the final row without filling gaps or overlapping earlier tall cards", () => {
  assert.deepEqual(appendPosition([], 6), { x: 0, y: 0 });
  const first = { x: 0, y: 0, w: 6, h: 21 };
  assert.deepEqual(appendPosition([first], 6), { x: 6, y: 0 });
  assert.deepEqual(appendPosition([first], 7), { x: 0, y: 21 });
  const lower = { x: 0, y: 42, w: 4, h: 15 };
  const tall = { x: 6, y: 0, w: 3, h: 60 };
  assert.deepEqual(appendPosition([lower, tall, first], 4), { x: 0, y: 60 });
  assert.deepEqual(appendPosition([tall, lower, first], 3), { x: 9, y: 42 });
  assert.deepEqual(appendPosition([first, lower], 5), { x: 4, y: 42 });
});

test("Only explicit page synthesis or an unambiguous first turn can broaden retrieval", () => {
  for (const query of ["总结一下当前页面的重点", "帮我把这页内容提炼成三条待办", "审阅本页", "这页讲了什么？",
    "Summarize this page", "Please review the current page.", "What are the key takeaways from this page?",
    "Give me a quick summary of this page", "Please give me a brief overview of the current page.",
    "Briefly recap this page", "Could you quickly review the current page?", "这页主要讲了什么要点？",
    "这页主要讲了什么", "本页主要有哪些重点？",
    "Could you give me a short summary of this page in 3 bullet points?", "Briefly summarise this page"]) {
    assert.equal(asksForPageOverview(query, true), true, query);
  }
  for (const query of ["总结重点", "提炼三条待办", "What are the key takeaways?", "Summarize"]) {
    assert.equal(asksForPageOverview(query, false), true, query);
    assert.equal(asksForPageOverview(query, true), false, query);
  }
  for (const query of ["只总结附件", "总结上一个回答", "帮我总结这页的合同部分", "总结本页但忽略内部底价",
    "这页提到水星了吗", "Summarize the brief", "Summarize this page except for HR", "Review the last answer",
    "Delete this page", "Summarize the file", "/pages Summarize this page", "Summarize @", "",
    "列出", "提取", "提取三个", "请整理", "Review", "Give me a summary of",
    "Give me a quick summary", "Give me a quick summary of the attachment on this page",
    "Briefly recap the last reply", "Briefly recap this page without any prices", "Quickly review this page's budget",
    "Briefly recap", "这页主要讲了什么合同条款？", "上一条回答主要讲了什么？", "这页主要有哪些附件？",
    "Give me a brief summary of this page except for pricing", "Give me a short overview of this page’s budget",
    "Give me a quick summary of the previous answer", "Briefly summarize this page and create a note"]) {
    assert.equal(asksForPageOverview(query, false), false, query);
  }
});

function organizeSetup() {
  const target = { id: "origin", name: "Notebook", createdAt: 1 };
  const folders = [
    { id: "a", name: "Album", extension: { retained: true } },
    { id: "b", name: "Lab / Notes", parentId: "a" },
    { id: "c", name: "Album" },
  ];
  const space = { ...target, folders };
  const pages = [
    { id: "first", spaceId: target.id, title: "Group A", createdAt: 5, updatedAt: 7, orderIndex: 11 },
    { id: "second", spaceId: target.id, title: "Group B", createdAt: 6, orderIndex: 21, folderId: "b" },
    { id: "third", spaceId: target.id, title: "Group A", createdAt: 8, orderIndex: 24, folderId: "c" },
    { id: "other", spaceId: "s2", title: "Private", createdAt: 9 },
  ];
  const input = { target, pages: organizationSources(space, pages) };
  const op = { op: "organize_pages", groups: [{ path: ["Science", "Light"], pages: [2, 1] }] };
  const plan = organizationFromResponse(input, "router/test", [op]);
  return { input, op, plan, workspace: { spaces: [space], pages } };
}

test("Organizing pages requires a separate, bounded title selection without folder IDs or chat history", () => {
  for (const text of ["/organize", "/ORGANIZE by topic", "把已有页面进行分组", "帮我整理已有的页面",
    "整理散乱的 pages 到子文件夹", "把已有页面移入各个子文件夹", "新建文件夹把已有页面分类", "Group these pages",
    "Organize all of my pages", "Move my pages into folders"]) {
    assert.ok(organizeIntent(text), text);
  }
  for (const text of ["/pages Organize pages", "/space Reorganize existing pages", "/organizer",
    "Organize these cards", "整理当前页面里的卡片", "把这个页面的内容分类整理",
    "整理这份资料并生成多个页面", "把这份文档整理成三个页面", "How can I organize pages?"]) {
    assert.ok(!organizeIntent(text), text);
  }
  const { input } = organizeSetup();
  assert.deepEqual(input.pages.map(p => p.id), ["first", "second", "third"]);
  const cards = Array.from({ length: 6 }, (_, i) => ({
    pageId: "first", title: i + "文".repeat(70), showTitle: !!i, data: { content: "Private" },
  }));
  const send = hints => organizationRequest({ ...input, hints }, "router/test", "/organize 按主题", "zh-CN");
  const first = send();
  assert.equal(first.max_tokens, 4096);
  assert.equal(first.messages.length, 2);
  assert.doesNotMatch(first.messages.at(-1).content, /Notebook|Album|Lab|Private|文|createdAt|first/);
  const payload = JSON.parse(send(cardHints(input.pages, cards)).messages[1].content);
  assert.equal(payload.request, "按主题");
  assert.deepEqual(payload.pages[0].headings, ["1", "2", "3"].map(n => n + "文".repeat(47)));
  assert.doesNotMatch(JSON.stringify(payload), /Notebook|Album|Lab|Private|createdAt|first/);
});

test("Duplicate page labels stay local, follow space order and skip literal numbered names", () => {
  const pages = ["Blank", " Blank ", "Blank · 1", "Blank"].map((title, i) => ({
    id: String(i), title, spaceId: i === 3 ? "other" : "test", orderIndex: i === 0 ? 12 : i,
  }));
  const original = structuredClone(pages);
  const labels = pageLabels(pages, "en");
  assert.deepEqual(pages.map(p => labels.get(p.id).label), ["Blank · 3", "Blank · 2", "Blank · 1", "Blank"]);
  assert.deepEqual(pages.map(p => labels.get(p.id).duplicate), [true, true, false, false]);
  assert.deepEqual(pages, original);
  const renamed = pages.map(p => p.id === "1" ? { ...p, title: "Photos" } : p);
  assert.equal(pageLabels(renamed, "en").get("0").label, "Blank");
});

test("Page hints reserve the three slots for useful visible titles before bilingual defaults", () => {
  const { input } = organizeSetup();
  const heading = (type, title, pageId = "first", showTitle = true) => ({
    type, title, pageId, showTitle, data: { html: "Never used as a title" },
  });
  const titles = cardHints(input.pages, [
    heading("note", "New Note"), heading("timeline", "时间线"), heading("table", "Comparison Matrix"),
    heading("metric", "Yield"), heading("note", "Optics"), heading("note", "  Optics "),
    heading("note", "Hidden", "first", false), heading("bookmark", "Telescope"),
    heading("table", "Fourth"), heading("note", "新笔记", "second"), heading("note", "Orbits", "second"),
    heading("note", "Wrong space", "outside"), heading("note", " ", "third"),
  ]);
  assert.deepEqual([...titles], [
    ["first", ["Yield", "Optics", "Telescope"]], ["second", ["Orbits", "新笔记"]],
  ]);
});

test("Semantic page hints contain only disjoint selection numbers and never leak into the saved proposal", () => {
  const { input, op, plan } = organizeSetup();
  const send = similarPages => organizationRequest({ ...input, similarPages }, "router/test", "/organize", "en");
  assert.deepEqual(send([]), send(undefined));
  const similarPages = [[1, 3]];
  const body = send(similarPages);
  assert.deepEqual(JSON.parse(body.messages[1].content), {
    request: "", language: "en", similarPages,
    pages: [{ number: 1, title: "Group A" }, { number: 2, title: "Group B" }, { number: 3, title: "Group A" }],
  });
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.messages.length, 2);
  assert.match(body.messages[0].content, /soft topic hints/);
  assert.deepEqual(organizationFromResponse({ ...input, similarPages }, "router/test", [op]), plan);
  for (const injected of [
    null, false, "", 0, Array(1), [Array(2)], [[0, 1]], [[1, 4]], [[1, 2.5]], [[1, 1]], [[1]], [1, 2], [["p", 2]], [[]],
    [[1, 2], [2, 3]], [{ group: 1, text: "leak" }], [[1, 2, { extra: "leak" }]], { headings: [] },
  ]) assert.throws(() => send(injected));
  const hints = new Map([["first", ["Optics"]], ["other", ["Private"]]]);
  const combined = organizationRequest({ ...input, similarPages, hints }, "router/test", "/organize", "en");
  const payload = JSON.parse(combined.messages[1].content);
  assert.deepEqual(payload.similarPages, similarPages);
  assert.deepEqual(payload.pages[0], { number: 1, title: "Group A", headings: ["Optics"] });
  assert.doesNotMatch(JSON.stringify(payload), /Private|Album|first/);
  assert.match(combined.messages[0].content, /card headings to name topics/);
  assert.deepEqual(organizationFromResponse({ ...input, similarPages, hints }, "router/test", [op]), plan);
  const full = { ...input, pages: Array.from({ length: 100 }, (_, i) => ({ ...input.pages[0], id: String(i) })) };
  const pairs = Array.from({ length: 50 }, (_, i) => [2 * i + 1, 2 * i + 2]);
  const large = groups => organizationRequest({ ...full, similarPages: groups }, "router/test", "/organize", "en");
  assert.equal(JSON.parse(large(pairs).messages[1].content).similarPages.length, 50);
  assert.throws(() => large([[1, 2], [1, 4]]));
});

test("The organizer rejects mixed, duplicate, foreign and malformed references before creating a preview", () => {
  const { input, op, plan } = organizeSetup();
  const group = op.groups[0];
  for (const bad of [
    [], [op, { op: "update_card" }], [{ ...op, op: "plan_workspace" }], [{ ...op, target: "x" }],
    ...[[1, 1], ["first"], [0], [1.5], [], [4]].map(pages => [{ ...op, groups: [{ ...group, pages }] }]),
    ...[[], [" "], ["A/B"], ["A", "B", "C", "D", "E"], ["a".repeat(81)]]
      .map(path => [{ ...op, groups: [{ ...group, path }] }]),
    [{ ...op, groups: [{ ...group, existingFolder: [{ id: "c", name: "Album" }] }] }],
    [{ ...op, groups: [group, { path: ["A"], pages: [2] }] }],
  ]) assert.throws(() => organizationFromResponse(input, "router/test", bad));
  assert.equal(validOrganization(plan), true);
  assert.deepEqual(plan.pages.map(p => [p.id, p.move]), [["second", true], ["first", true], ["third", false]]);
  for (const patch of [
    { model: "bad:online" }, { pages: [] }, { pages: [...plan.pages, plan.pages[0]] },
    { pages: plan.pages.map(p => ({ ...p, overwrite: true })) }, { cards: [] },
    { pages: Array.from({ length: 101 }, (_, n) => ({ ...plan.pages[0], id: String(n) })) },
  ]) assert.ok(!validOrganization({ ...plan, ...patch }));
  for (const field of [{ title: "changed" }, { createdAt: 77 }, { source: undefined }, { id: "other" }]) {
    const copy = structuredClone(plan);
    Object.assign(copy.pages[0], field);
    assert.ok(!canReviewOrganization(plan, copy));
  }
});

test("A page move checks occupied titles, preserves unrelated records and scopes new branches by parent ID", () => {
  const { plan, workspace } = organizeSetup();
  const original = structuredClone(workspace);
  const { folders } = workspace.spaces[0];
  const edits = structuredClone(plan);
  const [second, first, third] = edits.pages;
  first.existingFolder = [{ id: "c", name: "Album" }];
  second.existingFolder = [{ id: "a", name: "Album" }];
  assert.ok(canReviewOrganization(plan, edits));
  const next = movePages(edits, workspace);
  assert.deepEqual(next.spaces[0].folders.slice(0, 3), folders);
  assert.deepEqual(next.spaces[0].folders.slice(3).map(f => f.name), ["Science", "Light", "Science", "Light"]);
  assert.equal(next.spaces[0].folders[3].parentId, "a");
  assert.equal(next.spaces[0].folders[5].parentId, "c");
  assert.equal(next.pages[0].folderId, next.spaces[0].folders[6].id);
  assert.equal(next.pages[0].updatedAt, 7);
  assert.equal(next.pages[1].orderIndex, 21);
  assert.equal(next.pages[2], workspace.pages[2]);
  assert.equal(next.pages[3], workspace.pages[3]);
  assert.deepEqual(workspace, original);
  first.path = [];
  assert.equal(organizationIssues(edits, workspace).issues.get(first.id), "planTitleTaken");
  assert.equal(movePages(edits, workspace), undefined);
  third.move = true;
  third.path = ["New"];
  assert.ok(movePages(edits, workspace), "Only an actual move can free a title");
  third.path = ["Light"];
  first.path = ["Light"];
  delete first.existingFolder;
  const coMoved = movePages(edits, workspace);
  assert.equal(coMoved.pages[0].folderId, coMoved.pages[2].folderId);
  assert.deepEqual(coMoved.pages.map(({ id, title }) => [id, title]),
    workspace.pages.map(({ id, title }) => [id, title]));
  third.move = false;
  first.path = [];
  assert.equal(organizationIssues(edits, workspace).issues.get(first.id), "sameFolder");
  first.move = false;
  assert.equal(newFolderCount(edits.pages.filter(p => p.move)), 2);
  folders[0].name = "Changed";
  assert.equal(organizationIssues(edits, workspace).issues.get(second.id), "pageChanged");
  assert.equal(movePages(edits, workspace), undefined);
  assert.equal(movePages({ ...plan, status: "discarded" }, original), undefined);
});

test("Retry of an unrelated failed write cannot silently replay an Apply", async () => {
  const queue = new SaveQueue(() => {});
  let calls = 0;
  let first = true;
  const decision = queue.transaction(async () => {
    calls++;
  });
  queueMicrotask(() =>
    queue.enqueue(() => {
      if (first) {
        first = false;
        throw new Error("disk");
      }
    }),
  );
  await assert.rejects(decision);
  queue.retry();
  await queue.flush();
  assert.equal(calls, 0);
  await assert.rejects(
    queue.transaction(async () => {
      throw new Error("cancelled");
    }),
  );
  assert.equal(await queue.transaction(async () => "applied"), "applied");
});

const plan = (operations, cards = []) => makeStage(operations, "s", "p", cards);
const create = (type, data, layout) => ({ op: "create_card", title: type, type, data, layout });
const edit = (cardId, patch) => ({ op: "update_card", cardId, ...patch });
const note = (id, x) => ({
  id,
  type: "note",
  pageId: "p",
  title: "Source",
  showTitle: false,
  tint: "#F2A7B5",
  data: { html: "<p>Keep <strong>format</strong></p>", extension: { extra: 2 } },
  x,
  y: 0,
  w: 6,
  h: 12,
  createdAt: 1,
  updatedAt: 2,
});

test("Markdown blocks round-trip through create, append and constrained rich edits", () => {
  const source = [
    "# Weekly **report**", "", "- *one*", "- two", "", "1. next", "", "> Result",
    "", "|Item|Score|", "|---|---|", "|Sample|$x^2$|", "", "$$", "\\frac{1}{2}", "$$",
  ].join("\n");
  const html = markdownBlocks(source).join("");
  assert.match(html, /^<h1>Weekly <strong>report<\/strong><\/h1><ul><li><p><em>one/);
  assert.match(html, /<ol>.*<blockquote>.*<table><tbody><tr><th><p>Item/);
  assert.ok(html.includes('<td><p><span data-petal-math="inline">x^2</span></p></td>'));
  assert.ok(html.endsWith('<div data-petal-math="block">\\frac{1}{2}</div>'));
  const old = note("a", 0);
  const stage = plan([create("note", { text: source }), edit("a", { data: { append: source } })], [old]);
  assert.ok(validStage(JSON.parse(JSON.stringify(stage))));
  const [existing, created] = mergeStage(stage, [old]);
  assert.equal(created.data.html, html);
  assert.equal(existing.data.html, old.data.html + html);
  const rewrite = edits => plan([edit("a", { data: { edits } })], [existing]);
  const revision = rewrite([{ find: "Sample", replace: "**New** $z$" }]);
  assert.ok(validStage(JSON.parse(JSON.stringify(revision))));
  assert.equal(revision.changes[0].after.data.html, existing.data.html.replace("Sample",
    '<strong>New</strong> <span data-petal-math="inline">z</span>'));
  assert.throws(() => rewrite([{ find: "x^2", replace: "x" }]));
  assert.throws(() => rewrite([{ find: "Sample", inlineHtml: "<em>spoof</em>" }]));
  const legacy = rewrite([{ find: "Sample", replace: "Next" }]);
  legacy.changes[0].noteEdits[0].replace = "**Next**";
  legacy.changes[0].after.data.html = existing.data.html.replace("Sample", "**Next**");
  assert.ok(validStage(legacy), "pre-Markdown plans still replay literally");
  const mixed = "<p>1\u00a0kg &amp; 2&nbsp;kg Old!</p>";
  const older = { ...old, data: { html: mixed } };
  const patch = plan([edit("a", { data: { edits: [{ find: "Old", replace: "*New*" }] } })], [older]);
  assert.equal(patch.changes[0].after.data.html, mixed.replace("Old", "<em>New</em>"));
});

test("Markdown preserves code, math boundaries and literal unsafe text without trusting model HTML", () => {
  const html = markdownBlocks([
    "$5 and $10. \\(a<b\\) and \\$7", "", "\\[u>v\\]", "",
    "`**literal**`", "", "```html", "<script>bad()</script>", "```", "",
    "![image](https://invalid.example/a) <img src=x> <svg onload=bad()>",
  ].join("\n")).join("");
  assert.match(html, /\$5 and \$10.*data-petal-math="inline">a&lt;b.*\$7/);
  assert.ok(html.includes('<div data-petal-math="block">u&gt;v</div>'));
  assert.ok(html.includes("<code>**literal**</code>"));
  assert.ok(html.includes("<pre><code>&lt;script&gt;bad()&lt;/script&gt;</code></pre>"));
  assert.doesNotMatch(html, /<(?:a |img|script|svg)/);
  for (const bad of [
    "<p onclick=x>Text</p>", "<p><a href=x>Link</a></p>", "<table><tbody></tbody></table>",
    '<p><span data-petal-math="inline">\u200b</span></p>', "<p>&#60;</p>", "<p><em>x</p></em>",
  ]) assert.throws(() => parseFragment(bad));
  assert.doesNotThrow(() => markdownBlocks("\ud800\0\n\n**a**").forEach(b => parseFragment(b)));
  for (const ambiguous of ["> ".repeat(14), "- ".repeat(8), "|a|b|\n|-|-|\n|$|x|$|"]) {
    const content = markdownBlocks("# Heading\n\n" + ambiguous + "keep me").join("");
    assert.ok(content.startsWith("<h1>Heading</h1>") && content.includes("keep me"));
  }
});

test("Nine card schemas survive a chat round trip in clear grid cells", () => {
  const old = note("old", 0);
  const stage = plan(
    [
      create("note", { text: "Summary" }),
      create("table", {
        columns: [{ id: "c", label: "Name", kind: "text" }],
        rows: [{ id: "r", cells: { c: "Alex" } }],
      }),
      create("flowchart", {
        nodes: [{ id: "n", x: 0, y: 0, tint: "rose", label: "Start" }],
        edges: [],
      }),
      create("timeline", { events: [{ id: "t", date: "June", title: "Demo", detail: "" }] }),
      create("directory", { entries: [{ id: "d", primary: "Alex" }] }),
      create("accordion", {
        entries: [{ id: "a", title: "Plan", category: "Work", detail: "Test", source: "" }],
      }),
      create("metric", { value: "7", label: "Days", caption: "", citation: "" }),
      create("bookmark", { title: "Source", url: "https://example.org", note: "" }),
      create("media", { items: [] }),
    ],
    [old],
  );
  const restored = JSON.parse(JSON.stringify(stage));
  assert.ok(validStage(restored) && stageMatches(restored, [old]));
  const cards = mergeStage(restored, [old]);
  assert.equal(cards.length, 10);
  assert.equal(cards[0], old);
  for (const created of cards.slice(1)) {
    assert.equal(created.tint, "white");
    assert.equal(createDefaultCardPayload(created.type).tint, "white");
  }
  for (const template of ["architecture", "comparison", "research"]) {
    for (const card of buildCardsFromTemplate("p", template)) assert.equal(card.tint, "white");
  }
  for (const a of cards) {
    assert.ok(a.x >= 0 && a.x + a.w <= 12 && a.y >= 0 && a.h >= 12);
    for (const b of cards)
      if (a !== b) {
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      }
  }
});

test("Multi-entry proposals retain fields and constrain selections to the target column", () => {
  const first = { title: "Doc", url: "https://example.org", note: "ref" };
  const link = { ...first, id: "link", title: "Wiki" };
  const metric = { value: "17", label: "Views", caption: "", citation: "" };
  const column = { id: "city", label: "City", kind: "status", options: ["Boston", "Tokyo"] };
  const select = (city) => [{ id: "r", cells: { city } }];
  const stage = plan([
    create("bookmark", first),
    create("metric", { ...metric, additional: [{ ...metric, id: "also" }] }),
    create("table", { columns: [column], rows: select("Boston") }),
  ]);
  const cards = mergeStage(stage, []);
  const [bookmark, tile, table] = cards;
  tile.data.additional[0].extension = true;
  tile.data = setTileOrder(tile.data, ["also", null]);
  table.data.columns[0] = { ...column, ...withOptions(column, column.options) };
  const patch = plan([
    edit(bookmark.id, { data: { additional: [link] } }),
    edit(tile.id, { data: { additional: [{ id: "also", value: "24" }] } }),
    edit(table.id, { data: { rows: select("Tokyo") } }),
  ], cards);
  assert.ok(validStage(JSON.parse(JSON.stringify(patch))));
  const [links, metrics, matrix] = mergeStage(patch, cards);
  assert.deepEqual(links.data, { ...first, additional: [link] });
  assert.deepEqual(metrics.data.additional[0], { ...metric, id: "also", extension: true, value: "24" });
  assert.deepEqual(orderedTiles(metrics.data).map(({ value }) => value.value), ["24", "17"]);
  assert.throws(() => plan([edit(tile.id, { data: { primaryIndex: 0 } })], cards));
  assert.deepEqual(matrix.data.rows, select("Tokyo"));
  assert.deepEqual(matrix.data.columns, table.data.columns);
  for (const data of [
    { columns: [{ id: "city", showDots: true }] },
    { rows: select("Planned") },
    { columns: [{ ...column, options: ["Boston", "Paris"] }] },
  ]) assert.throws(() => plan([edit(table.id, { data })], cards));
  assert.throws(() => plan([create("bookmark", { ...first, additional: [{ ...link, url: "file:///tmp" }] })]));
  assert.throws(() => plan([create("metric", { ...metric, additional: [{ ...metric, id: "" }] })]));
});

test("Status colors, translated presets and user labels remain independent across edits", () => {
  const status = { id: "s", label: "Status", kind: "status" };
  const original = columnOptions(status, []);
  const extended = { ...status, ...withOptions(status, [...original, "Waiting"]) };
  assert.ok(!original.some(name => dotColor(extended, name) === dotColor(extended, "Waiting")));
  for (const name of original) {
    assert.equal(dotColor(extended, name), dotColor(status, name));
    assert.equal(tableStatus(name, extended), name);
  }
  const names = extended.options.map(name => name === "Active" ? "Working" : name);
  const renamed = { ...extended, ...withOptions(extended, names, { from: "Active", to: "Working" }) };
  assert.equal(dotColor(renamed, "Working"), dotColor(status, "Active"));
  assert.equal(tableStatus("Working", renamed), undefined);
  assert.equal(tableStatus("Ready", renamed), "Ready");
  const plain = { ...renamed, kind: "text", showDots: false };
  const back = { ...plain, ...withOptions(plain, columnOptions(plain, [])), kind: "status" };
  assert.deepEqual(back, { ...renamed, showDots: false });
  const custom = { id: "city", label: "City", kind: "text" };
  const city = { ...custom, ...withOptions(custom, ["Paris", "Ready"]), kind: "status" };
  assert.equal(showsDots(city), false);
  assert.equal(tableStatus("Ready", city), undefined);
  assert.equal(showsDots({ ...city, showDots: true }), true);
  const bilingual = { ...status, ...withOptions(status, [...original, "进行中"]) };
  assert.equal(tableStatus("Active", bilingual), undefined);
  assert.equal(tableStatus("进行中", bilingual), undefined);
  assert.equal(tableStatus("Ready", bilingual), "Ready");
});

test("A swap reserves stationary neighbors and cannot overwrite an edit, deletion or new obstacle", () => {
  const a = note("left", 0);
  const b = note("right", 6);
  const extra = create(
    "metric",
    { value: "2", label: "Count", caption: "", citation: "" },
    { x: 6, y: 0, w: 6, h: 12 },
  );
  const stage = plan([edit(a.id, { layout: { x: 6 } }), edit(b.id, { layout: { x: 0 } }), extra], [a, b]);
  assert.deepEqual(
    mergeStage(stage, [a, b]).map((c) => [c.x, c.y]),
    [
      [6, 0],
      [0, 0],
      [6, 12],
    ],
  );
  assert.equal(stageMatches(stage, [b]), false);
  assert.equal(stageMatches(stage, [{ ...a, updatedAt: 3 }, b]), false);
  assert.equal(stageMatches(stage, [{ ...a, title: "Typed in the same millisecond" }, b]), false);
  assert.equal(stageMatches(stage, [{ ...a, data: { html: "Unflushed" } }, b]), false);
  const blocker = { ...note("new", 6), y: 12 };
  assert.equal(stageMatches(stage, [a, b, blocker]), false);
  assert.ok(stageMatches(stage, [a, b, { ...blocker, pageId: "other" }]));
  assert.equal(stageMatches({ ...stage, status: "applied" }, [a, b]), false);
  assert.equal(stageMatches({ ...stage, status: "discarded" }, [a, b]), false);
});

test("Patches preserve rich markup, extensions, IDs, media bytes and unmentioned cells", () => {
  const a = note("a", 0);
  const b = {
    ...note("b", 6),
    type: "table",
    data: {
      extra: { retained: [1] },
      columns: [
        { id: "one", kind: "text", label: "Name", width: 200 },
        { id: "two", kind: "text", label: "Role" },
      ],
      rows: [
        { id: "r", cells: { one: "Alex", two: "Lead" }, extension: "custom", mergeKeys: { one: "pair" } },
        { id: "s", cells: { one: "Alex", two: "Author" }, mergeKeys: { one: "pair" } },
      ],
    },
  };
  const c = {
    ...note("c", 0),
    y: 12,
    type: "media",
    data: {
      items: [
        {
          id: "img",
          name: "pic.png",
          mimeType: "image/png",
          sizeBytes: 2,
          absPath: "private-path",
          previewUrl: "data:image/png;base64,private-bytes",
        },
      ],
    },
  };
  const cards = [a, b, c];
  const stage = plan(
    [
      edit("a", { data: { append: "<script> &\nnext" } }),
      edit("b", { data: { rows: [{ id: "r", cells: { two: "Owner" } }] } }),
      edit("c", { title: "Photos" }),
    ],
    cards,
  );
  assert.doesNotMatch(JSON.stringify(stage), /private-(path|bytes)/);
  const [nextA, nextB, nextC] = mergeStage(stage, cards);
  assert.equal(nextA.data.html, a.data.html + "<p>&lt;script&gt; &amp;</p><p>next</p>");
  assert.deepEqual(nextA.data.extension, { extra: 2 });
  assert.deepEqual(nextB.data, {
    ...b.data,
    rows: [{ ...b.data.rows[0], cells: { one: "Alex", two: "Owner" } }, b.data.rows[1]],
  });
  assert.throws(() => plan([edit("b", { data: { rows: [{ id: "r", mergeKeys: {} }] } })], cards));
  assert.throws(() => plan([edit("b", { data: { columns: [{ id: "one", width: 99 }] } })], cards));
  assert.equal(b.data.rows[0].cells.two, "Lead");
  assert.equal(nextC.data, c.data);
});

test("Diagram coordinates and extension fields survive reordered SQLite JSON keys", () => {
  const diagram = {
    ...note("diagram", 0),
    type: "flowchart",
    h: 18,
    data: {
      nodes: [
        { id: "a", label: "Start", x: 0.12345678901234568, y: -0.25, tint: "rose", extra: "keep", width: 180, height: 65 },
        { id: "b", label: "End", x: 220.125, y: 0, tint: "#DAEEFE" },
      ],
      edges: [{ id: "e", source: "a", target: "b", label: "Next", bidirectional: true, dashed: false }],
    },
  };
  const stage = plan(
    [
      edit(diagram.id, {
        data: {
          nodes: [{ id: "a", label: "Review" }],
          edges: [{ id: "e", dashed: true }],
        },
      }),
    ],
    [diagram],
  );
  const restored = JSON.parse(
    JSON.stringify(stage, (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value,
    ),
  );
  assert.ok(stageMatches(restored, [diagram]));
  const [updated] = mergeStage(restored, [diagram]);
  assert.deepEqual(updated.data.nodes[0], { ...diagram.data.nodes[0], label: "Review" });
  assert.deepEqual(updated.data.edges[0], { ...diagram.data.edges[0], dashed: true });
  diagram.data.nodes[0].x += 0.00000000001;
  assert.equal(stageMatches(stage, [diagram]), false);
});

test("Exact note edits preserve formatting, task state, links and extension bytes", () => {
  const card = note("a", 0);
  const html =
    '<h2>Capacity</h2><p>最多 <strong>60 人</strong>，<a href="https://example.org/?a=1&amp;b=2">more</a></p>' +
    '<p>Outdated</p><ul data-type="taskList"><li data-type="taskItem" data-checked="true">' +
    '<label><input type="checkbox" checked></label><div><p>Tea &amp; Coffee</p></div></li></ul>';
  card.data.html = html;
  const edits = [
    { find: "Tea & Coffee", replace: "Water & <tea>" },
    { deleteParagraph: "Outdated" },
    { find: "最多 60 人", replace: "最多 48 人" },
  ];
  const stage = JSON.parse(JSON.stringify(plan([edit(card.id, { data: { edits } })], [card])));
  assert.ok(stageMatches(stage, [card]));
  const [change] = stage.changes;
  assert.equal(deletionCount(stage), 1);
  assert.equal(change.before.data.html, html);
  assert.deepEqual(change.after.data.extension, card.data.extension);
  assert.equal(
    change.after.data.html,
    html
      .replace("60 人", "48 人")
      .replace("<p>Outdated</p>", "")
      .replace("Tea &amp; Coffee", "Water &amp; &lt;tea&gt;"),
  );
  assert.deepEqual(noteDiff(change), [
    { index: 2, before: "最多 60 人，more", after: "最多 48 人，more" },
    { index: 3, before: "Outdated", after: null },
    { index: 4, before: "Tea & Coffee", after: "Water & <tea>" },
  ]);
  assert.equal(
    stageMatches(stage, [{ ...card, data: { ...card.data, html: html.replace("60", "50") } }]),
    false,
  );
  for (const tamper of [
    (change) => {
      change.after.data.html += "<p>Extra</p>";
    },
    (change) => {
      change.after.data.html = change.after.data.html.replace("https:", "http:");
    },
    (change) => {
      change.noteEdits[0].replace = "Unreviewed";
    },
    (change) => {
      delete change.noteEdits;
    },
  ]) {
    const forged = structuredClone(stage);
    tamper(forged.changes[0]);
    assert.equal(validStage(forged), false);
  }
});

test("Ambiguous, overlapping or structurally unsafe note changes require clarification", () => {
  const card = note("a", 0);
  card.data.html =
    '<p>Same</p><p>Same</p><p>Keep <em>style</em></p><p><a href="https://example.org">Link</a></p>' +
    "<ul><li><p>Nested</p></li></ul><pre><code>Ignored</code></pre>";
  for (const edits of [
    [{ find: "Same", replace: "Different" }],
    [{ deleteParagraph: "Same" }],
    [{ deleteParagraph: "Nested" }],
    [{ find: "example.org", replace: "malicious.example" }],
    [{ find: "Ignored", replace: "Changed" }],
    [{ find: "Keep style", replace: "Cannot redistribute markup" }],
    [{ find: "Keep", replace: "" }],
    [
      { find: "Keep", replace: "one" },
      { find: "eep", replace: "two" },
    ],
    [{ deleteParagraph: "Keep style" }, { find: "Keep", replace: "Duplicate" }],
  ])
    assert.throws(() => plan([edit("a", { data: { edits } })], [card]), NoteMatchError);
  card.data.html = "<p>Only</p><p></p>";
  assert.throws(
    () => plan([edit("a", { data: { edits: [{ deleteParagraph: "Only" }] } })], [card]),
    NoteMatchError,
  );
});

test("Explicit removals preserve retained identities and surface cascading edges", () => {
  const table = {
    ...note("t", 0),
    type: "table",
    data: {
      columns: [{ id: "c", label: "Name", kind: "text" }],
      rows: [
        { id: "a", cells: { c: "Remove" } },
        { id: "b", cells: { c: "Keep" }, extra: 1 },
      ],
    },
  };
  const diagram = {
    ...note("d", 6),
    type: "flowchart",
    h: 18,
    data: {
      nodes: ["start", "middle", "end"].map((id, i) => ({ id, label: id, x: i * 50, y: 0, tint: "rose" })),
      edges: [
        ["one", "start", "middle"],
        ["two", "middle", "end"],
        ["three", "start", "end"],
      ].map(([id, source, target]) => ({
        id,
        source,
        target,
        label: "Next",
        bidirectional: false,
        dashed: false,
      })),
    },
  };
  const stage = plan(
    [
      edit("t", { data: { remove: { rows: ["a"] }, rows: [{ id: "b", cells: { c: "Retained" } }] } }),
      edit("d", { data: { remove: { nodes: ["middle"] } } }),
    ],
    [table, diagram],
  );
  assert.equal(deletionCount(stage), 4);
  assert.deepEqual(stage.changes[0].after.data.rows, [{ id: "b", cells: { c: "Retained" }, extra: 1 }]);
  assert.deepEqual(stage.changes[1].remove, { nodes: ["middle"], edges: ["one", "two"] });
  assert.deepEqual(stage.changes[1].after.data.edges, [diagram.data.edges[2]]);
  for (const remove of [
    { columns: ["c"] },
    { rows: ["a", "b"] },
    { rows: [] },
    { rows: ["a", "a"] },
    { rows: ["unknown"] },
    {},
  ])
    assert.throws(() => plan([edit("t", { data: { remove } })], [table]));
  assert.throws(() =>
    plan([edit("t", { data: { remove: { rows: ["a"] }, rows: [table.data.rows[0]] } })], [table]),
  );
  const lost = structuredClone(stage);
  delete lost.changes[1].remove.edges;
  assert.equal(validStage(lost), false);
  for (const [type, key, item] of [
    ["timeline", "events", { date: "", title: "", detail: "" }],
    ["directory", "entries", { primary: "One" }],
    ["accordion", "entries", { category: "", title: "", detail: "", source: "" }],
  ]) {
    const card = {
      ...note("old", 0),
      type,
      data: {
        [key]: [
          { id: "remove", ...item },
          { id: "keep", ...item, extra: 1 },
        ],
      },
    };
    const stage = plan([edit("old", { data: { remove: { [key]: ["remove"] } } })], [card]);
    assert.deepEqual(stage.changes[0].after.data[key], [card.data[key][1]]);
    assert.equal(deletionCount(stage), 1);
  }
});

test("Matrix removals preserve one unambiguous theme per original span before applying explicit patches", () => {
  const row = (id, group, theme) => ({
    id, cells: { theme, city: id }, mergeKeys: { theme: group }, extension: [id],
  });
  const table = {
    ...note("t", 0), type: "table", data: {
      columns: ["theme", "city"].map(id => ({ id, label: id, kind: "text" })),
      rows: [row("A", "g", "East"), row("B", "g", ""), row("C", "g", ""),
        row("D", "other", "Divider"), row("E", "g", ""), row("F", "g", "West"),
        row("G", "third", "North"), row("H", "third", "South"), row("I", "third", "")],
    },
  };
  const remove = { rows: ["A", "B", "D", "F", "G", "H"] };
  const proposal = rows => plan([edit("t", { data: { remove, rows } })], [table]);
  const stage = proposal([]);
  assert.ok(validStage(stage));
  assert.equal(deletionCount(stage), remove.rows.length);
  assert.deepEqual(stage.changes[0].after.data.rows,
    [row("C", "g", "East"), row("E", "g", "West"), row("I", "third", "")]);
  assert.equal(proposal([{ id: "C", cells: { theme: "New" } }]).changes[0].after.data.rows[0].cells.theme, "New");
  assert.equal(table.data.rows[2].cells.theme, "");
  const legacy = structuredClone(stage);
  legacy.changes[0].after.data.rows[0].cells.theme = "";
  assert.ok(validStage(legacy));
  assert.equal(mergeStage(legacy, [table])[0].data.rows[0].cells.theme, "");
});

test("A matched extra bookmark or metric never grants access to the unseen primary entry", () => {
  for (const type of ["metric", "bookmark"]) {
    const tile = type === "metric";
    const first = tile ? { label: "Private", value: "300", caption: "", citation: "" } :
      { title: "Private", url: "https://private.example", note: "Personal" };
    const extra = tile ? { label: "Quartz", value: "50", caption: "Sales", citation: "" } :
      { title: "Quartz", url: "https://quartz.example", note: "Public" };
    const patch = tile ? { value: "55" } : { url: "https://updated.example" };
    const card = { ...note("t", 0), type, data: {
      ...first, primaryIndex: 1, additional: [{ id: "q", ...extra, keep: true }],
    } };
    const request = content => buildRequest({ openrouterApiKey: "mock", llmModel: "chat" },
      { pageId: "p" }, [], "Update Quartz", [{ cardId: "t", number: 1, content }], [], [card], false, []);
    const matched = request(tile ? "50 Quartz Sales" : "Quartz https://quartz.example Public");
    const propose = (data, scope = matched) => makeStage([edit("t", { data })], "s", "p", [card], scope.permissions);
    assert.doesNotMatch(JSON.stringify(matched.body), /Private|private\.example/);
    assert.throws(() => propose(patch));
    const result = propose({ additional: [{ id: "q", ...patch }] }).changes[0].after.data;
    assert.deepEqual(result, { ...card.data, additional: [{ id: "q", ...extra, ...patch, keep: true }] });
    const blank = Object.fromEntries(Object.keys(extra).map(key => [key, ""]));
    assert.throws(() => propose({ additional: [{ id: "q", ...blank }] }));
    assert.throws(() => propose({ additional: [{ id: "added", ...blank }] }));
    for (const content of tile ? ["300 Private"] : ["Private https://private.example Personal", "https://private.example Private Personal"]) {
      const root = request(content);
      assert.ok(validStage(propose(patch, root)));
      assert.throws(() => propose(blank, root));
      assert.throws(() => propose({ additional: [{ id: "q", ...patch }] }, root));
    }
  }
});

test("Provider sees matched row IDs only and layout does not grant content access", () => {
  const table = {
    ...note("t", 0),
    type: "table",
    data: {
      columns: [{ id: "c", label: "Name", kind: "text" }],
      rows: Array.from({ length: 120 }, (_, i) => ({
        id: "id-" + i,
        cells: { c: "Item " + i + "." },
        secret: "extra field",
      })),
    },
  };
  const plain = note("a", 6);
  const layout = { ...note("b", 6), y: 12 };
  const cards = [table, plain, layout];
  const request = buildRequest(
    { openrouterApiKey: "mock-only-secret", llmModel: "mock" },
    { pageId: "p" },
    [],
    "arrange",
    [
      { cardId: "t", number: 1, content: "Item 119." },
      { cardId: "a", number: 2, content: "Keep" },
    ],
    [],
    cards,
    false,
    [],
  );
  const payload = JSON.stringify(request.body);
  assert.match(payload, /id-119/);
  assert.doesNotMatch(payload, /id-105|extra field|mock-only-secret/);
  const authorized = (...ops) => makeStage(ops, "s", "p", cards, request.permissions);
  assert.ok(authorized(edit("b", { layout: { y: 24 } })));
  assert.ok(authorized(edit("t", { data: { remove: { rows: ["id-119"] } } })));
  assert.ok(authorized(edit("t", { data: { rows: [{ id: "id-119", cells: { c: "Revised" } }] } })));
  assert.throws(() => authorized(edit("t", { data: { columns: [{ id: "c", label: "Unseen header" }] } })));
  assert.throws(() => authorized(edit("t", { data: { remove: { rows: ["id-105"] } } })));
  assert.throws(() => authorized(edit("b", { title: "Unmatched" })));
  assert.throws(
    () => authorized(edit("a", { data: { edits: [{ find: "format", replace: "Other" }] } })),
    NoteMatchError,
  );
});

test("Unsafe model operations and forged restored proposals fail closed", () => {
  const a = note("a", 0);
  for (const op of [
    edit("a", { data: { html: "<img src=x>" } }),
    edit("a", { pageId: "other" }),
    edit("a", { data: { append: "text", admin: true } }),
    create("note", { text: "x" }, { x: 10, w: 3 }),
    create("note", { text: "x" }, { h: 12.5 }),
    create("media", { items: [{ id: "x", name: "x", mimeType: "text/plain", sizeBytes: 0 }] }),
    create("metric", { value: 7 }),
    create("timeline", { events: [{ id: "t", title: "No date" }] }),
    create("flowchart", {
      nodes: [],
      edges: [{ id: "e", source: "a", target: "b", dashed: true, bidirectional: false, label: "Dangling" }],
    }),
    create("table", {
      columns: [{ id: "x", label: "X", kind: "text" }],
      rows: [{ id: "r", cells: { missing: "x" } }],
    }),
    create("directory", {
      entries: [
        { id: "x", primary: "a" },
        { id: "x", primary: "b" },
      ],
    }),
    create("bookmark", { url: "javascript:void(0)", title: "X", note: "" }),
    create("accordion", {
      entries: [{ id: "x", category: "", title: "", detail: "", source: "file:///etc" }],
    }),
  ])
    assert.throws(() => plan([op], [a]));
  assert.throws(() => plan([edit("a", { title: "New" })], [{ ...a, pageId: "elsewhere" }]));
  const stage = plan([edit("a", { title: "New" })], [a]);
  for (const tamper of [
    (card) => (card.data.html += "<p><img src=x onerror=void(0)></p>"),
    (card) => (card.data.extension.extra = 9),
    (card) => (card.type = "table"),
    (card) => (card.pageId = "other"),
    (card) => (card.w = 13),
  ]) {
    const forged = structuredClone(stage);
    tamper(forged.changes[0].after);
    assert.equal(validStage(forged), false);
  }
});

const origin = { id: "home", name: "Research", createdAt: 1, orderIndex: 0 };
const outline = {
  op: "plan_workspace", destination: "current", name: "Ignored",
  pages: [
    { title: "First", brief: "Paper", path: ["Library"], count: 1 },
    { title: "Second", brief: "Other", path: ["Library", "Topics"], count: 1 },
  ],
};
const initialPlan = () => planFromResponse([outline], origin, "example/test");

test("Workspace plans accept outlines only, with locally generated identifiers and explicit destinations", () => {
  const plan = initialPlan();
  assert.ok(validWorkspacePlan(plan));
  assert.equal(plan.target.name, origin.name);
  assert.equal(plan.target.id, origin.id);
  assert.equal(planMode("/pages Make a guide"), "current");
  assert.equal(planMode("/SPACE\nLight"), "new");
  assert.equal(planMode("Explain /space"), undefined);
  assert.notEqual(plan.pages[0].id, initialPlan().pages[0].id);
  const page = outline.pages[0];
  for (const other of [
    { model: "surprise" }, { destination: "elsewhere" }, { spaceId: "other" }, { status: "applied" },
    { pages: [] }, { pages: [page, page] }, { pages: [{ ...page, path: ["a/b"] }] },
    { pages: [{ ...page, cards: [] }] }, { pages: [{ ...page, id: crypto.randomUUID() }] },
    { pages: Array.from({ length: 5 }, (_, i) => ({ ...page, count: 5, title: String(i) })) },
  ]) assert.throws(() => planFromResponse([{ ...outline, ...other }], origin, "model"));
  assert.throws(() => planFromResponse([outline, create("note", { text: "Extra" })], origin, "model"));
  assert.throws(() => planFromResponse([outline], origin, "model:online"));
  assert.ok(validWorkspacePlan(planFromResponse([outline], { ...origin, name: "A".repeat(100) }, "m")));
  assert.ok(!validStage({ ...plan, pageId: "x", spaceId: "home", changes: [] }));
  const req = buildRequest({ llmModel: plan.model, openrouterApiKey: "test-key" }, { pageId: "p" }, [],
    "/pages arrange", [], [], [note("unrelated", 0)], false, []);
  assert.equal(req.permissions.size, 0);
  assert.match(req.body.messages[0].content, /plan_workspace with destination current/);
  assert.doesNotMatch(JSON.stringify(req.body), /unrelated|test-key/);
  const request = pageRequest(plan.model, plan.pages[0], {
    sources: [{ number: 1, content: "Paper facts" }, { number: 2, content: "Private irrelevant material" }],
    web: [{ number: 1, title: "Paper", url: "https://example.org/private-param" }],
  });
  assert.match(JSON.stringify(request), /Paper facts/);
  assert.doesNotMatch(JSON.stringify(request), /private-param|Private irrelevant|Research|Topics/);
});

test("A partial plan may drop unfinished pages, never replace finished cards or earlier workspace edits", () => {
  const plan = initialPlan();
  const first = plan.pages[0];
  const stage = makeStage([create("note", { text: "Keep" })], origin.id, first.id, []);
  first.cards = [stage.changes[0].after];
  plan.attempts = 2;
  plan.reservedMicros = 101;
  plan.spentMicros = 42;
  const workspace = { spaces: [origin], pages: [], cards: [] };
  assert.equal(appendWorkspace(plan, workspace), undefined);
  assert.equal(dropPlanPage(plan, 0), plan);
  const kept = dropPlanPage(plan, 1);
  assert.ok(canRevisePlan(plan, kept));
  assert.equal(kept.spentMicros, 143);
  assert.equal(kept.reservedMicros, undefined);
  const replacement = structuredClone(kept);
  replacement.pages[0].cards[0].title = "Hidden change";
  assert.equal(canRevisePlan(plan, replacement), false);
  assert.equal(canRevisePlan(plan, { ...kept, pages: [plan.pages[1]] }), false);
  assert.equal(canRevisePlan(plan, { ...kept, model: "another" }), false);
  assert.equal(planConflict(kept, { ...workspace, spaces: [{ ...origin, createdAt: 2 }] }), "planChanged");
  assert.equal(planConflict(kept, { ...workspace, spaces: [{ ...origin, folders: [{ id: "old", name: "Library" }] }] }), "planDuplicate");
  const added = appendWorkspace(kept, workspace);
  assert.equal(added.cards.length, 1);
  assert.equal(added.pages[0].folderId, first.id + "-f0");
  assert.equal(appendWorkspace(kept, added), undefined);
  assert.deepEqual(workspace, { spaces: [origin], pages: [], cards: [] });
});

test("Choosing a saved folder is local to review and never turns model paths into existing destinations", () => {
  const plan = initialPlan();
  const trail = [{ id: "alpha", name: "Lab/Primary" }, { id: "beta", name: "Field notes" }];
  const space = { ...origin, folders: [trail[0], { ...trail[1], parentId: "alpha" }, { id: "gamma", name: "Library" }] };
  const workspace = { spaces: [space], pages: [{ id: "p", spaceId: origin.id, title: "First", orderIndex: 1 }], cards: [] };
  assert.equal(planConflict(plan, workspace), "planDuplicate");
  const chosen = { ...plan.pages[0], path: [], existingFolder: trail };
  for (const injected of [{ existingFolder: trail }, { folderId: "beta" }]) {
    const pages = [{ ...outline.pages[0], path: [], ...injected }];
    assert.throws(() => planFromResponse([{ ...outline, pages }], space, plan.model));
  }
  for (const existingFolder of [null, [], [...trail, trail[0]], [{ id: "", name: "Lab" }],
    [{ ...trail[0], other: true }], [{ id: "a", name: "\0" }]]) {
    assert.equal(validWorkspacePlan({ ...plan, pages: [{ ...chosen, existingFolder }] }), false);
  }
  assert.equal(validWorkspacePlan({ ...plan, pages: [{ ...chosen, path: ["Subfolder"] }] }), true);
  assert.equal(validWorkspacePlan({ ...plan, target: { ...plan.target, id: crypto.randomUUID(), fresh: true },
    pages: [chosen] }), false);
  const reviewed = { ...plan, pages: [chosen] };
  assert.equal(validWorkspacePlan(reviewed), true);
  assert.equal(planConflict(reviewed, workspace), undefined);
  const payload = JSON.stringify(pageRequest(reviewed.model, chosen, { web: [], sources: [] }));
  assert.doesNotMatch(payload, /Lab\/Primary|Field notes|alpha|beta|existingFolder/);
  for (const folders of [
    [], [trail[0], { ...trail[1], id: "changed", parentId: "alpha" }],
    [{ ...trail[0], name: "Moved" }, space.folders[1]], trail,
  ]) {
    assert.equal(planConflict(reviewed, { ...workspace, spaces: [{ ...space, folders }] }), "planFolderChanged");
  }
  assert.equal(placementIssues(reviewed, placementIndex(space, [{ ...workspace.pages[0], folderId: "beta" }])).get(chosen.id), "planTitleTaken");
  const second = { ...chosen, id: crypto.randomUUID() };
  assert.equal(validWorkspacePlan({ ...plan, pages: [chosen, second] }), false);
  assert.equal(placementIssues({ ...plan, pages: [chosen, second] }, placementIndex(space, [])).size, 2);
  second.existingFolder = [trail[0]];
  assert.equal(validWorkspacePlan({ ...plan, pages: [chosen, second] }), true);
  const built = { ...reviewed, attempts: 1, pages: [{ ...chosen,
    cards: [makeStage([create("note", { text: "New content" })], space.id, chosen.id, []).changes[0].after] }] };
  const added = appendWorkspace(built, workspace);
  assert.equal(added.spaces, workspace.spaces);
  assert.equal(added.pages[0], workspace.pages[0]);
  assert.equal(added.pages[1].folderId, "beta");
  assert.equal(workspace.pages.length, 1);
});

test("New subfolders are shared within the selected branch only and stay private to the plan", () => {
  const plan = initialPlan();
  const a = { id: "a", name: "A / one" };
  const b = { id: "b", name: "B" };
  const folder = { id: "leaf", name: "Data" };
  const existing = [a, b, { ...folder, parentId: "a" }, { id: "elsewhere", name: "Archive" }];
  const space = { ...origin, folders: existing };
  const workspace = { spaces: [space], pages: [{ id: "old", spaceId: space.id, title: "First", folderId: "leaf", orderIndex: 9 }], cards: [] };
  const suffix = ["Archive", "Local-only"];
  const pages = [[a, folder], [a, folder], [a, folder], [b], undefined].map((existingFolder, i) => {
    const id = crypto.randomUUID();
    const card = makeStage([create("note", { text: "Review" })], space.id, id, []).changes[0].after;
    return { ...plan.pages[0], id, existingFolder, cards: [card],
      path: i === 2 ? ["Archive", "May"] : i === 4 ? ["Separate", "Local-only"] : suffix,
      title: i === 1 ? "Next" : "First" };
  });
  const reviewed = { ...plan, pages, attempts: pages.length };
  assert.equal(validWorkspacePlan(reviewed), true);
  assert.equal(planConflict(reviewed, workspace), undefined);
  const before = structuredClone(workspace);
  const added = appendWorkspace(reviewed, workspace);
  assert.deepEqual(workspace, before);
  assert.equal(added.pages[0], workspace.pages[0]);
  const folders = added.spaces[0].folders;
  assert.deepEqual(folders.slice(0, existing.length), existing);
  const get = id => folders.find(f => f.id === id);
  const [first, second, third, fourth, fifth] = added.pages.slice(1).map(p => get(p.folderId));
  assert.equal(first, second);
  assert.equal(first.parentId, third.parentId);
  assert.notEqual(first.id, third.id);
  assert.equal(get(first.parentId).parentId, folder.id);
  assert.equal(get(fourth.parentId).parentId, b.id);
  assert.equal(get(fifth.parentId).parentId, undefined);
  assert.equal(folders.length, existing.length + 7);
  assert.equal(newFolderCount(reviewed.pages), folders.length - existing.length);
  const direct = { ...pages[0], path: [] };
  const price = { input: 0.001, output: 0.002, request: 0 };
  assert.deepEqual(pageRequest(plan.model, pages[0], { web: [], sources: [] }),
    pageRequest(plan.model, direct, { web: [], sources: [] }));
  assert.equal(remainingMicros({ ...plan, pages: [{ ...direct, cards: undefined }] }, price),
    remainingMicros({ ...plan, pages: [{ ...pages[0], cards: undefined }] }, price));
  const conflict = { ...space, folders: [...existing, { id: "late", name: " Archive ", parentId: "leaf" }] };
  const issues = placementIssues(reviewed, placementIndex(conflict, workspace.pages));
  assert.equal(issues.size, 3);
  assert.equal(issues.get(pages[0].id), "planFolderTaken");
  assert.equal(appendWorkspace(reviewed, { ...workspace, spaces: [conflict] }), undefined);
  assert.equal(appendWorkspace(reviewed, added), undefined);
});

test("Subfolder validation counts existing ancestors and rejects malformed or injected paths", () => {
  const plan = initialPlan();
  const chain = Array.from({ length: 64 }, (_, i) => ({ id: "d" + i, name: "目录" + i }));
  const under = (depth, path) => ({ ...plan, pages: [{ ...plan.pages[0], existingFolder: chain.slice(0, depth), path }] });
  for (let depth = 1; depth <= 64; depth++) {
    for (let levels = 0; levels <= 5; levels++) {
      assert.equal(validWorkspacePlan(under(depth, Array(levels).fill("子目录"))), levels <= 4 && depth + levels <= 64);
    }
  }
  for (const path of [["A", ""], ["bad/part"], [" A"], ["x".repeat(81)], ["a\u0000b"], ["\n"]]) {
    assert.equal(validWorkspacePlan(under(1, path)), false);
  }
  const planned = under(1, ["Pending"]).pages[0];
  const { title, path, count, brief, existingFolder } = planned;
  assert.throws(() => planFromResponse([{ ...outline, pages: [{ title, path, count, brief, existingFolder }] }],
    origin, plan.model));
});

test("Page generation reserves before sending, checks remaining work and stops on a reported overrun", async t => {
  let price = { prompt: "0.000001", completion: "0.000002", request: "0" };
  let calls = 0;
  let saved;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/models")) {
      assert.equal(options.headers, undefined);
      return Response.json({ data: [{ id: "example/test", pricing: price }] });
    }
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.deepEqual(JSON.parse(options.body).provider.max_price, { prompt: 1, completion: 2, request: 0 });
    assert.ok(saved.reservedMicros > 0);
    assert.equal(saved.attempts, ++calls);
    const content = JSON.stringify({ answer: "", operations: [create("note", { text: "First" })] });
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) +
      '\n\ndata: {"choices":[],"usage":{"cost":0.33}}\n\ndata: [DONE]\n\n');
  });
  const run = plan => generatePages({
    plan, key: "mock-secret", locale: "en", signal: new AbortController().signal,
    save: async next => { saved = next; }, check() {}, evidence: async () => ({ web: [], sources: [] }),
  });
  const plan = initialPlan();
  assert.ok(remainingMicros(plan, { input: 1e-6, output: 2e-6, request: 0 }) > 0);
  await assert.rejects(run({ ...plan, attempts: 15 }), { issue: "planAttempts" });
  await assert.rejects(run({ ...plan, limitMicros: 10 }), { issue: "planLimit" });
  assert.equal(calls, 0);
  const pending = new AbortController();
  await assert.rejects(generatePages({
    plan, key: "mock-secret", locale: "en", signal: pending.signal,
    save: async next => {
      saved = next;
      if (next.reservedMicros) pending.abort();
    },
    check() {}, evidence: async () => ({ web: [], sources: [] }),
  }), { issue: "planPaused" });
  assert.equal(calls, 0);
  assert.equal(saved.spentMicros, 0);
  assert.equal(saved.reservedMicros, undefined);
  await assert.rejects(run(plan), { issue: "planLimit" });
  assert.equal(calls, 1);
  assert.equal(saved.spentMicros, 330000);
  assert.equal(saved.pages[0].cards.length, 1);
  assert.equal(saved.pages[1].cards, undefined);
  for (const invalid of ["", null, "-1", "bad"]) {
    price = { ...price, completion: invalid };
    await assert.rejects(run(plan), { issue: "planPrice" });
  }
  assert.equal(calls, 1);
});
