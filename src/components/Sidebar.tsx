import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  ChevronsUpDown,
  Pencil,
  Pipette,
  Settings,
  Trash2,
} from "lucide-react";
import { useRailResize } from "@/hooks/useRailResize";
import { useI18n } from "@/i18n";
import { isHexColor } from "@/lib/color";
import type { SearchJump } from "@/lib/workspaceSearch";
import {
  panelSpring,
  railTransition,
} from "@/lib/motion";
import type {
  FolderRecord,
  CardRecord,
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
import { PageTree } from "./PageTree";
import { SidebarLabel, SidebarRow } from "./SidebarRow";
import "./Sidebar.css";

interface SidebarProps {
  collapsed: boolean;
  width: number;
  spaces: SpaceRecord[];
  activeSpaceId: string;
  pages: PageRecord[];
  cards: CardRecord[];
  activePageId: string;
  searchJump: SearchJump | null;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (name: string, icon: string, accent: SpaceAccent) => void;
  onChangeSpaceAccent: (id: string, accent: SpaceAccent) => void;
  onRenameSpace: (spaceId: string, name: string) => void;
  onDeleteSpace: (spaceId: string) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (title: string, templateId: PageTemplateId, folderId?: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDeletePage: (pageId: string) => void;
  onOrganize: (folders: FolderRecord[], pages: PageRecord[]) => void;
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

function isComposing(event: KeyboardEvent) {
  // WebKit can end composition just before the keydown that accepts a candidate.
  return event.isComposing || event.keyCode === 229;
}

export function Sidebar({
  collapsed,
  width,
  spaces,
  activeSpaceId,
  pages,
  cards,
  activePageId,
  searchJump,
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
  onOrganize,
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

  const spacePopoverRef = useRef<HTMLDivElement>(null);
  const spaceButtonRef = useRef<HTMLButtonElement>(null);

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
    if (!collapsed) return;
    setSpaceMenuOpen(false);
  }, [collapsed]);

  useEffect(() => {
    if (spaceMenuOpen) return;
    setPalette(null);
    setConfirmDeleteSpaceId(null);
    setRenamingSpaceId(null);
  }, [spaceMenuOpen]);

  useEffect(() => {
    if (!spaceMenuOpen) return;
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
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [spaceMenuOpen, confirmDeleteSpaceId, palette, closePalette]);

  const handleCreateSpaceSubmit = () => {
    const trimmed = newSpaceName.trim();
    if (!trimmed || palette) return;
    onCreateSpace(trimmed, "sparkles", newSpaceAccent);
    setNewSpaceName("");
    setSpaceMenuOpen(false);
    spaceButtonRef.current?.focus();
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
                    animate={{ opacity: 1, height: "auto", pointerEvents: "auto" }}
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
                                          data-rename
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
                                            data-danger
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

          <PageTree
            key={activeSpaceId}
            collapsed={collapsed}
            resizing={resizing}
            folders={activeSpace?.folders}
            pages={pages}
            cards={cards}
            activePageId={activePageId}
            searchJump={searchJump}
            onSelectPage={onSelectPage}
            onCreatePage={onCreatePage}
            onRenamePage={onRenamePage}
            onDeletePage={onDeletePage}
            onOrganize={onOrganize}
          />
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
