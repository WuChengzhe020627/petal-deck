import assert from "node:assert/strict";
import { answer, ask, button, editor, snapshot, start } from "./lumen.mjs";

export async function testLanguage(page) {
  await button(page, "Toggle Lumen").click();
  await editor(page).fill("Keep this draft");
  await button(page, "Settings").click();
  const dialog = page.getByRole("dialog");
  const chinese = button(dialog, "简体中文");
  const english = button(dialog, "English");
  await chinese.click();
  await dialog.getByText("向量模型", { exact: true }).waitFor();
  assert.equal(await chinese.getAttribute("aria-pressed"), "true");
  assert.equal(await english.getAttribute("lang"), "en");
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByPlaceholder("问问 Lumen…").inputValue(), "Keep this draft");
  await button(page, "切换 Lumen 面板").click();
  await button(page, "卡片").click();
  await page.getByRole("menuitem", { name: /矩阵表格/ }).click();
  const savedLocale = () =>
    page.waitForFunction(
      () => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).config.locale === "zh-CN",
    );
  await savedLocale();
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).cards.some((c) => c.title === "对比矩阵"),
  );
  await page.reload();
  await button(page, "设置").waitFor();
  const search = page.getByRole("combobox").first();
  await search.fill("进行中");
  await page.getByRole("option", { name: /对比矩阵/ }).waitFor();
  await search.press("Escape");
  await button(page, "设置").click();
  await english.click();
  await dialog.getByText("Embedding Model", { exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  await page.keyboard.press("Escape");
  const data = await snapshot(page);
  const table = data.cards.find((c) => c.title === "对比矩阵").data;
  assert.equal(table.rows[0].cells[table.columns[1].id], "Active");
  assert.equal(data.pages[0].title, "Board");
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).config.locale === "en",
  );
  await page.reload();
  await button(page, "Settings").waitFor();
  await page.getByText("对比矩阵", { exact: true }).first().waitFor();
}

export async function testRewrite(open, t, data) {
  const note = data.cards.find((c) => c.id === "note");
  note.data.html =
    "<p>Capacity <strong>60 seats</strong>.</p><p>Obsolete</p>" +
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Check projector</p></div></li></ul>';
  const table = data.cards.find((c) => c.id === "table");
  table.data.rows = [
    { id: "a", cells: { k: "Old venue" } },
    { id: "b", cells: { k: "Room two" } },
  ];
  const page = await open(t, data);
  await start(page);
  const question = "Update note capacity and table, remove old flowchart node";
  const log = page.getByRole("log");
  const update = (cardId, patch) => ({ op: "update_card", cardId, data: patch });
  const operations = [
    update("note", {
      edits: [
        { find: "60 seats", replace: "48 seats" },
        { deleteParagraph: "Obsolete" },
        { find: "Check projector", replace: "Check screen" },
      ],
    }),
    update("table", { remove: { rows: ["a"] }, rows: [{ id: "b", cells: { k: "Room three" } }] }),
    update("flowchart", { remove: { nodes: ["a"] } }),
  ];
  await ask(page, question);
  await answer(page, { answer: "Check the suggested edits.", operations });
  const checkbox = log.getByRole("checkbox", { name: /all 4 items/ });
  const apply = button(log, "Apply to Canvas");
  await checkbox.waitFor();
  assert.ok(await apply.isDisabled());
  await log.getByText("Remove Row 1").waitFor();
  await log.getByText("Remove Connection 1").waitFor();
  await log.getByText("Remove Paragraph 2").waitFor();
  await log.locator("del").filter({ hasText: /^60$/ }).waitFor();
  await log.locator("ins").filter({ hasText: /^48$/ }).waitFor();
  await checkbox.click();
  assert.ok(await apply.isEnabled());
  assert.equal((await snapshot(page)).cards.find((c) => c.id === "note").data.html, note.data.html);
  await page.reload();
  await button(page, "Edit").click();
  await button(page, "Toggle Lumen").click();
  await button(page, "Recent").click();
  await page.getByText(question, { exact: true }).click();
  assert.equal(await checkbox.getAttribute("aria-checked"), "false");
  assert.ok(await apply.isDisabled());
  await checkbox.click();
  await apply.click();
  await log.getByText("Applied", { exact: true }).waitFor();
  const saved = (await snapshot(page)).cards;
  const html = saved.find((c) => c.id === "note").data.html;
  assert.equal(
    html,
    note.data.html
      .replace("60 seats", "48 seats")
      .replace("<p>Obsolete</p>", "")
      .replace("Check projector", "Check screen"),
  );
  assert.deepEqual(saved.find((c) => c.id === "table").data.rows, [{ id: "b", cells: { k: "Room three" } }]);
  const graph = saved.find((c) => c.id === "flowchart").data;
  assert.equal(graph.edges.length, 0);
  assert.deepEqual(
    graph.nodes.map((n) => n.id),
    ["b"],
  );
  await page.locator('[data-card-id="note"] strong').filter({ hasText: "48 seats" }).waitFor();
}
