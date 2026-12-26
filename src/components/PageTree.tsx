import { useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ChevronRight, Ellipsis, Folder, Pencil, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { MAX_FOLDER_DEPTH, validFolders } from "@/lib/folders";
import { cardHints, pageLabels } from "@/lib/pageLabels";
import { followScroll } from "@/lib/observeSize";
import { selectionSpring } from "@/lib/motion";
import type { SearchJump } from "@/lib/workspaceSearch";
import type { CardRecord, FolderRecord, PageRecord, PageTemplateId } from "@/types/workspace";
import { PageActions } from "./PageActions";
import { PageHeader, type Creation } from "./PageHeader";
import { canNest, dissolve, orderedTree, relocate, type PageNode } from "./pageOrder";
import { SidebarLabel, SidebarRow, revealPage } from "./SidebarRow";
import { InlineRename } from "./ui/InlineRename";
import { PetalTooltip } from "./ui/PetalTooltip";
import "./pageTree.css";

interface Props {
  collapsed: boolean;
  resizing: boolean;
  folders?: FolderRecord[];
  pages: PageRecord[];
  cards: CardRecord[];
  activePageId: string;
  searchJump: SearchJump | null;
  onSelectPage: (id: string) => void;
  onCreatePage: (title: string, template: PageTemplateId, folderId?: string) => void;
  onRenamePage: (id: string, name: string) => void;
  onDeletePage: (id: string) => void;
  onOrganize: (folders: FolderRecord[], pages: PageRecord[]) => void;
}

// Track both the viewport and its rows. Expanding or deleting a page can change
// the scroll range without firing a scroll event or resizing the viewport.
function observePageEdges(rows: HTMLDivElement | null) {
  const viewport = rows?.parentElement;
  const area = viewport?.parentElement;
  if (!rows || !viewport || !area) return;

  const strength = (distance: number) => String(Math.min(1, distance / 18));
  const update = () => {
    const { scrollTop, scrollHeight, clientHeight } = viewport;
    const range = Math.max(0, scrollHeight - clientHeight);
    // Ignore trackpad overscroll in WKWebView.
    const offset = Math.min(range, Math.max(0, scrollTop));
    area.style.setProperty("--pages-above", strength(offset));
    area.style.setProperty("--pages-below", strength(range - offset));
  };
  const observer = new ResizeObserver(() => {
    const gutter = viewport.offsetWidth - viewport.clientWidth;
    area.style.setProperty("--pages-gutter", `${gutter}px`);
    update();
  });
  observer.observe(viewport);
  observer.observe(rows);
  viewport.addEventListener("scroll", update, { passive: true });
  return () => {
    observer.disconnect();
    viewport.removeEventListener("scroll", update);
  };
}

const empty: FolderRecord[] = [];

type Target = { key: string; where: "inside" | "before" | "after" };

export function PageTree({
  collapsed, resizing, folders = empty, pages, cards, activePageId, searchJump,
  onSelectPage, onCreatePage, onRenamePage, onDeletePage, onOrganize,
}: Props) {
  const { t, locale } = useI18n();
  const names = pageLabels(pages, locale);
  const repeated = useMemo(() => pages.filter(p => names.get(p.id)?.duplicate), [pages, names]);
  const hints = useMemo(() => cardHints(repeated, cards), [repeated, cards]);
  const reduced = useReducedMotion();
  const rows = useMemo(() => orderedTree(folders, pages), [folders, pages]);
  const active = rows.find(row => row.kind === "page" && row.id === activePageId);
  const ancestors = active?.path.map(folder => folder.id) ?? [];
  const [expanded, setExpanded] = useState(() => new Set(ancestors));
  const [creation, setCreation] = useState<Creation & { session: number }>();
  const creationSession = useRef(0);
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const [menu, setMenu] = useState<{ key: string; anchor: HTMLButtonElement }>();
  const [dragging, setDragging] = useState<string>();
  const [target, setTarget] = useState<Target>();
  const [reveal, setReveal] = useState<{ key: string }>();
  const nav = useRef<HTMLElement>(null);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const moveItem = rows.find(row => row.key === menu?.key);
  const dragged = rows.find(row => row.key === dragging);
  const visible = rows.filter(row => row.path.every(folder => expanded.has(folder.id)));

  useLayoutEffect(() => {
    if (resizing || collapsed) closeMenu();
    if (!collapsed) return;
    setCreation(undefined);
    setDeleting(undefined);
  }, [resizing, collapsed, closeMenu]);

  useLayoutEffect(() => {
    if (!deleting) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        setDeleting(undefined);
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [deleting]);

  // Search and citations can jump directly into a closed branch. Explicit
  // collapsing remains possible until the selection or its ancestry changes.
  const selection = JSON.stringify([activePageId, ...ancestors]);
  const previous = useRef<string>(undefined);
  useLayoutEffect(() => {
    // A result, a Find step or a citation can target the same page.
    // Typing and clearing the query both send null and must leave it closed.
    if (previous.current === selection && searchJump?.pageId !== activePageId) return;
    previous.current = selection;
    setExpanded(open => ancestors.every(id => open.has(id)) ? open : new Set([...open, ...ancestors]));
    setReveal(active && { key: active.key });
  }, [selection, searchJump]);

  useLayoutEffect(() => {
    const list = nav.current;
    if (!reveal || !list || collapsed) return;
    const item = list.querySelector<HTMLDivElement>(`[data-tree-key="${CSS.escape(reveal.key)}"]`);
    if (!item || !list.firstElementChild) return;
    return followScroll(list, list.firstElementChild, () => revealPage(item));
  }, [reveal, collapsed]);

  function openPath(id?: string) {
    if (!id) return;
    const parent = rows.find(row => row.kind === "folder" && row.id === id);
    if (parent) setExpanded(open => new Set([...open, ...parent.path.map(folder => folder.id), id]));
  }

  function openCreator(next?: Creation) {
    setDeleting(undefined);
    setCreation(next && { ...next, session: ++creationSession.current });
  }

  function create(name: string, template: PageTemplateId) {
    if (!creation) return;
    const parentId = creation.parent?.id;
    if (creation.kind === "page") onCreatePage(name, template, parentId);
    else {
      const id = crypto.randomUUID();
      const next = [...folders, { id, name, parentId }];
      if (!validFolders(next, pages)) return;
      onOrganize(next, pages);
      setReveal({ key: "folder:" + id });
    }
    openPath(parentId);
    setCreation(undefined);
  }

  function remove(row: PageNode) {
    if (row.kind === "page") onDeletePage(row.id);
    else {
      const next = dissolve(folders, pages, row.id);
      onOrganize(next.folders, next.pages);
    }
    setDeleting(undefined);
  }

  function move(row: PageNode, parentId?: string, anchor?: string, after?: boolean) {
    const next = row.kind === "folder" ? relocate(folders, row.id, { parentId }, anchor, after) : folders;
    const entries = row.kind === "page" ? relocate(pages, row.id, { folderId: parentId }, anchor, after) : pages;
    if (!validFolders(next, entries)) return;
    openPath(parentId);
    setReveal({ key: row.key });
    onOrganize(next, entries);
    menu?.anchor.focus({ preventScroll: true });
    closeMenu();
  }

  function finishDrag() {
    setDragging(undefined);
    setTarget(undefined);
  }

  function destination(event: DragEvent, row?: PageNode): Target | undefined {
    if (!dragged || row === dragged) return;
    if (!row) return dragged.path.length ? { key: "root", where: "inside" } : undefined;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - top) / height;
    if (row.kind === "folder" && (dragged.kind === "page" || (fraction > 0.25 && fraction < 0.75))) {
      return canNest(dragged, row) ? { key: row.key, where: "inside" } : undefined;
    }
    if (dragged.kind !== row.kind || (dragged.kind === "folder" &&
        (row.path.some(folder => folder.id === dragged.id) || row.path.length + dragged.height > MAX_FOLDER_DEPTH))) return;
    return { key: row.key, where: fraction < 0.5 ? "before" : "after" };
  }

  function dragHandlers(row?: PageNode) {
    return {
      onDragOver(event: DragEvent) {
        if (!dragged) return;
        const next = destination(event, row);
        if (next) event.preventDefault();
        if (target?.key !== next?.key || target?.where !== next?.where) setTarget(next);
      },
      onDragLeave(event: DragEvent) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setTarget(undefined);
      },
      onDrop(event: DragEvent) {
        if (!dragged) return;
        event.preventDefault();
        const drop = destination(event, row);
        if (drop?.where === "inside") move(dragged, row?.id);
        else if (drop && row) move(dragged, row.path.at(-1)?.id, row.id, drop.where === "after");
        finishDrag();
      },
    };
  }

  const draw = (row: PageNode, index: number) => {
    const folder = row.kind === "folder";
    const title = folder ? row.label : names.get(row.id)!.label;
    const hint = folder ? undefined : hints.get(row.id)?.[0];
    const selected = row === active;
    const open = folder && expanded.has(row.id);
    const rename = t(folder ? "sidebar.renameFolder" : "sidebar.renamePage");
    const actions = t(folder ? "sidebar.folderActions" : "sidebar.pageActions");
    const removeLabel = t(folder ? "sidebar.deleteFolder" : "sidebar.deletePage");
    const isEditing = editing === row.key;
    const hasMenu = menu?.key === row.key;
    const canDelete = folder || pages.length > 1;
    const canOrganize = canDelete || folders.length > 0;
    return (
      <SidebarRow key={row.key} kind={row.kind} position={index} title={hint ? title + " · " + hint : title}
        confirming={deleting === row.key}
        onCancel={() => setDeleting(undefined)}
        onDelete={() => remove(row)}>
        <div
          data-tree-key={row.key}
          data-editing={isEditing}
          data-drop={target?.key === row.key ? target.where : undefined}
          data-menu={hasMenu}
          data-folder={folder}
          data-single={!canDelete}
          style={{ marginLeft: `min(${row.path.length * 13}px, max(24px, 100% - 152px))` }}
          draggable={!isEditing}
          onDragStart={event => {
            closeMenu();
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-petaldeck-node", row.key);
            setDragging(row.key);
          }}
          onDragEnd={finishDrag}
          {...dragHandlers(row)}
          className={`petal-name-line petal-page-name group relative flex items-center h-[34px] rounded-full text-[13.5px] ${
            selected ? "font-medium text-(--accent-hover)" : "text-(--ink-body) hover:bg-(--shell-hover) hover:text-(--ink-primary)"
          }`}
        >
          {selected && <motion.div
            layoutId="sidebar-active-page-pill"
            layoutDependency={activePageId}
            aria-hidden="true"
            transition={resizing || reduced ? { duration: 0 } : selectionSpring}
            className="pointer-events-none absolute inset-0 flex items-center pl-3 rounded-full bg-(--shell-active) shadow-(--shadow-active-pill)">
            <span className="size-1.5 rounded-full bg-(--accent)" />
          </motion.div>}
          {folder && <span aria-hidden="true" className={`absolute left-1.5 flex items-center gap-0.5 pointer-events-none transition-colors ${
            ancestors.includes(row.id) ? "text-(--accent)" : "text-(--ink-secondary)"
          }`}>
            <ChevronRight className={`size-3 transition-transform duration-200 ${open ? "rotate-90" : ""}`} strokeWidth={1.5} />
            <Folder className="size-3.5" strokeWidth={1.5} />
          </span>}
          {isEditing ? (
            <div className="relative z-10 flex w-full min-w-0 pl-(--label-start) pr-2">
              <InlineRename label={rename} name={row.label} onClose={() => setEditing(undefined)}
                onSave={name => folder
                  ? onOrganize(folders.map(entry => entry.id === row.id ? { ...entry, name } : entry), pages)
                  : onRenamePage(row.id, name)} />
            </div>
          ) : <>
            <button type="button" aria-current={selected ? "page" : undefined}
              aria-expanded={folder ? open : undefined}
              aria-description={[...row.path.map(folder => folder.name), hint].filter(Boolean).join(" / ") || undefined}
              onClick={() => {
                setDeleting(undefined);
                if (!folder) return onSelectPage(row.id);
                const next = new Set(expanded);
                if (open) next.delete(row.id);
                else next.add(row.id);
                setExpanded(next);
              }}
              onDoubleClick={() => { if (!folder) setEditing(row.key); }}
              className="petal-tree-label relative z-10 flex items-center w-full h-full min-w-0 pl-(--label-start) pr-3 text-left rounded-full">
              <SidebarLabel hint={hint}>{title}</SidebarLabel>
            </button>
            <div className="petal-tree-actions absolute right-1.5 z-10 flex items-center gap-0.5 transition-opacity">
              {canOrganize && <PetalTooltip label={actions}>
                <button type="button" aria-label={actions} aria-expanded={hasMenu} aria-haspopup="menu"
                  onClick={event => {
                    setDeleting(undefined);
                    setMenu(hasMenu ? undefined : { key: row.key, anchor: event.currentTarget });
                  }}>
                  <Ellipsis className="size-3.5" strokeWidth={1.5} />
                </button>
              </PetalTooltip>}
              <PetalTooltip label={rename}>
                <button type="button" aria-label={rename} data-rename onClick={() => setEditing(row.key)}>
                  <Pencil className="size-3" strokeWidth={1.5} />
                </button>
              </PetalTooltip>
              {canDelete && <PetalTooltip label={removeLabel}>
                <button type="button" aria-label={removeLabel} data-danger onClick={() => setDeleting(row.key)}>
                  <Trash2 className="size-3" strokeWidth={1.5} />
                </button>
              </PetalTooltip>}
            </div>
          </>}
        </div>
      </SidebarRow>
    );
  };

  return (
    <LayoutGroup id="sidebar-pages">
      <PageHeader creation={creation} onOpen={openCreator} onCreate={create}
        rootTarget={target?.key === "root"} {...dragHandlers()} />
      <div className="petal-pages relative isolate flex-1 min-h-0">
        <motion.nav
          ref={nav}
          layoutScroll
          aria-label={t("sidebar.pages")}
          className="relative isolate flex flex-col h-full petal-scroll pr-0.5 py-1"
        >
          <div ref={observePageEdges} className="shrink-0">
            <AnimatePresence initial={false}>{visible.map(draw)}</AnimatePresence>
          </div>
          <span aria-hidden="true" className="petal-staff-space" />
        </motion.nav>
      </div>
      {createPortal(<AnimatePresence>
        {menu && moveItem && <PageActions key={moveItem.key} anchor={menu.anchor} item={moveItem} rows={rows}
          onNew={kind => {
            closeMenu();
            openCreator({ kind, parent: moveItem, opener: menu.anchor });
          }}
          onMove={(id, anchor, after) => move(moveItem, id, anchor, after)}
          onClose={closeMenu} />}
      </AnimatePresence>, document.body)}
    </LayoutGroup>
  );
}
