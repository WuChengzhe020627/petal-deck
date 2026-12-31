import assert from "node:assert/strict";
import { start, ask, answer } from "./lumen.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });

export async function testVaultDuringChat(page) {
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const call = api.invoke;
    window.calls = [];
    api.invoke = async (cmd, args, opts) => {
      window.calls.push(cmd);
      if (cmd === "chat_sessions" || cmd === "list_backups") return [];
      if (cmd === "save_config") return args.config;
      if (cmd === "retrieve") return { hits: [], partial: false, fallback: false };
      if (cmd === "open_data_folder" || cmd === "append_turn") return;
      return call(cmd, args, opts);
    };
  });
  await start(page);
  await ask(page, "Keep answering");
  await button(page, "Settings").click();
  const dialog = page.getByRole("dialog");
  await button(dialog, "Data Folder & Backups").click();
  await button(dialog, "Open Folder").click();
  await button(dialog, "Import Vault (.zip)").click();
  await dialog.getByPlaceholder(/Drop a ZIP/).fill("/mock/snapshot.zip");
  await button(dialog, "Restore vault").click();
  await dialog.getByRole("alert").getByText(/clears unsent drafts/).waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "Cancel");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.textContent === "Restore vault");
  await button(dialog, "Export Vault (.zip)").click();
  await page.waitForFunction(() => !!window.finishExport);
  await page.evaluate(() => window.finishExport("test.zip"));
  await dialog.getByText("Saved to backups/test.zip").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => !!window.cancelled), false);
  await answer(page, { answer: "Still here", operations: [] });
  await page.getByRole("log").getByText("Still here").waitFor();
  const calls = await page.evaluate(() => window.calls);
  for (const cmd of ["open_data_folder", "list_backups", "export_vault", "append_turn"])
    assert.equal(calls.filter(c => c === cmd).length, 1);
  assert.ok(!calls.includes("import_vault"));
}

export async function testIndexProgress(page) {
  // Alternate widths under the same model ID. A rejected second write used
  // to trigger another paid request for the same passages indefinitely.
  const widths = [];
  await page.route("https://openrouter.ai/api/v1/embeddings", async route => {
    const { input } = route.request().postDataJSON();
    const width = widths.length % 2 ? 3 : 2;
    widths.push(width);
    const data = input.map((_, index) => ({ index, embedding: Array(width).fill(0.5) }));
    await route.fulfill({ json: { data } });
  });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    window.indexReads = 0;
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "save_config") return args.config;
      if (cmd === "chat_sessions") return [];
      if (cmd === "pending_chunks") {
        if (++window.indexReads > 4) throw Error("Unbounded indexing");
        return Array.from({ length: 16 }, (_, i) => ({ id: String(i), content: "Test " + i }));
      }
      if (cmd === "store_embeddings") {
        const { rows } = JSON.parse(new TextDecoder().decode(args));
        return rows[0].vector.length === 2 ? rows.length : 0;
      }
      return original(cmd, args, opts);
    };
  });
  await button(page, "Toggle Lumen").click();
  await page.getByRole("status").filter({ hasText: "Semantic search unavailable" }).waitFor();
  assert.deepEqual(widths, [2, 3]);
  assert.equal(await page.evaluate(() => window.indexReads), 2);
}

export async function testAttachmentBatch(page) {
  await start(page);
  const panel = page.getByRole("region", { name: "Lumen" });
  const draft = panel.locator("textarea");
  const input = panel.locator("input[type=file]");
  const alert = panel.getByRole("alert");
  const files = () => panel.getByRole("button", { name: /^Remove attachment/ }).allTextContents();
  const file = name => ({ name, mimeType: "text/plain", buffer: Buffer.from("sample") });
  await draft.fill("Keep the original selection");
  await input.setInputFiles(file("prior.md"));
  await button(panel, "Remove attachment prior.md").waitFor();
  await input.setInputFiles(["first.md", "blocked.py", "last.md"].map(file));
  await alert.waitFor();
  assert.deepEqual(await files(), ["prior.md"]);
  assert.match(await alert.innerText(), /Unsupported/);
  await input.setInputFiles({ ...file("empty.png"), buffer: Buffer.alloc(0) });
  await alert.getByText(/Couldn’t read/).waitFor();
  assert.deepEqual(await files(), ["prior.md"]);
  assert.equal(await draft.inputValue(), "Keep the original selection");
  await input.setInputFiles(["first.md", "last.md"].map(file));
  await button(panel, "Remove attachment last.md").waitFor();
  assert.deepEqual(await files(), ["prior.md", "first.md", "last.md"]);
  assert.equal(await alert.count(), 0);
  await input.setInputFiles(file("unavailable.jpg"));
  await button(panel, "Remove attachment unavailable.jpg").waitFor();
  await page.evaluate(() => {
    FileReader.prototype.readAsDataURL = function () { this.dispatchEvent(new Event("error")); };
  });
  await draft.press("Enter");
  await alert.getByText("Couldn’t read the attachment. Check the file and try again.").waitFor();
  assert.deepEqual(await files(), ["prior.md", "first.md", "last.md", "unavailable.jpg"]);
  assert.equal(await draft.inputValue(), "Keep the original selection");
  assert.equal(await page.evaluate(() => window.requests.length), 0);
}

export async function testWindowsPicker(page) {
  await page.evaluate(() => {
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "windows" };
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    window.pickerInputs = [];
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "chat_sessions") return [];
      if (cmd === "asset_revision") throw "Missing attachment text";
      if (cmd !== "pick_lumen_files") return original(cmd, args, opts);
      window.pickerInputs.push(args);
      if (window.pickerInputs.length === 1) return new ArrayBuffer(0);
      if (window.pickerInputs.length === 3) throw "noText";
      const parts = [];
      for (const value of ["资料.PDF", "a file", "photo.PNG", new Uint8Array([0, 255])]) {
        const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
        const header = new DataView(new ArrayBuffer(4));
        header.setUint32(0, bytes.length, true);
        parts.push(header, bytes);
      }
      return new Blob(parts).arrayBuffer();
    };
  });
  await button(page, "Toggle Lumen").click();
  const panel = page.getByRole("region", { name: "Lumen" });
  const draft = panel.locator("textarea");
  const attach = button(panel, "Attach file");
  await draft.fill("Keep this draft");
  await attach.click();
  await attach.click();
  await button(panel, "Remove attachment 资料.PDF").waitFor();
  await button(panel, "Remove attachment photo.PNG").waitFor();
  await button(panel, "Workspace files").click();
  await page.getByRole("menuitem", { name: /example\.txt.*Home/ }).click();
  await panel.getByRole("alert").getByText("No readable text. Try a document with a text layer.").waitFor();
  await attach.click();
  await panel.getByRole("alert").getByText(/No readable text/).waitFor();
  assert.equal(await draft.inputValue(), "Keep this draft");
  assert.deepEqual(await panel.getByRole("button", { name: /^Remove attachment/ }).allTextContents(),
    ["资料.PDF", "photo.PNG"]);
  assert.deepEqual(await page.evaluate(() => window.pickerInputs), [
    { remaining: 4 }, { remaining: 4 }, { remaining: 2 },
  ]);
}

export async function testDesktopLumen(page) {
  // Keep the web worker, raw request bodies, abort signals and prompt assembly
  // real. Only the two external boundaries (SQLite IPC and OpenRouter) are fake.
  const key = "desktop-fixture-token";
  const model = "qwen/qwen3-embedding-8b";
  const embeddings = [];
  const requests = [];
  await page.route("https://openrouter.ai/api/v1/embeddings", async (route) => {
    const body = route.request().postDataJSON();
    embeddings.push(body);
    if (body.input[0].endsWith("Query: Search everywhere")) {
      return route.fulfill({ status: 429, json: { error: { message: key } } });
    }
    // The index batch must restore request order before pairing IDs with vectors.
    const data = body.input
      .map((_, index) => ({
        index,
        embedding: body.input.length === 1 ? [1, 0] : [index, 0.25],
      }))
      .reverse();
    await route.fulfill({ json: { data } });
  });
  await page.route("https://openrouter.ai/api/v1/chat/completions", async (route) => {
    requests.push(route.request().postDataJSON());
    const content = JSON.stringify({ answer: "Result " + requests.length + " [1]", operations: [] });
    const frame = JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] });
    await route.fulfill({
      contentType: "text/event-stream",
      body: "data: " + frame + "\n\ndata: [DONE]\n\n",
    });
  });

  await page.evaluate((token) => {
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "macos" };
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    const trace = (window.lumenIPC = { documents: [], pending: [], stored: [], searches: [], messages: [] });
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "save_config") return args.config;
      if (cmd === "chat_sessions") return [];
      if (cmd === "append_turn") {
        trace.messages.push(args.user, args.reply);
        return;
      }
      if (cmd === "valid_chunks") return args.ids.map(id => id === "a"
        ? { id, spaceId: "s", pageId: "p", cardId: trace.mismatch ? "other" : "note", assetId: null }
        : { id, spaceId: "t", pageId: "q", cardId: "elsewhere", assetId: null });
      if (cmd === "extract_document") {
        const bytes = Array.from(new Uint8Array(args));
        trace.documents.push({
          extension: opts.headers["x-petal-extension"],
          bytes,
          raw: args instanceof ArrayBuffer,
        });
        return new TextEncoder().encode(bytes.at(-1) ? "Extracted from PDF" : "").buffer;
      }
      if (cmd === "pending_chunks") {
        trace.pending.push(args);
        if (trace.remaining != null) {
          return Array.from({ length: Math.min(16, trace.remaining) }, (_, i) => ({
            id: "pending-" + (trace.remaining - i),
            content: "Chunk " + (trace.remaining - i),
          }));
        }
        if (trace.stored.length || args.pageId !== "p") return [];
        return [
          { id: "a", content: "Page passage" },
          { id: "b", content: "Mask " + token },
        ];
      }
      if (cmd === "store_embeddings") {
        if (window.pauseNextBatch) {
          window.pauseNextBatch = false;
          await new Promise((resolve) => {
            window.finishIndexBatch = resolve;
          });
        }
        trace.stored.push({
          raw: args instanceof ArrayBuffer,
          ...JSON.parse(new TextDecoder().decode(args)),
        });
        if (trace.remaining != null) trace.remaining -= trace.stored.at(-1).rows.length;
        return trace.stored.at(-1).rows.length;
      }
      if (cmd === "retrieve") {
        trace.searches.push(args);
        const local = {
          id: "a",
          spaceId: "s",
          pageId: "p",
          cardId: "note",
          assetId: null,
          content: "Page passage",
        };
        const remote = {
          id: "q1",
          spaceId: "t",
          pageId: "q",
          cardId: "elsewhere",
          assetId: null,
          content: "Remote passage",
        };
        if (trace.remaining != null) {
          const partial = trace.remaining > 0;
          delete trace.remaining;
          return { hits: partial ? [] : [local], partial, fallback: false };
        }
        if (args.query === "Changed dimensions") return { hits: [], partial: true, fallback: true };
        // Even an out-of-scope native hit must not leave the page in the prompt.
        return { hits: args.pageId ? [local, remote] : [remote], partial: false, fallback: false };
      }
      return original(cmd, args, opts);
    };
  }, key);
  const trace = () => page.evaluate(() => window.lumenIPC);
  const panel = page.getByRole("region", { name: "Lumen" });
  const dialog = page.getByRole("dialog");
  const semantic = dialog.getByRole("switch", { name: "Semantic search" });
  const send = async (query, n) => {
    await panel.getByPlaceholder("Ask Lumen…").fill(query);
    await button(panel, "Send").click();
    await panel
      .getByRole("log")
      .getByText("Result " + n, { exact: false })
      .first()
      .waitFor();
    await button(panel, "Send").waitFor();
  };

  await button(page, "Settings").click();
  const language = button(dialog, "简体中文");
  assert.ok(await language.isEnabled());
  assert.equal(await language.getAttribute("lang"), "zh-CN");
  assert.equal(await language.getAttribute("aria-pressed"), "false");
  await dialog.getByLabel("OpenRouter API Key", { exact: true }).fill(key);
  assert.equal(await semantic.getAttribute("aria-checked"), "false");
  await button(dialog, "Close").click();
  await button(page, "Toggle Lumen").click();
  await send("Page only", 1);
  assert.equal(embeddings.length, 0);
  assert.equal((await trace()).pending.length, 0);
  const citation = panel.getByRole("button", { name: /^\[1\] Home \/ Board \/ note/ }).first();
  await citation.waitFor();
  await page.evaluate(() => { window.lumenIPC.mismatch = true; });
  await citation.click();
  await panel.getByText("Source changed or removed", { exact: false }).first().waitFor();
  await page.evaluate(() => { window.lumenIPC.mismatch = false; });

  const upload = async (name, lastByte) => {
    const [picker] = await Promise.all([
      page.waitForEvent("filechooser"),
      button(panel, "Attach file").click(),
    ]);
    await picker.setFiles({
      name,
      mimeType: "application/pdf",
      buffer: Buffer.from([37, 80, 68, 70, 0, lastByte]),
    });
  };
  await upload("scan.pdf", 0);
  await panel
    .getByRole("alert")
    .getByText(/No readable text/)
    .waitFor();
  await upload("brief.PDF", 255);
  await button(panel, "Remove attachment brief.PDF").waitFor();
  assert.deepEqual(
    (await trace()).documents,
    [0, 255].map((last) => ({ raw: true, extension: "pdf", bytes: [37, 80, 68, 70, 0, last] })),
  );

  await button(page, "Settings").click();
  await semantic.click();
  assert.equal(await semantic.getAttribute("aria-checked"), "true");
  await button(dialog, "Close").click();
  await send("Summarize the brief", 2);
  const local = await trace();
  assert.deepEqual(local.stored, [
    {
      raw: true,
      model,
      rows: [
        { id: "a", vector: [0, 0.25] },
        { id: "b", vector: [1, 0.25] },
      ],
    },
  ]);
  assert.ok(local.pending.every((p) => p.pageId === "p" && p.model === model));
  assert.deepEqual(
    local.searches.map((s) => [s.pageId, s.vector]),
    [
      ["p", []],
      ["p", [1, 0]],
    ],
  );
  assert.match(JSON.stringify(requests[1]), /Extracted from PDF/);
  assert.match(JSON.stringify(requests[1]), /Page passage/);
  assert.doesNotMatch(JSON.stringify(requests), /Remote passage|scan\.pdf/);

  await button(panel, "Global").click();
  await send("Search everywhere", 3);
  await panel.getByRole("log").getByText("Semantic search unavailable. Using keywords.").waitFor();
  await button(panel, "[1] Other / Remote / Untitled Card").first().waitFor();
  const result = await trace();
  assert.deepEqual(result.searches.at(-1), { query: "Search everywhere", pageId: null, model, vector: [] });
  assert.ok(result.pending.some((p) => p.pageId === null));
  assert.match(JSON.stringify(requests[2]), /Remote passage/);
  assert.ok(embeddings.some((e) => /^Instruct:.+\nQuery: Summarize the brief$/.test(e.input[0])));
  assert.ok(embeddings.some((e) => e.input[0] === "Page passage"));
  assert.ok(embeddings.every((e) => e.model === model && e.encoding_format === "float"));
  assert.equal(result.messages.length, 6);
  assert.ok(!JSON.stringify([result, embeddings, requests]).includes(key));
  assert.ok(!(await panel.innerText()).includes(key));

  const log = panel.getByRole("log");
  const sendPending = async (count, n) => {
    // Seed the queue at Send, after any background idle timer.
    await button(panel, "Send").evaluate((el, count) => {
      el.addEventListener(
        "click",
        () => {
          window.lumenIPC.remaining = count;
        },
        { once: true },
      );
    }, count);
    const offset = (await trace()).stored.length;
    await send("Inspect pending sources", n);
    return (await trace()).stored.slice(offset).map((batch) => batch.rows.length);
  };
  await button(panel, "Current Page").click();
  await page.evaluate(() => {
    window.pauseNextBatch = true;
  });
  const firstPage = sendPending(25, 4);
  await page.waitForFunction(() => !!window.finishIndexBatch);
  await panel.getByRole("status").filter({ hasText: "OpenRouter · Indexing this page…" }).waitFor();
  await page.evaluate(() => window.finishIndexBatch());
  assert.deepEqual(await firstPage, [16, 9]);
  assert.equal((await trace()).messages.at(-1).citations.partial, false);
  assert.match(JSON.stringify(requests[3]), /Page passage/);
  assert.deepEqual(await sendPending(40, 5), [16, 16]);
  await log.getByText(/Some sources weren’t indexed yet/).waitFor();
  assert.match(requests[4].messages[0].content, /retrieval was incomplete/);
  assert.equal((await trace()).messages.at(-1).citations.partial, true);
  await button(panel, "Global").click();
  assert.deepEqual(await sendPending(25, 6), [16]);
  await send("Changed dimensions", 7);
  const { citations } = (await trace()).messages.at(-1);
  assert.ok(citations.partial && citations.fallback);
  assert.equal(await log.getByText("No matches in this scope").count(), 0);
}
