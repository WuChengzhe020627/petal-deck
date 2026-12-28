import assert from "node:assert/strict";
import { button, editor, snapshot } from "./lumen.mjs";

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

export async function testSafeClipboard(page) {
  await page.setViewportSize({ width: 1380, height: 880 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    window.readValue = "";
    window.writeMode = "deny";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: async () => window.readValue,
        writeText: async text => {
          if (window.writeMode === "deny") throw new Error("Private details must never appear");
          if (window.writeMode === "slow") await new Promise(r => { window.acceptCut = r; });
          window.lastCopy = text;
        },
      },
    });
  });
  const menu = page.locator("[data-clipboard-menu]:not([inert])");
  const action = name => menu.getByRole("menuitem", { name, exact: true });
  const draft = editor(page);
  const context = (control, start = 0, end = 4) => control.evaluate((el, [a, b]) => {
    el.focus();
    el.setSelectionRange(a, b);
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: innerWidth - 1, clientY: innerHeight - 2 }));
  }, [start, end]);
  await button(page, "Toggle Lumen").click();
  await draft.fill("Keep this");
  await context(draft);
  assert.ok(await action("Paste").isDisabled());
  await action("Cut").click();
  await page.getByRole("alert").filter({ hasText: "Your text is unchanged" }).waitFor();
  assert.equal(await draft.inputValue(), "Keep this");
  assert.deepEqual(await draft.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 4]);
  assert.equal(await menu.count(), 0);
  await page.evaluate(() => { window.writeMode = "slow"; });
  await context(draft);
  await action("Cut").click();
  await page.waitForFunction(() => !!window.acceptCut);
  await draft.fill("Keep my new text");
  await draft.evaluate(el => el.setSelectionRange(0, 4));
  await page.evaluate(() => window.acceptCut());
  await page.getByRole("alert").filter({ hasText: "selection changed" }).waitFor();
  assert.equal(await draft.inputValue(), "Keep my new text");
  await page.evaluate(() => { window.writeMode = "ok"; });
  await context(draft);
  await action("Cut").click();
  assert.equal(await draft.inputValue(), " my new text");
  assert.equal(await page.evaluate(() => window.lastCopy), "Keep");
  await draft.fill("ok");
  await page.evaluate(() => { window.readValue = "z".repeat(15997) + "𠮷" + "q".repeat(4000); });
  await context(draft, 1, 1);
  await action("Paste").click();
  assert.equal((await draft.inputValue()) === "o" + "z".repeat(15997) + "k", true);
  await draft.fill("");
  await button(page, "Toggle Lumen").click();
  await button(page, "Edit").click();
  const grid = page.locator("[data-card-type=table] table");
  await page.evaluate(() => { window.readValue = "Osaka\t1\nKyoto\t2"; });
  await context(grid.locator("textarea").first());
  await action("Paste").click();
  await grid.locator("textarea").nth(3).waitFor();
  assert.deepEqual(await grid.locator("textarea").evaluateAll(fields => fields.map(el => el.value)), ["Osaka", "1", "Kyoto", "2"]);

  const note = page.locator("[data-card-id=note] .petal-prosemirror");
  await note.click();
  const openNoteMenu = () => note.evaluate(el => {
    // Scroll delivery can lag behind the actual offset change by a frame.
    const canvas = el.closest(".petal-canvas");
    canvas.scrollTop = canvas.scrollTop ? 0 : 1;
    const node = el.querySelector("p").firstChild;
    window.getSelection().setBaseAndExtent(node, 0, node, 1);
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await openNoteMenu();
  await action("Cut").waitFor();
  await note.evaluate(el => { el.closest(".petal-canvas").scrollTop += 8; });
  await menu.waitFor({ state: "hidden" });
  await openNoteMenu();
  await action("Cut").click();
  await page.waitForFunction(() => window.lastCopy === "文");
  assert.equal(await note.textContent(), "本，文本");
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await note.textContent(), "文本，文本");

  // Capture the actual DOM range even if the editor hasn't received the
  // selectionchange yet. KaTeX has multiple visual copies of each formula.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  const rich = "文本 $a^2$ mix\n\nLine two **bold**.\n\n第三行";
  const plain = rich.replaceAll("**", "");
  await paste(note, rich);
  await note.locator(".katex").waitFor();
  const selectAll = () => note.evaluate(el => {
    window.getSelection().selectAllChildren(el);
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await selectAll();
  await action("Copy").click();
  assert.equal(await page.evaluate(() => window.lastCopy), plain);
  // Let ProseMirror own the full-document selection before destructive edits.
  await page.keyboard.press("ControlOrMeta+a");
  await note.dispatchEvent("contextmenu");
  await action("Cut").click();
  assert.equal(await page.evaluate(() => window.lastCopy), plain);
  assert.equal(await note.textContent(), "");
  await page.evaluate(() => { window.readValue = window.lastCopy; });
  await note.locator("p").click({ button: "right" });
  await action("Paste").click();
  assert.equal(await note.locator(":scope > p").count(), 3);
  assert.deepEqual(await note.locator(".katex annotation").allTextContents(), ["a^2"]);
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await note.textContent(), "");
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await note.locator("strong").textContent(), "bold");
  await button(page, "Done").click();
  await page.evaluate(() => { window.lastCopy = ""; });
  await selectAll();
  assert.equal(await menu.getByRole("menuitem").count(), 1);
  await action("Copy").click();
  assert.equal(await page.evaluate(() => window.lastCopy), plain);
}
