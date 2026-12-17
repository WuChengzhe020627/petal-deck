import { useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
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
import { useI18n } from "@/i18n";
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
    void win
      .isMaximized()
      .then((max) => {
        setIsMaximized(max);
        onMaximizedChange?.(max);
      })
      .catch(() => {});
  }, [hostPlatform, onMaximizedChange]);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [addMenuOpen]);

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
    const win = getCurrentWindow();
    await win.toggleMaximize();
    const maxState = await win.isMaximized();
    setIsMaximized(maxState);
    onMaximizedChange?.(maxState);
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
            className={`h-7 w-7 rounded-full flex items-center justify-center transition-all duration-150 ${
              sidebarCollapsed
                ? "text-[#716770] hover:bg-white/70 hover:text-[#272127]"
                : "bg-white/88 text-[#272127] shadow-[0_1px_4px_rgba(160,75,102,0.08)]"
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
        <LayoutGroup id="topbar-controls">
          {/* Expanding Translucent Search Pill */}
          <motion.div
            ref={searchContainerRef}
            layout="position"
            animate={{ width: searchExpanded ? 228 : 138 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : {
                    layout: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
                    width: { type: "spring", stiffness: 440, damping: 32 },
                  }
            }
            onClick={() => searchInputRef.current?.focus()}
            className="relative flex items-center h-[28px] rounded-full bg-[rgba(255,255,255,0.75)] hover:bg-white/95 focus-within:bg-white border border-[#E9DCE2] focus-within:border-[#C2436B] transition-colors duration-150 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_1px_3px_rgba(130,60,80,0.03)] cursor-text"
          >
            <Search
              className="w-3.5 h-3.5 text-[#9A8A92] shrink-0 mr-1.5"
              strokeWidth={1.6}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t("topbar.findPlaceholder")}
              className="w-full min-w-0 bg-transparent text-[12px] text-[#272127] placeholder:text-[#9A8A92] outline-none"
            />
            {searchQuery.trim() !== "" && (
              <div className="flex items-center gap-1 ml-1 shrink-0">
                <span className="text-[10.5px] font-mono-petal text-[#A83258] bg-[#FEF1F5] px-1.5 py-0.2 rounded-full">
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
                    className="w-4 h-4 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#272127] hover:bg-[#FBECF0]"
                  >
                    <X className="w-3 h-3" strokeWidth={1.75} />
                  </button>
                </PetalTooltip>
              </div>
            )}
          </motion.div>

          {/* Edit / Done Pill */}
          <motion.button
            layout
            type="button"
            onClick={onToggleEditMode}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
            }
            className={`h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 border transition-colors duration-150 ${
              editMode
                ? "bg-[#C2436B] text-white border-transparent shadow-[0_2px_8px_rgba(194,67,107,0.26)] hover:bg-[#AD355B]"
                : "bg-white/82 text-[#272127] border-[#E9DCE2] hover:bg-white"
            }`}
          >
            <motion.span
              layout="position"
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {editMode ? (
                <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <Pencil
                  className="w-3 h-3 text-[#716770] shrink-0"
                  strokeWidth={1.7}
                />
              )}
              <span>{editMode ? t("topbar.done") : t("topbar.edit")}</span>
            </motion.span>
          </motion.button>

          {/* + Card Popover (Calm & Light across both modes) */}
          <motion.div
            ref={menuRef}
            layout="position"
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
            }
            className="relative"
          >
            <button
              type="button"
              onClick={() => setAddMenuOpen((prev) => !prev)}
              className={`h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center gap-1 border transition-colors duration-150 whitespace-nowrap ${
                addMenuOpen
                  ? "bg-white border-[#C2436B] text-[#272127]"
                  : "bg-white/82 hover:bg-white text-[#272127] border-[#E9DCE2]"
              }`}
            >
              <Plus
                className={`w-3.5 h-3.5 ${
                  addMenuOpen ? "text-[#C2436B]" : "text-[#716770]"
                }`}
                strokeWidth={1.9}
              />
              <span>{t("topbar.addCard")}</span>
            </button>

            <AnimatePresence>
              {addMenuOpen && (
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
                      : { opacity: 0, scale: 0.94, y: -4 }
                  }
                  transition={{ type: "spring", stiffness: 460, damping: 32 }}
                  style={{ transformOrigin: "top right" }}
                  className="absolute right-0 mt-1.5 w-60 rounded-[14px] bg-white/96 backdrop-blur-xl border border-[#EBE0E4] shadow-[var(--shadow-popover)] p-1.5 z-40"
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
                        className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[9px] hover:bg-[#FEF1F5] transition-colors duration-120"
                      >
                        <div className="w-7 h-7 rounded-[8px] bg-[#FEF1F5] text-[#C2436B] flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[#272127]">
                            {t(item.labelKey)}
                          </div>
                          <div className="text-[11px] text-[#716770] truncate">
                            {t(item.descKey)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Labeled Lumen Toggle Pill */}
          <motion.div
            layout="position"
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
            }
          >
            <PetalTooltip label={t("topbar.toggleLumen")} shortcut={`${modKey}+]`}>
              <button
                type="button"
                onClick={onToggleAiPanel}
                aria-label={t("topbar.toggleLumen")}
                className={`h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 border transition-colors duration-150 whitespace-nowrap ${
                  aiPanelCollapsed
                    ? "bg-white/82 hover:bg-white text-[#272127] border-[#E9DCE2]"
                    : "bg-[#C2436B] hover:bg-[#AD355B] text-white border-transparent shadow-[0_2px_8px_rgba(194,67,107,0.24)]"
                }`}
              >
                <Lightbulb
                  className={`w-3.5 h-3.5 shrink-0 ${
                    aiPanelCollapsed ? "text-[#716770]" : "text-white"
                  }`}
                  strokeWidth={1.7}
                />
                <span>{t("lumen.title")}</span>
              </button>
            </PetalTooltip>
          </motion.div>
        </LayoutGroup>

        {/* Windows Custom Window Controls */}
        {hostPlatform === "windows" && (
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[#E4D1D8]">
            <PetalTooltip label={t("topbar.minimize")}>
              <button
                type="button"
                onClick={handleMinimize}
                aria-label={t("topbar.minimize")}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#716770] hover:bg-white/85 hover:text-[#272127] transition-colors"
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
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#716770] hover:bg-white/85 hover:text-[#272127] transition-colors"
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
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#D1435B] hover:text-white transition-colors"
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
