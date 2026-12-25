import assert from "node:assert/strict";
import { ask, button, snapshot, start } from "./lumen.mjs";

export async function testStreamMarkdown(page) {
  await start(page);
  await ask(page, "文本");
  const log = page.getByRole("log");
  const reply = log.locator(".petal-markdown").last();
  const packet = (data, end = false) =>
    page.evaluate(([part, done]) => window.sendPart(part, done), [data, end]);
  const delta = (text) => packet(JSON.stringify(text).slice(1, -1));
  const finish = async (end) => {
    await packet(end, true);
    await button(page, "Stop streaming").waitFor({ state: "hidden" });
  };

  await packet('{"answer":"');
  await delta("## Report\n\n**First");
  await reply.locator("strong", { hasText: "First" }).waitFor();
  await reply.evaluate((root) => {
    // Sample every commit, including frames where a split separator or a
    // partial formula might otherwise flash as unformatted source.
    const observer = new MutationObserver(() => {
      if (
        /\| Left|City \||\\frac|\$\$|\$5/.test(
          [...root.children]
            .filter((el) => !el.classList.contains("petal-math"))
            .map((el) => el.textContent)
            .join(""),
        )
      )
        root.dataset.flashed = "yes";
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
  });
  const heading = await reply.locator("h2").elementHandle();
  const top = await heading.evaluate((node) => node.offsetTop);
  await delta("** [1]\n\n- One\n- Two\n\n| Left | Right |\n|---|");
  await reply.locator("li", { hasText: "Two" }).waitFor();
  await delta("---|\n| A | B |\n");
  await reply.locator("td", { hasText: "B" }).waitFor();
  const firstCell = await reply.locator("th").first().elementHandle();
  const width = await firstCell.evaluate((node) => node.offsetWidth);
  await delta(
    "| Longer value | 2 |\n\nCity | Count\n--- | ---\nParis | 3\n\nInline $5 + x^2$\n\n$$\n\\frac{1}{",
  );
  await reply.locator("td", { hasText: "Paris" }).waitFor();
  await reply.locator("[data-petal-math=inline] .katex").waitFor();
  assert.equal(await reply.locator("[data-petal-math=block]").count(), 0);
  assert.doesNotMatch(await reply.textContent(), /\\frac|\$\$/);
  await delta("2}\n$$\n\n```js\narray[2]\n```");
  await reply.locator("pre > code", { hasText: "array[2]" }).waitFor();
  await reply.locator("[data-petal-math=block] .katex").waitFor();
  await delta("\n\n1. First\n\n2");
  await reply.locator("ol li").first().waitFor();
  await delta(". Second\n\nCost $100 USD today");
  await reply.getByText("Cost $100 USD today", { exact: true }).waitFor();
  assert.equal(await reply.locator("ol").count(), 1);
  assert.equal(await reply.locator("ol li").count(), 2);
  await finish('","operations":[]}');
  await reply.getByRole("button", { name: /^\[1\]/ }).waitFor();
  assert.equal(await reply.getAttribute("data-flashed"), null);
  // DOM identity, not just the rendered string, matters for scrolling and
  // selection. Check through both incremental reflow and the first commit.
  assert.equal(await heading.evaluate((node) => node.isConnected && node.offsetTop), top);
  assert.equal(await firstCell.evaluate((node) => node.isConnected && node.offsetWidth), width);
  assert.equal((await snapshot(page)).chat.messages.at(-1).citations.sources.length, 1);

  await ask(page, "文本");
  await packet('```json\n{"answer":"Code `[1]` and $x[2]$');
  await reply.locator("code", { hasText: "[1]" }).waitFor();
  await finish('","operations":[]}\n```');
  assert.deepEqual((await snapshot(page)).chat.messages.at(-1).citations.sources, []);

  // Non-JSON providers can still return an ordinary fenced code snippet.
  await ask(page, "文本");
  await packet('```html\n<img src="x"> [1]');
  await reply.locator("pre > code", { hasText: "<img" }).waitFor();
  await finish("\n```");
  assert.equal(await reply.locator("pre > code").textContent(), '<img src="x"> [1]');
  assert.equal(await reply.locator("img, button").count(), 0);

  await ask(page, "文本");
  await packet('{"answer":"Keep **this**. $x^');
  await reply.locator("strong", { hasText: "this" }).waitFor();
  await button(page, "Stop streaming").click();
  await log.getByText("Stopped", { exact: true }).waitFor();
  assert.equal((await snapshot(page)).chat.messages.at(-1).content, "Keep **this**. $x^");
}
