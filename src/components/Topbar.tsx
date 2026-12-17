import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Minus,
  PanelLeft,
  PanelRight,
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
                ? "text-[#7A686E] hover:bg-white/65 hover:text-[#2D2226]"
                : "bg-white/85 text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.08)]"
            }`}
          >
            <PanelLeft className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </PetalTooltip>
      </div>

      {/* Center: Clean draggable airspace */}
      <div data-tauri-drag-region className="flex-1 h-full min-w-[40px]" />

      {/* Right: Spring Find Pill, Edit Toggle, + Card, Lumen Toggle, Windows Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Expanding Translucent Pill Find */}
        <motion.div
          animate={{ width: searchExpanded ? 228 : 154 }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: "spring", stiffness: 420, damping: 32 }
          }
          className="relative flex items-center h-[28px] rounded-full bg-[rgba(255,255,255,0.72)] hover:bg-white/92 focus-within:bg-white border border-[#ECD5DC] focus-within:border-[#D96B88] transition-colors duration-150 px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(130,60,80,0.03)]"
        >
          <Search
            className="w-3.5 h-3.5 text-[#A8959B] shrink-0 mr-1.5"
            strokeWidth={1.6}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              searchFocused
                ? `${t("topbar.findPlaceholder")} (${modKey}+F)`
                : t("topbar.findPlaceholder")
            }
            className="w-full min-w-0 bg-transparent text-[12px] text-[#2D2226] placeholder:text-[#A8959B] outline-none"
          />
          {searchQuery.trim() !== "" ? (
            <div className="flex items-center gap-1 ml-1 shrink-0">
              <span className="text-[10.5px] font-mono-petal text-[#7A686E] bg-[#FCE8EE] px-1.5 py-0.2 rounded-full">
                {matchCount}
              </span>
              <PetalTooltip label={t("topbar.clearFind")}>
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label={t("topbar.clearFind")}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-[#A8959B] hover:text-[#2D2226] hover:bg-[#FBF1F3]"
                >
                  <X className="w-3 h-3" strokeWidth={1.75} />
                </button>
              </PetalTooltip>
            </div>
          ) : (
            <span className="ml-1 font-mono-petal text-[10px] text-[#A8959B] shrink-0">
              {modKey}+F
            </span>
          )}
        </motion.div>

        {/* Edit Mode Toggle */}
        <button
          type="button"
          onClick={onToggleEditMode}
          className={`h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 transition-all duration-150 ${
            editMode
              ? "bg-[#D96B88] text-white shadow-[0_2px_8px_rgba(217,107,136,0.28)] hover:bg-[#C75876]"
              : "bg-white/78 text-[#2D2226] border border-[#ECD5DC] hover:bg-white"
          }`}
        >
          {editMode ? (
            <Check className="w-3.5 h-3.5" strokeWidth={2} />
          ) : (
            <Pencil className="w-3 h-3 text-[#7A686E]" strokeWidth={1.7} />
          )}
          <span>{editMode ? t("topbar.done") : t("topbar.edit")}</span>
        </button>

        {/* + Card Morphing Popover */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setAddMenuOpen((prev) => !prev)}
            className={`h-7 px-2.5 rounded-full text-[12.5px] font-medium flex items-center gap-1 border transition-colors duration-150 ${
              addMenuOpen
                ? "bg-white border-[#D96B88] text-[#2D2226]"
                : "bg-white/78 hover:bg-white text-[#2D2226] border-[#ECD5DC]"
            }`}
          >
            <Plus className="w-3.5 h-3.5 text-[#D96B88]" strokeWidth={1.9} />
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
                className="absolute right-0 mt-1.5 w-60 rounded-[14px] bg-white/96 backdrop-blur-xl border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-1.5 z-40"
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
                      className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[9px] hover:bg-[#FBF1F3] transition-colors duration-120"
                    >
                      <div className="w-7 h-7 rounded-[8px] bg-[#FCE8EE] text-[#D96B88] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[#2D2226]">
                          {t(item.labelKey)}
                        </div>
                        <div className="text-[11px] text-[#7A686E] truncate">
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

        {/* Lumen Toggle */}
        <PetalTooltip label={t("topbar.toggleLumen")} shortcut={`${modKey}+]`}>
          <button
            type="button"
            onClick={onToggleAiPanel}
            aria-label={t("topbar.toggleLumen")}
            className={`h-7 w-7 rounded-full flex items-center justify-center transition-all duration-150 ${
              aiPanelCollapsed
                ? "text-[#7A686E] hover:bg-white/65 hover:text-[#2D2226]"
                : "bg-white/85 text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.08)]"
            }`}
          >
            <PanelRight className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </PetalTooltip>

        {/* Windows Custom Window Controls */}
        {hostPlatform === "windows" && (
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[#E8D2D8]/80">
            <PetalTooltip label={t("topbar.minimize")}>
              <button
                type="button"
                onClick={handleMinimize}
                aria-label={t("topbar.minimize")}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-white/80 hover:text-[#2D2226] transition-colors"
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
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-white/80 hover:text-[#2D2226] transition-colors"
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
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#D1435B] hover:text-white transition-colors"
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
