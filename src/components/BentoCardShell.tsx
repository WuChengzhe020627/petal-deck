import { useEffect, useRef, useState } from "react";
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

interface BentoCardShellProps {
  card: CardRecord;
  arrangeMode: boolean;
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
  arrangeMode,
  isSearchMatch,
  onUpdateCard,
  onDuplicate,
  onDelete,
  children,
}: BentoCardShellProps) {
  const { t } = useI18n();
  const [tintMenuOpen, setTintMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tintRef = useRef<HTMLDivElement>(null);

  const tintDef =
    TINT_OPTIONS.find((item) => item.id === card.tint) ?? TINT_OPTIONS[0];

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
      style={{ backgroundColor: tintDef.bg }}
      className={`group/card relative h-full w-full rounded-[12px] border flex flex-col overflow-hidden transition-shadow duration-150 ${
        isSearchMatch
          ? "border-[#D96B88] ring-2 ring-[#D96B88]/30 shadow-[0_4px_16px_rgba(217,107,136,0.14)]"
          : arrangeMode
            ? "border-[#E3C6CF] shadow-[0_2px_10px_rgba(130,60,80,0.06)]"
            : "border-[#EFE3E6] hover:border-[#E5CFD5]"
      }`}
    >
      {/* Floating Hover / Arrange Control Pill */}
      <div
        className={`bento-no-drag absolute top-2 right-2 z-20 flex items-center gap-0.5 rounded-full bg-white/95 backdrop-blur-sm border border-[#EFE3E6] px-1 py-0.5 shadow-[0_2px_8px_rgba(130,60,80,0.08)] transition-opacity duration-150 ${
          arrangeMode || tintMenuOpen || confirmDelete
            ? "opacity-100"
            : "opacity-0 group-hover/card:opacity-100"
        }`}
      >
        {isSearchMatch && (
          <span className="px-1.5 py-0.5 rounded-full bg-[#FCE8EE] text-[10px] font-medium text-[#B34364]">
            {t("canvas.matchBadge")}
          </span>
        )}

        <div ref={tintRef} className="relative">
          <button
            type="button"
            title={t("cardActions.tint")}
            onClick={() => setTintMenuOpen((prev) => !prev)}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#FBF1F3] hover:text-[#2D2226] transition-colors"
          >
            <Palette className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>

          {tintMenuOpen && (
            <div className="absolute right-0 mt-1.5 rounded-[10px] bg-white border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-1.5 flex items-center gap-1.5 z-30">
              {TINT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={t(opt.labelKey)}
                  onClick={() => {
                    onUpdateCard({ tint: opt.id });
                    setTintMenuOpen(false);
                  }}
                  style={{ backgroundColor: opt.swatch }}
                  className={`w-5 h-5 rounded-full border transition-transform ${
                    card.tint === opt.id
                      ? "border-[#D96B88] ring-2 ring-[#D96B88]/30 scale-110"
                      : "border-[#E5D5DA] hover:scale-105"
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          title={
            card.showTitle
              ? t("cardActions.hideTitle")
              : t("cardActions.showTitle")
          }
          onClick={() => onUpdateCard({ showTitle: !card.showTitle })}
          className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#FBF1F3] hover:text-[#2D2226] transition-colors"
        >
          {card.showTitle ? (
            <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
          ) : (
            <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
          )}
        </button>

        <button
          type="button"
          title={t("cardActions.duplicate")}
          onClick={onDuplicate}
          className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#FBF1F3] hover:text-[#2D2226] transition-colors"
        >
          <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>

        {confirmDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="h-6 px-2 rounded-full bg-[#D1435B] text-white text-[11px] font-medium hover:opacity-90 transition-opacity"
          >
            {t("cardActions.confirmDelete")}
          </button>
        ) : (
          <button
            type="button"
            title={t("cardActions.delete")}
            onClick={() => setConfirmDelete(true)}
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A686E] hover:bg-[#FFF0F3] hover:text-[#D1435B] transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        )}
      </div>

      {/* Card Header (visible when showTitle OR arrangeMode) */}
      {(card.showTitle || arrangeMode) && (
        <div
          className={`px-3.5 pt-3 pb-1.5 flex items-center gap-2 shrink-0 ${
            arrangeMode ? "bento-drag-handle cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          {arrangeMode && (
            <GripHorizontal
              className="w-3.5 h-3.5 text-[#D96B88] shrink-0"
              strokeWidth={1.8}
            />
          )}
          {card.showTitle ? (
            <input
              type="text"
              readOnly={arrangeMode}
              value={card.title}
              onChange={(e) => onUpdateCard({ title: e.target.value })}
              placeholder={t("canvas.untitledCard")}
              className={`w-full bg-transparent pr-24 text-[13.5px] font-semibold tracking-tight text-[#2D2226] placeholder:text-[#A8959B] outline-none ${
                arrangeMode ? "pointer-events-none select-none" : ""
              }`}
            />
          ) : (
            <span className="text-[11px] font-medium text-[#A8959B] select-none">
              {t("cardActions.dragHandle")}
            </span>
          )}
        </div>
      )}

      {/* Card Body */}
      <div
        className={`flex-1 min-h-0 px-3.5 pb-3.5 ${
          card.showTitle || arrangeMode ? "pt-1" : "pt-3.5"
        }`}
      >
        {children}
      </div>
    </article>
  );
}
