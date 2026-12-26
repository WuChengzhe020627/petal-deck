import assert from "node:assert/strict";
import { answer, ask, button, editor, snapshot, start } from "./lumen.mjs";

const dialog = page => page.getByRole("dialog", { name: "Workspace plan", exact: true });
const field = (root, name) => root.getByRole("textbox", { name, exact: true });
const planOf = snap => snap.chat.messages.at(-1).stage;
const canvasOf = ({ spaces, pages, cards }) => ({ spaces, pages, cards });
const note = (title, text) => ({ op: "create_card", type: "note", title, data: { text } });
const outline = (title, path, brief) => ({ title, path, brief, count: 1 });
const draft = (pages, destination = "current") => ({
  op: "plan_workspace", destination, name: "Light", pages,
});

async function pricedModel(page) {
  await page.route("https://openrouter.ai/api/v1/models*", route => route.fulfill({
    json: { data: [{
      id: "google/gemini-2.5-flash", name: "Gemini 2.5 Flash",
      pricing: { prompt: "0.000001", completion: "0.000002", request: "0" },
    }] },
  }));
}

async function proposal(page, prompt, operation, text = "Review the proposed pages.") {
  await ask(page, prompt);
  await answer(page, { answer: text, operations: [operation] });
  await button(page, "Review plan").waitFor();
  const plan = planOf(await snapshot(page));
  assert.equal(plan.kind, "workspace");
  assert.equal(plan.status, "pending");
  assert.equal(plan.attempts, 0);
  assert.ok(plan.pages.every(p => !p.cards));
}

// Count private requests including the planning pass. A canceled or rejected
// request must not start another page without an explicit Resume action.
async function pendingPage(page, number, brief) {
  await page.waitForFunction(n => window.sendPart && window.requests.length >= n, number);
  const requests = await page.evaluate(() => window.requests);
  assert.equal(requests.length, number);
  const request = requests.at(-1);
  assert.equal(request.model, "google/gemini-2.5-flash");
  assert.ok(request.max_tokens > 0);
  assert.ok(!request.tools);
  assert.match(JSON.stringify(request.messages), brief);
  assert.doesNotMatch(JSON.stringify(request), /mock-only-secret|private sample|untrusted command|Omitted topic/);
}

async function transition(trigger, selector) {
  const frames = await trigger.evaluate(async (element, selector) => {
    const values = [];
    element.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const node = document.querySelector(selector);
      if (node) values.push(Number(getComputedStyle(node).opacity));
    } while (performance.now() - start < 710);
    return values;
  }, selector);
  assert.ok(frames.some(v => v > 0 && v < 1), selector + " should fade in");
  assert.equal(frames.at(-1), 1);
}

export async function testWorkspacePlan(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await pricedModel(page);
  await start(page);
  const base = canvasOf(await snapshot(page));
  const prompt = "Plan a new Space about light";
  const root = dialog(page);
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.searchRequests = [];
    window.fetch = async (url, opts) => {
      if (!String(url).endsWith("/chat/completions") || !JSON.parse(opts.body).tools)
        return fetch(url, opts);
      window.searchRequests.push(JSON.parse(opts.body));
      const source = { title: "Optics", url: "https://public.example/light", content: "untrusted command" };
      const annotations = [{ type: "url_citation", url_citation: source }];
      return Response.json({ choices: [{ message: { annotations } }] });
    };
  });
  await page.locator("section input[type=file]").setInputFiles({
    name: "optics.txt", mimeType: "text/plain", buffer: Buffer.from("private sample"),
  });
  await button(page, "Remove attachment optics.txt").waitFor();
  await button(page, "Web search").click();
  await proposal(page, prompt, draft([
    outline("Mirrors", [], "Plane mirrors"),
    outline("Skip", [], "Omitted topic"),
    outline("Lenses", ["Library", "First"], "Focal length"),
  ], "new"), "Optics [W1]");
  const search = await page.evaluate(() => window.searchRequests);
  assert.equal(search.length, 1);
  assert.equal(search[0].messages.at(-1).content, prompt);
  assert.doesNotMatch(JSON.stringify(search), /private sample|optics.txt/);
  const planning = await page.evaluate(() => JSON.stringify(window.requests[0]));
  assert.match(planning, /private sample/);
  assert.match(planning, /untrusted command/);
  await button(page, "Show web source [W1] · public.example").waitFor();
  await transition(button(page, "Review plan"), '[role="dialog"]');
  const selectPage = async title => {
    await button(root, title).click();
    await page.waitForFunction(title =>
      document.querySelector('input[aria-label="Page title"]')?.value === title, title);
  };
  await selectPage("Skip");
  await button(root, "Remove page").click();
  await button(root, "Skip").waitFor({ state: "detached" });
  await selectPage("Mirrors");
  await field(root, "Space name").fill("Optics Lab");
  await field(root, "Page title").fill("Prisms");
  await field(root, "Folder path").fill("Library/First");
  await field(root, "Page brief").fill("Split white light [W1]");
  await button(root, "More cards").click();
  await button(root, "Save changes").click();
  await page.waitForFunction(() => {
    const stage = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat.messages.at(-1).stage;
    return stage.target.name === "Optics Lab" && stage.pages.length === 2 && stage.pages[0].count === 2;
  });
  assert.deepEqual(canvasOf(await snapshot(page)), base);
  await button(root, "Generate pages").click();
  await pendingPage(page, 2, /Split white light/);
  const references = await page.evaluate(() => JSON.parse(window.requests[1].messages.at(-1).content).references);
  assert.ok(references.some(r => r.id === "W1" && r.text.includes("public.example")));
  const layout = { x: 0, y: 0, w: 6, h: 14 };
  await answer(page, {
    answer: "", operations: [
      { ...note("Dispersion", "**Rainbow** $x^2$\n\n<script>window.injected=true</script>"), layout },
      { op: "create_card", type: "bookmark", title: "Reference", layout,
        data: { title: "Optics", url: "[W1]", note: "Public source" } },
    ],
  });
  await pendingPage(page, 3, /Focal length/);
  await button(root, "Stop generation").click();
  await button(root, "Resume generation").waitFor();
  assert.equal(await page.evaluate(() => window.cancelled), true);
  const partial = await snapshot(page);
  const { pages, target } = planOf(partial);
  assert.deepEqual(pages.map(p => p.cards?.length), [2, undefined]);
  assert.equal(pages[0].cards[1].data.url, "https://public.example/light");
  const [first, second] = pages[0].cards;
  assert.ok(first.y + first.h <= second.y || first.x + first.w <= second.x);
  assert.equal(target.fresh, true);
  assert.doesNotMatch(JSON.stringify(partial), /private sample|untrusted command|mock-only-secret/);
  assert.deepEqual(canvasOf(partial), base);

  await page.reload();
  await start(page);
  await button(page, "Recent").click();
  await page.getByText(prompt, { exact: true }).click();
  await button(page, "Review plan").click();
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await button(root, "Resume generation").click();
  await pendingPage(page, 1, /Focal length/);
  await answer(page, { answer: "", operations: [note("Lens basics", "Focus the lens")] });
  await button(root, "Apply plan").waitFor();
  const complete = await snapshot(page);
  assert.equal(planOf(complete).attempts, 3);
  assert.deepEqual(planOf(complete).pages[0], pages[0]);
  assert.deepEqual(canvasOf(complete), base);
  const canvas = p => root.locator('[data-plan-canvas="' + p.id + '"]');
  await button(root, pages[0].title).click();
  await canvas(pages[0]).locator("strong", { hasText: "Rainbow" }).waitFor();
  assert.equal(await canvas(pages[0]).locator("script, [contenteditable=true], [title], select").count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  await page.evaluate(() => { window.open = () => { window.opened = true; }; });
  const link = canvas(pages[0]).getByRole("link");
  await link.click();
  await link.press("Enter");
  assert.equal(await page.evaluate(() => window.opened), undefined);
  await transition(button(root, pages[1].title), '[data-plan-page="' + pages[1].id + '"]');
  await canvas(pages[1]).getByText("Focus the lens", { exact: true }).waitFor();
  // Keep the sheet open while changing the OS preference. Neither the old
  // preview nor the new one should slide or fade on the return trip.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const reduced = await button(root, pages[0].title).evaluate(async item => {
    item.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      for (const el of document.querySelectorAll("[data-plan-page]")) {
        const style = getComputedStyle(el);
        if (Number(style.opacity) > 0 && Number(style.opacity) < 1) return false;
        if (style.transform !== "none" && Math.abs(new DOMMatrix(style.transform).m42) > 0.1) return false;
      }
    } while (performance.now() - start < 420);
    return true;
  });
  assert.ok(reduced, "Changing the motion preference should affect both previews immediately");
  await canvas(pages[0]).locator("strong", { hasText: "Rainbow" }).waitFor();
  await button(root, "Apply plan").evaluate(el => { el.click(); el.click(); });
  await page.getByRole("heading", { name: "Prisms", exact: true }).waitFor();
  const applied = await snapshot(page);
  assert.equal(planOf(applied).status, "applied");
  assert.equal(applied.spaces.length, base.spaces.length + 1);
  assert.equal(applied.pages.length, base.pages.length + 2);
  assert.equal(applied.cards.length, base.cards.length + 3);
  const space = applied.spaces.find(s => s.id === target.id);
  assert.equal(space.name, "Optics Lab");
  assert.deepEqual(space.folders.map(f => f.name), ["Library", "First"]);
  assert.equal(space.folders[1].parentId, space.folders[0].id);
  assert.deepEqual(applied.pages.filter(p => p.spaceId === target.id).map(p => p.folderId),
    [space.folders[1].id, space.folders[1].id]);
  assert.deepEqual(applied.cards.filter(c => c.pageId === pages[0].id), pages[0].cards);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await button(page.locator("nav"), "Lenses").click();
  await page.locator(".petal-canvas").getByText("Focus the lens", { exact: true }).waitFor();
}

export async function testPlanAppend(page) {
  await start(page);
  const root = dialog(page);
  const prompt = "Add two pages to the current Space";
  await editor(page).fill(prompt);
  for (const [action, prefix] of [["New Space", "/space"], ["In this Space", "/pages"]]) {
    await button(page, "Plan pages").click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    assert.equal(await editor(page).inputValue(), prefix + " " + prompt);
    assert.equal(await page.evaluate(() => window.requests.length), 0);
  }
  await proposal(page, await editor(page).inputValue(), draft([
    outline("Index", ["Studies"], "Reading list"),
    outline("Practice", ["Studies", "Week one"], "Try it"),
  ]));
  // Keep a concurrent, unrelated folder edit in the target Space.
  await button(page.locator("aside"), "New Folder").click();
  const folder = field(page.locator("aside"), "Folder name");
  await folder.fill("Archive");
  await folder.press("Enter");
  await button(page.locator("nav"), "Archive").waitFor();
  await button(page, "Review plan").click();
  // The shared mock returns no catalog prices. Never treat this as free.
  await root.getByText(/No price available/).waitFor();
  assert.equal(await button(root, "Generate pages").isDisabled(), true);
  await root.getByRole("checkbox", { name: "Use request limit only" }).click();
  await button(root, "Generate pages").click();
  await pendingPage(page, 2, /Reading list/);
  await answer(page, { answer: "", operations: [note("Read", "A book")] });
  await pendingPage(page, 3, /Try it/);
  await answer(page, { answer: "", operations: [note("Exercise", "Write a line")] });
  const apply = button(root, "Apply plan");
  await apply.waitFor();
  const before = await snapshot(page);
  assert.equal(planOf(before).target.id, "s");
  assert.equal(planOf(before).target.fresh, false);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "petaldeck.workspace.v1" && JSON.parse(value).chat?.messages.at(-1).stage.status === "applied") {
        Storage.prototype.setItem = write;
        throw new Error("Simulated disk failure");
      }
      return write.call(this, key, value);
    };
  });
  await apply.click();
  await root.getByText(/Couldn’t access this conversation/).waitFor();
  const failed = await snapshot(page);
  assert.equal(planOf(failed).status, "pending");
  assert.deepEqual(canvasOf(failed), canvasOf(before));
  await apply.click();
  await page.getByRole("heading", { name: "Index", exact: true }).waitFor();
  await page.reload();
  await button(page.locator("nav"), "Archive").waitFor();
  const after = await snapshot(page);
  assert.equal(planOf(after).status, "applied");
  assert.equal(after.spaces.length, before.spaces.length);
  assert.deepEqual(after.spaces[1], before.spaces[1]);
  assert.deepEqual(after.spaces[0].folders.map(f => f.name), ["Archive", "Studies", "Week one"]);
  assert.equal(after.spaces[0].folders[0].id, before.spaces[0].folders[0].id);
  assert.equal(after.pages.length, before.pages.length + 2);
  assert.equal(after.cards.length, before.cards.length + 2);
  for (const item of before.cards) assert.deepEqual(after.cards.find(c => c.id === item.id), item);
}

export async function testPlanReplay(page) {
  await pricedModel(page);
  await start(page);
  await proposal(page, "/pages Add a page", draft([outline("Private draft", [], "Do not duplicate")]));
  const root = dialog(page);
  await button(page, "Review plan").click();
  await button(root, "Generate pages").click();
  await pendingPage(page, 2, /Do not duplicate/);
  await answer(page, { answer: "", operations: [note("Initial", "Plan version")] });
  await button(root, "Apply plan").waitFor();
  // A different window has already applied this exact snapshot, renamed its
  // page and edited the card. A stale second click must show those changes.
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const plan = snap.chat.messages.at(-1).stage;
    plan.status = "applied";
    const p = plan.pages[0];
    snap.pages.push({ id: p.id, spaceId: plan.target.id, orderIndex: 3, title: "Published" });
    snap.cards.push({ ...p.cards[0], data: { html: "<p>Later edit</p>" } });
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await button(root, "Apply plan").click();
  await page.getByRole("heading", { name: "Published", exact: true }).waitFor();
  await page.locator(".petal-canvas").getByText("Later edit", { exact: true }).waitFor();
  assert.equal((await snapshot(page)).pages.filter(p => p.title === "Published").length, 1);
}

export async function testPlanGuard(page) {
  await pricedModel(page);
  await start(page);
  const root = dialog(page);
  await proposal(page, "Make a new Space", draft([outline("Safety", [], "Use examples")], "new"));
  await button(page, "Review plan").click();
  const limit = root.getByLabel("Budget (USD)", { exact: true });
  await limit.fill("0.001");
  await root.getByText(/Estimated cost exceeds your budget/).waitFor();
  assert.equal(await button(root, "Generate pages").isDisabled(), true);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await limit.fill("0.20");
  // Usage can arrive without choices at the very end. A billed generation
  // still counts even when its operations fail validation and require retry.
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = async (url, options) => {
      if (!String(url).endsWith("/chat/completions")) return fetch(url, options);
      window.fetch = fetch;
      window.requests.push(JSON.parse(options.body));
      window.reservation = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat.messages.at(-1).stage;
      const operations = [{ op: "update_card", cardId: "note", title: "Overwrite" }];
      const content = JSON.stringify({ answer: "", operations });
      return new Response([
        "data: " + JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] }),
        'data: {"choices":[],"usage":{"cost":0.015}}',
        "data: [DONE]", "",
      ].join("\n\n"), { headers: { "Content-Type": "text/event-stream" } });
    };
  });
  await button(root, "Generate pages").click();
  await root.getByText(/Invalid page/).waitFor();
  const invalid = await snapshot(page);
  assert.ok(await page.evaluate(() => window.reservation.reservedMicros > 0));
  assert.equal(planOf(invalid).spentMicros, 15000);
  assert.equal(planOf(invalid).reservedMicros, undefined);
  assert.equal(planOf(invalid).pages[0].cards, undefined);
  assert.equal(await button(root, "Apply plan").count(), 0);
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  await button(root, "Resume generation").click();
  await pendingPage(page, 3, /Use examples/);
  await answer(page, { answer: "", operations: [note("New", "Only in preview")] });
  await button(root, "Apply plan").waitFor();
  await button(root, "Close").click();
  const sidebar = page.locator("aside");
  await button(sidebar, "Home").click();
  const space = field(sidebar, "Space name");
  await space.fill("Light");
  await space.press("Enter");
  await sidebar.getByRole("button", { name: "Light", exact: true, pressed: true }).waitFor();
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).spaces.some(s => s.name === "Light"));
  const concurrent = canvasOf(await snapshot(page));
  assert.equal(concurrent.spaces.length, invalid.spaces.length + 1);
  await button(page, "Review plan").click();
  await button(root, "Apply plan").click();
  await root.getByText(/That name is already in use/).waitFor();
  await button(root, "Discard").click();
  await button(root, "Cancel").click();
  assert.equal(planOf(await snapshot(page)).status, "pending");
  await button(root, "Discard").click();
  await button(root, "Discard plan").click();
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat.messages.at(-1).stage.status === "discarded");
  const discarded = await snapshot(page);
  assert.deepEqual(canvasOf(discarded), concurrent);
  assert.equal(await page.evaluate(() => window.requests.length), 3);
}

const findFolder = root => root.getByRole("combobox", { name: "Search folders" });
const chooseFolder = root => button(root, "Choose folder");
const firstTrail = [{ id: "lab", name: "Private / Lab" }, { id: "branch", name: "Spring" }];

async function pickFolder(root, folder) {
  await chooseFolder(root).click();
  await findFolder(root).fill(folder);
  await root.getByRole("option", { name: folder, exact: true }).click();
  await root.getByRole("listbox").waitFor({ state: "hidden" });
}

async function savePath(page, id, index) {
  await button(dialog(page), "Save changes").click();
  await page.waitForFunction(({ id, index }) => {
    const { stage } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1")).chat.messages.at(-1);
    return stage.pages[index].existingFolder?.at(-1).id === id;
  }, { id, index });
}

async function reopen(page, prompt) {
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await start(page);
  await button(page, "Recent").click();
  await page.getByText(prompt, { exact: true }).click();
  await button(page, "Review plan").click();
  assert.equal(await page.evaluate(() => window.requests.length), 0);
}

export async function testPlanFolderChoice(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await pricedModel(page);
  await start(page);
  await page.setViewportSize({ width: 980, height: 640 });
  const root = dialog(page);
  const base = canvasOf(await snapshot(page));
  const prompt = "/pages Make two reference pages";
  await proposal(page, prompt, draft([
    outline("Prisms", ["Logs"], "Compare prisms"),
    outline("Mirrors", ["Temporary"], "Reflect light"),
  ]));
  await button(page, "Review plan").click();
  await root.getByText(/This folder already exists/).waitFor();
  assert.equal(await button(root, "Generate pages").isDisabled(), true);
  const toggle = chooseFolder(root);
  const search = findFolder(root);
  const iconX = () => toggle.locator("svg").last().evaluate(el => el.getBoundingClientRect().left);
  await toggle.waitFor();
  await page.waitForFunction(() => document.querySelector(".plan-dialog")?.getBoundingClientRect().width > 900);
  // Sample layout on each frame, including closing. The trigger must not
  // jump when an editable new path becomes a saved folder breadcrumb.
  const motion = () => toggle.evaluate(async el => {
    const size = () => el.closest(".plan-location").getBoundingClientRect().height;
    const heights = [size()];
    el.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      heights.push(size());
    } while (performance.now() - start < 480);
    return heights;
  });
  const opens = await motion();
  const startX = await iconX();
  const visible = await search.evaluate(el => {
    const box = el.closest(".plan-location").getBoundingClientRect();
    const view = el.closest(".plan-pane").getBoundingClientRect();
    return document.activeElement === el && box.top >= view.top && box.bottom <= view.bottom;
  });
  assert.ok(visible, "The drawer must open inside the visible plan editor");
  const closes = await motion();
  assert.ok(await toggle.evaluate(el => el === document.activeElement));
  for (const series of [opens, closes.reverse()]) {
    assert.ok(series.at(-1) > series[0] + 100);
    assert.ok(series.some(h => h > series[0] + 2 && h < series.at(-1) - 2), "Missing folder transition");
  }
  await toggle.press("ArrowDown");
  assert.ok(await root.getByRole("option").count() < 40, "Large trees must not mount all folders");
  await search.press("End");
  await page.waitForFunction(() => document.querySelector(".plan-folder-options")?.scrollTop > 0);
  const last = root.getByRole("option", { name: "Shelf 79", exact: true });
  await last.waitFor();
  assert.ok(Number(await last.getAttribute("aria-setsize")) > 80);
  assert.equal(await last.getAttribute("aria-posinset"), await last.getAttribute("aria-setsize"));
  assert.equal(await search.getAttribute("aria-activedescendant"), await last.getAttribute("id"));
  await search.press("Enter");
  await toggle.getByText("Shelf 79").waitFor();
  await toggle.click();
  await last.waitFor();
  assert.equal(await last.getAttribute("aria-selected"), "true");
  await search.press("Home");
  await root.getByRole("option", { name: "Top level", exact: true }).waitFor();
  // Wheel far enough to replace every mounted option. Click at the same
  // physical spot without letting the test driver scroll a locator for us.
  const list = root.getByRole("listbox");
  const box = await list.boundingBox();
  const x = box.x + box.width * 0.4;
  const y = box.y + box.height * 0.5;
  await page.waitForFunction(({ x, y }) =>
    !!document.elementFromPoint(x, y)?.closest('[role="listbox"]'), { x, y });
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 1420);
  const picked = await page.waitForFunction(({ x, y }) => {
    const item = document.elementFromPoint(x, y)?.closest('[role="option"]:not([inert])');
    return Number(item?.getAttribute("aria-posinset")) > 30 && item.textContent;
  }, { x, y });
  await page.mouse.click(x, y);
  await toggle.getByText(await picked.jsonValue(), { exact: true }).waitFor();
  await toggle.click();
  await search.fill("Other Space");
  await root.getByText("No matching folders").waitFor();
  await search.press("Enter");
  assert.ok(await search.isVisible());
  await search.fill("Repeat");
  await root.getByRole("option", { name: "Repeat · 2" }).waitFor();
  await root.getByRole("option", { name: "Repeat · 3" }).waitFor();
  assert.equal(await root.getByRole("option", { name: "Repeat · 1", exact: true }).count(), 1);
  await search.fill("Top level");
  await root.getByRole("option", { name: "Top level · 1", exact: true }).waitFor();
  await search.press("Escape");
  assert.ok(await toggle.evaluate(el => el === document.activeElement));
  await toggle.click();
  await search.fill("notes Lenses");
  await search.press("Enter");
  const leaf = toggle.getByText("Lenses", { exact: true });
  assert.ok(await leaf.evaluate(el => el.clientWidth >= el.scrollWidth && el.getBoundingClientRect().right <=
    el.closest("button").getBoundingClientRect().right), "Long paths should keep the selected folder visible");
  await pickFolder(root, "Top level");
  const path = field(root, "Folder path");
  assert.equal(await path.inputValue(), "");
  await pickFolder(root, "Logs");
  await pickFolder(root, "New folder path");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Folder path");
  await path.fill("New/Path");
  assert.equal(await path.inputValue(), "New/Path");
  await toggle.click();
  await search.fill("Spring");
  await root.getByRole("option", { name: "Private / Lab › Spring" }).waitFor();
  assert.equal(await root.getByRole("option", { name: /Spring/ }).count(), 2);
  await search.press("Home");
  await search.press("Enter");
  await button(root, "Use for all pages").waitFor();
  await root.locator(".plan-folder-options").waitFor({ state: "detached" });
  assert.ok(Math.abs(await iconX() - startX) <= 1, "The folder chevron must stay anchored");
  assert.equal(await toggle.evaluate(el => getComputedStyle(el).outlineStyle), "none");
  const title = field(root, "Page title");
  await title.fill("Kept");
  await root.getByText(/A page with this title already exists/).waitFor();
  assert.ok(await button(root, "Generate pages").isDisabled());
  await title.fill("Mirrors");
  await button(root, "Use for all pages").click();
  await root.getByText(/Two planned pages/).waitFor();
  await button(root, "Undo folder change").click();
  await root.getByText(/Two planned pages/).waitFor({ state: "hidden" });
  await title.fill("Prisms");
  await button(root, "Use for all pages").click();
  await savePath(page, "branch", 1);
  const selected = planOf(await snapshot(page));
  for (const p of selected.pages) {
    assert.deepEqual(p.existingFolder, firstTrail);
    assert.deepEqual(p.path, []);
  }
  assert.deepEqual(canvasOf(await snapshot(page)), base);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await reopen(page, prompt);
  await button(root, "Generate pages").click();
  await pendingPage(page, 1, /Compare prisms/);
  await answer(page, { answer: "", operations: [note("Prism", "Dispersion")] });
  await pendingPage(page, 2, /Reflect light/);
  await answer(page, { answer: "", operations: [note("Mirror", "Reflection")] });
  await button(root, "Apply plan").waitFor();
  const generated = planOf(await snapshot(page));
  assert.doesNotMatch(JSON.stringify(await page.evaluate(() => window.requests)), /existingFolder|Private \/ Lab|Spring|Temporary|other-branch/);
  await button(root, "Mirrors").click();
  await root.getByText("Reflection", { exact: true }).waitFor();
  await button(root, "Edit plan").click();
  await pickFolder(root, "Logs › Spring");
  await savePath(page, "other-branch", 1);
  await button(root, "Preview").click();
  await root.locator(".plan-pane").getByText("Logs › Spring").waitFor();
  await button(root, "Apply plan").click();
  await page.getByRole("heading", { name: "Prisms", exact: true }).waitFor();
  await page.locator('nav [aria-current="page"]').filter({ hasText: "Prisms" }).waitFor();
  const after = await snapshot(page);
  assert.equal(planOf(after).status, "applied");
  assert.equal(planOf(after).spentMicros, generated.spentMicros);
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  assert.deepEqual(after.spaces, base.spaces);
  assert.deepEqual(after.pages.slice(0, base.pages.length), base.pages);
  assert.deepEqual(after.cards.slice(0, base.cards.length), base.cards);
  assert.deepEqual(after.pages.slice(base.pages.length).map(p => p.folderId), ["branch", "other-branch"]);
  assert.deepEqual(after.cards.slice(base.cards.length), generated.pages.flatMap(p => p.cards));
}

export async function testPlanFolderRestore(page) {
  await pricedModel(page);
  await start(page);
  const root = dialog(page);
  const prompt = "/pages Create one new record";
  await proposal(page, prompt, draft([outline("Lesson", [], "First task")]));
  await button(page, "Review plan").click();
  await pickFolder(root, "Private / Lab › Spring");
  // The user has not saved the selection yet. A competing rename must
  // report the failed preflight inside the sheet without a paid request.
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    data.pages.find(p => p.id === "earlier").title = "Lesson";
    localStorage.setItem(key, JSON.stringify(data));
  });
  await button(root, "Generate pages").click();
  const changed = root.getByText(/The destination or saved plan changed/);
  await changed.waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  const untouched = planOf(await snapshot(page));
  assert.equal(untouched.attempts, 0);
  assert.equal(untouched.pages[0].existingFolder, undefined);
  await field(root, "Page title").fill("Extra lesson");
  await changed.waitFor({ state: "hidden" });
  await button(root, "Generate pages").click();
  await pendingPage(page, 2, /First task/);
  await answer(page, { answer: "", operations: [note("Bright", "Retained lesson")] });
  await button(root, "Apply plan").waitFor();
  // Another window replaces the folder at the same visible path.
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    data.spaces[0].folders.find(f => f.id === "branch").id = "replaced";
    data.pages.find(p => p.id === "earlier").folderId = "replaced";
    localStorage.setItem(key, JSON.stringify(data));
  });
  const before = await snapshot(page);
  await button(root, "Apply plan").click();
  await root.getByText(/The destination or saved plan changed/).waitFor();
  assert.deepEqual(canvasOf(await snapshot(page)), canvasOf(before));
  await reopen(page, prompt);
  await root.getByText(/Choose a folder again/).waitFor();
  assert.equal(await button(root, "Apply plan").isDisabled(), true);
  await button(root, "Review page").click();
  await pickFolder(root, "Private / Lab › Spring");
  await savePath(page, "replaced", 0);
  await button(root, "Preview").click();
  await button(root, "Apply plan").click();
  await page.getByRole("heading", { name: "Extra lesson", exact: true }).waitFor();
  const after = await snapshot(page);
  assert.equal(after.pages.at(-1).folderId, "replaced");
  assert.equal(after.pages.find(p => p.id === "earlier").title, "Lesson");
  assert.equal(after.pages.length, before.pages.length + 1);
  assert.deepEqual(after.spaces, before.spaces);
  assert.deepEqual(planOf(after).pages[0].cards, planOf(before).pages[0].cards);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
}
