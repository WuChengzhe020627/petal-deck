import { useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronsUpDown,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type {
  PageRecord,
  PageTemplateId,
  SpaceAccent,
  SpaceRecord,
} from "@/types/workspace";
import { PetalTooltip } from "./ui/PetalTooltip";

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
  onRenameSpace: (spaceId: string, name: string) => void;
  onDeleteSpace: (spaceId: string) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (title: string, templateId: PageTemplateId) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDeletePage: (pageId: string) => void;
  onReorderPages: (orderedIds: string[]) => void;
  onOpenSettings: () => void;
}

const ACCENT_DOT_COLORS: Record<SpaceAccent, string> = {
  rose: "#C2436B",
  plum: "#8C5B82",
  amber: "#BD824C",
  sage: "#568A6B",
};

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

  const [resizing, setResizing] = useState(false);
  const latestWidthRef = useRef(width);

  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceAccent, setNewSpaceAccent] = useState<SpaceAccent>("rose");
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [renamingSpaceName, setRenamingSpaceName] = useState("");
  const [confirmDeleteSpaceId, setConfirmDeleteSpaceId] = useState<string | null>(
    null,
  );

  const [newPagePopoverOpen, setNewPagePopoverOpen] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState("");
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingPageTitle, setEditingPageTitle] = useState("");
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(
    null,
  );

  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);

  const spacePopoverRef = useRef<HTMLDivElement>(null);
  const pagePopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    latestWidthRef.current = width;
  }, [width]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        spaceMenuOpen &&
        spacePopoverRef.current &&
        !spacePopoverRef.current.contains(e.target as Node)
      ) {
        setSpaceMenuOpen(false);
        setConfirmDeleteSpaceId(null);
        setRenamingSpaceId(null);
      }
      if (
        newPagePopoverOpen &&
        pagePopoverRef.current &&
        !pagePopoverRef.current.contains(e.target as Node)
      ) {
        setNewPagePopoverOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [spaceMenuOpen, newPagePopoverOpen]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    setResizing(true);

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      const clamped = Math.min(340, Math.max(196, startWidth + delta));
      latestWidthRef.current = clamped;
      onWidthChange(clamped);
    };

    const onUp = () => {
      setResizing(false);
      onWidthCommit(latestWidthRef.current);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleCreateSpaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSpaceName.trim();
    if (!trimmed) return;
    onCreateSpace(trimmed, "sparkles", newSpaceAccent);
    setNewSpaceName("");
    setSpaceMenuOpen(false);
  };

  const commitSpaceRename = () => {
    if (!renamingSpaceId) return;
    const trimmed = renamingSpaceName.trim();
    if (trimmed) {
      onRenameSpace(renamingSpaceId, trimmed);
    }
    setRenamingSpaceId(null);
  };

  const commitPageRename = () => {
    if (!editingPageId) return;
    const trimmed = editingPageTitle.trim();
    if (trimmed) {
      onRenamePage(editingPageId, trimmed);
    }
    setEditingPageId(null);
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
      transition={
        resizing
          ? { duration: 0 }
          : prefersReduced
            ? { duration: 0.08 }
            : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
      }
      className="h-full shrink-0 overflow-hidden flex items-stretch select-none"
      aria-hidden={collapsed}
    >
      <aside
        style={{ width }}
        className="h-full shrink-0 flex flex-col justify-between px-1 pb-1"
      >
        {/* Top Morphing Space Switcher + Middle Iconless Page List */}
        <div className="flex flex-col min-h-0 flex-1">
          {/* Morphing Space Switcher */}
          <div ref={spacePopoverRef} className="relative mb-3.5 pt-0.5 z-30">
            <div className="h-9" />
            <motion.div
              layout
              transition={
                prefersReduced
                  ? { duration: 0.08 }
                  : { type: "spring", stiffness: 430, damping: 32 }
              }
              style={{ borderRadius: spaceMenuOpen ? 16 : 18 }}
              className={`absolute top-0.5 left-0 right-0 bg-white/95 backdrop-blur-xl border overflow-hidden transition-colors ${
                spaceMenuOpen
                  ? "border-[#E6CCD5] shadow-[var(--shadow-popover)]"
                  : "border-[#E9DCE2] shadow-[0_1px_6px_rgba(160,75,102,0.06)] hover:bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => setSpaceMenuOpen((prev) => !prev)}
                className="w-full h-9 px-3 flex items-center justify-between gap-2 text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-[#FEF1F5]"
                    style={{
                      backgroundColor:
                        ACCENT_DOT_COLORS[
                          (activeSpace?.accent as SpaceAccent) ?? "rose"
                        ] ?? "#C2436B",
                    }}
                  />
                  <span className="text-[13px] font-medium text-[#272127] truncate">
                    {activeSpace?.name ?? t("sidebar.spaces")}
                  </span>
                </div>
                <ChevronsUpDown
                  className="w-3.5 h-3.5 text-[#9A8A92] shrink-0"
                  strokeWidth={1.6}
                />
              </button>

              <AnimatePresence initial={false}>
                {spaceMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="petal-divider mx-3" />

                    <div className="p-2 space-y-2">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9A8A92] px-1.5">
                        {t("sidebar.spaces")}
                      </div>

                      <div className="space-y-0.5 max-h-44 petal-scroll">
                        {spaces.map((space) => {
                          const isActive = space.id === activeSpace?.id;
                          const isRenaming = renamingSpaceId === space.id;
                          const isConfirmingDelete =
                            confirmDeleteSpaceId === space.id;

                          if (isConfirmingDelete) {
                            return (
                              <div
                                key={space.id}
                                className="rounded-[10px] bg-[#FEF1F5] border border-[#F3CCD9] p-2 space-y-1.5"
                              >
                                <div className="text-[11.5px] text-[#272127] leading-snug">
                                  {t("sidebar.confirmDeleteSpace", {
                                    name: space.name,
                                  })}
                                </div>
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSpaceId(null)}
                                    className="px-2 py-0.5 rounded-[7px] text-[11px] text-[#716770] hover:bg-white"
                                  >
                                    {t("sidebar.cancel")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteSpace(space.id);
                                      setConfirmDeleteSpaceId(null);
                                    }}
                                    className="px-2 py-0.5 rounded-[7px] text-[11px] font-medium bg-[#D1435B] text-white hover:opacity-90"
                                  >
                                    {t("sidebar.delete")}
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={space.id}
                              className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[9px] transition-colors ${
                                isActive
                                  ? "bg-[#FEF1F5]"
                                  : "hover:bg-[#FFF7F9]"
                              }`}
                            >
                              {isRenaming ? (
                                <input
                                  autoFocus
                                  value={renamingSpaceName}
                                  onChange={(e) =>
                                    setRenamingSpaceName(e.target.value)
                                  }
                                  onBlur={commitSpaceRename}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitSpaceRename();
                                    if (e.key === "Escape")
                                      setRenamingSpaceId(null);
                                  }}
                                  className="w-full bg-white px-1.5 py-0.5 rounded-[6px] border border-[#C2436B] text-[12.5px] text-[#272127] outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectSpace(space.id);
                                    setSpaceMenuOpen(false);
                                  }}
                                  className="flex-1 flex items-center gap-2 min-w-0 text-left"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{
                                      backgroundColor:
                                        ACCENT_DOT_COLORS[
                                          (space.accent as SpaceAccent) ?? "rose"
                                        ] ?? "#C2436B",
                                    }}
                                  />
                                  <span className="text-[12.5px] font-medium text-[#272127] truncate">
                                    {space.name}
                                  </span>
                                </button>
                              )}

                              {!isRenaming && (
                                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                  <PetalTooltip label={t("sidebar.renameSpace")}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRenamingSpaceId(space.id);
                                        setRenamingSpaceName(space.name);
                                      }}
                                      className="w-5 h-5 rounded-[6px] flex items-center justify-center text-[#716770] hover:bg-white hover:text-[#272127]"
                                    >
                                      <Pencil className="w-3 h-3" strokeWidth={1.6} />
                                    </button>
                                  </PetalTooltip>
                                  {spaces.length > 1 && (
                                    <PetalTooltip label={t("sidebar.deleteSpace")}>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmDeleteSpaceId(space.id)
                                        }
                                        className="w-5 h-5 rounded-[6px] flex items-center justify-center text-[#716770] hover:bg-white hover:text-[#D1435B]"
                                      >
                                        <Trash2
                                          className="w-3 h-3"
                                          strokeWidth={1.6}
                                        />
                                      </button>
                                    </PetalTooltip>
                                  )}
                                  {isActive && (
                                    <Check
                                      className="w-3.5 h-3.5 text-[#C2436B] ml-0.5"
                                      strokeWidth={2}
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="petal-divider mx-1" />

                      <form
                        onSubmit={handleCreateSpaceSubmit}
                        className="space-y-2 pt-0.5"
                      >
                        <input
                          type="text"
                          value={newSpaceName}
                          onChange={(e) => setNewSpaceName(e.target.value)}
                          placeholder={t("sidebar.spaceNamePlaceholder")}
                          className="w-full h-7 px-2.5 rounded-[8px] border border-[#EBE0E4] focus:border-[#C2436B] text-[12px] text-[#272127] placeholder:text-[#9A8A92] outline-none"
                        />
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <div className="flex items-center gap-2">
                            {(Object.keys(ACCENT_DOT_COLORS) as SpaceAccent[]).map(
                              (acc) => (
                                <button
                                  key={acc}
                                  type="button"
                                  onClick={() => setNewSpaceAccent(acc)}
                                  aria-label={acc}
                                  className={`w-4 h-4 rounded-full transition-transform ${
                                    newSpaceAccent === acc
                                      ? "ring-2 ring-offset-1 ring-[#C2436B] scale-110"
                                      : "opacity-75 hover:opacity-100"
                                  }`}
                                  style={{
                                    backgroundColor: ACCENT_DOT_COLORS[acc],
                                  }}
                                />
                              ),
                            )}
                          </div>
                          <button
                            type="submit"
                            disabled={!newSpaceName.trim()}
                            className="h-7 px-3 rounded-[8px] bg-[#C2436B] hover:bg-[#AD355B] disabled:opacity-40 text-white text-[12px] font-medium transition-colors"
                          >
                            {t("sidebar.createSpace")}
                          </button>
                        </div>
                      </form>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>

          {/* Pages Header */}
          <div
            ref={pagePopoverRef}
            className="relative flex items-center justify-between px-3 pb-1.5"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A8A92]">
              {t("sidebar.pages")}
            </span>
            <PetalTooltip label={t("sidebar.newPage")}>
              <button
                type="button"
                onClick={() => {
                  setNewPageTitle("");
                  setNewPagePopoverOpen((prev) => !prev);
                }}
                aria-label={t("sidebar.newPage")}
                className="w-5 h-5 rounded-full flex items-center justify-center text-[#716770] hover:bg-white/80 hover:text-[#C2436B] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.9} />
              </button>
            </PetalTooltip>

            <AnimatePresence>
              {newPagePopoverOpen && (
                <motion.div
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.92, y: -4 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.95, y: -4 }
                  }
                  transition={{ type: "spring", stiffness: 460, damping: 32 }}
                  style={{ transformOrigin: "top right" }}
                  className="absolute left-1 right-1 top-7 rounded-[14px] bg-white/96 backdrop-blur-xl border border-[#EBE0E4] shadow-[var(--shadow-popover)] p-2 z-40 space-y-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={newPageTitle}
                    onChange={(e) => setNewPageTitle(e.target.value)}
                    placeholder={t("sidebar.pageTitlePlaceholder")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        onCreatePage(
                          newPageTitle.trim() || t("canvas.untitledPage"),
                          "blank",
                        );
                        setNewPagePopoverOpen(false);
                      }
                    }}
                    className="w-full h-7 px-2.5 rounded-[8px] border border-[#EBE0E4] focus:border-[#C2436B] text-[12px] text-[#272127] placeholder:text-[#9A8A92] outline-none"
                  />
                  <div className="petal-divider mx-1" />
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#9A8A92] px-1">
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
                        className="w-full text-left px-2 py-1.5 rounded-[8px] hover:bg-[#FEF1F5] transition-colors"
                      >
                        <div className="text-[12px] font-medium text-[#272127]">
                          {t(tpl.titleKey)}
                        </div>
                        <div className="text-[11px] text-[#716770]">
                          {t(tpl.descKey)}
                        </div>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Iconless Page List with Q-Bouncy Apple Spring Pill + Dot */}
          <LayoutGroup id="sidebar-pages">
            <nav className="flex-1 petal-scroll space-y-0.5 pr-0.5">
              {pages.map((page) => {
                const isActive = page.id === activePageId;
                const isEditing = editingPageId === page.id;
                const isConfirming = confirmDeletePageId === page.id;
                const isDragTarget =
                  dragOverPageId === page.id && draggedPageId !== page.id;

                if (isConfirming) {
                  return (
                    <div
                      key={page.id}
                      className="rounded-[12px] bg-white/95 border border-[#F3CCD9] px-2.5 py-2 space-y-1.5"
                    >
                      <div className="text-[11.5px] text-[#272127] truncate">
                        {t("sidebar.confirmDeletePage", { name: page.title })}
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePageId(null)}
                          className="px-2 py-0.5 rounded-[6px] text-[11px] text-[#716770] hover:bg-[#FBECF0]"
                        >
                          {t("sidebar.cancel")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePage(page.id);
                            setConfirmDeletePageId(null);
                          }}
                          className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-[#D1435B] text-white hover:opacity-90"
                        >
                          {t("sidebar.delete")}
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={page.id}
                    draggable={!isEditing}
                    onDragStart={() => setDraggedPageId(page.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverPageId(page.id);
                    }}
                    onDragLeave={() => {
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
                    className={`group relative flex items-center justify-between gap-1.5 h-8 px-3 rounded-full transition-colors duration-150 ${
                      isDragTarget ? "ring-1 ring-[#C2436B]" : ""
                    } ${
                      isActive
                        ? "text-[#A83258] font-medium"
                        : "text-[#716770] hover:bg-[rgba(255,255,255,0.58)] hover:text-[#272127]"
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="sidebar-active-page-pill"
                        transition={
                          prefersReduced
                            ? { duration: 0.08 }
                            : {
                                type: "spring",
                                stiffness: 440,
                                damping: 22,
                                mass: 0.72,
                              }
                        }
                        className="absolute inset-0 rounded-full bg-white shadow-[var(--shadow-active-pill)]"
                      />
                    )}

                    {isEditing ? (
                      <input
                        autoFocus
                        value={editingPageTitle}
                        onChange={(e) => setEditingPageTitle(e.target.value)}
                        onBlur={commitPageRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitPageRename();
                          if (e.key === "Escape") setEditingPageId(null);
                        }}
                        className="relative z-10 w-full bg-transparent text-[13px] text-[#272127] outline-none border-b border-[#C2436B]"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectPage(page.id)}
                        onDoubleClick={() => {
                          setEditingPageId(page.id);
                          setEditingPageTitle(page.title);
                        }}
                        className="relative z-10 flex-1 flex items-center gap-2 min-w-0 text-left"
                      >
                        <span className="relative w-1.5 h-1.5 shrink-0 flex items-center justify-center">
                          {isActive && (
                            <motion.span
                              layoutId="sidebar-active-page-dot"
                              transition={
                                prefersReduced
                                  ? { duration: 0.08 }
                                  : {
                                      type: "spring",
                                      stiffness: 460,
                                      damping: 22,
                                      mass: 0.68,
                                    }
                              }
                              className="w-1.5 h-1.5 rounded-full bg-[#C2436B]"
                            />
                          )}
                        </span>
                        <span className="text-[13px] truncate">{page.title}</span>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="relative z-10 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <PetalTooltip label={t("sidebar.renamePage")}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingPageId(page.id);
                              setEditingPageTitle(page.title);
                            }}
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#272127] hover:bg-[#FBECF0]"
                          >
                            <Pencil className="w-3 h-3" strokeWidth={1.6} />
                          </button>
                        </PetalTooltip>
                        {pages.length > 1 && (
                          <PetalTooltip label={t("sidebar.deletePage")}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeletePageId(page.id);
                              }}
                              className="w-5 h-5 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#D1435B] hover:bg-[#FBECF0]"
                            >
                              <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                            </button>
                          </PetalTooltip>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </LayoutGroup>
        </div>

        {/* Bottom Inset Divider + Settings Trigger */}
        <div className="pt-1.5">
          <div className="petal-divider mx-2.5 mb-1.5" />
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full h-8 px-3 rounded-full flex items-center gap-2 text-[13px] text-[#716770] hover:bg-[rgba(255,255,255,0.62)] hover:text-[#272127] transition-colors duration-150"
          >
            <Settings className="w-3.5 h-3.5 text-[#9A8A92]" strokeWidth={1.6} />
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
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#C2436B]/45 transition-colors" />
      </div>
    </motion.div>
  );
}
