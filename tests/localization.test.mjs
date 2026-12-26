import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("English and Simplified Chinese have the same keys and placeholders", async () => {
  const vite = await createServer({
    // Node runs the locale and staging suites in parallel. Vite publishes
    // prebundles by renaming a directory, which needs an exclusive destination.
    cacheDir: "node_modules/.vite-localization-test",
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { dictionary, translate } = await vite.ssrLoadModule("/src/i18n/index.ts");
    const en = dictionary("en");
    const zh = dictionary("zh-CN");
    const slots = value => (value.match(/\{\w+\}/g) ?? []).sort();
    function compare(a, b, path) {
      assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), path);
      for (const [key, value] of Object.entries(a)) {
        const full = path ? path + "." + key : key;
        if (typeof value !== "string") compare(value, b[key], full);
        else {
          assert.ok(b[key].trim(), full);
          assert.deepEqual(slots(value), slots(b[key]), full);
          assert.equal(translate("unknown", full), value);
        }
      }
    }
    compare(en, zh, "");
    for (const locale of [en, zh]) {
      assert.equal(locale.settings.languageEnglish, "English");
      assert.equal(locale.settings.languageChinese, "简体中文");
    }
    assert.equal(translate("zh-CN", "staging.removed", { item: "第 2 行" }), "删除第 2 行");
    const label = "$& / $` / $' / {target}";
    assert.equal(translate("en", "flowchartCard.connection", { source: label, target: "End" }),
      `From ${label} to End`);
  } finally {
    await vite.close();
  }
});
