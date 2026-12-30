import assert from "node:assert/strict";
import { button } from "./lumen.mjs";

export async function testOpenDocuments(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    const trace = window.openedFiles = { stamps: [], refreshed: [], reads: [], unexpected: [] };
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "open_vault_file") return { sizeBytes: 20, modified: "1" };
      if (cmd === "document_stamps") {
        trace.stamps.push(args.ids);
        return { a: { sizeBytes: 20, modified: "2" } };
      }
      if (cmd === "refresh_document") {
        trace.refreshed.push(args);
        return new Promise(resolve => { window.resolveRefresh = resolve; });
      }
      if (cmd === "load_asset_text") {
        trace.reads.push(args.assetId);
        return new TextEncoder().encode(trace.refreshed.length ? "Revised index" : "Original index").buffer;
      }
      if (cmd === "search_cards") return ["media", "duplicate"];
      if (cmd === "save_config") return args.config;
      if (["upsert_card", "pending_chunks", "reindex"].includes(cmd)) trace.unexpected.push(cmd);
      return original(cmd, args, opts);
    };
  });
  const trace = () => page.evaluate(() => window.openedFiles);
  const search = page.getByRole("combobox").first();
  const row = page.locator('[data-media-id="a"]');
  const open = row.getByRole("button", { name: /a\.txt/ });
  const refresh = button(row, "Refresh index");
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await search.fill("index");
  await row.locator("[data-file-matches]").filter({ hasText: "Original" }).waitFor();
  await search.press("Escape");
  await open.click();
  await focus();
  await refresh.waitFor();
  assert.deepEqual((await trace()).stamps, [["a"]]);
  assert.deepEqual((await trace()).refreshed, []);
  await refresh.focus();
  await refresh.press("Enter");
  await page.waitForFunction(() => !!window.resolveRefresh);
  assert.ok(await button(row, "Refreshing…").isDisabled());
  await page.evaluate(() => window.resolveRefresh(true));
  await row.getByText("File changed outside PetalDeck").waitFor({ state: "detached" });
  assert.ok(await open.evaluate(el => document.activeElement === el));
  await focus();
  await page.waitForFunction(() => window.openedFiles.stamps.length === 2);
  assert.equal(await refresh.count(), 0);
  await search.fill("index");
  await row.locator("[data-file-matches]").filter({ hasText: "Revised" }).waitFor();
  assert.deepEqual(await trace(), {
    stamps: [["a"], ["a"]], reads: ["a", "a"], unexpected: [],
    refreshed: [{ assetId: "a", expected: { sizeBytes: 20, modified: "2" } }],
  });
}
