import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useIsPresent,
  useReducedMotion,
} from "framer-motion";
import {
  ChevronsUpDown,
  Pencil,
  Pipette,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useRailResize } from "@/hooks/useRailResize";
import { useI18n } from "@/i18n";
import { isHexColor } from "@/lib/color";
import {
  panelSpring,
  popoverMotion,
  railTransition,
  selectionSpring,
} from "@/lib/motion";
import type {
  HexColor,
  PageRecord,
  PageTemplateId,
  PresetAccent,
  SpaceAccent,
  SpaceRecord,
} from "@/types/workspace";
import { ColorPalette } from "./ui/ColorPalette";
import { InlineRename } from "./ui/InlineRename";
import { PetalTooltip } from "./ui/PetalTooltip";
import "./Sidebar.css";

interface SidebarProps {
  collapsed: boolean;
  width: number;
  spaces: SpaceRecord[];
  activeSpaceId: string;
  pages: PageRecord[];
  activePageId: string;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (name: string, icon: string, accent: SpaceAccent) => void;
  onChangeSpaceAccent: (id: string, accent: SpaceAccent) => void;
  onRenameSpace: (spaceId: string, name: string) => void;
  onDeleteSpace: (spaceId: string) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (title: string, templateId: PageTemplateId) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDeletePage: (pageId: string) => void;
  onReorderPages: (orderedIds: string[]) => void;
  onOpenSettings: () => void;
}

const ACCENT_DOT_COLORS: Record<PresetAccent, HexColor> = {
  petal: "#F5ADC3",
  coral: "#EE7180",
  rose: "#C2436B",
  berry: "#882745",
};

// Preserve colors selected before the pink presets, including imported Spaces.
const legacyAccents: Record<string, HexColor> = {
  plum: "#8C5B82",
  amber: "#BD824C",
  sage: "#568A6B",
};

function readAccent(value: string): SpaceAccent {
  if (isHexColor(value)) return value;
  if (Object.hasOwn(legacyAccents, value)) return legacyAccents[value];
  return Object.hasOwn(ACCENT_DOT_COLORS, value)
    ? (value as PresetAccent)
    : "rose";
}

function accentHex(value: string): HexColor {
  const accent = readAccent(value);
  return isHexColor(accent) ? accent : ACCENT_DOT_COLORS[accent];
}

function AccentPresets({
  value,
  onChange,
}: {
  value: string;
  onChange: (accent: PresetAccent) => void;
}) {
  const { t } = useI18n();
  return (Object.keys(ACCENT_DOT_COLORS) as PresetAccent[]).map((accent) => (
    <button
      key={accent}
      type="button"
      onClick={() => onChange(accent)}
      aria-label={t(`spaceAccents.${accent}`)}
      aria-pressed={value === accent}
      className="relative size-3.5 @min-[186px]:size-4 rounded-full transition-transform before:absolute before:-inset-0.5 hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-offset-1 aria-pressed:ring-(--accent)"
      style={{ backgroundColor: ACCENT_DOT_COLORS[accent] }}
    />
  ));
}

// Keep pointer-driven color updates local to the small editor. The workspace
// and its page list only need to update after an explicit Apply.
function SpaceColorEditor({
  space,
  initial,
  onApply,
  onCancel,
}: {
  space: SpaceRecord | null;
  initial: SpaceAccent;
  onApply: (accent: SpaceAccent) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SpaceAccent>(initial);
  const [valid, setValid] = useState(true);
  const [reset, setReset] = useState(0);
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (document.activeElement?.matches(":focus-visible")) {
      editorRef.current
        ?.querySelector<HTMLElement>('[role="slider"]')
        ?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <motion.div
      ref={editorRef}
      inert={!present}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isComposing(event.nativeEvent)) return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      transition={{ duration: reduced ? 0 : 0.19, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden"
    >
      <div className="mx-auto max-w-[220px] px-0.5 py-2 space-y-2">
        {space && (
          <div className="flex items-center gap-1.5 px-0.5">
            <span className="flex-1 min-w-0 truncate text-[12px] font-medium">
              {space.name}
            </span>
            <AccentPresets
              value={draft}
              onChange={(accent) => {
                setDraft(accent);
                // Discard any unparseable text still in the palette's input.
                if (!valid) setReset((revision) => revision + 1);
                setValid(true);
              }}
            />
          </div>
        )}
        <ColorPalette
          key={reset}
          value={accentHex(draft)}
          onChange={(hex) => {
            if (isHexColor(hex)) setDraft(hex);
          }}
          onValidityChange={setValid}
        />
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-6 px-2 rounded-[7px] text-[11.5px] text-(--ink-secondary) hover:bg-(--accent-soft)"
          >
            {t("sidebar.cancel")}
          </button>
          <button
            type="button"
            disabled={!valid}
            onClick={() => onApply(draft)}
            className="h-6 px-2.5 rounded-[7px] text-[11.5px] font-medium bg-(--accent) hover:bg-(--accent-hover) text-white disabled:opacity-40"
          >
            {t("palette.apply")}
          </button>
        </div>
      </div>
      {space && <div className="petal-divider mx-1" />}
    </motion.div>
  );
}

function SidebarLabel({ children }: { children: string }) {
  const [clipped, setClipped] = useState(false);

  return (
    <PetalTooltip label={clipped ? children : ""}>
      <span
        className="truncate"
        onMouseEnter={({ currentTarget }) =>
          setClipped(currentTarget.scrollWidth > currentTarget.clientWidth)
        }
      >
        {children}
      </span>
    </PetalTooltip>
  );
}

function isComposing(event: KeyboardEvent) {
  // WebKit can end composition just before the keydown that accepts a candidate.
  return event.isComposing || event.keyCode === 229;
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

// Keep page navigation local to the list. scrollIntoView can also pan its
// ancestors horizontally while the drawer is still narrower than its content.
function revealPage(row: HTMLDivElement | null) {
  const nav = row?.closest<HTMLElement>("nav, [data-spaces]");
  if (!row || !nav) return;
  const bounds = nav.getBoundingClientRect();
  const item = row.getBoundingClientRect();
  const edge = parseFloat(getComputedStyle(nav).scrollPaddingTop) || 0;
  const above = item.top - (bounds.top + edge);
  const below = item.bottom - (bounds.bottom - edge);
  if (above < 0) nav.scrollTop += above;
  else if (below > 0) nav.scrollTop += below;
}

function PageList({
  children,
  spaceId,
}: {
  children: React.ReactNode;
  spaceId: string;
}) {
  const { t } = useI18n();
  return (
    <LayoutGroup id="sidebar-pages">
      <div className="petal-pages relative isolate flex-1 min-h-0">
        <motion.nav
          layoutScroll
          aria-label={t("sidebar.pages")}
          className="relative isolate flex flex-col h-full petal-scroll pr-0.5 py-1"
        >
          <div ref={observePageEdges} className="shrink-0">
            <AnimatePresence key={spaceId} initial={false}>
              {children}
            </AnimatePresence>
          </div>
          <span aria-hidden="true" className="petal-staff-space" />
        </motion.nav>
      </div>
    </LayoutGroup>
  );
}

function SidebarRow({
  kind,
  children,
  title,
  confirming,
  onCancel,
  onDelete,
}: {
  kind: "page" | "space";
  children: React.ReactNode;
  title: string;
  confirming: boolean;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const transition = reduced
    ? { duration: 0 }
    : { ...panelSpring, opacity: { duration: 0.13 } };
  const collapsed = kind === "page"
    ? { height: 34, borderRadius: 17, opacity: 0 }
    : { height: 32, borderRadius: 9, opacity: 0 };
  // Measuring auto -> collapsed temporarily shortens a scrolled list and
  // jumps its last row. Measure the unscaled content separately instead.
  const [expandedHeight, setExpandedHeight] = useState(collapsed.height);
  const trackConfirmation = useCallback((panel: HTMLDivElement | null) => {
    const content = panel?.firstElementChild;
    if (!panel || !content) return;
    let lastHeight = 0;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === content) {
          setExpandedHeight(content.getBoundingClientRect().height + 2); // Both border edges
        } else {
          const height = entry.contentRect.height;
          if (height > lastHeight) revealPage(panel);
          lastHeight = height;
        }
      }
    });
    observer.observe(panel);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  const resize = {
    duration: reduced ? 0 : 0.25,
    ease: [0.32, 0.09, 0.24, 1] as const,
  };

  return (
    <motion.div
      inert={!present}
      className={`petal-sidebar-row flow-root ${kind === "page" ? "[--label-start:26px]" : "[--label-start:24px]"} ${present ? "" : "overflow-clip"}`}
      initial={false}
      exit={{ height: 0, opacity: 0 }}
      transition={transition}
    >
      {/* Share a single grid cell so the confirmation can grow from the row
          height without stretching the text or displacing the active dot. */}
      <div className="grid grid-cols-1 items-start">
        <div
          inert={confirming}
          className={`col-start-1 row-start-1 transition-opacity duration-150 ${
            confirming ? "opacity-0" : ""
          }`}
        >
          {children}
        </div>
        <div inert={!confirming} className="col-start-1 row-start-1 relative z-20">
          <AnimatePresence initial={false}>
            {confirming && (
              <motion.div
                ref={trackConfirmation}
                initial={collapsed}
                animate={{ height: expandedHeight, borderRadius: 12, opacity: 1 }}
                transition={{ ...resize, opacity: { duration: reduced ? 0 : 0.1 } }}
                exit={{
                  ...collapsed,
                  pointerEvents: "none",
                  transition: {
                    ...resize,
                    opacity: reduced ? { duration: 0 } : { delay: 0.1, duration: 0.15 },
                  },
                }}
                className="petal-delete-panel overflow-clip bg-white border border-[#F3CCD9]"
              >
                {/* Keep the curved bottom edge on the moving frame while the controls dissolve. */}
                <motion.div
                  className="pl-[calc(var(--label-start)-1px)] pr-2.5 py-2 space-y-1.5"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { delay: 0.06, duration: 0.14 }}
                  exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1 } }}
                >
                  <div className="text-[12px] text-(--ink-primary) line-clamp-3 [overflow-wrap:anywhere]">
                    {t(kind === "space" ? "sidebar.confirmDeleteSpace" : "sidebar.confirmDeletePage", { name: title })}
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <button
                      autoFocus
                      type="button"
                      onClick={onCancel}
                      className="px-2 py-0.5 rounded-[6px] text-[11px] text-(--ink-secondary) hover:bg-(--accent-soft)"
                    >
                      {t("sidebar.cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={onDelete}
                      className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-(--danger) text-white hover:opacity-90"
                    >
                      {t("sidebar.delete")}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

const TEMPLATE_OPTIONS: Array<{
  id: PageTemplateId;
  titleKey:
    | "templates.blank"
    | "templates.architecture"
    | "templates.comparison"
    | "templates.research";
  descKey:
    | "templates.blankDesc"
    | "templates.architectureDesc"
    | "templates.comparisonDesc"
    | "templates.researchDesc";
}> = [
  { id: "blank", titleKey: "templates.blank", descKey: "templates.blankDesc" },
  {
    id: "architecture",
    titleKey: "templates.architecture",
    descKey: "templates.architectureDesc",
  },
  {
    id: "comparison",
    titleKey: "templates.comparison",
    descKey: "templates.comparisonDesc",
  },
  {
    id: "research",
    titleKey: "templates.research",
    descKey: "templates.researchDesc",
  },
];

export function Sidebar({
  collapsed,
  width,
  spaces,
  activeSpaceId,
  pages,
  activePageId,
  onWidthChange,
  onWidthCommit,
  onSelectSpace,
  onCreateSpace,
  onChangeSpaceAccent,
  onRenameSpace,
  onDeleteSpace,
  onSelectPage,
  onCreatePage,
  onRenamePage,
  onDeletePage,
  onReorderPages,
  onOpenSettings,
}: SidebarProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();

  const activeSpace = spaces.find((s) => s.id === activeSpaceId) ?? spaces[0];

  const { resizing, startResize } = useRailResize({
    side: "left", width, collapsed, onWidthChange, onWidthCommit,
  });

  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceAccent, setNewSpaceAccent] = useState<SpaceAccent>("rose");
  const paletteRevision = useRef(0);
  const [palette, setPalette] = useState<{
    revision: number;
    space: SpaceRecord | null;
    trigger: HTMLButtonElement;
  } | null>(null);
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [confirmDeleteSpaceId, setConfirmDeleteSpaceId] = useState<string | null>(
    null,
  );

  const [newPagePopoverOpen, setNewPagePopoverOpen] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState("");
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(
    null,
  );

  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);

  const spacePopoverRef = useRef<HTMLDivElement>(null);
  const pagePopoverRef = useRef<HTMLDivElement>(null);
  const spaceButtonRef = useRef<HTMLButtonElement>(null);
  const newPageButtonRef = useRef<HTMLButtonElement>(null);

  const closePalette = useCallback(() => {
    setPalette(null);
    palette?.trigger.focus({ preventScroll: true });
  }, [palette]);

  const togglePalette = (trigger: HTMLButtonElement, space: SpaceRecord | null) => {
    setConfirmDeleteSpaceId(null);
    // Reopening during the exit animation must discard a cancelled draft.
    const revision = ++paletteRevision.current;
    setPalette((current) =>
      current?.trigger === trigger ? null : { revision, trigger, space },
    );
  };

  useEffect(() => {
    setConfirmDeletePageId(null);
  }, [activeSpaceId]);

  useEffect(() => {
    if (!collapsed) return;
    setSpaceMenuOpen(false);
    setNewPagePopoverOpen(false);
    setConfirmDeletePageId(null);
  }, [collapsed]);

  useEffect(() => {
    if (spaceMenuOpen) return;
    setPalette(null);
    setConfirmDeleteSpaceId(null);
    setRenamingSpaceId(null);
  }, [spaceMenuOpen]);

  useEffect(() => {
    if (!spaceMenuOpen && !newPagePopoverOpen && !confirmDeletePageId) return;
    const onPointerDown = (e: PointerEvent) => {
      // The editing context menu lives in a portal outside the sidebar.
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
      if (
        spaceMenuOpen &&
        spacePopoverRef.current &&
        !spacePopoverRef.current.contains(e.target as Node)
      ) {
        setSpaceMenuOpen(false);
      }
      if (
        newPagePopoverOpen &&
        pagePopoverRef.current &&
        !pagePopoverRef.current.contains(e.target as Node)
      ) {
        setNewPagePopoverOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isComposing(event)) {
        return;
      }
      if (spaceMenuOpen) {
        if (palette) {
          event.preventDefault();
          closePalette();
        } else if (confirmDeleteSpaceId) {
          setConfirmDeleteSpaceId(null);
        } else {
          setSpaceMenuOpen(false);
          spaceButtonRef.current?.focus();
        }
      } else if (newPagePopoverOpen) {
        setNewPagePopoverOpen(false);
        newPageButtonRef.current?.focus();
      } else {
        setConfirmDeletePageId(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [spaceMenuOpen, newPagePopoverOpen, confirmDeletePageId, confirmDeleteSpaceId, palette, closePalette]);

  const handleCreateSpaceSubmit = () => {
    const trimmed = newSpaceName.trim();
    if (!trimmed || palette) return;
    onCreateSpace(trimmed, "sparkles", newSpaceAccent);
    setNewSpaceName("");
    setSpaceMenuOpen(false);
    spaceButtonRef.current?.focus();
  };

  const handleDropPage = (targetId: string) => {
    if (!draggedPageId || draggedPageId === targetId) {
      setDraggedPageId(null);
      setDragOverPageId(null);
      return;
    }
    const ids = pages.map((p) => p.id);
    const fromIdx = ids.indexOf(draggedPageId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onReorderPages(next);
    setDraggedPageId(null);
    setDragOverPageId(null);
  };

  return (
    <motion.div
      initial={false}
      animate={{
        width: collapsed ? 0 : width + 8,
        opacity: collapsed ? 0 : 1,
      }}
      transition={resizing || prefersReduced ? { duration: 0 } : railTransition}
      className="h-full shrink-0 overflow-clip flex justify-end items-stretch select-none"
      aria-hidden={collapsed}
      inert={collapsed}
    >
      <aside
        style={{ width }}
        className="h-full shrink-0 flex flex-col justify-between px-1 pb-1"
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Only the menu body animates its height, keeping the trigger fixed. */}
          <div ref={spacePopoverRef} className="relative h-10 shrink-0 mb-3.5 z-30">
            <div
              className={`absolute top-0.5 inset-x-0 overflow-hidden transition-[background-color,border-radius,border-color,box-shadow] duration-150 ${
                spaceMenuOpen
                  ? "petal-popover rounded-[16px]"
                  : "rounded-[19px] border border-white/80 bg-white/75 shadow-[0_1px_6px_rgba(160,75,102,0.07)] hover:bg-white"
              }`}
            >
              <button
                ref={spaceButtonRef}
                type="button"
                aria-expanded={spaceMenuOpen}
                onClick={() => setSpaceMenuOpen((prev) => !prev)}
                className="w-full h-9 px-3 flex items-center justify-between gap-2 rounded-full text-left"
              >
                <span className="flex items-center gap-2.5 min-w-0 text-[14px] font-semibold text-(--ink-primary)">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-(--accent-soft) border border-black/5 transition-colors"
                    style={{ backgroundColor: accentHex(activeSpace?.accent ?? "rose") }}
                  />
                  <SidebarLabel>
                    {activeSpace?.name ?? t("sidebar.spaces")}
                  </SidebarLabel>
                </span>
                <ChevronsUpDown
                  className="w-3.5 h-3.5 text-(--ink-muted) shrink-0"
                  strokeWidth={1.5}
                />
              </button>

              <AnimatePresence initial={false}>
                {spaceMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0, pointerEvents: "none", transition: { duration: prefersReduced ? 0 : 0.16 } }}
                    transition={prefersReduced ? { duration: 0 } : panelSpring}
                    className="overflow-hidden"
                  >
                    <div className="@container petal-scroll max-h-[calc(100vh-100px)] overscroll-contain p-2 space-y-2">
                      <div className="text-[11.5px] font-semibold text-(--ink-secondary) px-1.5">
                        {t("sidebar.spaces")}
                      </div>

                      <div data-spaces className="max-h-44 petal-scroll overscroll-contain scroll-py-1">
                        <AnimatePresence initial={false}>
                          {spaces.map((space) => {
                            const isActive = space.id === activeSpace?.id;
                            const isRenaming = renamingSpaceId === space.id;
                            const isConfirmingDelete =
                              confirmDeleteSpaceId === space.id;

                            const dot = (
                              <span
                                className="petal-space-dot size-2 rounded-full shrink-0 border border-black/10 transition-colors"
                                data-selected={isActive}
                                style={{ color: accentHex(space.accent), backgroundColor: "currentColor" }}
                              />
                            );
                            return (
                              <SidebarRow
                                key={space.id}
                                kind="space"
                                title={space.name}
                                confirming={isConfirmingDelete}
                                onCancel={() => setConfirmDeleteSpaceId(null)}
                                onDelete={() => {
                                  onDeleteSpace(space.id);
                                  setConfirmDeleteSpaceId(null);
                                }}
                              >
                                <div
                                  data-editing={isRenaming}
                                  className={`petal-name-line petal-space-name group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[9px] transition-colors ${
                                    isActive
                                      ? "bg-(--accent-soft)"
                                      : "hover:bg-(--card-tint-rose)"
                                  }`}
                                >
                                  {isRenaming ? (
                                    <div className="flex flex-1 items-center gap-2 min-w-0 text-[13px] font-medium">
                                      {dot}
                                      <InlineRename
                                        label={t("sidebar.renameSpace")}
                                        name={space.name}
                                        onSave={(name) => onRenameSpace(space.id, name)}
                                        onClose={() => setRenamingSpaceId(null)}
                                      />
                                    </div>
                                  ) : (
                                    <div className="flex flex-1 items-center gap-2 min-w-0">
                                      <PetalTooltip label={t("palette.changeSpace")}>
                                        <button
                                          type="button"
                                          aria-label={t("palette.changeSpace")}
                                          aria-description={space.name}
                                          aria-expanded={palette?.space?.id === space.id}
                                          onClick={(event) => togglePalette(event.currentTarget, space)}
                                          className="relative grid place-items-center size-2 rounded-full before:absolute before:-inset-1.5 hover:ring-2 hover:ring-white aria-expanded:ring-1 aria-expanded:ring-offset-2 aria-expanded:ring-(--accent)"
                                        >
                                          {dot}
                                        </button>
                                      </PetalTooltip>
                                      <button
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => {
                                          onSelectSpace(space.id);
                                          setSpaceMenuOpen(false);
                                          spaceButtonRef.current?.focus();
                                        }}
                                        className="flex-1 flex items-center min-w-0 text-left text-[13px] font-medium text-(--ink-primary)"
                                      >
                                        <SidebarLabel>{space.name}</SidebarLabel>
                                      </button>
                                    </div>
                                  )}

                                  {!isRenaming && (
                                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 transition-opacity shrink-0">
                                      <PetalTooltip label={t("sidebar.renameSpace")}>
                                        <button
                                          type="button"
                                          aria-label={t("sidebar.renameSpace")}
                                          onClick={() => {
                                            setPalette(null);
                                            setConfirmDeleteSpaceId(null);
                                            setRenamingSpaceId(space.id);
                                          }}
                                          className="w-5 h-5 rounded-[6px] flex items-center justify-center text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
                                        >
                                          <Pencil className="w-3 h-3" strokeWidth={1.5} />
                                        </button>
                                      </PetalTooltip>
                                      {spaces.length > 1 && (
                                        <PetalTooltip label={t("sidebar.deleteSpace")}>
                                          <button
                                            type="button"
                                            aria-label={t("sidebar.deleteSpace")}
                                            onClick={() => {
                                              setPalette(null);
                                              setConfirmDeleteSpaceId(space.id);
                                            }}
                                            className="w-5 h-5 rounded-[6px] flex items-center justify-center text-(--ink-secondary) hover:bg-white hover:text-(--danger)"
                                          >
                                            <Trash2
                                              className="w-3 h-3"
                                              strokeWidth={1.5}
                                            />
                                          </button>
                                        </PetalTooltip>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </SidebarRow>
                            );
                          })}
                        </AnimatePresence>
                      </div>

                      <div>
                        <div className="petal-divider mx-1" />
                        <AnimatePresence initial={false} mode="wait">
                          {palette?.space && (
                            <SpaceColorEditor
                              key={palette.revision}
                              space={palette.space}
                              initial={readAccent(palette.space.accent)}
                              onCancel={closePalette}
                              onApply={(accent) => {
                                if (palette.space && palette.space.accent !== accent) {
                                  onChangeSpaceAccent(palette.space.id, accent);
                                }
                                closePalette();
                              }}
                            />
                          )}
                        </AnimatePresence>
                      </div>

                      <div className="space-y-2 pt-0.5">
                        <input
                          type="text"
                          aria-label={t("sidebar.spaceNamePlaceholder")}
                          value={newSpaceName}
                          onChange={(e) => setNewSpaceName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !isComposing(e.nativeEvent)) {
                              handleCreateSpaceSubmit();
                            }
                          }}
                          placeholder={t("sidebar.spaceNamePlaceholder")}
                          className="petal-field w-full h-8 px-2.5 rounded-[9px] text-[12.5px]"
                        />
                        <div className="flex items-center justify-between gap-1.5 px-0.5">
                          <div className="flex items-center gap-1.5 @min-[186px]:gap-2">
                            <AccentPresets
                              value={newSpaceAccent}
                              onChange={(accent) => {
                                setNewSpaceAccent(accent);
                                setPalette(null);
                              }}
                            />
                            <PetalTooltip label={t("palette.custom")}>
                              <button
                                type="button"
                                aria-label={t("palette.custom")}
                                aria-expanded={palette?.space === null}
                                aria-pressed={isHexColor(newSpaceAccent)}
                                onClick={(event) => togglePalette(event.currentTarget, null)}
                                style={isHexColor(newSpaceAccent) ? { backgroundColor: newSpaceAccent } : undefined}
                                className="size-[18px] grid place-items-center rounded-full border border-(--card-border) text-(--ink-secondary) hover:text-(--accent) aria-expanded:border-(--accent) aria-pressed:ring-2 aria-pressed:ring-offset-1 aria-pressed:ring-(--accent)"
                              >
                                {!isHexColor(newSpaceAccent) && <Pipette className="size-3" strokeWidth={1.5} />}
                              </button>
                            </PetalTooltip>
                          </div>
                          <button
                            type="button"
                            onClick={handleCreateSpaceSubmit}
                            disabled={!newSpaceName.trim() || !!palette}
                            className="h-7 px-2 @min-[186px]:px-3 rounded-[8px] bg-(--accent) hover:bg-(--accent-hover) disabled:opacity-40 text-white text-[12px] font-medium transition-colors"
                          >
                            {t("sidebar.createSpace")}
                          </button>
                        </div>
                      </div>
                      <AnimatePresence initial={false} mode="wait">
                        {palette?.space === null && (
                          <SpaceColorEditor
                            key={palette.revision}
                            space={null}
                            initial={newSpaceAccent}
                            onCancel={closePalette}
                            onApply={(accent) => {
                              setNewSpaceAccent(accent);
                              closePalette();
                            }}
                          />
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Pages Header */}
          <div
            ref={pagePopoverRef}
            className="relative flex items-center justify-between px-3 pb-1.5"
          >
            <span className="text-[12px] font-semibold text-(--ink-secondary)">
              {t("sidebar.pages")}
            </span>
            <PetalTooltip label={t("sidebar.newPage")}>
              <button
                ref={newPageButtonRef}
                type="button"
                aria-expanded={newPagePopoverOpen}
                onClick={() => {
                  setNewPageTitle("");
                  setNewPagePopoverOpen((prev) => !prev);
                }}
                aria-label={t("sidebar.newPage")}
                className="w-5 h-5 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-white/80 hover:text-(--accent) transition-colors"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </PetalTooltip>

            <AnimatePresence>
              {newPagePopoverOpen && (
                <motion.div
                  {...popoverMotion(prefersReduced)}
                  style={{ transformOrigin: "top right" }}
                  className="petal-popover absolute left-1 right-1 top-7 rounded-[16px] p-2 z-40 space-y-2"
                >
                  <input
                    autoFocus
                    type="text"
                    aria-label={t("sidebar.pageTitlePlaceholder")}
                    value={newPageTitle}
                    onChange={(e) => setNewPageTitle(e.target.value)}
                    placeholder={t("sidebar.pageTitlePlaceholder")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isComposing(e.nativeEvent)) {
                        onCreatePage(
                          newPageTitle.trim() || t("canvas.untitledPage"),
                          "blank",
                        );
                        setNewPagePopoverOpen(false);
                      }
                    }}
                    className="petal-field w-full h-8 px-2.5 rounded-[9px] text-[12.5px]"
                  />
                  <div className="petal-divider mx-1" />
                  <div className="text-[11.5px] font-semibold text-(--ink-secondary) px-1">
                    {t("sidebar.chooseTemplate")}
                  </div>
                  <div className="space-y-0.5">
                    {TEMPLATE_OPTIONS.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          onCreatePage(
                            newPageTitle.trim() || t(tpl.titleKey),
                            tpl.id,
                          );
                          setNewPagePopoverOpen(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-[8px] hover:bg-(--accent-soft) transition-colors"
                      >
                        <div className="text-[13px] font-medium text-(--ink-primary)">
                          {t(tpl.titleKey)}
                        </div>
                        <div className="text-[11.5px] text-(--ink-secondary)">
                          {t(tpl.descKey)}
                        </div>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* One shared selection surface keeps the dot in sync on rapid changes. */}
          <PageList spaceId={activeSpaceId}>
            {pages.map((page) => {
              const isActive = page.id === activePageId;
              const isEditing = editingPageId === page.id;
              const isConfirming = confirmDeletePageId === page.id;
              const isDragTarget =
                draggedPageId &&
                dragOverPageId === page.id &&
                draggedPageId !== page.id;
              const title = page.title || t("canvas.untitledPage");

              return (
                <SidebarRow
                  key={page.id}
                  kind="page"
                  title={title}
                  confirming={isConfirming}
                  onCancel={() => setConfirmDeletePageId(null)}
                  onDelete={() => {
                    onDeletePage(page.id);
                    setConfirmDeletePageId(null);
                  }}
                >
                  <div
                    ref={isActive ? revealPage : undefined}
                    draggable={!isEditing}
                    onDragStart={() => setDraggedPageId(page.id)}
                    onDragOver={(e) => {
                      if (!draggedPageId) return;
                      e.preventDefault();
                      setDragOverPageId(page.id);
                    }}
                    onDragLeave={(e) => {
                      if (
                        e.relatedTarget instanceof Node &&
                        e.currentTarget.contains(e.relatedTarget)
                      ) return;
                      if (dragOverPageId === page.id) setDragOverPageId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropPage(page.id);
                    }}
                    onDragEnd={() => {
                      setDraggedPageId(null);
                      setDragOverPageId(null);
                    }}
                    data-editing={isEditing}
                    className={`petal-name-line petal-page-name group relative flex items-center h-[34px] rounded-full text-[13.5px] transition-colors duration-150 ${
                      isDragTarget ? "ring-1 ring-inset ring-(--accent)" : ""
                    } ${
                      isActive
                        ? "text-(--accent-hover) font-medium"
                        : "text-(--ink-body) hover:bg-(--shell-hover) hover:text-(--ink-primary)"
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="sidebar-active-page-pill"
                        layoutDependency={activePageId}
                        aria-hidden="true"
                        transition={
                          resizing || prefersReduced ? { duration: 0 } : selectionSpring
                        }
                        className="pointer-events-none absolute inset-0 flex items-center pl-3 rounded-full bg-(--shell-active) shadow-(--shadow-active-pill)"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-(--accent)" />
                      </motion.div>
                    )}

                    {isEditing ? (
                      <div className="relative z-10 flex w-full min-w-0 pl-(--label-start) pr-2">
                        <InlineRename
                          label={t("sidebar.renamePage")}
                          name={page.title}
                          onSave={(name) => onRenamePage(page.id, name)}
                          onClose={() => setEditingPageId(null)}
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => onSelectPage(page.id)}
                        onDoubleClick={() => {
                          setEditingPageId(page.id);
                        }}
                        className={`relative z-10 flex items-center w-full h-full min-w-0 pl-(--label-start) pr-3 text-left rounded-full ${
                          pages.length > 1
                            ? "group-hover:pr-14 group-has-focus-visible:pr-14"
                            : "group-hover:pr-9 group-has-focus-visible:pr-9"
                        }`}
                      >
                        <SidebarLabel>{title}</SidebarLabel>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="absolute right-2 z-10 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 transition-opacity">
                        <PetalTooltip label={t("sidebar.renamePage")}>
                          <button
                            type="button"
                            aria-label={t("sidebar.renamePage")}
                            onClick={() => {
                              setEditingPageId(page.id);
                            }}
                            className="w-5 h-5 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary) hover:bg-(--accent-soft)"
                          >
                            <Pencil className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        </PetalTooltip>
                        {pages.length > 1 && (
                          <PetalTooltip label={t("sidebar.deletePage")}>
                            <button
                              type="button"
                              aria-label={t("sidebar.deletePage")}
                              onClick={() => setConfirmDeletePageId(page.id)}
                              className="w-5 h-5 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--danger) hover:bg-(--accent-soft)"
                            >
                              <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                            </button>
                          </PetalTooltip>
                        )}
                      </div>
                    )}
                  </div>
                </SidebarRow>
              );
            })}
          </PageList>
        </div>

        {/* Bottom Inset Divider + Settings Trigger */}
        <div className="pt-1.5">
          <div className="petal-divider mx-2.5 mb-1.5" />
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full h-[34px] px-3 rounded-full flex items-center gap-2.5 text-[13.5px] text-(--ink-body) hover:bg-(--shell-hover) hover:text-(--ink-primary) transition-colors duration-150"
          >
            <Settings className="w-3.5 h-3.5 text-(--ink-muted)" strokeWidth={1.5} />
            <span>{t("sidebar.settings")}</span>
          </button>
        </div>
      </aside>

      {/* 8px concentric gap drag handle between Sidebar and Main Canvas */}
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-(--accent)/45 transition-colors" />
      </div>
    </motion.div>
  );
}
