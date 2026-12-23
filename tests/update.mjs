import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });

export async function testUpdater(page) {
  // Install only the in-page IPC boundary. Never contact a release endpoint,
  // run an installer, generate credentials or touch a real data directory.
  await page.addInitScript(() => {
    const downloads = (window.downloads = []);
    const attempts = (window.attempts = []);
    const writes = (window.writes = []);
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "windows" };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: () => 1,
      unregisterCallback() {},
      invoke: async (cmd, args) => {
        if (cmd === "load_workspace") {
          return {
            spaces: [{ id: "s", name: "Home", accent: "rose" }],
            pages: [{ id: "p", spaceId: "s", title: "Board" }],
            cards: [{
              id: "n", pageId: "p", title: "Notes", showTitle: true, type: "note",
              data: { html: "<p>Welcome</p>" }, tint: "white", x: 0, y: 0, w: 6, h: 18,
              createdAt: 1, updatedAt: 1,
            }],
            config: {}, assets: [], dataDir: "/mock",
          };
        }
        if (cmd === "check_update") return true;
        if (cmd === "download_update") {
          const { request, progress } = args;
          return new Promise((resolve, reject) => {
            downloads.push({ request, progress, resolve, reject });
            progress.onmessage({ phase: "downloading", downloaded: 42, total: 100 });
          });
        }
        if (cmd === "cancel_update") {
          downloads.find((d) => d.request === args.request).resolve(false);
          return;
        }
        if (cmd === "install_update") {
          attempts.push(args.request);
          if (attempts.length === 1) throw new Error("Mock installer busy");
          return;
        }
        if (cmd === "chat_sessions") return [];
        if (cmd === "save_config") return args.config;
        if (cmd === "upsert_card") {
          if (window.rejectWrites) throw new Error("Mock disk full");
          if (window.pauseWrite) await new Promise((done) => { window.commit = done; });
          writes.push(args.card.data.html);
          return args.card;
        }
        if (cmd.startsWith("plugin:")) return 1;
        throw new Error(cmd);
      },
    };
  });
  await page.reload();
  const available = button(page, "Update available");
  const restart = button(page, "Restart to update");
  const progress = page.getByRole("progressbar");
  const note = page.locator(".petal-prosemirror").first();
  const attempts = () => page.evaluate(() => window.attempts);

  await available.click();
  await page.getByRole("progressbar", { name: "Downloading 42%" }).waitFor();
  assert.equal(await progress.getAttribute("aria-valuenow"), "42");
  await button(page, "Edit").click();
  await note.click();
  await page.keyboard.insertText("During download ");
  await page.waitForFunction(() => window.writes.some((html) => html.includes("During download")));
  await button(page, "Cancel download").click();
  await available.waitFor();

  // A buffered message from the canceled transfer cannot revive its progress.
  await page.evaluate(() => window.downloads[0].progress.onmessage({ phase: "verifying" }));
  await available.click();
  await progress.waitFor();
  await page.evaluate(() => {
    window.downloads[1].progress.onmessage({ phase: "downloading", downloaded: 1200000, total: null });
  });
  await page.getByRole("progressbar", { name: "Downloading 1.2 MB" }).waitFor();
  assert.equal(await progress.getAttribute("aria-valuenow"), null);
  await page.evaluate(() => window.downloads[1].progress.onmessage({ phase: "verifying" }));
  await page.getByRole("status").filter({ hasText: "Verifying" }).waitFor();
  assert.equal(await restart.count(), 0);
  await page.evaluate(() => window.downloads[1].reject(new Error("Mock signature rejection")));
  await button(page, "Retry download").click();
  await progress.waitFor();
  await page.evaluate(() => window.downloads[2].resolve(true));
  await restart.waitFor();
  assert.deepEqual(await attempts(), []);

  // A collapsed panel can still contain unsent work.
  await button(page, "Toggle Lumen").click();
  const draft = page.getByPlaceholder("Ask Lumen…");
  await draft.fill("Keep this for later");
  await button(page, "Toggle Lumen").click();
  await restart.click();
  await page.getByRole("alert").filter({ hasText: "Lumen drafts" }).waitFor();
  assert.deepEqual(await attempts(), []);
  await button(page, "Toggle Lumen").click();
  assert.equal(await draft.inputValue(), "Keep this for later");
  await draft.fill("");

  // Restart drains debounced edits. Retrying a save cannot silently install.
  await page.evaluate(() => { window.rejectWrites = true; });
  await note.click();
  await page.keyboard.insertText("Uncommitted ");
  await restart.click();
  const retry = button(page, "Retry");
  await retry.waitFor();
  assert.deepEqual(await attempts(), []);
  await page.evaluate(() => { window.rejectWrites = false; window.pauseWrite = true; });
  await retry.click();
  await page.waitForFunction(() => !!window.commit);
  await restart.click();
  await page.getByRole("status").filter({ hasText: "Saving" }).waitFor();
  assert.deepEqual(await attempts(), []);
  await page.evaluate(() => window.commit());
  const retryInstall = button(page, "Retry update");
  await retryInstall.waitFor();
  assert.match(await page.evaluate(() => window.writes.at(-1)), /Uncommitted/);
  const id = await page.evaluate(() => window.downloads[2].request);
  assert.deepEqual(await attempts(), [id]);
  await retryInstall.click();
  await retryInstall.waitFor({ state: "detached" });
  assert.deepEqual(await attempts(), [id, id]);
  assert.equal(await page.evaluate(() => window.downloads.length), 3);
}
