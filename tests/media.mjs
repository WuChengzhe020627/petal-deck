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
  await button(page, "Data Folder").click();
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
        window.opened = body.assetId;
        return;
      }
      if (!["store_asset", "store_asset_path"].includes(cmd)) return original(cmd, body, options);
      const meta = cmd === "store_asset_path"
        ? { ...body, originalName: body.path.split("/").pop() }
        : JSON.parse(new TextDecoder().decode(Uint8Array.from(
          atob(options.headers["x-petal-asset"]), (c) => c.charCodeAt(0),
        )));
      const sizeBytes = body.byteLength ?? 0;
      const id = "upload-" + window.uploads.length;
      window.uploads.push({ meta, sizeBytes, binary: body instanceof ArrayBuffer });
      return { ...meta, id, sizeBytes, mimeType: "text/plain", hasText: true };
    };
  });
  await button(page, "Edit").click();
  const card = page.locator("[data-card-type=media]");
  const empty = card.getByRole("button", { name: /Drop images/ });
  const file = { name: "研究笔记.rs", mimeType: "application/octet-stream", buffer: Buffer.alloc(1024 * 1024, 65) };
  await choose(page, empty, [file, { ...file, name: "two.txt", buffer: Buffer.from("OK") }]);
  await card.getByText("two.txt").waitFor();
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
  await button(card, "Paste a file path").click();
  const field = card.getByPlaceholder("Paste a file path");
  await field.fill("/Users/test/pasted.txt");
  await field.press("Enter");
  await card.getByText("pasted.txt").waitFor();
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
  await card.getByText("Couldn’t add a file").waitFor();
  assert.equal(await page.evaluate(() => window.uploads.length), 5);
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
  await choose(page, insert, ["α.md", "β.md"].map(name => ({ name, mimeType: "text/markdown", buffer: Buffer.from(name) })));
  await card.getByText("β.md").waitFor();
  const order = () => card.locator("[data-media-id] [data-find-text]").allTextContents();
  assert.deepEqual(await order(), ["α.md", "β.md", "example.TS"]);
  await button(page, "Done").click();
  await page.reload();
  await card.getByText("example.TS").waitFor();
  assert.deepEqual(await order(), ["α.md", "β.md", "example.TS"]);
  await page.getByRole("combobox").first().fill("読書 note");
  await page.locator('[data-file-matches="2"]').waitFor();
  assert.equal(await page.locator(".petal-file-hit").count(), 2);
  assert.equal(await page.locator("[title],select,datalist").count(), 0);
}

export async function testZipPicker(page) {
  await page.evaluate(() => {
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
  await button(page, "Data Folder").click();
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
  await dialog.getByText(/over 256 MB/).waitFor();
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
