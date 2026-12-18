import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { panelSpring } from "@/lib/motion";
import { useI18n } from "@/i18n";

interface CloseBehaviorModalProps {
  open: boolean;
  onMinimize: (remember: boolean) => void;
  onQuit: (remember: boolean) => void;
  onCancel: () => void;
}

export function CloseBehaviorModal({
  open,
  onMinimize,
  onQuit,
  onCancel,
}: CloseBehaviorModalProps) {
  const { t } = useI18n();
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRemember(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-(--ink-primary)/22 backdrop-blur-[3px] p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCancel();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            role="dialog"
            aria-modal="true"
            aria-label={t("closeModal.title")}
            transition={panelSpring}
            className="w-full max-w-[380px] rounded-[18px] bg-white/95 backdrop-blur-xl border border-(--card-border) shadow-[0_24px_60px_rgba(110,45,65,0.2)] overflow-hidden"
          >
            <div className="px-5 pt-4 pb-3 flex items-center justify-between">
              <h3 className="font-display text-[21px] font-medium text-(--ink-primary)">
                {t("closeModal.title")}
              </h3>
              <button
                type="button"
                autoFocus
                onClick={onCancel}
                aria-label={t("settings.close")}
                className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.7} />
              </button>
            </div>

            <div className="petal-divider mx-5" />

            <div className="px-5 py-4 space-y-4">
              <p className="text-[12.5px] text-(--ink-secondary) leading-relaxed">
                {t("closeModal.subtitle")}
              </p>

              <button
                type="button"
                aria-pressed={remember}
                onClick={() => setRemember((prev) => !prev)}
                className="flex items-center gap-2 text-[12.5px] text-(--ink-primary) select-none"
              >
                <span
                  className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                    remember
                      ? "bg-(--accent) border-(--accent) text-white"
                      : "bg-white border-[#D4BCC4]"
                  }`}
                >
                  {remember && <Check className="w-3 h-3" strokeWidth={2.4} />}
                </span>
                <span>{t("closeModal.rememberChoice")}</span>
              </button>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onQuit(remember)}
                  className="h-8 px-3.5 rounded-[10px] border border-[#EFE3E6] bg-white hover:bg-[#FFF5F7] hover:border-[#E5C5CF] text-[12.5px] font-medium text-(--ink-secondary) hover:text-(--danger) transition-colors"
                >
                  {t("closeModal.quitApp")}
                </button>
                <button
                  type="button"
                  onClick={() => onMinimize(remember)}
                  className="h-8 px-4 rounded-[10px] bg-(--accent) hover:bg-(--accent-hover) text-[12.5px] font-medium text-white shadow-[0_2px_8px_rgba(194,67,107,0.28)] transition-colors"
                >
                  {t("closeModal.minimizeToTray")}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
