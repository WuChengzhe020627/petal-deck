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

export async function testPlanKeyboard(page) {
  await start(page);
  await proposal(page, "/pages Compare", draft([
    { ...outline("First", [], "Topic one"), count: 5 },
    outline("Second", [], "Topic two"),
  ]));
  const root = dialog(page);
  const focused = async name => {
    await page.waitForFunction(name => {
      const el = document.activeElement;
      return el?.matches('.plan-dialog button:enabled:not([inert] *)') &&
        (el.getAttribute("aria-label") ?? el.textContent.trim()) === name;
    }, name);
  };
  await button(page, "Review plan").press("Enter");
  await button(root, "Move down").press("Enter");
  await focused("Move up");
  await page.keyboard.press("Enter");
  await focused("Move down");
  await button(root, "More cards").press("Enter");
  await focused("Fewer cards");
  await button(root, "Remove page").press("Enter");
  await focused("Second");
  await button(root, "Discard").press("Enter");
  await focused("Cancel");
  await page.keyboard.press("Escape");
  await focused("Discard");
  await page.keyboard.press("Enter");
  await focused("Cancel");
  await page.keyboard.press("Enter");
  await focused("Discard");
  await page.keyboard.press("Escape");
  await root.waitFor({ state: "hidden" });
  assert.ok(await button(page, "Review plan").evaluate(el => el === document.activeElement));
  const saved = planOf(await snapshot(page));
  assert.equal(saved.status, "pending");
  assert.equal(saved.pages.length, 2);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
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
  await button(root, "Close").click();
  await button(page, "New chat").click();
  await button(page, "Recent").click();
  const chat = page.locator("[data-chat-row]").filter({ hasText: prompt });
  await chat.getByText("Draft", { exact: true }).waitFor();
  // Native storage may return the same proposal with sorted object keys.
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const snap = JSON.parse(localStorage.getItem(key));
    const row = snap.chat.messages.at(-1);
    row.stage = Object.fromEntries(Object.entries(row.stage).reverse());
    localStorage.setItem(key, JSON.stringify(snap));
  });
  await button(chat, prompt).click();
  await button(page, "Review plan").click();
  assert.equal(await field(root, "Page brief").inputValue(), "Split white light [W1]");
  assert.equal(planOf(await snapshot(page)).pages[0].brief, "Plane mirrors");
  assert.equal(await page.evaluate(() => window.requests.length), 1);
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
  await root.getByText(/Couldn’t confirm the changes were applied locally/).waitFor();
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

export async function testReviewRevision(page) {
  await pricedModel(page);
  await start(page);
  const prompt = "/pages Draft an outline";
  await proposal(page, prompt, draft([outline("Draft", [], "Original brief")]));
  const before = canvasOf(await snapshot(page));
  const root = dialog(page);
  await button(page, "Review plan").click();
  await field(root, "Page brief").fill("Private unsaved edit");
  await button(root, "Close").click();
  await button(page, "New chat").click();
  await button(page, "Recent").click();
  const chat = page.locator("[data-chat-row]").filter({ hasText: prompt });
  await chat.getByText("Draft", { exact: true }).waitFor();
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    data.chat.messages.at(-1).stage.pages[0].brief = "Revised in another window";
    localStorage.setItem(key, JSON.stringify(data));
  });
  await button(chat, prompt).click();
  await page.getByText(/The destination or saved plan changed/).waitFor();
  await button(page, "Review plan").click();
  assert.equal(await field(root, "Page brief").inputValue(), "Revised in another window");
  assert.ok(await button(root, "Save changes").isDisabled());
  assert.deepEqual(canvasOf(await snapshot(page)), before);
  assert.equal(await page.evaluate(() => window.requests.length), 1);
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
  const list = root.getByRole("listbox");
  const bounds = await list.boundingBox();
  const parked = { x: Math.floor(bounds.x + bounds.width / 2), y: Math.floor(bounds.y + bounds.height / 2) };
  await page.mouse.move(parked.x, parked.y);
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
  // As the drawer opens under a stationary mouse, WebKit can send another
  // pointermove. Replay those coordinates over a different visible row.
  await page.waitForFunction(({ x, y }) => {
    const item = document.elementFromPoint(x, y)?.closest('[role="option"]:not([inert])');
    return item && item.getAttribute("aria-posinset") !== item.getAttribute("aria-setsize");
  }, parked);
  await page.mouse.move(parked.x, parked.y);
  await page.evaluate(() => new Promise(requestAnimationFrame));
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
  const box = await list.boundingBox();
  const x = box.x + box.width * 0.4;
  const y = box.y + box.height * 0.5;
  await page.waitForFunction(({ x, y }) =>
    !!document.elementFromPoint(x, y)?.closest('[role="option"]:not([inert])'), { x, y });
  await page.mouse.move(x, y);
  await page.waitForFunction(({ x, y }) => {
    const item = document.elementFromPoint(x, y)?.closest('[role="option"]:not([inert])');
    return item?.id && item.id === document.querySelector(".plan-location [role=combobox]")?.getAttribute("aria-activedescendant");
  }, { x, y });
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
  // Restore a filtered result while the same DOM node is still fading out.
  // A real pointer click must reach it, even if its keyboard handler works.
  await search.evaluate(async input => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    function type(value) {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    type("Logs");
    await new Promise(requestAnimationFrame);
    type("Repeat");
  });
  await root.getByRole("option", { name: "Repeat · 2", exact: true }).click();
  await toggle.getByText("Repeat · 2", { exact: true }).waitFor();
  await toggle.click();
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

// Measure the child row itself. The parent picker is also closing, so its
// outer height alone would not prove the subfolder has an exit transition.
async function chooseWithMotion(root, name, entering) {
  await chooseFolder(root).click();
  await findFolder(root).fill(name);
  const row = root.getByRole("option", { name, exact: true });
  const frames = await row.evaluate(async el => {
    const view = el.closest(".plan-editor");
    const sample = () => {
      const panel = view.querySelector(".plan-subfolder-drawer");
      return [panel?.getBoundingClientRect().height ?? 0, panel?.inert ?? true];
    };
    const values = [sample()];
    el.click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      values.push(sample());
    } while (performance.now() - start < 500);
    return values;
  });
  if (!entering) {
    assert.ok(frames.some(([height, inert]) => height > 1 && inert), "Exiting inputs must be inert");
    frames.reverse();
  }
  assert.equal(frames[0][0], 0);
  assert.ok(frames.at(-1)[0] > 35);
  assert.ok(frames.some(([h]) => h > 1 && h < frames.at(-1)[0] - 1), "Missing child row transition");
}

export async function testPlanSubfolders(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.locator(".petal-splash").waitFor({ state: "detached" });
  await pricedModel(page);
  await start(page);
  await page.setViewportSize({ width: 940, height: 620 });
  const root = dialog(page);
  const original = canvasOf(await snapshot(page));
  const prompt = "/pages Add two new field guides";
  await proposal(page, prompt, draft([
    outline("Habitat", ["Proposed", "Trip"], "Describe habitats"),
    outline("Calls", ["Separate"], "Describe calls"),
  ]));
  await button(page, "Review plan").click();
  const subpath = field(root, "New subfolder path");
  await chooseWithMotion(root, "Private / Lab › Spring", true);
  assert.equal(await subpath.inputValue(), "");
  await button(root, "Reuse path").click();
  assert.equal(await subpath.inputValue(), "Proposed/Trip");
  await button(root, "Clear subfolder path").click();
  assert.equal(await subpath.inputValue(), "");
  await chooseWithMotion(root, "Top level", false);
  await pickFolder(root, "Private / Lab › Spring");
  await subpath.fill("Filed/Next");
  await root.getByText(/This folder already exists/).waitFor();
  assert.ok(await button(root, "Generate pages").isDisabled());
  assert.ok(await button(root, "Use for all pages").isDisabled());
  await pickFolder(root, "Private / Lab › Spring › Filed");
  assert.equal(await subpath.inputValue(), "Next");
  assert.equal(await subpath.getAttribute("aria-invalid"), "false");
  await subpath.fill("No//Name");
  await root.getByText(/Remove any empty levels/).waitFor();
  assert.ok(await button(root, "Save changes").isDisabled());
  assert.equal(await subpath.getAttribute("aria-invalid"), "true");
  assert.ok(await button(root, "Use for all pages").isDisabled());
  await subpath.press("Escape");
  assert.equal(await subpath.inputValue(), "Next");
  assert.ok(await chooseFolder(root).evaluate(el => el === document.activeElement));
  await pickFolder(root, "Private / Lab › Spring");
  await subpath.fill("Season/May");
  await page.setViewportSize({ width: 582, height: 492 });
  await page.waitForFunction(() => {
    const view = document.querySelector(".plan-pane")?.getBoundingClientRect();
    const parent = document.querySelector(".plan-location")?.getBoundingClientRect();
    const child = document.querySelector(".plan-subfolder input");
    return view && parent && child && child === document.activeElement && parent.top >= view.top &&
      child.getBoundingClientRect().bottom <= view.bottom - 8;
  });
  await page.setViewportSize({ width: 940, height: 620 });
  await subpath.press("Enter");
  const trail = "Private / Lab › Spring › Season › May";
  const all = button(root, "Use for all pages");
  await all.click();
  const pathCount = () => root.locator(".plan-list li").filter({ hasText: trail }).count();
  assert.equal(await pathCount(), 2);
  await button(root, "Undo folder change").click();
  assert.equal(await pathCount(), 1);
  await root.locator(".plan-list").getByText("Separate", { exact: true }).waitFor();
  await all.click();
  await savePath(page, "branch", 1);
  const saved = await snapshot(page);
  assert.deepEqual(canvasOf(saved), original);
  assert.ok(planOf(saved).pages.every(p => p.path.join("/") === "Season/May"));
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await reopen(page, prompt);
  assert.equal(await subpath.inputValue(), "Season/May");
  await button(root, "Generate pages").click();
  await pendingPage(page, 1, /Describe habitats/);
  await answer(page, { answer: "", operations: [note("Trees", "Open forest")] });
  await pendingPage(page, 2, /Describe calls/);
  await answer(page, { answer: "", operations: [note("Chirps", "Quiet chirps")] });
  await button(root, "Apply plan").waitFor();
  await root.getByText(/2 new folders/).waitFor();
  const generated = planOf(await snapshot(page));
  assert.doesNotMatch(JSON.stringify(await page.evaluate(() => window.requests)),
    /existingFolder|Private \/ Lab|Spring|Season|May|Proposed|Separate/);
  await button(root, "Habitat").click();
  await root.locator(".plan-pane").getByText(trail, { exact: true }).waitFor();
  await button(root, "Calls").click();
  await root.getByText("Quiet chirps", { exact: true }).waitFor();
  await button(root, "Edit plan").click();
  await pickFolder(root, "Logs › Spring");
  assert.equal(await subpath.inputValue(), "Season/May");
  await savePath(page, "other-branch", 1);
  await button(root, "Preview").click();
  await root.locator(".plan-pane").getByText("Logs › Spring › Season › May", { exact: true }).waitFor();
  await root.getByText(/4 new folders/).waitFor();
  await button(root, "Apply plan").click();
  await page.getByRole("heading", { name: "Habitat", exact: true }).waitFor();
  const after = await snapshot(page);
  const folders = after.spaces[0].folders;
  const old = original.spaces[0].folders;
  assert.deepEqual(folders.slice(0, old.length), old);
  assert.equal(folders.length, old.length + 4);
  assert.deepEqual(after.pages.slice(0, original.pages.length), original.pages);
  assert.deepEqual(after.cards.slice(0, original.cards.length), original.cards);
  const parents = after.pages.slice(-2).map(p => {
    const month = folders.find(f => f.id === p.folderId);
    const season = folders.find(f => f.id === month.parentId);
    assert.equal(month.name, "May");
    assert.equal(season.name, "Season");
    return season.parentId;
  });
  assert.deepEqual(parents, ["branch", "other-branch"]);
  assert.deepEqual(after.cards.slice(-2), generated.pages.flatMap(p => p.cards));
  assert.equal(planOf(after).spentMicros, generated.spentMicros);
  assert.equal(await page.evaluate(() => window.requests.length), 2);
}

export async function testPlanSubfolderConflict(page) {
  await pricedModel(page);
  await start(page);
  const root = dialog(page);
  const prompt = "/pages New archive pages";
  await proposal(page, prompt, draft([
    outline("Kept", [], "Describe optics"), outline("Reading", [], "Short reading"),
  ]));
  await button(page, "Review plan").click();
  const input = field(root, "New subfolder path");
  const deep = n => Array.from({ length: n }, (_, i) => "Depth" + (i + 1)).join(" › ");
  await pickFolder(root, deep(64));
  await root.getByText(/deepest level/).waitFor();
  assert.equal(await input.count(), 0);
  await pickFolder(root, deep(61));
  await input.fill("One/Two/Three/Four");
  await root.getByText(/64 overall/).waitFor();
  assert.ok(await button(root, "Generate pages").isDisabled());
  await input.fill("One/Two/Three");
  await root.getByText(/64 overall/).waitFor({ state: "hidden" });
  await button(root, "Clear subfolder path").click();
  await pickFolder(root, "Private / Lab › Spring");
  await root.getByText(/A page with this title already exists/).waitFor();
  await input.fill("Archive");
  await button(root, "Use for all pages").click();
  await button(root, "Generate pages").click();
  await pendingPage(page, 2, /Describe optics/);
  await answer(page, { answer: "", operations: [note("Prism", "White light")] });
  await pendingPage(page, 3, /Short reading/);
  await answer(page, { answer: "", operations: [note("Optics", "Light bends")] });
  await button(root, "Apply plan").waitFor();
  await root.getByText(/1 new folder/).waitFor();
  await page.evaluate(() => {
    const key = "petaldeck.workspace.v1";
    const data = JSON.parse(localStorage.getItem(key));
    data.spaces[0].folders.push({ id: "racing", name: "Archive", parentId: "branch" });
    localStorage.setItem(key, JSON.stringify(data));
  });
  const before = await snapshot(page);
  await button(root, "Apply plan").click();
  await root.getByText(/The destination or saved plan changed/).waitFor();
  assert.deepEqual(canvasOf(await snapshot(page)), canvasOf(before));
  await reopen(page, prompt);
  await root.getByText(/This folder already exists/).waitFor();
  assert.ok(await button(root, "Apply plan").isDisabled());
  await button(root, "Review page").click();
  assert.equal(await input.inputValue(), "Archive");
  await input.fill("Archive B");
  await button(root, "Use for all pages").click();
  await button(root, "Save changes").click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("petaldeck.workspace.v1"))
    .chat.messages.at(-1).stage.pages.every(p => p.path[0] === "Archive B"));
  await button(root, "Preview").click();
  await button(root, "Apply plan").click();
  await page.getByRole("heading", { name: "Kept", exact: true }).waitFor();
  const after = await snapshot(page);
  const folders = after.spaces[0].folders;
  assert.deepEqual(folders.slice(0, -1), before.spaces[0].folders);
  assert.equal(folders.at(-1).name, "Archive B");
  assert.equal(folders.at(-1).parentId, "branch");
  assert.ok(after.pages.slice(-2).every(p => p.folderId === folders.at(-1).id));
  assert.deepEqual(after.pages.slice(0, -2), before.pages);
  assert.deepEqual(after.cards.slice(-2), planOf(before).pages.flatMap(p => p.cards));
  assert.equal(await page.evaluate(() => window.requests.length), 0);
}
