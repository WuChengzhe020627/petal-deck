import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function choose(page, trigger, files, multiple = true) {
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), trigger.click()]);
  assert.equal(picker.isMultiple(), multiple);
  await picker.setFiles(files);
}

export function mediaFixture(data, empty = false) {
  const doc = (id) => ({ id, assetId: id, name: id + ".txt", mimeType: "text/plain", sizeBytes: 20 });
  const card = { ...data.cards.find((c) => c.type === "media"), y: 0, h: 7 };
  const items = empty ? [] : [doc("a"), doc("no-text")];
  data.assets = ["a", "b", "no-text"].map((id) => ({ id, hasText: id !== "no-text" }));
  data.cards = [data.cards[0], { ...card, data: { items } }];
  if (!empty) data.cards.push(
    { ...card, id: "duplicate", pageId: "q", data: { items } },
    { ...card, id: "other", pageId: "q", x: 0, data: { items: [doc("b")] } },
  );
  return data;
}

export async function testAssetSearch(page) {
  const reads = () => page.evaluate(() => window.assetReads ?? []);
  const search = page.getByRole("combobox").first();
  const count = (text) => page.waitForFunction(
    (expected) => document.querySelector('[aria-label="Find on this page"]')?.textContent === expected,
    text,
  );
  await search.fill("no results here");
  await page.waitForTimeout(240);
  assert.deepEqual(await reads(), []);
  await search.fill("needle");
  await count("1 / 512");
  await search.fill("NEEDLE case");
  await count("1 / 512");
  await page.getByRole("option").nth(1).waitFor();
  assert.deepEqual(await reads(), ["a"]);
  await search.press("Shift+Enter");
  await count("512 / 512");
  const snippet = page.locator("[data-file-matches]");
  await snippet.filter({ hasText: "LAST" }).waitFor();
  assert.equal(await snippet.locator('[data-selected="true"]').innerText(), "Needle Case");
  assert.ok((await snippet.innerText()).length < 150);
  await search.press("Enter");
  await count("1 / 512");
  // Press before the attachment worker can return the new set of matches.
  await search.fill("needle c");
  await search.press("Shift+Enter");
  await count("512 / 512");
  // The remote result is ranked by SQLite even while the popup is hidden.
  await search.fill("remote document");
  await search.blur();
  await page.waitForTimeout(240);
  assert.deepEqual(await reads(), ["a"]);
  await search.focus();
  await page.getByRole("option").filter({ hasText: "remote document" }).first().waitFor();
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("heading", { name: "Remote" }).waitFor();
  await count("1 / 1");
  assert.deepEqual(await reads(), ["a", "b"]);
  await search.press("Escape");
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    api.invoke = async (cmd, ...rest) => {
      if (cmd === "reindex") return;
      if (cmd !== "load_asset_text") return original(cmd, ...rest);
      window.assetReads.push(rest[0].assetId);
      return new TextEncoder().encode("remote document changed, remote document").buffer;
    };
  });
  await button(page, "Settings").click();
  await button(page, "Data Folder & Backups").click();
  await button(page, "Re-index Knowledge Base").click();
  await page.getByText("Local index rebuilt").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await search.fill("remote document");
  await count("1 / 2");
  assert.deepEqual(await reads(), ["a", "b", "b"]);
}

export async function testMedia(page) {
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    window.uploads = [];
    api.invoke = async (cmd, body, options) => {
      if (cmd === "open_vault_file") {
        if (body.assetId === "upload-1") throw "private system error";
        window.opened = body.assetId;
        return;
      }
      if (!["store_asset", "store_asset_path"].includes(cmd)) return original(cmd, body, options);
      if (cmd === "store_asset_path" && body.path.endsWith('.py"')) throw "Unsupported file type";
      const meta = cmd === "store_asset_path"
        ? { ...body, originalName: body.path.split("/").pop() }
        : JSON.parse(new TextDecoder().decode(Uint8Array.from(
          atob(options.headers["x-petal-asset"]), (c) => c.charCodeAt(0),
        )));
      const sizeBytes = body.byteLength ?? 0;
      const id = "upload-" + window.uploads.length;
      window.uploads.push({ meta, sizeBytes, binary: body instanceof ArrayBuffer });
      const relPath = id === "upload-1" ? "files/managed.rs" : undefined;
      return { ...meta, id, sizeBytes, mimeType: "text/plain", relPath, hasText: true };
    };
  });
  await button(page, "Edit").click();
  const card = page.locator("[data-card-type=media]");
  const empty = card.getByRole("button", { name: /Drop images/ });
  const file = { name: "研究笔记.rs", mimeType: "application/octet-stream", buffer: Buffer.alloc(1024 * 1024, 65) };
  await choose(page, empty, [file, { ...file, name: "two.txt", buffer: Buffer.from("OK") }]);
  const renamed = card.getByText("two.txt", { exact: true });
  assert.equal(await renamed.evaluate(el => el.closest("button").getAttribute("aria-description")), "Open in text editor");
  const first = (await page.evaluate(() => window.uploads))[0];
  assert.deepEqual(first, {
    meta: { spaceId: "s", pageId: "p", cardId: "media", originalName: file.name },
    sizeBytes: file.buffer.length,
    binary: true,
  });
  await card.getByText(file.name).click();
  assert.equal(await page.evaluate(() => window.opened), "upload-0");
  await choose(page, button(card, "Add files"), [file]);
  await card.getByText(file.name).nth(1).waitFor();
  await card.getByText("two.txt").click();
  await card.getByText("Can’t open this file").waitFor();
  await button(card, "Paste a file path").click();
  const field = card.getByPlaceholder("Paste a file path");
  await field.fill("/Users/test/pasted.txt");
  await field.press("Enter");
  await card.getByText("pasted.txt").waitFor();
  assert.equal(await card.getByRole("status").count(), 0);
  const deliver = (kind, name, at = card.locator('[tabindex="0"]').first()) => at.evaluate((target, [type, name]) => {
    const dt = new DataTransfer();
    dt.items.add(new File(["sample"], name, { type: "text/plain" }));
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, type === "paste" ? "clipboardData" : "dataTransfer", { value: dt });
    target.dispatchEvent(event);
  }, [kind, name]);
  await deliver("paste", "clipboard.md");
  await card.getByText("clipboard.md").waitFor();
  await deliver("drop", "blocked.pdf.exe");
  await card.getByText("Unsupported file type (.exe)").waitFor();
  await button(card, "Paste a file path").click();
  await field.fill('"C:\\private\\资料 源码.py"');
  await field.press("Enter");
  await card.getByText("Unsupported file type (.py)").waitFor();
  assert.doesNotMatch(await card.innerText(), /private/);
  assert.equal(await page.evaluate(() => window.uploads.length), 5);
  await button(card, "Dismiss").click();
  await card.getByRole("status").waitFor({ state: "hidden" });
  const anchor = card.locator('[data-media-id="upload-1"]');
  await choose(page, button(anchor, "Insert files before this item"), ["first.txt", "second.txt"].map(name => ({
    name, mimeType: "text/plain", buffer: Buffer.from(name),
  })));
  await card.getByText("second.txt").waitFor();
  const inserted = await page.evaluate(() => window.uploads.slice(5));
  assert.deepEqual(inserted.map(write => [write.meta.beforeItemId, write.binary]),
    [["upload-1", true], ["upload-1", true]]);
  assert.deepEqual(await card.locator("[data-media-id]").evaluateAll(elements =>
    elements.slice(0, 4).map(el => el.dataset.mediaId)), ["upload-0", "upload-5", "upload-6", "upload-1"]);
  const target = anchor.locator("[data-find-text]");
  await deliver("drop", "dropped.txt", target);
  await card.getByText("dropped.txt").waitFor();
  await deliver("paste", "pasted-before.md", target);
  await card.getByText("pasted-before.md").waitFor();
  assert.deepEqual(await page.evaluate(() => window.uploads.slice(7).map(write => write.meta.beforeItemId)),
    ["upload-1", "upload-1"]);
  assert.deepEqual(await card.locator("[data-media-id]").evaluateAll(elements =>
    elements.slice(2, 6).map(el => el.dataset.mediaId)), ["upload-6", "upload-7", "upload-8", "upload-1"]);
  await button(page, "Done").click();
  assert.ok(await card.locator('input[type="file"]').isDisabled());
  await button(card.locator('[data-media-id="upload-0"]'), "Open in text editor").hover();
  await page.getByRole("tooltip").getByText("Open in text editor").waitFor();
}

export async function testMediaFeedback(page) {
  await page.setViewportSize({ width: 980, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    api.invoke = async (cmd, args, options) => {
      if (cmd !== "store_asset") return original(cmd, args, options);
      await new Promise(resolve => setTimeout(resolve, 65));
      throw "Cannot attach application data";
    };
  });
  await button(page, "Edit").click();
  const card = page.locator("[data-card-type=media]");
  const path = button(card, "Paste a file path");
  await path.waitFor();
  const frames = await card.locator("input[type=file]").evaluate(async input => {
    const root = input.parentElement;
    const gallery = root.querySelector(":scope > .petal-scroll");
    const files = new DataTransfer();
    for (const name of ["demo.txt", "demo.py", "ignored.py"]) files.items.add(new File(["sample"], name));
    root.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: files }));
    const heights = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      heights.push(gallery.getBoundingClientRect().top - root.getBoundingClientRect().top);
    } while (performance.now() - start < 650);
    return heights;
  });
  const status = card.getByRole("status");
  assert.match(await status.innerText(), /Skipped 3 of 3.*Choose a file outside/s);
  const final = frames.at(-1);
  assert.ok(final > 40 && frames.some(h => h > final * 0.45 && h < final * 0.9), JSON.stringify(frames));
  await path.click();
  await card.getByPlaceholder("Paste a file path").waitFor();
  await status.waitFor({ state: "hidden" });
  await card.getByPlaceholder("Paste a file path").press("Escape");
  assert.equal(await card.locator("[data-media-id]").count(), 2);
}

export async function testBrowserMedia(page) {
  await button(page, "Edit").click();
  const card = page.locator("[data-card-type=media]");
  await choose(page, card.getByRole("button", { name: /Drop images/ }), [{
    name: "example.TS",
    mimeType: "video/mp2t",
    buffer: Buffer.from("First 読書\n\tNOTE, second 読書 note"),
  }]);
  await card.getByText("example.TS").waitFor();
  const insert = button(card, "Insert files before this item");
  await choose(page, insert, ["α.md", "script.PY", "β.md"].map(name => ({ name, mimeType: "text/markdown", buffer: Buffer.from(name) })));
  await card.getByText("β.md").waitFor();
  await card.getByText("Skipped 1 of 3. Unsupported file type (.py)").waitFor();
  const order = () => card.locator("[data-media-id] [data-find-text]").allTextContents();
  assert.deepEqual(await order(), ["α.md", "β.md", "example.TS"]);
  await button(page, "Done").click();
  await button(card, "Dismiss").press("Enter");
  await card.getByRole("status").waitFor({ state: "hidden" });
  assert.equal(await button(card, "Download file").count(), 3);
  await page.reload();
  await card.getByText("example.TS").waitFor();
  assert.deepEqual(await order(), ["α.md", "β.md", "example.TS"]);
  await page.getByRole("combobox").first().fill("読書 note");
  await page.locator('[data-file-matches="2"]').waitFor();
  assert.equal(await page.locator(".petal-file-hit").count(), 2);
  assert.equal(await page.locator("[title],select,datalist").count(), 0);
}

export async function testMediaRemoval(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const board = JSON.parse(localStorage.getItem(key));
    const card = board.cards.find(c => c.id === "media");
    const [doc] = card.data.items;
    card.y = 0;
    card.w = 3;
    board.cards = [board.cards[0], card];
    card.data.items = [
      { id: "image", name: "画廊 01.png", mimeType: "image/png", sizeBytes: 0,
        previewUrl: document.createElement("canvas").toDataURL() },
      doc, { ...doc, id: "copy", custom: "preserve" },
    ];
    localStorage.setItem(key, JSON.stringify(board));
  });
  await page.reload();
  const card = page.locator('[data-card-id="media"]');
  const row = id => card.locator(`[data-media-id="${id}"]`);
  const trash = id => button(row(id), "Remove");
  const dialog = page.getByRole("alertdialog");
  const cancel = button(dialog, "Cancel");
  const confirm = button(dialog, "Remove");
  const focused = target => target.evaluate(el => el === document.activeElement);
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards.find(c => c.id === "media").data.items);
  const initial = await snapshot();
  await button(page, "Edit").click();
  await trash("image").dblclick();
  assert.equal(await dialog.count(), 0);
  assert.ok(await focused(trash("image")));
  await trash("image").click();
  await dialog.getByText(/画廊 01\.png/).waitFor();
  await dialog.getByText("The original stays. Removing the last reference deletes the vault copy.").waitFor();
  assert.equal(await dialog.getAttribute("aria-describedby"), await dialog.getByText(/The original stays/).getAttribute("id"));
  assert.ok(await focused(cancel));
  await page.keyboard.press("Escape");
  assert.ok(await focused(trash("image")));
  assert.equal(await dialog.count(), 0);
  // Reopen during the previous fade. Enter on the default button is safe.
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  assert.ok(await focused(cancel));
  await page.keyboard.press("Enter");
  assert.ok(await focused(trash("image")));
  await trash("file").click();
  await dialog.getByText(/example\.txt/).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await dialog.waitFor({ state: "hidden" });
  await trash("file").click();
  await button(page, "Done").click();
  assert.equal(await dialog.count(), 0);
  assert.deepEqual(await snapshot(), initial);

  await button(page, "Edit").click();
  await trash("image").click();
  for (const control of [cancel, confirm]) {
    assert.ok(await control.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), "the complete confirmation is reachable without scrolling");
  }
  await row("image").evaluate(el => {
    window.fileExit = [];
    const sample = () => {
      if (!el.isConnected) return;
      if (el.inert && !el.hasAttribute("data-media-id") && el.hasAttribute("data-find-ignore")) {
        window.fileExit.push(Number(getComputedStyle(el).opacity));
      }
      requestAnimationFrame(sample);
    };
    sample();
  });
  await confirm.click();
  await card.locator("img").waitFor({ state: "detached" });
  assert.ok(await page.evaluate(() => window.fileExit.some(alpha => alpha > 0 && alpha < 1)),
    "the last image in its group fades and stops accepting input");
  assert.ok(await focused(row("file").locator("button").first()));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await trash("file").click();
  await page.keyboard.press("Tab");
  assert.ok(await focused(confirm));
  await page.keyboard.press("Enter");
  await row("file").waitFor({ state: "detached" });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .cards.find(c => c.id === "media").data.items.length === 1);
  await page.reload();
  await row("copy").waitFor();
  assert.deepEqual(await snapshot(), [initial[2]]);
}

export async function testZipPicker(page) {
  await page.evaluate(() => {
    // The HTML fallback still handles small ZIP drops and platforms without
    // a native picker. macOS and Windows selection is covered separately.
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "linux" };
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    api.invoke = async (cmd, body, options) => {
      if (cmd === "list_backups") return [];
      if (cmd === "import_vault_bytes") {
        window.restored = Array.from(new Uint8Array(body));
        return;
      }
      return original(cmd, body, options);
    };
  });
  await button(page, "Settings").click();
  await button(page, "Data Folder & Backups").click();
  await button(page, "Import Vault (.zip)").click();
  const dialog = page.getByRole("dialog");
  const input = dialog.locator('input[type="file"]');
  assert.equal(await input.getAttribute("accept"), ".zip");
  const path = dialog.getByPlaceholder(/Drop a ZIP/);
  const confirm = dialog.getByRole("alert");
  await path.fill("/mock/研究 归档.zip");
  // WebKit may clear isComposing before dispatching the candidate-selection key.
  for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
    await path.dispatchEvent("keydown", { key: "Enter", ...ime });
    assert.equal(await confirm.count(), 0);
    assert.ok(await path.evaluate(el => document.activeElement === el));
  }
  await path.press("Enter");
  await button(confirm, "Cancel").waitFor();
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  assert.equal(await path.inputValue(), "/mock/研究 归档.zip");
  assert.equal(await page.evaluate(() => window.restored), undefined);
  await path.fill("");
  await input.evaluate((input) => {
    const dt = new DataTransfer();
    const big = new File([], "large.zip");
    Object.defineProperty(big, "size", { value: 256 * 1024 * 1024 + 1 });
    dt.items.add(big);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await dialog.getByText(/over 256 MiB/).waitFor();
  assert.ok(await button(dialog, "Restore vault").isDisabled());
  const zip = { name: "vault.ZIP", mimeType: "application/zip", buffer: Buffer.from([80, 75, 3, 4]) };
  await choose(page, button(dialog, "Choose ZIP"), zip, false);
  assert.equal(await dialog.getByPlaceholder(/Drop a ZIP/).inputValue(), zip.name);
  await button(dialog, "Restore vault").click();
  assert.equal(await page.evaluate(() => window.restored), undefined);
  await button(dialog.getByRole("alert"), "Restore vault").click();
  await dialog.getByText("Vault restored").waitFor();
  assert.deepEqual(await page.evaluate(() => window.restored), [...zip.buffer]);
}
