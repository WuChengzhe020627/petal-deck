import assert from "node:assert/strict";
import { answer, ask, button, editor, snapshot, start } from "./lumen.mjs";

const check = (root, name) => root.getByRole("checkbox", { name, exact: true });
const field = (root, name) => root.getByRole("textbox", { name, exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const review = page => dialog(page, "Organize pages");
const select = page => dialog(page, "Choose pages");
const group = (path, ...pages) => ({ path, pages });
const suggestion = (...groups) => ({ answer: "Proposed topic folders", operations: [{ op: "organize_pages", groups }] });
const workspace = ({ spaces, pages, cards, assets }) => ({ spaces, pages, cards, assets });
const stage = snap => snap.chat.messages.at(-1).stage;
const request = page => page.evaluate(() => window.requests.at(-1));

export function organizationFixture(data, extra = 0) {
  data.spaces[0].folders = [
    { id: "private-parent", name: "Private / Parent", meta: { stays: true } },
    { id: "private-child", name: "Filed", parentId: "private-parent" },
    { id: "same", name: "Filed" },
  ];
  data.pages.push(
    { spaceId: "s", id: "orbit", title: "Orbit", orderIndex: 1 },
    { spaceId: "s", id: "local-only", title: "Local only", orderIndex: 2 },
    { spaceId: "s", id: "private-old", title: "Old note", folderId: "private-child", orderIndex: 3 },
  );
  for (let n = 0; n < extra; n++) {
    data.pages.push({ spaceId: "s", id: "loose-" + n, title: "Reading " + n, orderIndex: 4 + n });
  }
  data.pages = data.pages.map((p, i) => ({ ...p, createdAt: i + 1, updatedAt: i + 10, extra: i }));
  data.cards = [
    { ...data.cards[0], title: "Optical notes", data: { html: "<p>Confidential body</p>", extra: 7 } },
    { ...data.cards[0], id: "hidden", title: "Hidden title", showTitle: false, y: 10 },
    data.cards.at(-1),
  ];
  return data;
}

async function choose(page, prompt, all = false) {
  await editor(page).fill(prompt);
  await editor(page).press("Enter");
  await select(page).waitFor();
  if (all) await button(select(page), "Select all").click();
  await button(select(page), "Suggest folders").click();
  await page.waitForFunction(() => window.sendPart !== undefined);
}

async function drawerMotion(page, opening) {
  await page.evaluate(() => {
    window.orgFrames = [];
    const tick = () => {
      const target = document.querySelector(".org-target");
      window.orgFrames.push(target ? target.getBoundingClientRect().height : 0);
      if (window.orgSampling) requestAnimationFrame(tick);
    };
    window.orgSampling = true;
    tick();
  });
  await check(review(page), "Move this page").click();
  await review(page).locator(".org-target").waitFor({ state: opening ? "visible" : "detached" });
  const frames = await page.evaluate(async () => {
    await Promise.all(document.querySelector(".org-target")?.getAnimations().map(a => a.finished) ?? []);
    await new Promise(requestAnimationFrame);
    window.orgSampling = false;
    return window.orgFrames;
  });
  const large = Math.max(...frames);
  assert.ok(large > 52 && frames.some(h => h > 1 && h < large - 1), JSON.stringify(frames));
  assert.equal(frames.at(-1) > frames[0], opening);
}

export async function testOrganization(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await start(page);
  await page.setViewportSize({ width: 980, height: 640 });
  await button(page, "Global").click();
  const prompt = "/organize Sort by subject";
  await editor(page).fill("/pages Sort by subject");
  await button(page, "Plan pages").click();
  await page.getByRole("menuitem", { name: "Organize pages" }).click();
  assert.equal(await editor(page).inputValue(), prompt);
  await editor(page).press("Enter");
  const picker = select(page);
  await picker.waitFor();
  assert.equal(await check(picker, "Board").getAttribute("aria-checked"), "true");
  assert.equal(await check(picker, "Old note").getAttribute("aria-checked"), "false");
  assert.equal(await check(picker, "Remote").count(), 0);
  const search = field(picker, "Find pages or folders");
  await search.fill("Parent");
  await check(picker, "Board").waitFor({ state: "hidden" });
  await check(picker, "Old note").waitFor();
  await search.press("Escape");
  await check(picker, "Board").waitFor();
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  assert.equal(await editor(page).inputValue(), prompt);
  assert.equal(await request(page), undefined);
  const before = workspace(await snapshot(page));
  await choose(page, prompt);
  const sent = await request(page);
  assert.deepEqual(JSON.parse(sent.messages.at(-1).content), {
    request: "Sort by subject", language: "en",
    pages: [{ number: 1, title: "Board" }, { number: 2, title: "Orbit" }, { number: 3, title: "Local only" }],
  });
  assert.equal(sent.messages.length, 2);
  assert.equal(sent.max_tokens, 4096);
  assert.deepEqual(sent.plugins, [{ id: "web", enabled: false }]);
  assert.doesNotMatch(JSON.stringify(sent), /mock-only-secret|Optical notes|Confidential|Hidden title|Remote|Parent|private-|Old note/);
  await answer(page, suggestion(group(["Science", "Light"], 1, 2)));
  const root = review(page);
  const saved = await snapshot(page);
  assert.equal(stage(saved).kind, "organization");
  assert.equal(stage(saved).status, "pending");
  assert.deepEqual(workspace(saved), before);
  await button(page, "Review moves").click();
  await root.getByText(/Move 2 · Keep 1 · New folders 2/).waitFor();
  await root.getByRole("heading", { name: "Folder preview" }).waitFor();
  assert.equal(await root.locator(".org-folder").count(), 2);
  assert.equal(await root.locator(".org-leaf").count(), 2);
  const orbit = button(root, "Review Orbit");
  await orbit.evaluate(el => {
    const row = el.closest("li");
    const sample = () => {
      window.leafHeights.push(row.getBoundingClientRect().height);
      if (row.isConnected) requestAnimationFrame(sample);
    };
    window.leafHeights = [];
    sample();
  });
  await check(root, "Move Orbit").click();
  await orbit.waitFor({ state: "detached" });
  // Wait for the outgoing, now inert, row to finish contracting.
  await page.waitForFunction(() => window.leafHeights.at(-1) === 0);
  const heights = await page.evaluate(() => window.leafHeights);
  assert.ok(heights.some(h => h > 1 && h < heights[0] - 1), JSON.stringify(heights));
  await check(root, "Move Orbit").click();
  await orbit.waitFor();
  await button(root, "Review Board").click();
  await root.getByRole("heading", { name: "Board" }).waitFor();
  assert.equal(await check(root, "Move Local only").getAttribute("aria-checked"), "false");
  await drawerMotion(page, false);
  await drawerMotion(page, true);
  await button(root, "Choose folder").click();
  const find = root.getByRole("combobox", { name: "Search folders" });
  await find.fill("Parent Filed");
  await find.press("Enter");
  await field(root, "New subfolder path").fill("New/Light");
  await button(root, "Use for group (2)").click();
  await root.getByText(/Move 2 · Keep 1 · New folders 2/).waitFor();
  await button(root, "Undo folder change").click();
  await root.getByText(/Move 2 · Keep 1 · New folders 4/).waitFor();
  await button(root, "Use for group (2)").click();
  await button(root, "Save changes").click();
  await button(root, "Save changes").waitFor({ state: "hidden" });
  const revised = await snapshot(page);
  assert.deepEqual(workspace(revised), before);
  assert.deepEqual(stage(revised).pages.map(p => p.existingFolder?.at(-1).id),
    ["private-child", "private-child", undefined]);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await button(page, "Toggle Lumen").click();
  await button(page, "Recent").click();
  await page.getByText(prompt, { exact: true }).click();
  await button(page, "Review moves").click();
  await button(root, "Board").click();
  assert.equal(await field(root, "New subfolder path").inputValue(), "New/Light");
  await field(root, "Filter by title or source").fill("Board");
  assert.ok(await button(root, "Move 2 pages").isDisabled());
  await button(root, "Review all moves").click();
  await root.getByRole("heading", { name: "Folder preview" }).waitFor();
  assert.equal(await root.locator(".org-leaf").count(), 2);
  assert.deepEqual(workspace(await snapshot(page)), before);
  const note = await page.locator(".petal-prosemirror").first().elementHandle();
  await button(root, "Move 2 pages").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  await page.locator("nav [aria-current=page]").filter({ hasText: "Board" }).waitFor();
  assert.ok(await note.evaluate(el => el.isConnected), "Moving the active page must leave its editor mounted");
  const applied = await snapshot(page);
  assert.equal(stage(applied).status, "applied");
  const folders = applied.spaces[0].folders;
  assert.equal(folders.length, 5);
  assert.deepEqual(folders.slice(0, 3), before.spaces[0].folders);
  assert.deepEqual(folders.slice(3).map(f => [f.name, f.parentId]), [["New", "private-child"], ["Light", folders[3].id]]);
  assert.deepEqual(applied.pages, before.pages.map(p => ["p", "orbit"].includes(p.id)
    ? { ...p, folderId: folders[4].id } : p));
  assert.deepEqual(applied.cards, before.cards);
  assert.deepEqual(applied.assets, before.assets);
  assert.deepEqual(applied.spaces[1], before.spaces[1]);
  await button(page, "View moves").click();
  await root.waitFor();
  assert.equal(await root.getByRole("checkbox").count(), 0);
  assert.equal(await button(root, "Move 2 pages").count(), 0);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator("nav [aria-current=page]").filter({ hasText: "Board" }).waitFor();
  assert.deepEqual(workspace(await snapshot(page)), workspace(applied));
  await button(page.locator("nav"), "Private / Parent").click();
  const findPage = page.getByRole("combobox").first();
  await findPage.fill("Orbit");
  await findPage.press("Enter");
  await page.locator("nav [aria-current=page]").filter({ hasText: "Orbit" }).waitFor();
  assert.match(await page.locator("nav [aria-current=page]").getAttribute("aria-description"), /Filed.*New.*Light/);
}

export async function testOrganizationConflict(page) {
  await start(page);
  await ask(page, "Unrelated private turn");
  await answer(page, { answer: "Private answer", operations: [] });
  await choose(page, "帮我把现有页面按主题分类到文件夹里", true);
  const sent = JSON.stringify(await request(page));
  assert.match(sent, /Old note/);
  assert.doesNotMatch(sent, /Unrelated private turn|Private answer|private-parent|private-child|Private \/ Parent|Confidential/);
  const orbit = page.locator('[data-tree-key="page:orbit"]');
  await orbit.hover();
  await button(orbit, "Rename").click();
  await field(orbit, "Rename").fill("Moved by me");
  await field(orbit, "Rename").press("Enter");
  await answer(page, suggestion(group(["Physics"], 1, 2), group(["Filed"], 4)));
  await button(page, "Review moves").click();
  const root = review(page);
  assert.ok(await button(root, "Move 3 pages").isDisabled());
  await button(root, "Review conflicts (2)").click();
  await root.getByText(/This folder already exists/).waitFor();
  await field(root, "Folder path").fill("Physics/History");
  await button(root, "Review conflicts (1)").click();
  await root.getByText(/original path changed/).waitFor();
  await check(root, "Move Orbit").click();
  await button(root, "Board").click();
  await button(root, "Open page").click();
  await root.waitFor({ state: "hidden" });
  await button(page, "Edit").click();
  const note = page.locator('[data-card-id="note"] .petal-prosemirror');
  await note.fill("Current local edit");
  await button(page, "Review moves").click();
  await button(root, "Move 2 pages").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  const updated = await snapshot(page);
  assert.equal(updated.pages.find(p => p.id === "orbit").title, "Moved by me");
  assert.equal(updated.pages.find(p => p.id === "orbit").folderId, undefined);
  assert.match(updated.cards.find(c => c.id === "note").data.html, /Current local edit/);
  assert.equal(updated.spaces[0].folders.length, 5);
  assert.equal(await page.evaluate(() => window.requests.length), 2);

  await choose(page, "/organize");
  await answer(page, suggestion(group(["Sky"], 1)));
  const before = await snapshot(page);
  await page.getByRole("button", { name: "Review moves" }).click();
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    snap.spaces[0].folders.push({ id: "just-created", name: "Sky" });
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await button(root, "Move 1 page").click();
  await root.getByText(/saved plan changed/).waitFor();
  const conflict = await snapshot(page);
  assert.deepEqual(stage(conflict), stage(before));
  assert.deepEqual(conflict.pages, before.pages);
  assert.equal(conflict.spaces[0].folders.length, 6);
  await button(root, "Discard").click();
  await page.keyboard.press("Escape");
  await button(root, "Discard").click();
  await button(root, "Discard plan").click();
  await page.getByText("Discarded", { exact: true }).waitFor();
  const after = await snapshot(page);
  assert.equal(stage(after).status, "discarded");
  assert.deepEqual(workspace(after), workspace(conflict));
}

export async function testOrganizationNavigation(page) {
  await start(page);
  await button(page, "Global").click();
  await ask(page, "Another space");
  await answer(page, { answer: "Other source [1]", operations: [] });
  const remote = button(page, "[1] Other / Remote / Hidden").first();
  await remote.waitFor();
  await ask(page, "Confidential body");
  await editor(page).fill("/organize Trial rule");
  await editor(page).press("Enter");
  await button(page, "Edit queued message").waitFor();
  await answer(page, { answer: "Original source [1]", operations: [] });
  await button(page, "[1] Home / Board / Optical notes").first().waitFor();
  await select(page).waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  const before = workspace(await snapshot(page));
  await button(select(page), "Suggest folders").click();
  await page.waitForFunction(() => !!window.sendPart);
  await remote.click();
  await page.getByRole("heading", { name: "Remote", exact: true }).waitFor();
  await answer(page, suggestion(group(["Reading", "Light"], 1)));
  await button(page, "Review moves").click();
  const root = review(page);
  await root.getByText("Home", { exact: true }).waitFor();
  await button(root, "Move 1 page").click();
  await page.getByText("Applied", { exact: true }).waitFor();
  const after = workspace(await snapshot(page));
  assert.deepEqual(after.spaces[1], before.spaces[1]);
  assert.deepEqual(after.pages.slice(1), before.pages.slice(1));
  assert.deepEqual(after.cards, before.cards);
  await page.locator("nav [aria-current=page]").filter({ hasText: "Remote" }).waitFor();
  const moved = button(page, "[1] Home / Reading / Light / Board / Optical notes").first();
  await moved.click();
  await page.locator("nav [aria-current=page]").filter({ hasText: "Board" }).waitFor();
  await ask(page, "Optical notes");
  const history = JSON.stringify((await request(page)).messages);
  assert.match(history, /Original source/);
  assert.doesNotMatch(history, /Trial rule|Proposed topic folders/);
  await answer(page, { answer: "Still accessible [1]", operations: [] });
  await page.getByText("Still accessible", { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 4);
}

export async function testOrganizationPrivacy(page) {
  await start(page);
  const initial = workspace(await snapshot(page));
  await button(page, "Web search").click();
  await editor(page).fill("/organize");
  await editor(page).press("Enter");
  await page.getByText(/Turn off web search/).waitFor();
  assert.equal(await request(page), undefined);
  await button(page, "Web search").click();
  await editor(page).press("Enter");
  const root = select(page);
  await root.getByText(/100 of 112 selected/).waitFor();
  await button(root, "Next batch").click();
  await check(root, "Reading 107").waitFor();
  await button(root, "Clear selection").click();
  await check(root, "Reading 107").click();
  const search = field(root, "Find pages or folders");
  await search.fill("Board");
  await check(root, "Board").click();
  await button(root, "Selected outside this view · 1").click();
  assert.equal(await root.locator(".org-results").getByRole("checkbox").count(), 2);
  await check(root, "Reading 107").waitFor();
  await check(root, "Include card titles").click();
  await root.getByText("Optical notes", { exact: true }).waitFor();
  await button(root, "Suggest folders").click();
  await page.waitForFunction(() => !!window.sendPart);
  assert.deepEqual(JSON.parse((await request(page)).messages.at(-1).content).pages, [
    { number: 1, title: "Board", headings: ["Optical notes"] },
    { number: 2, title: "Reading 107" },
  ]);
  await button(page, "Stop streaming").click();
  await page.getByText("Stopped", { exact: true }).waitFor();
  await page.evaluate(() => { window.sendPart = undefined; });
  await button(page, "Edit stopped request").click();
  await editor(page).press("Enter");
  await root.waitFor();
  assert.equal(await check(root, "Include card titles").getAttribute("aria-checked"), "false");
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await button(root, "Suggest folders").click();
  await page.waitForFunction(() => !!window.sendPart);
  await answer(page, suggestion(group(["Archive"], 1), group(["Hijack"], 1)));
  await page.getByText(/Invalid grouping/).waitFor();
  assert.equal(await editor(page).inputValue(), "/organize");
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  assert.equal((await snapshot(page)).chat.messages.length, 2);
  assert.deepEqual(workspace(await snapshot(page)), initial);
}
