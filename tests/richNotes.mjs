import { lineEnd } from "./note.mjs";
import assert from "node:assert/strict";
import { answer, ask, button, snapshot, start } from "./lumen.mjs";

const report = [
  "## Recipe", "", "**Batch** $x^2$", "", "- Tea", "- Milk", "",
  "| Ingredient | Amount |", "|---|---|", "|Sugar|3|", "",
  "$$\\frac{1}{2}$$", "", "`<img src=x>`",
].join("\n");

async function structure(root) {
  return root.evaluate(el => ({
    blocks: Array.from(el.children, child => child.localName),
    text: Array.from(el.querySelectorAll("h2, strong, li, th, td, code"), child => child.textContent),
    latex: Array.from(el.querySelectorAll(".katex annotation"), child => child.textContent),
    fonts: Array.from(el.querySelectorAll("h2, th, td, li"), child => getComputedStyle(child).fontSize),
  }));
}

export async function testRichNotes(page) {
  const outbound = [];
  await page.route("https://invalid.example/**", route => {
    outbound.push(route.request().url());
    return route.abort();
  });
  await start(page);
  const question = "Make a recipe note";
  await ask(page, question);
  await answer(page, {
    answer: report,
    operations: [{ op: "create_card", type: "note", title: "Tea report", data: { text: report } }],
  });
  const preview = page.locator("[data-note-preview]");
  const reply = page.getByRole("log").locator(".petal-markdown").first();
  await preview.locator("td").last().waitFor();
  assert.equal((await snapshot(page)).cards.some(c => c.title === "Tea report"), false);
  const expected = await structure(preview);
  assert.deepEqual(expected.text, ["Recipe", "Batch", "Tea", "Milk", "Ingredient", "Amount", "Sugar", "3", "<img src=x>"]);
  assert.deepEqual(expected.latex, ["x^2", "\\frac{1}{2}"]);
  const chat = await structure(reply);
  assert.deepEqual(chat.text, expected.text);
  assert.deepEqual(chat.latex, expected.latex);
  await button(page, "Apply to Canvas").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  const saved = (await snapshot(page)).cards.find(c => c.title === "Tea report");
  const note = page.locator('[data-card-id="' + saved.id + '"] .petal-prosemirror');
  await note.locator("td").last().waitFor();
  assert.deepEqual(await structure(note), expected);
  assert.doesNotMatch(saved.data.html, /katex|<img|<script/);

  await ask(page, "Show unsafe examples");
  await answer(page, {
    answer: [
      "<img src=https://invalid.example/1> ![x](https://invalid.example/2)",
      "$\\includegraphics{https://invalid.example/3}$ $\\href{https://invalid.example/4}{go}$",
      "$$\\badcommand{broken}$$",
    ].join("\n\n"),
    operations: [],
  });
  const last = page.getByRole("log").locator(".petal-markdown").last();
  await last.locator("[data-math-fallback]").last().waitFor();
  assert.equal(await last.locator("a,img,script,[title]").count(), 0);
  assert.match(await last.innerText(), /badcommand/);
  assert.deepEqual(outbound, []);

  await button(page, "Edit").click();
  const amount = note.locator("td p").last();
  await amount.click();
  // Repeating the shortcut at the edge must not select the following formula.
  await page.keyboard.press(lineEnd);
  await page.keyboard.press(lineEnd);
  await page.keyboard.press(process.platform === "darwin" ? "Shift+Meta+ArrowLeft" : "Shift+Home");
  assert.equal(await page.evaluate(() => getSelection()?.toString()), "3");
  await page.keyboard.press(lineEnd);
  await page.keyboard.insertText("5");
  assert.equal(await amount.textContent(), "35");
  await note.locator('[data-petal-math="block"]').click();
  const formula = page.getByRole("textbox", { name: "LaTeX formula" });
  await formula.fill("y^3");
  await formula.press("Enter");
  await button(page, "Done").click();
  await page.waitForFunction(id => {
    const note = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.find(c => c.id === id);
    return note.data.html.includes("35") && note.data.html.includes("y^3");
  }, saved.id);
  await page.reload();
  await note.locator("td").last().waitFor();
  const edited = await structure(note);
  assert.deepEqual(edited.latex, ["x^2", "y^3"]);
  assert.ok(edited.text.includes("35"));
  await button(page, "Toggle Lumen").click();
  await button(page, "Recent").click();
  await page.getByText(question, { exact: true }).click();
  await reply.locator("td").last().waitFor();
  assert.deepEqual(await structure(reply), chat);
  assert.equal(await button(page, "Apply to Canvas").count(), 0);
}
