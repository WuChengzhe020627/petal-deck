import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D2226]/22 backdrop-blur-[3px] p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCancel();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="w-full max-w-[380px] rounded-[18px] bg-white/95 backdrop-blur-xl border border-[#F0DFE3] shadow-[0_24px_60px_rgba(110,45,65,0.2)] overflow-hidden"
          >
            <div className="px-5 pt-4 pb-3 flex items-center justify-between">
              <h3 className="text-[14.5px] font-semibold text-[#2D2226]">
                {t("closeModal.title")}
              </h3>
              <button
                type="button"
                onClick={onCancel}
                className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E] hover:text-[#2D2226] transition-colors"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.7} />
              </button>
            </div>

            <div className="petal-divider mx-5" />

            <div className="px-5 py-4 space-y-4">
              <p className="text-[12.5px] text-[#7A686E] leading-relaxed">
                {t("closeModal.subtitle")}
              </p>

              <button
                type="button"
                onClick={() => setRemember((prev) => !prev)}
                className="flex items-center gap-2 text-[12.5px] text-[#2D2226] select-none"
              >
                <span
                  className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                    remember
                      ? "bg-[#D96B88] border-[#D96B88] text-white"
                      : "bg-white border-[#D9BFC6]"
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
                  className="h-8 px-3.5 rounded-[10px] border border-[#EFE3E6] bg-white hover:bg-[#FFF5F7] hover:border-[#E5C5CF] text-[12.5px] font-medium text-[#7A686E] hover:text-[#D1435B] transition-colors"
                >
                  {t("closeModal.quitApp")}
                </button>
                <button
                  type="button"
                  onClick={() => onMinimize(remember)}
                  className="h-8 px-4 rounded-[10px] bg-[#D96B88] hover:bg-[#C75876] text-[12.5px] font-medium text-white shadow-[0_2px_8px_rgba(217,107,136,0.28)] transition-colors"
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
