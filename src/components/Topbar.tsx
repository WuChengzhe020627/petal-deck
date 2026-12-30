import { PetalPopover } from "@/components/ui/PetalPopover";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  Copy,
  Lightbulb,
  Minus,
  PanelLeft,
  Pencil,
  Plus,
  Square,
  X,
} from "lucide-react";
import { useButtonMenu } from "@/hooks/useButtonMenu";
import { useI18n } from "@/i18n";
import { railTransition } from "@/lib/motion";
import { getModKeyLabel, isTauriRuntime, type HostPlatform } from "@/lib/platform";
import type { CardType } from "@/types/workspace";
import { cardMenu } from "./cardMenu";
import { PetalTooltip } from "./ui/PetalTooltip";
import { WorkspaceSearch, type WorkspaceSearchProps } from "./WorkspaceSearch";
import { UpdatePill, type UpdatePillProps } from "./UpdatePill";

interface TopbarProps extends WorkspaceSearchProps {
  hostPlatform: HostPlatform;
  busy: boolean;
  updater: UpdatePillProps;
  sidebarCollapsed: boolean;
  aiPanelCollapsed: boolean;
  editMode: boolean;
  onToggleSidebar: () => void;
  onToggleAiPanel: () => void;
  onToggleEditMode: () => void;
  onAddCard: (type: CardType) => void;
  onMaximizedChange?: (maximized: boolean) => void;
}

export function Topbar({
  hostPlatform,
  busy,
  updater,
  sidebarCollapsed,
  aiPanelCollapsed,
  editMode,
  searchQuery,
  activePageId,
  results,
  indexPending,
  find,
  onNavigate,
  onSelectResult,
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
  const addMenu = useButtonMenu();
  const [isMaximized, setIsMaximized] = useState(false);
  const [windowMode, setWindowMode] = useState<"windowed" | "fullscreen" | "exiting">("windowed");
  const mac = hostPlatform === "macos";
  const windows = hostPlatform === "windows";
  // Windows has no OS titlebar. Keep its window actions separate from the
  // locked workspace, without taking focus from a dialog or an active editor.
  const windowLocked = windows && (busy || (updater.ready && updater.blocked));
  const toolsInert = !updater.ready || windowLocked;
  const toolGroup = `flex items-center gap-1.5 shrink-0 ${windows ? "aria-hidden:opacity-0" : "inert:opacity-0"}`;

  useEffect(() => {
    if (!isTauriRuntime() || hostPlatform === "linux") return;
    const win = getCurrentWindow();
    let disposed = false;
    let revision = 0;
    let leaving = false;
    const sync = () => {
      const request = ++revision;
      const state = mac ? win.isFullscreen() : win.isMaximized();
      void state.then((active) => {
        if (disposed || leaving || request !== revision) return;
        if (mac) setWindowMode(active ? "fullscreen" : "windowed");
        else {
          setIsMaximized(active);
          onMaximizedChange?.(active);
        }
      }).catch(() => {});
    };
    const listener = win.onResized(sync);
    // AppKit restores the lights before the first post-transition frame.
    // Reserve their space during the native animation. Ignore resize replies
    // that can still report fullscreen until AppKit completes the transition.
    const exit = mac && win.listen<boolean>("petal:fullscreen-exit", ({ payload }) => {
      if (disposed) return;
      leaving = payload;
      if (leaving) setWindowMode("exiting");
      else sync();
    });
    sync();
    return () => {
      disposed = true;
      void listener.then((unlisten) => unlisten());
      if (exit) void exit.then((unlisten) => unlisten());
    };
  }, [hostPlatform, mac, onMaximizedChange]);

  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().toggleMaximize();
  };

  const handleClose = async () => {
    if (windowLocked || !isTauriRuntime()) return;
    await getCurrentWindow().close();
  };

  return (
    <header
      inert={busy && !windows}
      data-tauri-drag-region
      className="h-[44px] w-full flex items-center justify-between px-2 select-none shrink-0"
    >
      {/* Left: Traffic-light clearance (macOS) + Sidebar Toggle */}
      <div inert={toolsInert} aria-hidden={!updater.ready} data-tauri-drag-region className={toolGroup}>
        <motion.div
          data-tauri-drag-region
          className="shrink-0 h-6"
          initial={false}
          animate={{ width: mac && windowMode !== "fullscreen" ? 76 : 4 }}
          transition={prefersReduced || windowMode === "exiting" ? { duration: 0 } : railTransition}
        />
        <PetalTooltip label={t("topbar.toggleSidebar")} shortcut={`${modKey}+[`}>
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={t("topbar.toggleSidebar")}
            aria-pressed={!sidebarCollapsed}
            className={`h-7 w-7 rounded-full flex items-center justify-center transition-all duration-150 ${
              mac
                ? "text-(--ink-secondary) aria-pressed:text-(--ink-body) hover:bg-white/70 hover:text-(--ink-primary)"
                : sidebarCollapsed
                  ? "text-(--ink-secondary) hover:bg-white/70 hover:text-(--ink-primary)"
                  : "bg-white/88 text-(--ink-primary) shadow-[0_1px_4px_rgba(160,75,102,0.08)]"
            }`}
          >
            <PanelLeft className="w-4 h-4" strokeWidth={mac ? 1.8 : 1.6} />
          </button>
        </PetalTooltip>
      </div>

      {/* Only this empty strip and the window buttons sit above modal backdrops. */}
      <div data-tauri-drag-region className={`flex-1 h-full min-w-[40px] ${windows ? "z-[61]" : ""}`} />

      {/* Right: Search Pill, Edit Toggle, + Card, Lumen Toggle, Windows Controls */}
      <div inert={toolsInert} aria-hidden={!updater.ready} className={toolGroup}>
        <UpdatePill {...updater} />
        <WorkspaceSearch
          searchQuery={searchQuery}
          activePageId={activePageId}
          results={results}
          indexPending={indexPending}
          find={find}
          onNavigate={onNavigate}
          searchInputRef={searchInputRef}
          onSearchChange={onSearchChange}
          onSelectResult={onSelectResult}
        />

        {/* Edit / Done Pill */}
        <button
          aria-pressed={editMode}
          type="button"
          onClick={onToggleEditMode}
          className="petal-tool min-w-[80px]"
        >
          <span key={String(editMode)} className={`${mac ? "petal-fade-in" : "petal-reveal"} inline-flex items-center gap-1.5`}>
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
        <div {...addMenu.rootProps} className="relative">
          <button
            type="button"
            {...addMenu.triggerProps}
            className="petal-tool min-w-[72px]"
          >
            <Plus
              className={`w-3.5 h-3.5 transition-transform duration-200 ${addMenu.open ? "rotate-45 text-(--accent)" : "text-(--ink-secondary)"}`}
              strokeWidth={1.9}
            />
            <span>{t("topbar.addCard")}</span>
          </button>

          <AnimatePresence>
            {addMenu.open && (
              <PetalPopover
                {...addMenu.listProps}
                style={{ transformOrigin: "top right" }}
                className="absolute right-0 mt-1.5 w-60 rounded-[15px] petal-popover petal-scroll max-h-[calc(100vh-60px)] p-1.5 z-40"
              >
                {cardMenu.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      role="menuitem"
                      {...addMenu.itemProps}
                      onClick={() => {
                        onAddCard(item.type);
                        addMenu.dismiss();
                      }}
                      className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[9px] focus:bg-(--accent-soft) transition-colors duration-120"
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
              </PetalPopover>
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
      </div>

      {/* Keep the native window controls usable even if loading fails. */}
      {windows && (
        <div
          className="z-[61] flex items-center gap-0.5 ml-2.5 pl-1.5 border-l border-[#E4D1D8]"
          onMouseDown={event => event.preventDefault()}
        >
          <PetalTooltip label={t("topbar.minimize")}>
            <button
              type="button"
              tabIndex={windowLocked ? -1 : undefined}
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
              tabIndex={windowLocked ? -1 : undefined}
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
          <PetalTooltip label={windowLocked ? "" : t("topbar.close")}>
            <button
              type="button"
              disabled={windowLocked}
              onClick={handleClose}
              aria-label={t("topbar.close")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-(--ink-secondary) enabled:hover:bg-(--danger) enabled:hover:text-white disabled:pointer-events-none disabled:opacity-45 transition-[color,background-color,opacity]"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </PetalTooltip>
        </div>
      )}
    </header>
  );
}
