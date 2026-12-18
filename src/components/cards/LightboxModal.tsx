import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { panelSpring } from "@/lib/motion";
import { useI18n } from "@/i18n";
import { resolveMediaSrc } from "@/lib/storage";
import type { MediaItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";

interface LightboxModalProps {
  items: MediaItem[];
  activeIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

export function LightboxModal({
  items,
  activeIndex,
  onClose,
  onNavigate,
}: LightboxModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && items.length > 1) {
        onNavigate((activeIndex - 1 + items.length) % items.length);
      }
      if (e.key === "ArrowRight" && items.length > 1) {
        onNavigate((activeIndex + 1) % items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, items.length, onClose, onNavigate]);

  const active =
    activeIndex !== null && items[activeIndex] ? items[activeIndex] : null;
  const src = active ? resolveMediaSrc(active) : "";

  return (
    <AnimatePresence>
      {active && activeIndex !== null && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-(--ink-primary)/52 backdrop-blur-[5px] p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={panelSpring}
            className="relative max-w-4xl w-full rounded-[18px] bg-white/96 backdrop-blur-xl border border-(--card-border) shadow-[0_28px_70px_rgba(35,15,22,0.35)] overflow-hidden"
          >
            <div className="h-11 px-4 flex items-center justify-between bg-[#FFFDFD]">
              <span className="text-[13px] font-medium text-(--ink-primary) truncate pr-4">
                {active.name}
              </span>
              <div className="flex items-center gap-1.5">
                {items.length > 1 && (
                  <>
                    <span className="text-[11.5px] font-mono-petal text-(--ink-secondary) mr-1">
                      {activeIndex + 1} / {items.length}
                    </span>
                    <PetalTooltip label={t("mediaCard.previewPrev")}>
                      <button
                        type="button"
                        aria-label={t("mediaCard.previewPrev")}
                        onClick={() =>
                          onNavigate(
                            (activeIndex - 1 + items.length) % items.length,
                          )
                        }
                        className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary)"
                      >
                        <ChevronLeft className="w-4 h-4" strokeWidth={1.7} />
                      </button>
                    </PetalTooltip>
                    <PetalTooltip label={t("mediaCard.previewNext")}>
                      <button
                        type="button"
                        aria-label={t("mediaCard.previewNext")}
                        onClick={() =>
                          onNavigate((activeIndex + 1) % items.length)
                        }
                        className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary)"
                      >
                        <ChevronRight className="w-4 h-4" strokeWidth={1.7} />
                      </button>
                    </PetalTooltip>
                  </>
                )}
                <PetalTooltip label={t("mediaCard.closePreview")}>
                  <button
                    type="button"
                    aria-label={t("mediaCard.closePreview")}
                    onClick={onClose}
                    className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary)"
                  >
                    <X className="w-4 h-4" strokeWidth={1.7} />
                  </button>
                </PetalTooltip>
              </div>
            </div>

            <div className="petal-divider mx-4" />

            <div className="bg-[#FAF3F5] flex items-center justify-center p-5 max-h-[76vh]">
              {src ? (
                <img
                  key={active.id}
                  src={src}
                  alt={active.name}
                  className="petal-reveal max-h-[68vh] max-w-full object-contain rounded-[10px] shadow-sm"
                />
              ) : null}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
