import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

// Load the same TS and grid implementation used by the app, including its
// aliases and seed assets. No listener, webview, localStorage or vault.
const vite = await createServer({
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { makeStage, validStage, stageMatches, mergeStage } = await vite.ssrLoadModule("/src/lib/staging.ts");
const { SaveQueue } = await vite.ssrLoadModule("/src/lib/saveQueue.ts").finally(() => vite.close());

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
  for (const a of cards) {
    assert.ok(a.x >= 0 && a.x + a.w <= 12 && a.y >= 0 && a.h >= 12);
    for (const b of cards)
      if (a !== b) {
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      }
  }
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
        { id: "one", kind: "text", label: "Name" },
        { id: "two", kind: "text", label: "Role" },
      ],
      rows: [{ id: "r", cells: { one: "Alex", two: "Lead" }, extension: "custom" }],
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
    rows: [{ id: "r", cells: { one: "Alex", two: "Owner" }, extension: "custom" }],
  });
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
        { id: "a", label: "Start", x: 0.12345678901234568, y: -0.25, tint: "rose", extra: "keep" },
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
