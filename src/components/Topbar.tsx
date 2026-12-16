import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Minus,
  PanelLeft,
  PanelRight,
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

interface TopbarProps {
  hostPlatform: HostPlatform;
  sidebarCollapsed: boolean;
  aiPanelCollapsed: boolean;
  arrangeMode: boolean;
  searchQuery: string;
  matchCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onToggleSidebar: () => void;
  onToggleAiPanel: () => void;
  onToggleArrange: () => void;
  onSearchChange: (q: string) => void;
  onAddCard: (type: CardType) => void;
}

const CARD_MENU_ITEMS: Array<{
  type: CardType;
  icon: typeof FileText;
  labelKey: "cardTypes.note" | "cardTypes.table" | "cardTypes.media" | "cardTypes.directory";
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
  arrangeMode,
  searchQuery,
  matchCount,
  searchInputRef,
  onToggleSidebar,
  onToggleAiPanel,
  onToggleArrange,
  onSearchChange,
  onAddCard,
}: TopbarProps) {
  const { t } = useI18n();
  const modKey = getModKeyLabel(hostPlatform);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isTauriRuntime() || hostPlatform !== "windows") return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setIsMaximized).catch(() => {});
  }, [hostPlatform]);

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
  };

  const handleClose = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  };

  return (
    <header
      data-tauri-drag-region
      className="h-[44px] w-full flex items-center justify-between px-2 select-none shrink-0 bg-[#FBF1F3]"
    >
      {/* Left: Traffic-light clearance (macOS) + Sidebar Toggle */}
      <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
        {hostPlatform === "macos" ? (
          <div data-tauri-drag-region className="w-[70px] shrink-0 h-6" />
        ) : (
          <div data-tauri-drag-region className="w-1 shrink-0 h-6" />
        )}
        <button
          type="button"
          onClick={onToggleSidebar}
          title={`${t("topbar.toggleSidebar")} (${modKey}+[)`}
          aria-label={t("topbar.toggleSidebar")}
          className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors duration-150 ${
            sidebarCollapsed
              ? "text-[#7A686E] hover:bg-white/65 hover:text-[#2D2226]"
              : "bg-white/80 text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.08)]"
          }`}
        >
          <PanelLeft className="w-4 h-4" strokeWidth={1.6} />
        </button>
      </div>

      {/* Center: Translucent Pill Local Find */}
      <div
        data-tauri-drag-region
        className="flex-1 flex items-center justify-center px-4 max-w-[440px]"
      >
        <div className="relative w-full max-w-[340px] flex items-center h-[28px] rounded-full bg-[rgba(255,255,255,0.72)] hover:bg-white/90 focus-within:bg-white border border-[#F0DFE3] focus-within:border-[#D96B88] transition-all duration-150 px-2.5 shadow-[0_1px_3px_rgba(130,60,80,0.03)]">
          <Search
            className="w-3.5 h-3.5 text-[#A8959B] shrink-0 mr-2"
            strokeWidth={1.6}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={`${t("topbar.findPlaceholder")} (${modKey}+F)`}
            className="w-full bg-transparent text-[12.5px] text-[#2D2226] placeholder:text-[#A8959B] outline-none"
          />
          {searchQuery.trim() !== "" && (
            <div className="flex items-center gap-1 ml-1.5 shrink-0">
              <span className="text-[11px] font-mono-petal text-[#7A686E] bg-[#FCE8EE] px-1.5 py-0.5 rounded-full">
                {matchCount}
              </span>
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label={t("topbar.clearFind")}
                className="w-4 h-4 rounded-full flex items-center justify-center text-[#A8959B] hover:text-[#2D2226] hover:bg-[#FBF1F3]"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Arrange Toggle, + Card, AI Toggle, Windows Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleArrange}
          className={`h-7 px-3 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 transition-all duration-150 ${
            arrangeMode
              ? "bg-[#D96B88] text-white shadow-[0_2px_8px_rgba(217,107,136,0.28)] hover:bg-[#C75876]"
              : "bg-white/75 text-[#2D2226] border border-[#F0DFE3] hover:bg-white"
          }`}
        >
          {arrangeMode ? (
            <Check className="w-3.5 h-3.5" strokeWidth={1.9} />
          ) : (
            <LayoutGrid className="w-3.5 h-3.5 text-[#7A686E]" strokeWidth={1.6} />
          )}
          <span>{arrangeMode ? t("topbar.done") : t("topbar.arrange")}</span>
        </button>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setAddMenuOpen((prev) => !prev)}
            className="h-7 px-2.5 rounded-full text-[12.5px] font-medium flex items-center gap-1 bg-white/75 hover:bg-white text-[#2D2226] border border-[#F0DFE3] transition-colors duration-150"
          >
            <Plus className="w-3.5 h-3.5 text-[#D96B88]" strokeWidth={1.9} />
            <span>{t("topbar.addCard")}</span>
          </button>

          {addMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-[12px] bg-white border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-1.5 z-40">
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
                    className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[8px] hover:bg-[#FBF1F3] transition-colors duration-120 group"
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
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleAiPanel}
          title={`${t("topbar.toggleAiPanel")} (${modKey}+])`}
          aria-label={t("topbar.toggleAiPanel")}
          className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors duration-150 ${
            aiPanelCollapsed
              ? "text-[#7A686E] hover:bg-white/65 hover:text-[#2D2226]"
              : "bg-white/80 text-[#2D2226] shadow-[0_1px_4px_rgba(180,90,115,0.08)]"
          }`}
        >
          <PanelRight className="w-4 h-4" strokeWidth={1.6} />
        </button>

        {hostPlatform === "windows" && (
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[#E8D2D8]">
            <button
              type="button"
              onClick={handleMinimize}
              aria-label={t("topbar.minimize")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-white/75 hover:text-[#2D2226] transition-colors"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              aria-label={isMaximized ? t("topbar.restore") : t("topbar.maximize")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-white/75 hover:text-[#2D2226] transition-colors"
            >
              {isMaximized ? (
                <Copy className="w-3 h-3" strokeWidth={1.6} />
              ) : (
                <Square className="w-3 h-3" strokeWidth={1.6} />
              )}
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label={t("topbar.close")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#D1435B] hover:text-white transition-colors"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
