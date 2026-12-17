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

  useEffect(() => {
    if (!tintMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (tintRef.current && !tintRef.current.contains(e.target as Node)) {
        setTintMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [tintMenuOpen]);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 3200);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  return (
    <article
      style={{
        backgroundColor: tintDef.bg,
        boxShadow: isSearchMatch
          ? "0 4px 16px rgba(194, 67, 107, 0.14)"
          : "inset 0 1px 0 rgba(255, 255, 255, 0.92), 0 2px 8px rgba(100, 37, 61, 0.038)",
      }}
      className={`group/card relative h-full w-full rounded-[14px] border flex flex-col overflow-hidden transition-[border-color,box-shadow] duration-150 ${
        isSearchMatch
          ? "border-[#C2436B] ring-2 ring-[#C2436B]/25"
          : editMode
            ? "border-[#E1C6D0] hover:border-[#C2436B]/60"
            : "border-[#EBE0E4] hover:border-[#DFCDD4]"
      }`}
    >
      {/* Match badge in Read Mode */}
      {!editMode && isSearchMatch && (
        <span className="absolute top-3 right-3 z-10 px-2 py-0.5 rounded-full bg-[#FEF1F5] border border-[#F3CCD9] text-[10px] font-medium text-[#A83258]">
          {t("canvas.matchBadge")}
        </span>
      )}

      {/* Edit Mode Floating Action Pill */}
      {editMode && (
        <div className="bento-no-drag absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 rounded-full bg-white/95 backdrop-blur-sm border border-[#EBE0E4] px-1 py-0.5 shadow-[0_2px_10px_rgba(100,37,61,0.1)]">
          <div ref={tintRef} className="relative">
            <PetalTooltip label={t("cardActions.tint")}>
              <button
                type="button"
                onClick={() => setTintMenuOpen((prev) => !prev)}
                className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FBECF0] hover:text-[#272127] transition-colors"
              >
                <Palette className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </PetalTooltip>

            <AnimatePresence>
              {tintMenuOpen && (
                <motion.div
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.92, y: -3 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.94 }
                  }
                  transition={{ type: "spring", stiffness: 460, damping: 32 }}
                  style={{ transformOrigin: "top right" }}
                  className="absolute right-0 mt-1.5 rounded-[12px] bg-white/96 backdrop-blur-xl border border-[#EBE0E4] shadow-[var(--shadow-popover)] p-1.5 flex items-center gap-1.5 z-30"
                >
                  {TINT_OPTIONS.map((opt) => (
                    <PetalTooltip key={opt.id} label={t(opt.labelKey)}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCard({ tint: opt.id });
                          setTintMenuOpen(false);
                        }}
                        style={{ backgroundColor: opt.swatch }}
                        className={`w-5 h-5 rounded-full border transition-transform ${
                          card.tint === opt.id
                            ? "border-[#C2436B] ring-2 ring-[#C2436B]/30 scale-110"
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
              onClick={() => onUpdateCard({ showTitle: !card.showTitle })}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FBECF0] hover:text-[#272127] transition-colors"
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
              onClick={onDuplicate}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FBECF0] hover:text-[#272127] transition-colors"
            >
              <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </PetalTooltip>

          {confirmDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="h-6 px-2 rounded-full bg-[#D1435B] text-white text-[11px] font-medium hover:opacity-90 transition-opacity"
            >
              {t("cardActions.confirmDelete")}
            </button>
          ) : (
            <PetalTooltip label={t("cardActions.delete")}>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-6 h-6 rounded-full flex items-center justify-center text-[#716770] hover:bg-[#FFF0F3] hover:text-[#D1435B] transition-colors"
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
            editMode ? "bento-drag-handle cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          {editMode && (
            <GripHorizontal
              className="w-3.5 h-3.5 text-[#C2436B] shrink-0"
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
                className="bento-no-drag w-full bg-transparent pr-24 text-[15px] font-semibold tracking-[-0.015em] text-[#272127] placeholder:text-[#9A8A92] outline-none"
              />
            ) : (
              <h3 className="w-full pr-14 text-[15px] font-semibold tracking-[-0.015em] text-[#272127] truncate m-0">
                {card.title || t("canvas.untitledCard")}
              </h3>
            )
          ) : (
            <span className="text-[11px] font-medium text-[#9A8A92] select-none">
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
