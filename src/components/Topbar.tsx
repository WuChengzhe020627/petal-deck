import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  Minus,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Square,
  Table2,
  Users,
  X,
} from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { popoverMotion, selectionSpring } from "@/lib/motion";
import { getModKeyLabel, isTauriRuntime, type HostPlatform } from "@/lib/platform";
import type { CardType } from "@/types/workspace";
import { PetalTooltip } from "./ui/PetalTooltip";

interface TopbarProps {
  hostPlatform: HostPlatform;
  sidebarCollapsed: boolean;
  aiPanelCollapsed: boolean;
  editMode: boolean;
  searchQuery: string;
  matchCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onToggleSidebar: () => void;
  onToggleAiPanel: () => void;
  onToggleEditMode: () => void;
  onSearchChange: (q: string) => void;
  onAddCard: (type: CardType) => void;
  onMaximizedChange?: (maximized: boolean) => void;
}

const CARD_MENU_ITEMS: Array<{
  type: CardType;
  icon: typeof FileText;
  labelKey:
    | "cardTypes.note"
    | "cardTypes.table"
    | "cardTypes.media"
    | "cardTypes.directory";
  descKey:
    | "cardTypes.noteDesc"
    | "cardTypes.tableDesc"
    | "cardTypes.mediaDesc"
    | "cardTypes.directoryDesc";
}> = [
  {
    type: "note",
    icon: FileText,
    labelKey: "cardTypes.note",
    descKey: "cardTypes.noteDesc",
  },
  {
    type: "table",
    icon: Table2,
    labelKey: "cardTypes.table",
    descKey: "cardTypes.tableDesc",
  },
  {
    type: "media",
    icon: ImageIcon,
    labelKey: "cardTypes.media",
    descKey: "cardTypes.mediaDesc",
  },
  {
    type: "directory",
    icon: Users,
    labelKey: "cardTypes.directory",
    descKey: "cardTypes.directoryDesc",
  },
];

export function Topbar({
  hostPlatform,
  sidebarCollapsed,
  aiPanelCollapsed,
  editMode,
  searchQuery,
  matchCount,
  searchInputRef,
  onToggleSidebar,
  onToggleAiPanel,
  onToggleEditMode,
  onSearchChange,
  onAddCard,
  onMaximizedChange,
}: TopbarProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const modKey = getModKeyLabel(hostPlatform);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isTauriRuntime() || hostPlatform !== "windows") return;
    const win = getCurrentWindow();
    let disposed = false;
    const syncMaximized = async () => {
      const maximized = await win.isMaximized();
      if (disposed) return;
      setIsMaximized(maximized);
      onMaximizedChange?.(maximized);
    };
    void syncMaximized().catch(() => {});
    const listener = win.onResized(() => void syncMaximized().catch(() => {}));
    return () => {
      disposed = true;
      void listener.then((unlisten) => unlisten());
    };
  }, [hostPlatform, onMaximizedChange]);

  useDismissMenu(addMenuOpen, menuRef, setAddMenuOpen);

  // Collapse search pill cleanly whenever user clicks ANYWHERE outside it (including drag regions)
  useEffect(() => {
    if (!searchFocused) return;
    const collapseSearch = () => {
      searchInputRef.current?.blur();
      setSearchFocused(false);
    };
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        collapseSearch();
      }
    };
    window.addEventListener("pointerdown", onOutsidePointerDown, true);
    window.addEventListener("blur", collapseSearch);
    return () => {
      window.removeEventListener("pointerdown", onOutsidePointerDown, true);
      window.removeEventListener("blur", collapseSearch);
    };
  }, [searchFocused, searchInputRef]);

  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().toggleMaximize();
  };

  const handleClose = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  };

  const searchExpanded = searchFocused || searchQuery.trim() !== "";

  return (
    <header
      data-tauri-drag-region
      className="h-[44px] w-full flex items-center justify-between px-2 select-none shrink-0"
    >
      {/* Left: Traffic-light clearance (macOS) + Sidebar Toggle */}
      <div data-tauri-drag-region className="flex items-center gap-1.5 shrink-0">
        {hostPlatform === "macos" ? (
          <div data-tauri-drag-region className="w-[70px] shrink-0 h-6" />
        ) : (
          <div data-tauri-drag-region className="w-1 shrink-0 h-6" />
        )}
        <PetalTooltip label={t("topbar.toggleSidebar")} shortcut={`${modKey}+[`}>
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={t("topbar.toggleSidebar")}
            aria-pressed={!sidebarCollapsed}
            className={`h-7 w-7 rounded-full flex items-center justify-center transition-all duration-150 ${
              sidebarCollapsed
                ? "text-(--ink-secondary) hover:bg-white/70 hover:text-(--ink-primary)"
                : "bg-white/88 text-(--ink-primary) shadow-[0_1px_4px_rgba(160,75,102,0.08)]"
            }`}
          >
            <PanelLeft className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </PetalTooltip>
      </div>

      {/* Center: Clean draggable airspace */}
      <div data-tauri-drag-region className="flex-1 h-full min-w-[40px]" />

      {/* Right: Spring Search Pill, Edit Toggle, + Card, Lumen Toggle, Windows Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Expanding Translucent Search Pill */}
        <motion.div
          ref={searchContainerRef}
          initial={false}
          animate={{ width: searchExpanded ? 240 : 152 }}
          transition={prefersReduced ? { duration: 0 } : selectionSpring}
          onClick={() => searchInputRef.current?.focus()}
          className="petal-field relative flex items-center h-[30px] rounded-full px-3 cursor-text"
        >
          <Search
            className="w-3.5 h-3.5 text-(--ink-muted) shrink-0 mr-2"
            strokeWidth={1.6}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                onSearchChange("");
                e.currentTarget.blur();
              }
            }}
            aria-label={t("topbar.findPlaceholder")}
            placeholder={t("topbar.findPlaceholder")}
            className="w-full min-w-0 bg-transparent text-[12.5px] text-(--ink-primary) placeholder:text-(--ink-secondary) outline-none"
          />
          {searchQuery.trim() !== "" && (
            <div className="petal-reveal flex items-center gap-1 ml-1 shrink-0">
              <span className="text-[10.5px] font-mono-petal text-(--accent-hover) bg-(--accent-soft) px-1.5 py-0.2 rounded-full">
                {matchCount}
              </span>
              <PetalTooltip label={t("topbar.clearFind")}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSearchChange("");
                  }}
                  aria-label={t("topbar.clearFind")}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary) hover:bg-[#FBECF0]"
                >
                  <X className="w-3 h-3" strokeWidth={1.75} />
                </button>
              </PetalTooltip>
            </div>
          )}
        </motion.div>

        {/* Edit / Done Pill */}
        <button
          aria-pressed={editMode}
          type="button"
          onClick={onToggleEditMode}
          className="petal-tool min-w-[80px]"
        >
          <span key={String(editMode)} className="petal-reveal inline-flex items-center gap-1.5">
            {editMode ? (
              <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
            ) : (
              <Pencil
                className="w-3.5 h-3.5 text-(--ink-secondary) shrink-0"
                strokeWidth={1.7}
              />
            )}
            <span>{editMode ? t("topbar.done") : t("topbar.edit")}</span>
          </span>
        </button>

        {/* + Card Popover (Calm & Light across both modes) */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setAddMenuOpen((prev) => !prev)}
            aria-expanded={addMenuOpen}
            className="petal-tool"
          >
            <Plus
              className={`w-3.5 h-3.5 transition-transform duration-200 ${addMenuOpen ? "rotate-45 text-(--accent)" : "text-(--ink-secondary)"}`}
              strokeWidth={1.9}
            />
            <span>{t("topbar.addCard")}</span>
          </button>

          <AnimatePresence>
            {addMenuOpen && (
              <motion.div
                {...popoverMotion(prefersReduced)}
                style={{ transformOrigin: "top right" }}
                className="absolute right-0 mt-1.5 w-60 rounded-[15px] petal-popover p-1.5 z-40"
              >
                {CARD_MENU_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => {
                        onAddCard(item.type);
                        setAddMenuOpen(false);
                      }}
                      className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[9px] hover:bg-(--accent-soft) transition-colors duration-120"
                    >
                      <div className="w-7 h-7 rounded-[8px] bg-(--accent-soft) text-(--accent) flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-(--ink-primary)">
                          {t(item.labelKey)}
                        </div>
                        <div className="text-[11px] text-(--ink-secondary) truncate">
                          {t(item.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Labeled Lumen Toggle Pill */}
        <PetalTooltip label={t("topbar.toggleLumen")} shortcut={`${modKey}+]`}>
          <button
            type="button"
            onClick={onToggleAiPanel}
            aria-label={t("topbar.toggleLumen")}
            aria-pressed={!aiPanelCollapsed}
            className="petal-tool"
          >
            <Lightbulb
              className={`w-3.5 h-3.5 shrink-0 ${
                aiPanelCollapsed ? "text-(--ink-secondary)" : "text-white"
              }`}
              strokeWidth={1.7}
            />
            <span>{t("lumen.title")}</span>
          </button>
        </PetalTooltip>

        {/* Windows Custom Window Controls */}
        {hostPlatform === "windows" && (
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[#E4D1D8]">
            <PetalTooltip label={t("topbar.minimize")}>
              <button
                type="button"
                onClick={handleMinimize}
                aria-label={t("topbar.minimize")}
                className="w-7 h-7 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-white/85 hover:text-(--ink-primary) transition-colors"
              >
                <Minus className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
            <PetalTooltip
              label={isMaximized ? t("topbar.restore") : t("topbar.maximize")}
            >
              <button
                type="button"
                onClick={handleToggleMaximize}
                aria-label={
                  isMaximized ? t("topbar.restore") : t("topbar.maximize")
                }
                className="w-7 h-7 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-white/85 hover:text-(--ink-primary) transition-colors"
              >
                {isMaximized ? (
                  <Copy className="w-3 h-3" strokeWidth={1.6} />
                ) : (
                  <Square className="w-3 h-3" strokeWidth={1.6} />
                )}
              </button>
            </PetalTooltip>
            <PetalTooltip label={t("topbar.close")}>
              <button
                type="button"
                onClick={handleClose}
                aria-label={t("topbar.close")}
                className="w-7 h-7 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-(--danger) hover:text-white transition-colors"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
          </div>
        )}
      </div>
    </header>
  );
}
