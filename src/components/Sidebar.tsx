import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronsUpDown,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { IconGlyph, SPACE_ICON_OPTIONS } from "./IconGlyph";
import type {
  PageRecord,
  PageTemplateId,
  SpaceAccent,
  SpaceRecord,
} from "@/types/workspace";

interface SidebarProps {
  collapsed: boolean;
  spaces: SpaceRecord[];
  activeSpaceId: string;
  pages: PageRecord[];
  activePageId: string;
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
  rose: "#D96B88",
  plum: "#9A678C",
  amber: "#C98D57",
  sage: "#66997B",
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
  spaces,
  activeSpaceId,
  pages,
  activePageId,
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

  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceIcon, setNewSpaceIcon] = useState<string>("sparkles");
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

  const handleCreateSpaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSpaceName.trim();
    if (!trimmed) return;
    onCreateSpace(trimmed, newSpaceIcon, newSpaceAccent);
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
    <motion.aside
      initial={false}
      animate={{
        width: collapsed ? 0 : 236,
        marginRight: collapsed ? 0 : 8,
        opacity: collapsed ? 0 : 1,
      }}
      transition={
        prefersReduced
          ? { duration: 0.08 }
          : { type: "spring", stiffness: 380, damping: 36, mass: 0.8 }
      }
      className="h-full shrink-0 overflow-hidden flex flex-col justify-between bg-[#FBF1F3] select-none"
      aria-hidden={collapsed}
    >
      <div className="w-[236px] h-full flex flex-col justify-between px-1 pb-1">
        {/* Top Space Switcher + Middle Page Tree */}
        <div className="flex flex-col min-h-0 flex-1">
          {/* Space Switcher Pill */}
          <div ref={spacePopoverRef} className="relative mb-3 pt-0.5">
            <button
              type="button"
              onClick={() => setSpaceMenuOpen((prev) => !prev)}
              className="w-full h-9 px-3 rounded-full bg-white/80 hover:bg-white border border-[#F0DFE3] shadow-[0_1px_6px_rgba(180,90,115,0.06)] flex items-center justify-between gap-2 transition-all duration-150"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{
                    backgroundColor:
                      ACCENT_DOT_COLORS[
                        (activeSpace?.accent as SpaceAccent) ?? "rose"
                      ] ?? "#D96B88",
                  }}
                >
                  <IconGlyph
                    name={activeSpace?.icon ?? "sparkles"}
                    className="w-3 h-3"
                    strokeWidth={1.8}
                  />
                </span>
                <span className="text-[13px] font-medium text-[#2D2226] truncate">
                  {activeSpace?.name ?? t("sidebar.spaces")}
                </span>
              </div>
              <ChevronsUpDown
                className="w-3.5 h-3.5 text-[#A8959B] shrink-0"
                strokeWidth={1.6}
              />
            </button>

            {spaceMenuOpen && (
              <div className="absolute left-0 right-0 mt-1.5 rounded-[12px] bg-white border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-2 z-40">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#A8959B] px-1.5 pb-1">
                  {t("sidebar.spaces")}
                </div>
                <div className="space-y-0.5 max-h-48 overflow-y-auto petal-scroll">
                  {spaces.map((space) => {
                    const isActive = space.id === activeSpace?.id;
                    const isRenaming = renamingSpaceId === space.id;
                    const isConfirmingDelete = confirmDeleteSpaceId === space.id;

                    if (isConfirmingDelete) {
                      return (
                        <div
                          key={space.id}
                          className="rounded-[8px] bg-[#FFF5F7] border border-[#F6D0DC] p-2 space-y-1.5"
                        >
                          <div className="text-[11.5px] text-[#2D2226] leading-snug">
                            {t("sidebar.confirmDeleteSpace", { name: space.name })}
                          </div>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSpaceId(null)}
                              className="px-2 py-0.5 rounded-[6px] text-[11px] text-[#7A686E] hover:bg-white"
                            >
                              {t("sidebar.cancel")}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteSpace(space.id);
                                setConfirmDeleteSpaceId(null);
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
                        key={space.id}
                        className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[8px] transition-colors ${
                          isActive ? "bg-[#FBF1F3]" : "hover:bg-[#FFF7F9]"
                        }`}
                      >
                        {isRenaming ? (
                          <input
                            autoFocus
                            value={renamingSpaceName}
                            onChange={(e) => setRenamingSpaceName(e.target.value)}
                            onBlur={commitSpaceRename}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitSpaceRename();
                              if (e.key === "Escape") setRenamingSpaceId(null);
                            }}
                            className="w-full bg-white px-1.5 py-0.5 rounded-[6px] border border-[#D96B88] text-[12.5px] text-[#2D2226] outline-none"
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
                              className="w-4 h-4 rounded-full flex items-center justify-center text-white shrink-0"
                              style={{
                                backgroundColor:
                                  ACCENT_DOT_COLORS[
                                    (space.accent as SpaceAccent) ?? "rose"
                                  ] ?? "#D96B88",
                              }}
                            >
                              <IconGlyph
                                name={space.icon}
                                className="w-2.5 h-2.5"
                                strokeWidth={1.8}
                              />
                            </span>
                            <span className="text-[12.5px] font-medium text-[#2D2226] truncate">
                              {space.name}
                            </span>
                          </button>
                        )}

                        {!isRenaming && (
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              title={t("sidebar.renameSpace")}
                              onClick={() => {
                                setRenamingSpaceId(space.id);
                                setRenamingSpaceName(space.name);
                              }}
                              className="w-5 h-5 rounded-[6px] flex items-center justify-center text-[#7A686E] hover:bg-white hover:text-[#2D2226]"
                            >
                              <Pencil className="w-3 h-3" strokeWidth={1.6} />
                            </button>
                            {spaces.length > 1 && (
                              <button
                                type="button"
                                title={t("sidebar.deleteSpace")}
                                onClick={() => setConfirmDeleteSpaceId(space.id)}
                                className="w-5 h-5 rounded-[6px] flex items-center justify-center text-[#7A686E] hover:bg-white hover:text-[#D1435B]"
                              >
                                <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                              </button>
                            )}
                            {isActive && (
                              <Check
                                className="w-3.5 h-3.5 text-[#D96B88] ml-0.5"
                                strokeWidth={2}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* New Space Inline Form */}
                <form
                  onSubmit={handleCreateSpaceSubmit}
                  className="mt-2 pt-2 border-t border-[#EFE3E6] space-y-2"
                >
                  <input
                    type="text"
                    value={newSpaceName}
                    onChange={(e) => setNewSpaceName(e.target.value)}
                    placeholder={t("sidebar.spaceNamePlaceholder")}
                    className="w-full h-7 px-2 rounded-[8px] border border-[#EFE3E6] focus:border-[#D96B88] text-[12px] text-[#2D2226] placeholder:text-[#A8959B] outline-none"
                  />
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      {SPACE_ICON_OPTIONS.map((iconName) => (
                        <button
                          key={iconName}
                          type="button"
                          onClick={() => setNewSpaceIcon(iconName)}
                          className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                            newSpaceIcon === iconName
                              ? "bg-[#FCE8EE] text-[#D96B88]"
                              : "text-[#7A686E] hover:bg-[#FBF1F3]"
                          }`}
                        >
                          <IconGlyph name={iconName} className="w-3 h-3" strokeWidth={1.7} />
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {(Object.keys(ACCENT_DOT_COLORS) as SpaceAccent[]).map((acc) => (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => setNewSpaceAccent(acc)}
                          aria-label={acc}
                          className={`w-3.5 h-3.5 rounded-full transition-transform ${
                            newSpaceAccent === acc
                              ? "ring-2 ring-offset-1 ring-[#D96B88] scale-110"
                              : "opacity-75 hover:opacity-100"
                          }`}
                          style={{ backgroundColor: ACCENT_DOT_COLORS[acc] }}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!newSpaceName.trim()}
                    className="w-full h-7 rounded-[8px] bg-[#D96B88] hover:bg-[#C75876] disabled:opacity-45 text-white text-[12px] font-medium transition-colors"
                  >
                    {t("sidebar.createSpace")}
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Pages Header */}
          <div
            ref={pagePopoverRef}
            className="relative flex items-center justify-between px-2.5 pb-1.5"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A8959B]">
              {t("sidebar.pages")}
            </span>
            <button
              type="button"
              onClick={() => {
                setNewPageTitle("");
                setNewPagePopoverOpen((prev) => !prev);
              }}
              title={t("sidebar.newPage")}
              aria-label={t("sidebar.newPage")}
              className="w-5 h-5 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-white/75 hover:text-[#D96B88] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.9} />
            </button>

            {newPagePopoverOpen && (
              <div className="absolute left-1 right-1 top-7 rounded-[12px] bg-white border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-2 z-40 space-y-2">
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
                  className="w-full h-7 px-2 rounded-[8px] border border-[#EFE3E6] focus:border-[#D96B88] text-[12px] text-[#2D2226] placeholder:text-[#A8959B] outline-none"
                />
                <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#A8959B] px-1">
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
                      className="w-full text-left px-2 py-1.5 rounded-[8px] hover:bg-[#FBF1F3] transition-colors"
                    >
                      <div className="text-[12px] font-medium text-[#2D2226]">
                        {t(tpl.titleKey)}
                      </div>
                      <div className="text-[11px] text-[#7A686E]">
                        {t(tpl.descKey)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Page Tree */}
          <nav className="flex-1 overflow-y-auto petal-scroll space-y-0.5 pr-0.5">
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
                    className="rounded-[12px] bg-white/90 border border-[#F6D0DC] px-2.5 py-2 space-y-1.5"
                  >
                    <div className="text-[11.5px] text-[#2D2226] truncate">
                      {t("sidebar.confirmDeletePage", { name: page.title })}
                    </div>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePageId(null)}
                        className="px-2 py-0.5 rounded-[6px] text-[11px] text-[#7A686E] hover:bg-[#FBF1F3]"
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
                  className={`group relative flex items-center justify-between gap-1.5 h-8 px-3 rounded-full transition-all duration-150 ${
                    isDragTarget ? "ring-1 ring-[#D96B88]" : ""
                  } ${
                    isActive
                      ? "bg-white text-[#2D2226] shadow-[0_2px_8px_rgba(180,90,115,0.08)] font-medium"
                      : "text-[#7A686E] hover:bg-[rgba(255,255,255,0.55)] hover:text-[#2D2226]"
                  }`}
                >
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
                      className="w-full bg-transparent text-[13px] text-[#2D2226] outline-none border-b border-[#D96B88]"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectPage(page.id)}
                      onDoubleClick={() => {
                        setEditingPageId(page.id);
                        setEditingPageTitle(page.title);
                      }}
                      className="flex-1 flex items-center gap-2 min-w-0 text-left"
                    >
                      <IconGlyph
                        name={page.icon}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? "text-[#D96B88]" : "text-[#A8959B]"
                        }`}
                        strokeWidth={1.6}
                      />
                      <span className="text-[13px] truncate">{page.title}</span>
                    </button>
                  )}

                  {!isEditing && (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        title={t("sidebar.renamePage")}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingPageId(page.id);
                          setEditingPageTitle(page.title);
                        }}
                        className="w-5 h-5 rounded-full flex items-center justify-center text-[#A8959B] hover:text-[#2D2226] hover:bg-[#FBF1F3]"
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                      {pages.length > 1 && (
                        <button
                          type="button"
                          title={t("sidebar.deletePage")}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeletePageId(page.id);
                          }}
                          className="w-5 h-5 rounded-full flex items-center justify-center text-[#A8959B] hover:text-[#D1435B] hover:bg-[#FBF1F3]"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Bottom Settings Trigger */}
        <div className="pt-2 border-t border-[#EFE3E6]/60">
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full h-8 px-3 rounded-full flex items-center gap-2 text-[13px] text-[#7A686E] hover:bg-[rgba(255,255,255,0.55)] hover:text-[#2D2226] transition-colors duration-150"
          >
            <Settings className="w-3.5 h-3.5 text-[#A8959B]" strokeWidth={1.6} />
            <span>{t("sidebar.settings")}</span>
          </button>
        </div>
      </div>
    </motion.aside>
  );
}
