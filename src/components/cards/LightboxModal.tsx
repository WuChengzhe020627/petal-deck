import { useEffect, useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { panelSpring, surfaceEasing } from "@/lib/motion";
import { useI18n } from "@/i18n";
import { resolveMediaSrc } from "@/lib/storage";
import type { MediaItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { CardAction } from "./CardFields";
import { useImageZoom } from "./useImageZoom";

interface LightboxModalProps {
  blocked: boolean;
  items: MediaItem[];
  activeIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

export function LightboxModal({
  blocked,
  items,
  activeIndex,
  onClose,
  onNavigate,
}: LightboxModalProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const active = activeIndex === null ? undefined : items[activeIndex];
  const src = active ? resolveMediaSrc(active) : "";
  const { image, frameProps, dragging, view, zoom, atMaximum } = useImageZoom(active?.id);
  const dialog = useRef<HTMLDivElement>(null);
  const open = !!active;

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (activeIndex === null || blocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key === "Tab") {
        const controls = dialog.current?.querySelectorAll<HTMLButtonElement>("button:enabled");
        if (!controls?.length) return;
        const index = Array.from(controls).findIndex(button => button === document.activeElement);
        e.preventDefault();
        const next = e.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
        controls[next].focus();
        return;
      }
      if (["+", "=", "-", "0"].includes(e.key)) {
        e.preventDefault();
        zoom(e.key === "0" ? 0 : e.key === "-" ? -0.5 : 0.5);
      }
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
  }, [activeIndex, blocked, items.length, onClose, onNavigate, zoom]);

  return (
    <AnimatePresence>
      {active && activeIndex !== null && (
        <motion.div
          inert={blocked}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-(--ink-primary)/52 backdrop-blur-[5px] p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label={active.name}
            aria-description={t("mediaCard.zoomHelp")}
            tabIndex={-1}
            initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={reduced ? { duration: 0 } : panelSpring}
            className="relative max-w-4xl w-full outline-none rounded-[18px] bg-white/96 backdrop-blur-xl border border-(--card-border) shadow-[0_28px_70px_rgba(35,15,22,0.35)] overflow-hidden"
          >
            <div className="h-11 px-4 flex items-center justify-between bg-[#FFFDFD]">
              <span className="text-[13px] font-medium text-(--ink-primary) truncate pr-4">
                {active.name}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {src && (
                  <div className="flex items-center gap-0.5 rounded-full bg-(--accent-soft) p-0.5 mr-2">
                    <CardAction
                      icon={ZoomOut}
                      label={t("mediaCard.zoomOut")}
                      disabled={view.scale === 1}
                      onClick={() => zoom(-0.5)}
                    />
                    <PetalTooltip label={t("mediaCard.fit")} shortcut="0">
                      <button
                        type="button"
                        aria-label={t("mediaCard.fit")}
                        aria-description={`${Math.round(view.scale * 100)}%`}
                        className="w-12 h-6 rounded-full text-[12px] tabular-nums text-(--ink-secondary) hover:bg-white hover:text-(--accent-hover) transition-colors"
                        onClick={() => zoom(0)}
                      >
                        {Math.round(view.scale * 100)}%
                      </button>
                    </PetalTooltip>
                    <CardAction
                      icon={ZoomIn}
                      label={t("mediaCard.zoomIn")}
                      disabled={atMaximum}
                      onClick={() => zoom(0.5)}
                    />
                  </div>
                )}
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

            <div
              {...frameProps}
              key={active.id}
              className={`petal-reveal bg-[#FAF3F5] flex items-center justify-center p-5 h-[min(72vh,680px)] select-none overflow-hidden touch-none ${
                dragging ? "cursor-grabbing" : view.scale > 1 ? "cursor-grab" : "cursor-zoom-in"
              }`}
            >
              {src ? (
                <img
                  ref={image}
                  src={src}
                  alt={active.name}
                  draggable={false}
                  className="max-h-full max-w-full rounded-[10px] shadow-sm"
                  style={{
                    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                    transition: dragging || reduced ? "none" : `transform 180ms ${surfaceEasing}`,
                  }}
                />
              ) : <span className="text-[13px] text-(--ink-secondary)">{t("storage.openFailed")}</span>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
