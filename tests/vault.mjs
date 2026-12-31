import assert from "node:assert/strict";

const button = (root, name) => root.getByRole("button", { name, exact: true });

export async function testNativeVault(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "macos" };
    const api = window.__TAURI_INTERNALS__;
    const original = api.invoke;
    window.backupCalls = [];
    let selected = false;
    let missing = true;
    api.invoke = async (cmd, args, opts) => {
      if (cmd === "list_backups") return ["PetalDeck-demo.zip"];
      if (cmd === "export_vault") {
        if (missing) {
          missing = false;
          throw "missing-asset:" + JSON.stringify({ page: "合同", card: "报价", name: "图表 一.pdf" });
        }
        return "PetalDeck-demo.zip";
      }
      if (cmd === "pick_vault") {
        window.backupCalls.push(cmd);
        if (selected) return "/mock/资料 备份.ZIP";
        selected = true;
        return null;
      }
      if (["import_vault", "import_vault_bytes", "reveal_backup"].includes(cmd)) {
        window.backupCalls.push([cmd, args]);
        return;
      }
      return original(cmd, args, opts);
    };
  });
  const trace = () => page.evaluate(() => window.backupCalls);
  await button(page, "Settings").click();
  const dialog = page.getByRole("dialog");
  await button(dialog, "Data Folder & Backups").click();
  const warning = "This clears all cached vectors. Rebuilding them may incur charges.";
  const rebuild = button(dialog, "Re-index Knowledge Base");
  assert.equal(await rebuild.getAttribute("aria-description"), warning);
  // The drawer follows its lower edge while opening. Hover after the
  // automatic scroll so the pointer stays over the action in WebKit.
  await page.waitForFunction(() => {
    const drawer = document.querySelector(".petal-storage-drawer");
    return drawer?.style.gridTemplateRows === "1fr" &&
      drawer.getBoundingClientRect().bottom <= drawer.closest(".petal-scroll").getBoundingClientRect().bottom;
  });
  await rebuild.hover();
  await page.getByRole("tooltip").getByText(warning).waitFor();
  await button(dialog, "Export Vault (.zip)").click();
  await dialog.getByText("Backup stopped. Missing file — 合同 › 报价 › 图表 一.pdf").waitFor();
  assert.equal(await button(dialog, "Show in folder").count(), 0);
  await button(dialog, "Export Vault (.zip)").click();
  await dialog.getByText("Saved to backups/PetalDeck-demo.zip").waitFor();
  await dialog.getByText("Keep a copy outside the app’s data folder.").waitFor();
  await button(dialog, "Show in folder").click();
  const reveal = ["reveal_backup", { name: "PetalDeck-demo.zip" }];
  assert.deepEqual(await trace(), [reveal]);
  await button(dialog, "Import Vault (.zip)").click();
  const path = dialog.getByPlaceholder(/Drop a ZIP/);
  await path.fill("/mock/existing.zip");
  const pick = button(dialog, "Choose ZIP");
  await pick.click();
  await page.waitForFunction(() => document.activeElement?.textContent === "Choose ZIP");
  assert.equal(await path.inputValue(), "/mock/existing.zip");
  await path.evaluate(el => {
    const dt = new DataTransfer();
    const big = new File([], "large.zip");
    Object.defineProperty(big, "size", { value: 256 * 1024 * 1024 + 1 });
    dt.items.add(big);
    el.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: dt }));
  });
  await dialog.getByText(/over 256 MiB, use Choose ZIP/).waitFor();
  assert.ok(await button(dialog, "Restore vault").isDisabled());
  await page.evaluate(() => { window.__TAURI_OS_PLUGIN_INTERNALS__.platform = "windows"; });
  await pick.click();
  await page.waitForFunction(() => document.activeElement?.textContent === "Choose ZIP");
  assert.equal(await path.inputValue(), "/mock/资料 备份.ZIP");
  const longPath = "D:\\资料\\" + "项目 A\\旧备份\\".repeat(30) + "本周资料 27.ZIP";
  await path.fill(longPath);
  await path.press("Enter");
  const warningPath = dialog.getByRole("alert").getByText(longPath, { exact: true });
  await warningPath.waitFor();
  const bounds = await warningPath.evaluate(el => ({
    bottom: el.scrollHeight - el.scrollTop - el.clientHeight,
    overflow: el.scrollWidth - el.clientWidth,
  }));
  assert.deepEqual(bounds, { bottom: 0, overflow: 0 });
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Cancel");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await warningPath.evaluate(el => document.activeElement === el));
  await page.keyboard.press("PageUp");
  await page.waitForFunction(() => {
    const path = document.activeElement;
    return path.scrollTop < path.scrollHeight - path.clientHeight;
  });
  await page.keyboard.press("Escape");
  assert.equal(await path.inputValue(), longPath);
  await path.fill("/mock/资料 备份.ZIP");
  await button(dialog, "Restore vault").click();
  await dialog.getByRole("alert").getByText(warning).waitFor();
  await button(dialog.getByRole("alert"), "Cancel").click();
  assert.deepEqual(await trace(), [reveal, "pick_vault", "pick_vault"]);
  await button(dialog, "Restore vault").click();
  await button(dialog.getByRole("alert"), "Restore vault").click();
  await dialog.getByText("Vault restored").waitFor();
  assert.deepEqual(await trace(), [reveal, "pick_vault", "pick_vault", ["import_vault", { path: "/mock/资料 备份.ZIP" }]]);
}
