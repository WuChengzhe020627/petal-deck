import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { Copy, Eye, EyeOff, GripHorizontal, Trash2 } from "lucide-react";
import { cardInk, cardSurface } from "@/lib/color";
import { observeCardFade } from "@/lib/cardFade";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { restoreFocus } from "@/lib/restoreFocus";
import { CardTintPicker } from "./ui/CardTintPicker";
import { useI18n } from "@/i18n";
import type { CardRecord, CardTint } from "@/types/workspace";
import { PetalTooltip } from "./ui/PetalTooltip";

interface BentoCardShellProps {
  card: CardRecord;
  editMode: boolean;
  isSearchMatch: boolean;
  findQuery: string;
  onUpdateCard: (patch: Partial<CardRecord>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}

export function BentoCardShell({
  card,
  editMode,
  isSearchMatch,
  findQuery,
  onUpdateCard,
  onDuplicate,
  onDelete,
  children,
}: BentoCardShellProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [preview, setPreview] = useState<CardTint | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const actions = useRef<HTMLDivElement>(null);
  const trash = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useDismissMenu(confirmDelete, actions, setConfirmDelete);
  const showTitle = card.showTitle || (!!findQuery &&
    card.title.replace(/\s+/g, " ").toLowerCase().includes(findQuery.toLowerCase()));
  const tint = editMode && preview ? preview : card.tint;

  useEffect(() => {
    if (!editMode) {
      setPreview(null);
      setConfirmDelete(false);
    }
  }, [editMode]);

  useLayoutEffect(() => {
    if (confirmDelete) cancel.current?.focus({ preventScroll: true });
  }, [confirmDelete]);

  function dismiss(restore: boolean) {
    setConfirmDelete(false);
    if (restore) restoreFocus(() => trash.current);
  }

  return (
    <article
      data-card-id={card.id}
      data-card-type={card.type}
      data-editing={editMode}
      data-titled={showTitle}
      data-ink={cardInk(tint)}
      style={
        {
          "--card-surface": cardSurface(tint),
          backgroundColor: "var(--card-surface)",
          boxShadow: isSearchMatch
            ? "0 0 0 3px rgba(194, 67, 107, 0.1), var(--shadow-card)"
            : "var(--shadow-card)",
        } as React.CSSProperties
      }
      className={`group/card @container/card relative h-full w-full rounded-[14px] border flex flex-col transition-[background-color,border-color,box-shadow] duration-200 ${
        isSearchMatch
          ? "border-(--accent)"
          : editMode
            ? "border-[#E1C6D0] hover:border-(--accent)/60"
            : "border-(--card-border) hover:border-[#E0CED6]"
      }`}
    >
      {/* Match badge in Read Mode */}
      {!editMode && showTitle && isSearchMatch && (
        <span data-find-ignore className="petal-fixed-ink petal-reveal absolute top-3 right-3 z-10 px-2 py-0.5 rounded-full bg-(--accent-soft) border border-[#F3CCD9] text-[10px] font-medium text-(--accent-hover)">
          {t("canvas.matchBadge")}
        </span>
      )}

      {/* Edit Mode Floating Action Pill */}
      <div
        data-find-ignore
        inert={!editMode}
        className="petal-card-actions petal-fixed-ink bento-no-drag absolute -top-3.5 right-3 @max-[200px]/card:right-0 z-20"
      >
        <AnimatePresence>
          {editMode && (
            <motion.div
              ref={actions}
              data-confirming={confirmDelete}
              onBlur={(event) => {
                if (confirmDelete && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                  setConfirmDelete(false);
                }
              }}
              onKeyDown={(event) => {
                if (confirmDelete && event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                  event.preventDefault();
                  dismiss(true);
                }
              }}
              initial={{ opacity: 0, y: -3, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -3, scale: 0.96 }}
              transition={{
                duration: reduced ? 0 : 0.19,
                ease: [0.25, 0.72, 0.28, 1],
              }}
              className="relative rounded-full bg-white/95 backdrop-blur-sm border border-(--card-border) px-1 py-0.5 shadow-[0_2px_10px_rgba(100,37,61,0.1)]"
            >
              <div inert={confirmDelete} aria-hidden={confirmDelete} className="petal-card-options flex items-center gap-0.5">
                <CardTintPicker
                  value={card.tint}
                  onPreview={setPreview}
                  onChange={(tint) => onUpdateCard({ tint })}
                />

                <PetalTooltip
                  label={
                    card.showTitle
                      ? t("cardActions.hideTitle")
                      : t("cardActions.showTitle")
                  }
                >
                  <button
                    type="button"
                    aria-label={
                      card.showTitle
                        ? t("cardActions.hideTitle")
                        : t("cardActions.showTitle")
                    }
                    onClick={() => onUpdateCard({ showTitle: !card.showTitle })}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FBECF0] hover:text-(--ink-primary) transition-colors"
                  >
                    {card.showTitle ? (
                      <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
                    )}
                  </button>
                </PetalTooltip>

                <PetalTooltip label={t("cardActions.duplicate")}>
                  <button
                    type="button"
                    aria-label={t("cardActions.duplicate")}
                    onClick={onDuplicate}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FBECF0] hover:text-(--ink-primary) transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                </PetalTooltip>

                <PetalTooltip label={t("cardActions.delete")}>
                  <button
                    ref={trash}
                    type="button"
                    aria-label={t("cardActions.delete")}
                    onClick={() => setConfirmDelete(true)}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FFF0F3] hover:text-(--danger) transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                </PetalTooltip>
              </div>
              {/* Place Cancel over the original trash target so a double click is safe. */}
              <div
                inert={!confirmDelete}
                aria-hidden={!confirmDelete}
                className="petal-card-options absolute inset-x-1 top-0.5 flex items-center gap-0.5 whitespace-nowrap text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={onDelete}
                  className="h-6 flex-auto rounded-full bg-(--danger) text-white hover:opacity-90 transition-opacity"
                >
                  {t("cardActions.confirmDelete")}
                </button>
                <button
                  ref={cancel}
                  type="button"
                  onClick={(event) => dismiss(event.detail === 0)}
                  className="h-6 flex-auto rounded-full text-(--ink-secondary) hover:bg-(--accent-soft) transition-colors"
                >
                  {t("cardActions.cancel")}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Card Header */}
      <div
        inert={!editMode}
        className="bento-drag-handle absolute top-4 left-0 grid place-items-center h-[25px] w-5 cursor-grab active:cursor-grabbing"
      >
        <GripHorizontal
          aria-label={t("cardActions.dragHandle")}
          className="petal-card-grip size-3.5 text-(--accent)"
          strokeWidth={1.8}
        />
      </div>
      <div
        inert={!showTitle}
        className={`petal-card-head shrink-0 px-5 ${editMode ? "bento-drag-handle cursor-grab active:cursor-grabbing" : ""}`}
      >
        <div className="relative flex items-center h-[25px] mt-4">
          <div className="bento-no-drag min-w-0 flex-1">
            {showTitle && (
              editMode ? (
                <div className="petal-name-line">
                  <input
                    type="text"
                    aria-label={t("listCard.title")}
                    value={card.title}
                    onChange={(e) => onUpdateCard({ title: e.target.value })}
                    placeholder={t("canvas.untitledCard")}
                    className={`block w-full petal-card-title text-ellipsis focus:text-clip bg-transparent placeholder:text-(--ink-muted) outline-none ${isSearchMatch ? "pr-14" : ""}`}
                  />
                </div>
              ) : (
                <h3
                  data-find-ignore={card.title ? undefined : ""}
                  className={`petal-card-title truncate m-0 ${isSearchMatch ? "pr-14" : ""}`}
                >
                  {card.title || t("canvas.untitledCard")}
                </h3>
              )
            )}
          </div>
        </div>
      </div>

      {/* Card Body */}
      <div
        ref={observeCardFade}
        className={`petal-card-body flex-1 min-h-0 px-5 pb-4 transition-[padding-top] duration-200 ${
          showTitle ? "pt-1.5" : "pt-4"
        }`}
      >
        {children}
      </div>
    </article>
  );
}
