import assert from "node:assert/strict";
import { answer, ask, button, editor, snapshot, start } from "./lumen.mjs";

const references = page => page.evaluate(() =>
  JSON.parse(window.requests.at(-1).messages.at(-1).content[0].text.split("\n")[1]));
const hint = page => page.getByText("Sends excerpts from up to 8 cards on this page");

export function overviewFixture(data) {
  const first = data.cards[0];
  const other = data.cards.at(-1);
  const media = data.cards.find(c => c.type === "media");
  media.data.items[0].previewUrl = "data:text/plain;base64," + Buffer.from("private attachment").toString("base64");
  data.cards = [
    other,
    ...Array.from({ length: 9 }, (_, i) => ({
      ...first, id: "card" + i, title: i === 2 ? "private title" : "topic " + i,
      showTitle: i !== 2, y: 6 + Math.floor(i / 2) * 6, x: i % 2 * 6,
      data: { html: "<p>" + (i === 0 ? "重点" : "evidence " + i) + "</p>" },
    })).reverse(),
    { ...media, x: 6, y: 0 },
    { ...first, data: { html: "<p>Quartz archive " + "山".repeat(1200) + "private tail</p>" } },
  ];
  return data;
}

export async function testPageOverview(page) {
  await start(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const field = editor(page);
  await field.fill("Briefly recap this page");
  await hint(page).waitFor();
  await field.fill("Briefly recap this page about invoices");
  await hint(page).waitFor({ state: "hidden" });
  await field.fill("总结重点");
  await hint(page).waitFor();
  await field.fill("总结上一个回答");
  await hint(page).waitFor({ state: "hidden" });
  await field.fill("帮我把这页内容提炼成三条待办");
  await hint(page).waitFor();
  assert.ok(await field.evaluate(el => document.activeElement === el && el.selectionEnd === el.value.length));
  await ask(page, "总结一下当前页面的重点");
  const refs = await references(page);
  assert.deepEqual(refs.sources.map(s => s.cardId), ["note", "media", "card0", "card1", "card2", "card3", "card4", "card5"]);
  assert.deepEqual(refs.editable, []);
  assert.match(refs.sources[0].content, /Quartz archive/);
  assert.equal(refs.sources[0].content.length, 1000);
  assert.doesNotMatch(JSON.stringify(refs), /private|Another space|previewUrl|data:text|evidence 6/);
  assert.match(await page.evaluate(() => window.requests.at(-1).messages[0].content), /Read-only page overview/);
  await answer(page, {
    answer: "From the board [1]",
    operations: [{ op: "create_card", type: "note", title: "Unexpected", data: { text: "outside scope" } }],
  });
  assert.equal((await snapshot(page)).chat.messages.at(-1).stage, null);
  const source = button(page, "[1] Home / Board / note").first();
  await source.click();
  assert.ok(await source.isEnabled());
  assert.equal(await page.getByText("No matches in this scope").count(), 0);
  await ask(page, "unrelatedzzz");
  assert.deepEqual((await references(page)).sources, []);
  await field.fill("总结重点");
  await hint(page).waitFor({ state: "hidden" });
  await field.fill("这页主要讲了什么要点？");
  await hint(page).waitFor();
  await field.fill("总结本页");
  await hint(page).waitFor();
  await field.press("Enter");
  await button(page, "Edit queued message").waitFor();
  assert.ok(await hint(page).isVisible());
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  await page.evaluate(() => window.sendPart(JSON.stringify({ answer: "Unknown", operations: [] }), true));
  await page.waitForFunction(() => window.requests.length === 3 && !!window.sendPart);
  const queued = await references(page);
  assert.deepEqual(queued.sources, refs.sources);
  assert.deepEqual(queued.editable, []);
  await answer(page, { answer: "Queued summary", operations: [] });
  await button(page, "Global").click();
  await ask(page, "总结本页");
  assert.deepEqual((await references(page)).sources, []);
  await answer(page, { answer: "No global overview", operations: [] });
  await button(page, "Current Page").click();
  await page.locator("section input[type=file]").setInputFiles({
    name: "brief.md", mimeType: "text/plain", buffer: Buffer.from("only attached text"),
  });
  await button(page, "Remove attachment brief.md").waitFor();
  await ask(page, "总结本页");
  const files = await references(page);
  assert.deepEqual(files.sources, []);
  assert.match(files.documents[0].text, /only attached text/);
  await answer(page, { answer: "Document", operations: [] });
}

export async function testQuickSummary(page) {
  await start(page);
  await page.setViewportSize({ width: 980, height: 640 });
  const question = "Give me a quick summary of this page";
  const field = editor(page);
  await field.fill(question);
  await hint(page).waitFor();
  await button(page, "Web search").click();
  await hint(page).waitFor({ state: "hidden" });
  await button(page, "Web search").click();
  await hint(page).waitFor();
  await field.press("Enter");
  await page.waitForFunction(() => !!window.sendPart);
  const refs = await references(page);
  assert.deepEqual(refs.sources.map(s => s.cardId), ["note", "media", "card0", "card1", "card2", "card3", "card4", "card5"]);
  assert.deepEqual(refs.editable, []);
  assert.doesNotMatch(JSON.stringify(refs), /private|Another space|previewUrl|data:text|evidence 6/);
  await answer(page, { answer: "Evidence [5] and [6]", operations: [] });
  const log = page.getByRole("log");
  const longPath = log.locator('[aria-label="Sources"] button').last();
  await longPath.waitFor();
  assert.ok(await longPath.evaluate(el => {
    const number = el.firstElementChild;
    return number.textContent === "[6]" && number.getBoundingClientRect().height <=
      Math.ceil(parseFloat(getComputedStyle(number).lineHeight)) && el.scrollWidth <= el.clientWidth;
  }));
  const links = button(log, "[5] Home / Board / Untitled Card");
  await links.last().waitFor();
  assert.equal(await links.count(), 2);
  assert.doesNotMatch(await log.innerText(), /private title/);
  await links.last().hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "Untitled Card" });
  await tip.waitFor();
  assert.doesNotMatch(await tip.innerText(), /private title/);
  await links.last().click();
  await page.waitForFunction(() => document.querySelector('[data-card-id="card2"]')
    ?.getAnimations().some(a => a.id === "petal-source"));
  await button(page, "Workspace files").click();
  const item = page.getByRole("menuitem", { name: /example\.txt.*Untitled Card/ });
  await item.waitFor();
  assert.doesNotMatch(await item.innerText(), /private gallery/);
}

export async function testReplacedPassage(page, nextId) {
  // Let a slow response outlive an edit and the next indexing debounce.
  // Zero accepted rows may mean superseded text, incompatible dimensions
  // on unchanged text or an entirely different index generation.
  const inputs = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("https://openrouter.ai/api/v1/embeddings", async route => {
    const { input } = route.request().postDataJSON();
    inputs.push(input);
    if (inputs.length === 1) await gate;
    await route.fulfill({ json: { data: [{ index: 0, embedding: [0.25, 0.5] }] } });
  });
  await page.evaluate(nextId => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    window.passageWrites = [];
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "chat_sessions") return [];
      if (cmd === "save_config") return args.config;
      if (cmd === "upsert_card") {
        if (args.card.id === "note" && (nextId === "9:old" ? !args.card.showTitle : args.card.data.html.includes("revision")))
          window.editedNote = true;
        return;
      }
      if (cmd === "pending_chunks") {
        if (window.passageWrites.includes("9:new")) return [];
        if (!window.editedNote || nextId === "9:old") return [{ id: "9:old", content: "original" }];
        return [{ id: nextId, content: "revision" }];
      }
      if (cmd === "store_embeddings") {
        const { rows } = JSON.parse(new TextDecoder().decode(args));
        window.passageWrites.push(rows[0].id);
        return rows[0].id === "9:new" ? 1 : 0;
      }
      return original(cmd, args, opts);
    };
  }, nextId);
  try {
    const requested = page.waitForRequest(r => r.url().endsWith("/embeddings"));
    await button(page, "Toggle Lumen").click();
    await requested;
    const status = page.getByText("OpenRouter · Indexing this page…");
    await status.waitFor();
    await button(page, "Edit").click();
    const note = page.locator('[data-card-id="note"]');
    if (nextId === "9:old") await button(note, "Hide title").click();
    else {
      await note.locator(".petal-prosemirror p").first().click();
      await page.keyboard.insertText("revision");
    }
    await status.waitFor({ state: "hidden" });
    await page.waitForFunction(() => window.editedNote);
    await status.waitFor();
    release();
    await status.waitFor({ state: "hidden" });
    const replaced = nextId === "9:new";
    assert.deepEqual(inputs, replaced ? [["original"], ["revision"]] : [["original"]]);
    assert.deepEqual(await page.evaluate(() => window.passageWrites), replaced ? ["9:old", "9:new"] : ["9:old"]);
    assert.equal(await page.getByText(/Semantic search unavailable/).count(), replaced ? 0 : 1);
  } finally {
    release();
  }
}

export async function testIndexNavigation(page) {
  // Delay the query vector beyond the first local write. Changing the active
  // page must retire the second batch without moving the pending question.
  const inputs = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("https://openrouter.ai/api/v1/embeddings", async route => {
    const { input } = route.request().postDataJSON();
    inputs.push(...input);
    if (input[0] === "Original question") await gate;
    await route.fulfill({ json: { data: [{ index: 0, embedding: [0.25, 0.5] }] } });
  });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    const trace = window.indexTrace = { writes: 0, queries: [], pending: [] };
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "chat_sessions") return [];
      if (cmd === "save_config") return args.config;
      if (cmd === "append_turn") { trace.saved = args.user.citations.pageId; return; }
      if (cmd === "pending_chunks") {
        if (!document.querySelector('button[aria-label="Stop streaming"]') || trace.writes >= 2) return [];
        trace.pending.push(args.pageId);
        return [{ id: "4:" + trace.writes, content: "Batch " + (trace.writes + 1) }];
      }
      if (cmd === "store_embeddings") { trace.writes++; return 1; }
      if (cmd === "retrieve") {
        trace.queries.push(args.pageId);
        return { hits: [], partial: true, fallback: false };
      }
      return original(cmd, args, opts);
    };
  });
  try {
    await start(page);
    await editor(page).fill("Original question");
    await editor(page).press("Enter");
    await page.waitForFunction(() => window.indexTrace.writes === 1);
    await button(page.locator("nav"), "Next page").click();
    await page.getByRole("heading", { name: "Next page" }).waitFor();
    assert.equal(await page.getByText("OpenRouter · Indexing this page…").count(), 0);
    release();
    await page.waitForFunction(() => !!window.sendPart);
    assert.deepEqual(inputs.sort(), ["Batch 1", "Original question"]);
    await answer(page, { answer: "First page only", operations: [] });
    assert.deepEqual(await page.evaluate(() => window.indexTrace),
      { pending: ["p"], writes: 1, queries: ["p"], saved: "p" });
  } finally {
    release();
  }
}

export async function testSharedIndex(page) {
  // Keep worker fetch, binary IPC encoding and the draft controller real.
  // Hold one paid batch across a card change and a concurrent question.
  const inputs = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("https://openrouter.ai/api/v1/embeddings", async route => {
    const { input } = route.request().postDataJSON();
    inputs.push(input);
    if (input[0] === "Local passage") await gate;
    await route.fulfill({ json: { data: input.map((_, index) => ({ index, embedding: [0.25, 0.5] })) } });
  });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    const trace = window.indexTrace = { writes: [], pending: [], queries: [], summaries: [] };
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "chat_sessions") return [];
      if (cmd === "save_config") return args.config;
      if (cmd === "append_turn" || cmd === "upsert_card") return;
      if (cmd === "pending_chunks") {
        trace.pending.push(args);
        return trace.writes.length ? [] : [{ id: "7:current", content: "Local passage" }];
      }
      if (cmd === "store_embeddings") {
        const { rows } = JSON.parse(new TextDecoder().decode(args));
        trace.writes.push(rows);
        return rows.length;
      }
      if (cmd === "retrieve") {
        trace.queries.push(args);
        return { hits: [], partial: false, fallback: false };
      }
      if (cmd === "page_overview") {
        trace.summaries.push(args);
        return [
          { id: "live", spaceId: "s", pageId: "p", cardId: "note", assetId: null, content: "Local excerpt" },
          { id: "stale", spaceId: "t", pageId: "q", cardId: "elsewhere", assetId: null, content: "private" },
        ];
      }
      if (cmd === "valid_chunks") return [{ id: "live", spaceId: "s", pageId: "p", cardId: "note", assetId: null }];
      return original(cmd, args, opts);
    };
  });
  try {
    const firstBatch = page.waitForRequest(request => request.url().endsWith("/embeddings") &&
      request.postDataJSON().input[0] === "Local passage");
    await start(page);
    const status = page.getByText("OpenRouter · Indexing this page…");
    await status.waitFor();
    await firstBatch;
    await button(page, "Edit").click();
    await button(page.locator('[data-card-id="note"]'), "Hide title").click();
    await button(page, "Done").click();
    await button(page, "Toggle Lumen").click();
    await status.waitFor({ state: "hidden" });
    await button(page, "Toggle Lumen").click();
    await status.waitFor();
    // A paste with surrounding whitespace still uses the same credential.
    // Keep the outstanding paid batch, including while a question joins it.
    await button(page, "Settings").click();
    await page.locator("#settings-api-key").fill(" mock-only-secret ");
    await page.keyboard.press("Escape");
    await editor(page).fill("Find the archive");
    const query = page.waitForRequest(request => request.url().endsWith("/embeddings") &&
      request.postDataJSON().input[0].includes("Find the archive"));
    await editor(page).press("Enter");
    await query;
    await status.waitFor();
    release();
    await page.waitForFunction(() => !!window.sendPart);
    await answer(page, { answer: "Done", operations: [] });
    await ask(page, "Summarize this page");
    const overview = await references(page);
    assert.deepEqual(overview.sources, [{ number: 1, cardId: "note", content: "Local excerpt" }]);
    assert.deepEqual(overview.editable, []);
    await answer(page, { answer: "Local excerpt [1]", operations: [] });
    await button(page, "[1] Home / Board / Untitled Card").first().waitFor();
    const trace = await page.evaluate(() => window.indexTrace);
    assert.deepEqual(trace.writes, [[{ id: "7:current", vector: [0.25, 0.5] }]]);
    assert.equal(trace.pending.length, 2);
    assert.ok(trace.pending.every(row => row.pageId === "p"));
    assert.equal(trace.queries.length, 1);
    assert.deepEqual(trace.summaries, [{ pageId: "p" }]);
    assert.equal(inputs.length, 2);
    assert.deepEqual(inputs[0], ["Local passage"]);
    assert.match(inputs[1][0], /^Instruct:.+\nQuery: Find the archive$/);
  } finally {
    release();
  }
}
