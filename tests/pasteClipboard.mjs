import assert from "node:assert/strict";
import { button, snapshot } from "./lumen.mjs";

const source = [
  "## Budget", "", "**Cost** $x^2$", "", "- Tea", "- Milk", "",
  "| Item | Amount |", "| --- | --- |", "| Sugar | \\(y+1\\) |", "",
  "$$", "\\frac{1}{2}", "$$",
].join("\r\n");

// Keep OS clipboard contents private, including the native paste shortcut.
async function paste(note, plain, html = "", literal = false) {
  return note.evaluate((el, values) => {
    const data = new DataTransfer();
    data.setData("text/plain", values.plain);
    if (values.html) data.setData("text/html", values.html);
    const shortcut = type => el.dispatchEvent(new KeyboardEvent(type, {
      bubbles: true, cancelable: true, ctrlKey: true, shiftKey: true, key: "V", code: "KeyV",
    }));
    if (values.literal) shortcut("keydown");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    el.dispatchEvent(event);
    if (values.literal) shortcut("keyup");
    return event.defaultPrevented;
  }, { plain, html, literal });
}

export async function testPasteClipboard(page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const note = snap.cards.find(c => c.type === "note");
    snap.cards = [{ ...note, w: 12, h: 32, data: { html: "<p></p>" } }];
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await page.reload();
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  const formulas = () => note.locator(".katex annotation").allTextContents();
  const undo = async () => {
    await page.keyboard.press("ControlOrMeta+z");
    assert.equal(await note.textContent(), "", "Undo must remove the entire paste in one step");
  };
  const markdown = async () => {
    assert.deepEqual(await note.locator("h2, strong, li, th").allTextContents(),
      ["Budget", "Cost", "Tea", "Milk", "Item", "Amount"]);
    assert.equal(await note.locator("td").first().textContent(), "Sugar");
    assert.equal(await note.locator('td [data-petal-math="inline"]').count(), 1);
    assert.equal(await note.locator('[data-petal-math="block"]').count(), 1);
    assert.deepEqual(await formulas(), ["x^2", "y+1", "\\frac{1}{2}"]);
  };
  await button(page, "Edit").click();
  await note.locator("p").click();
  assert.ok(await paste(note, source));
  await markdown();
  await undo();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await markdown();
  await undo();

  // A plain paragraph with prices should use the editor's ordinary text path.
  const ordinary = "Cost $5 and $10";
  await paste(note, ordinary);
  assert.equal(await note.textContent(), ordinary);
  assert.deepEqual(await formulas(), []);
  await undo();
  assert.ok(await paste(note, source, "<p><strong>Alternate</strong></p>", true));
  assert.equal(await note.locator("strong, h2, table, .katex").count(), 0);
  assert.deepEqual(await note.locator(":scope > p").allTextContents(), source.split("\r\n"));
  await undo();

  // A browser selection contains two visual representations of the same
  // equation and may carry unrelated HTML. Save just the editable TeX.
  const outbound = [];
  await page.route("https://invalid.example/**", route => {
    outbound.push(route.request().url());
    return route.abort();
  });
  const html = [
    "<p>Area <span class='katex'><span class='katex-mathml'>",
    "<math><semantics><mi>visual</mi><annotation encoding='application/x-tex'>r^2</annotation>",
    "</semantics></math></span><span class='katex-html'>duplicate</span></span></p>",
    "<table><tr><th>Unit</th><th>Value</th></tr><tr><td>Rate</td><td>$z+2$</td></tr></table>",
    "<span class='katex-display'><span class='katex'><math><semantics>",
    "<annotation encoding='application/x-tex'>f(x)</annotation></semantics></math></span></span>",
    "<img src='https://invalid.example/image'><script>window.clipboardAttack = true</script>",
  ].join("");
  assert.ok(await paste(note, "Area visual duplicate Unit Value Rate z+2", html));
  assert.deepEqual(await note.locator("th").allTextContents(), ["Unit", "Value"]);
  assert.deepEqual(await formulas(), ["r^2", "z+2", "f(x)"]);
  assert.equal(await note.locator('[data-petal-math="block"] .katex annotation').textContent(), "f(x)");
  assert.doesNotMatch(await note.textContent(), /visual|duplicate/);
  assert.equal(await note.locator("script, img[src]").count(), 0);
  assert.equal(await page.evaluate(() => window.clipboardAttack), undefined);
  assert.deepEqual(outbound, []);
  await undo();

  await page.evaluate(value => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { readText: async () => value },
    });
  }, source);
  await note.locator("p").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Paste", exact: true }).click();
  await markdown();
  await button(page, "Done").click();
  await page.waitForFunction(() => {
    const html = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards[0].data.html;
    return html.includes("Budget") && html.includes("<table") && html.includes("\\frac{1}{2}");
  });
  const saved = (await snapshot(page)).cards[0].data.html;
  assert.doesNotMatch(saved, /katex|script|invalid\.example/);
  assert.equal((saved.match(/data-petal-math=/g) ?? []).length, 3);
  await page.reload();
  await note.locator("table").waitFor();
  await markdown();
}
