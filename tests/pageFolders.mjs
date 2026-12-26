import assert from "node:assert/strict";

export async function testPageFolders(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  const sidebar = page.locator("aside");
  const nav = sidebar.locator("nav");
  const button = (name, scope = sidebar) => scope.getByRole("button", { name, exact: true });
  const row = name => nav.locator(".petal-sidebar-row").filter({ has: button(name, page) });
  const menu = page.getByRole("menu");
  const item = name => menu.getByRole("menuitem", { name, exact: true });
  const create = async (kind, name, parent) => {
    if (parent) {
      await open(parent);
      await item("New " + kind).click();
    } else await button("New " + kind).click();
    const input = sidebar.getByRole("textbox", { name: kind === "Folder" ? "Folder name" : "Page title" });
    await input.fill(name);
    await input.press("Enter");
    await button(name, nav).waitFor();
  };
  const open = async (name, kind = "Folder") => {
    const target = row(name);
    await target.hover();
    await button(kind + " actions", target).click();
    await menu.waitFor();
  };
  const move = async (name, destination, kind = "Page") => {
    await open(name, kind);
    await item(destination).click();
    await menu.waitFor({ state: "hidden" });
  };
  const labels = () => nav.locator('.petal-sidebar-row:not([inert]) .petal-tree-label').allTextContents();
  const waitStored = async (title, parent) => {
    await page.waitForFunction(([title, parent]) => {
      const { spaces, pages } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
      const entry = pages.find(p => p.title === title);
      const folder = spaces[0].folders.find(f => f.name === parent);
      return entry && entry.folderId === folder?.id && (!parent || folder);
    }, [title, parent]);
  };

  await button("Board", nav).waitFor();
  const focused = async target => {
    await target.waitFor();
    await page.waitForFunction(el => el === document.activeElement, await target.elementHandle());
  };
  const title = sidebar.getByRole("textbox", { name: "Page title" });
  await button("New Page").click();
  await title.fill("Cancelled draft");
  // Reopen inside the exit animation, without waiting for a layout frame.
  await title.evaluate(input => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  await focused(button("New Page"));
  await page.keyboard.press("Enter");
  await focused(title);
  assert.equal(await title.inputValue(), "");
  await title.press("Escape");
  await focused(button("New Page"));
  await create("Folder", "Library");
  await open("Library");
  await item("New Page").click();
  await title.fill("Another draft");
  await title.press("Escape");
  await focused(button("Folder actions", row("Library")));
  await create("Folder", "Science", "Library");
  await create("Folder", "Light", "Science");
  await create("Page", "Optics", "Light");
  await create("Page", "Reading", "Library");
  await create("Page", "Home page");
  assert.deepEqual(await labels(), ["Library", "Science", "Light", "Optics", "Reading", "Board", "Home page"]);
  await open("Library");
  assert.equal(await item("Library / Science / Light").count(), 0);
  await page.keyboard.press("Escape");
  await move("Board", "Library / Science / Light");
  await waitStored("Board", "Light");
  await move("Board", "Move up");
  assert.deepEqual(await labels(), ["Library", "Science", "Light", "Board", "Optics", "Reading", "Home page"]);
  await move("Board", "Move down");
  await move("Board", "Top level");
  await waitStored("Board", null);

  // Closing a branch eases the remaining rows into place. A search jump
  // must re-open the entire selected path, even at depth three.
  const frames = await button("Library", nav).evaluate(async el => {
    const list = el.closest("nav");
    const y = () => list.querySelector('[data-tree-key="page:p"]').getBoundingClientRect().top;
    const values = [y()];
    el.click();
    const start = performance.now();
    while (performance.now() - start < 530) {
      await new Promise(requestAnimationFrame);
      values.push(y());
    }
    return values;
  });
  assert.ok(frames.some(y => y > frames.at(-1) + 2 && y < frames[0] - 2));
  assert.deepEqual(await labels(), ["Library", "Home page", "Board"]);
  const search = page.getByRole("combobox").first();
  await search.fill("Optics");
  await search.press("Enter");
  await nav.locator('[aria-current="page"]').filter({ hasText: "Optics" }).waitFor();
  await button("Library", nav).click();
  await nav.locator('[aria-current="page"]').waitFor({ state: "detached" });
  await search.fill("");
  await search.fill("Optics");
  assert.equal(await button("Library", nav).getAttribute("aria-expanded"), "false");
  await search.press("Enter");
  await nav.locator('[aria-current="page"]').filter({ hasText: "Optics" }).waitFor();
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await row("Light").hover();
  await button("Rename folder", row("Light")).click();
  const edit = nav.getByRole("textbox", { name: "Rename folder" });
  await edit.fill("Physics");
  await edit.press("Enter");
  await waitStored("Optics", "Physics");
  await focused(button("Rename folder", row("Physics")));
  await move("Physics", "Top level", "Folder");
  await move("Physics", "Move up", "Folder");
  assert.deepEqual((await labels()).slice(0, 2), ["Physics", "Optics"]);
  await move("Physics", "Library / Science", "Folder");
  await row("Science").hover();
  await button("Delete folder", row("Science")).click();
  await button("Cancel", nav).click();
  await button("Science", nav).waitFor();
  await button("Cancel", nav).waitFor({ state: "detached" });
  await focused(button("Delete folder", row("Science")));
  await page.keyboard.press("Enter");
  await focused(button("Cancel", nav));
  await page.keyboard.press("Escape");
  await focused(button("Delete folder", row("Science")));
  await row("Science").hover();
  await button("Delete folder", row("Science")).click();
  await button("Delete", nav).click();
  await page.waitForFunction(() => {
    const { spaces } = JSON.parse(localStorage.getItem("petaldeck.workspace.v1"));
    const folders = spaces[0].folders;
    return folders.length === 2 &&
      folders.find(f => f.name === "Physics")?.parentId === folders.find(f => f.name === "Library")?.id;
  });
  await page.reload();
  await button("Library", nav).waitFor();
  if ((await button("Library", nav).getAttribute("aria-expanded")) === "false") await button("Library", nav).click();
  if ((await button("Physics", nav).getAttribute("aria-expanded")) === "false") await button("Physics", nav).click();
  assert.deepEqual(await labels(), ["Library", "Physics", "Optics", "Reading", "Home page", "Board"]);
  await button("Board", nav).dragTo(button("Physics", nav));
  await waitStored("Board", "Physics");
  await button("Board", nav).dragTo(button("Optics", nav), { targetPosition: { x: 22, y: 4 } });
  assert.deepEqual((await labels()).slice(2, 4), ["Board", "Optics"]);
  await button("Board", nav).dragTo(sidebar.getByText("Pages", { exact: true }));
  await waitStored("Board", null);
  // Entries may interleave in storage even though the tree groups siblings.
  // Removing the active page must keep the user in the same branch.
  await create("Page", "Waves", "Physics");
  await row("Waves").hover();
  await button("Delete page", row("Waves")).click();
  await button("Delete", nav).click();
  await nav.locator('[aria-current="page"]').filter({ hasText: "Optics" }).waitFor();
}
