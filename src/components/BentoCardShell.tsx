import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Copy,
  Eye,
  EyeOff,
  GripHorizontal,
  Palette,
  Trash2,
} from "lucide-react";
import { popoverMotion } from "@/lib/motion";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import type { CardRecord, CardTint } from "@/types/workspace";
import { PetalTooltip } from "./ui/PetalTooltip";

interface BentoCardShellProps {
  card: CardRecord;
  editMode: boolean;
  isSearchMatch: boolean;
  onUpdateCard: (patch: Partial<CardRecord>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}

const TINT_OPTIONS: Array<{
  id: CardTint;
  bg: string;
  swatch: string;
  labelKey:
    | "tints.white"
    | "tints.rose"
    | "tints.cream"
    | "tints.lilac"
    | "tints.sage";
}> = [
  { id: "white", bg: "var(--card-bg)", swatch: "#FFFFFF", labelKey: "tints.white" },
  {
    id: "rose",
    bg: "var(--card-tint-rose)",
    swatch: "#FFF0F4",
    labelKey: "tints.rose",
  },
  {
    id: "cream",
    bg: "var(--card-tint-cream)",
    swatch: "#FFF6E8",
    labelKey: "tints.cream",
  },
  {
    id: "lilac",
    bg: "var(--card-tint-lilac)",
    swatch: "#F2EEFA",
    labelKey: "tints.lilac",
  },
  {
    id: "sage",
    bg: "var(--card-tint-sage)",
    swatch: "#EAF5EE",
    labelKey: "tints.sage",
  },
];

export function BentoCardShell({
  card,
  editMode,
  isSearchMatch,
  onUpdateCard,
  onDuplicate,
  onDelete,
  children,
}: BentoCardShellProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [tintMenuOpen, setTintMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tintRef = useRef<HTMLDivElement>(null);

  const tintDef =
    TINT_OPTIONS.find((item) => item.id === card.tint) ?? TINT_OPTIONS[0];

  useEffect(() => {
    if (!editMode) {
      setTintMenuOpen(false);
      setConfirmDelete(false);
    }
  }, [editMode]);

  useDismissMenu(tintMenuOpen, tintRef, setTintMenuOpen);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 3200);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  return (
    <article
      style={{
        "--card-surface": tintDef.bg,
        backgroundColor: "var(--card-surface)",
        boxShadow: isSearchMatch
          ? "0 0 0 3px rgba(194, 67, 107, 0.1), var(--shadow-card)"
          : "var(--shadow-card)",
      } as React.CSSProperties}
      className={`group/card @container/card relative h-full w-full rounded-[14px] border flex flex-col overflow-hidden transition-[background-color,border-color,box-shadow] duration-200 ${
        isSearchMatch
          ? "border-(--accent)"
          : editMode
            ? "border-[#E1C6D0] hover:border-(--accent)/60"
            : "border-(--card-border) hover:border-[#E0CED6]"
      }`}
    >
      {/* Match badge in Read Mode */}
      {!editMode && isSearchMatch && (
        <span className="petal-reveal absolute top-3 right-3 z-10 px-2 py-0.5 rounded-full bg-(--accent-soft) border border-[#F3CCD9] text-[10px] font-medium text-(--accent-hover)">
          {t("canvas.matchBadge")}
        </span>
      )}

      {/* Edit Mode Floating Action Pill */}
      {editMode && (
        <div className="petal-reveal bento-no-drag absolute top-3.5 right-3.5 @max-[310px]/card:top-11 @max-[310px]/card:left-4 @max-[310px]/card:right-auto @max-[200px]/card:left-1.5 z-20 flex items-center gap-0.5 rounded-full bg-white/95 backdrop-blur-sm border border-(--card-border) px-1 py-0.5 shadow-[0_2px_10px_rgba(100,37,61,0.1)]">
          <div ref={tintRef} className="flex">
            <PetalTooltip label={t("cardActions.tint")}>
              <button
                type="button"
                aria-label={t("cardActions.tint")}
                aria-expanded={tintMenuOpen}
                onClick={() => setTintMenuOpen((prev) => !prev)}
                className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FBECF0] hover:text-(--ink-primary) transition-colors"
              >
                <Palette className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </PetalTooltip>

            <AnimatePresence>
              {tintMenuOpen && (
                <motion.div
                  {...popoverMotion(prefersReduced)}
                  style={{ transformOrigin: "top right" }}
                  className="absolute top-full right-0 @max-[310px]/card:left-0 @max-[310px]/card:right-auto mt-1.5 rounded-[14px] petal-popover p-1.5 flex items-center gap-1.5 @max-[200px]/card:gap-1 z-30"
                >
                  {TINT_OPTIONS.map((opt) => (
                    <PetalTooltip key={opt.id} label={t(opt.labelKey)}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCard({ tint: opt.id });
                          setTintMenuOpen(false);
                        }}
                        aria-label={t(opt.labelKey)}
                        aria-pressed={card.tint === opt.id}
                        style={{ backgroundColor: opt.swatch }}
                        className={`w-5 h-5 rounded-full border transition-transform ${
                          card.tint === opt.id
                            ? "border-(--accent) ring-2 ring-(--accent)/30 scale-110"
                            : "border-[#E1D2D7] hover:scale-105"
                        }`}
                      />
                    </PetalTooltip>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <PetalTooltip
            label={
              card.showTitle
                ? t("cardActions.hideTitle")
                : t("cardActions.showTitle")
            }
          >
            <button
              type="button"
              aria-label={card.showTitle ? t("cardActions.hideTitle") : t("cardActions.showTitle")}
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

          {confirmDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="h-6 px-2 @max-[180px]/card:px-0.5 rounded-full bg-(--danger) text-white text-[11px] font-medium hover:opacity-90 transition-opacity"
            >
              {t("cardActions.confirmDelete")}
            </button>
          ) : (
            <PetalTooltip label={t("cardActions.delete")}>
              <button
                type="button"
                aria-label={t("cardActions.delete")}
                onClick={() => setConfirmDelete(true)}
                className="w-6 h-6 rounded-full flex items-center justify-center text-(--ink-secondary) hover:bg-[#FFF0F3] hover:text-(--danger) transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
          )}
        </div>
      )}

      {/* Card Header */}
      {(card.showTitle || editMode) && (
        <div
          className={`px-5 pt-4 pb-1.5 flex items-center gap-2 shrink-0 ${
            editMode ? "bento-drag-handle cursor-grab active:cursor-grabbing @max-[310px]/card:pb-10" : ""
          }`}
        >
          {editMode && (
            <GripHorizontal
              className="w-3.5 h-3.5 text-(--accent) shrink-0"
              strokeWidth={1.8}
            />
          )}
          {card.showTitle ? (
            editMode ? (
              <input
                type="text"
                value={card.title}
                onChange={(e) => onUpdateCard({ title: e.target.value })}
                placeholder={t("canvas.untitledCard")}
                className={`petal-card-title bento-no-drag min-w-0 flex-1 text-ellipsis focus:text-clip bg-transparent @max-[310px]/card:pr-0 placeholder:text-(--ink-muted) outline-none ${confirmDelete ? "pr-36" : "pr-28"}`}
              />
            ) : (
              <h3 className={`petal-card-title truncate m-0 ${isSearchMatch ? "pr-14" : ""}`}>
                {card.title || t("canvas.untitledCard")}
              </h3>
            )
          ) : (
            <span className="text-[11px] leading-6 font-medium text-(--ink-muted) select-none">
              {t("cardActions.dragHandle")}
            </span>
          )}
        </div>
      )}

      {/* Card Body */}
      <div
        className={`flex-1 min-h-0 px-5 pb-4 ${
          card.showTitle || editMode ? "pt-1.5" : "pt-4"
        }`}
      >
        {children}
      </div>
    </article>
  );
}
