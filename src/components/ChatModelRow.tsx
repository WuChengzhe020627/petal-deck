import { useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { Pencil, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { selectionSpring, surfaceTransition } from "@/lib/motion";
import type { SavedChatModel } from "@/types/workspace";
import { InlineRename } from "./ui/InlineRename";
import { PetalPopover } from "./ui/PetalPopover";
import { PetalTooltip } from "./ui/PetalTooltip";

export type ModelAction = { id: string; mode: "rename" } |
  { id: string; mode: "remove"; trigger: HTMLButtonElement };

interface Props {
  model: SavedChatModel;
  active: boolean;
  divider: boolean;
  first: boolean;
  canRemove: boolean;
  action?: ModelAction;
  setAction: (action?: ModelAction) => void;
  select: () => void;
  rename: (name: string) => void;
  cancel: () => void;
  remove: () => void;
}

const control = "size-6 rounded-[7px] grid place-items-center text-(--ink-muted) transition-colors";

export function ChatModelRow({
  model, active, first, divider, canRemove, action, setAction, select, rename, cancel, remove,
}: Props) {
  const { t } = useI18n();
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const editing = action?.mode === "rename";
  const confirming = action?.mode === "remove";
  const renameButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const spring = reduced ? { duration: 0 } : selectionSpring;
  useLayoutEffect(() => {
    if (present && confirming) keepButton.current?.focus({ preventScroll: true });
  }, [present, confirming]);

  return (
    <motion.div
      inert={!present} aria-hidden={!present} data-chat-model={model.id}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0, overflow: "hidden" }}
      transition={reduced ? { duration: 0 } : surfaceTransition}
      className="flow-root"
    >
      {!first && <div className={`petal-divider mx-3 my-0.5 transition-opacity duration-150 ${divider ? "" : "opacity-0"}`} />}
      <div className={`relative group flex items-center gap-2 h-12 px-2.5 rounded-[10px] transition-colors ${active ? "" : "hover:bg-(--card-tint-rose)"}`}>
        {active && <motion.span layoutId="settings-active-chat-model-pill" transition={spring}
          className="absolute inset-0 rounded-[10px] bg-(--accent-soft) border border-(--accent)/12 pointer-events-none" />}
        {!editing && (
          <button
            type="button" aria-label={model.displayName} aria-pressed={active}
            className="absolute inset-0 rounded-[10px] cursor-pointer" onClick={select}
          />
        )}
        <span className={`relative pointer-events-none size-4 rounded-full border bg-white grid place-items-center shrink-0 transition-colors ${active ? "border-(--accent)" : "border-[#D4BCC4] group-hover:border-(--accent)"}`}>
          <motion.span initial={false} animate={{ scale: active ? 1 : 0 }} transition={spring}
            className="size-2 rounded-full bg-(--accent)" />
        </span>
        <div className="relative min-w-0 flex-1 pointer-events-none">
          <div data-editing={editing}
            className={`petal-name-line h-[18px] text-[13px] leading-[18px] font-medium transition-[translate,color] duration-150 ease-out ${editing
              ? "pointer-events-auto -translate-y-px text-(--ink-primary)"
              : active ? "text-(--accent-hover)" : "text-(--ink-primary)"}`}>
            {editing ? (
              <InlineRename label={t("settings.displayNamePlaceholder")} name={model.displayName}
                onSave={rename} onClose={() => setAction()} returnFocus={renameButton} />
            ) : <div className="truncate">{model.displayName}</div>}
          </div>
          <div className="petal-model-id truncate">{model.modelId}</div>
        </div>

        {/* Share the same baseline while the action area grows. Never leave
            an invisible Remove button in the keyboard order. */}
        <div className={`relative z-10 shrink-0 h-6 transition-[width] duration-200 ease-out ${confirming ? "w-[132px]" : editing ? "w-0" : canRemove ? "w-[50px]" : "w-6"}`}>
          <div inert={editing || confirming} aria-hidden={editing || confirming}
            className={`absolute right-0 top-0 flex gap-0.5 opacity-0 transition-opacity duration-150 ${editing || confirming ? "" : "group-hover:opacity-100 focus-within:opacity-100"}`}>
            <PetalTooltip label={t("settings.renameModel")}>
              <button ref={renameButton} type="button" className={control + " hover:text-(--accent) hover:bg-white/95"}
                aria-label={t("settings.renameModel")} onClick={() => setAction({ id: model.id, mode: "rename" })}>
                <Pencil className="size-3.5" strokeWidth={1.5} />
              </button>
            </PetalTooltip>
            {canRemove && (
              <PetalTooltip label={t("settings.deleteModel")}>
                <button type="button" aria-label={t("settings.deleteModel")}
                  onClick={event => setAction({ id: model.id, mode: "remove", trigger: event.currentTarget })}
                  className={control + " hover:text-(--danger) hover:bg-(--accent-soft)"}>
                  <Trash2 className="size-3.5" strokeWidth={1.5} />
                </button>
              </PetalTooltip>
            )}
          </div>
          <AnimatePresence>
            {confirming && (
              <PetalPopover anchored role="group" aria-label={model.displayName}
                className="absolute top-0 right-0 h-6 flex gap-1 whitespace-nowrap text-[11px]">
                <button type="button" ref={keepButton} onClick={cancel}
                  className="h-6 px-2 rounded-[6px] text-(--ink-secondary) hover:bg-white transition-colors">
                  {t("settings.cancel")}
                </button>
                <button type="button" onClick={remove}
                  className="h-6 px-2 rounded-[6px] font-medium bg-(--danger) text-white hover:opacity-90 transition-opacity">
                  {t("settings.confirmDeleteModel")}
                </button>
              </PetalPopover>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}
