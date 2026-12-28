import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { Check, X } from "lucide-react";
import { panelSpring } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useI18n } from "@/i18n";
import { ContentHeight } from "./ui/ContentHeight";

export type CloseMode = "ask" | "drafts" | "edits" | "unsaved" | null;
export type CloseChoice = "minimize" | "quit" | "retry" | "discard";

interface CloseBehaviorModalProps {
  mac: boolean;
  mode: CloseMode;
  failed: boolean;
  pending: boolean;
  onChoose: (choice: CloseChoice, remember?: boolean) => void;
  onCancel: () => void;
}

export function CloseBehaviorModal(props: CloseBehaviorModalProps) {
  return (
    <AnimatePresence>
      {props.mode && <CloseDialog {...props} />}
    </AnimatePresence>
  );
}

function CloseDialog({
  mac,
  mode,
  failed,
  pending,
  onChoose,
  onCancel,
}: CloseBehaviorModalProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [remember, setRemember] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const present = useIsPresent();
  const panel = useRef<HTMLDivElement>(null);
  const unsaved = mode === "unsaved";
  const warning = unsaved || mode === "drafts" || mode === "edits";
  const title = t(unsaved ? "closeModal.unsaved" : "closeModal.title");
  const description = {
    ask: "closeModal.subtitle",
    drafts: mac ? "closeModal.macDrafts" : "closeModal.drafts",
    edits: "closeModal.edits",
    unsaved: "closeModal.warning",
  } as const;

  useEffect(() => {
    setRemember(false);
  }, [mode, failed]);

  useEffect(() => {
    if (warning && present && !pending) cancelButton.current?.focus({ preventScroll: true });
  }, [warning, present, pending, failed]);

  useEffect(() => {
    if (!present) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        const controls = panel.current?.querySelectorAll<HTMLButtonElement>("button:enabled");
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (e.target === (e.shiftKey ? first : last) || !panel.current?.contains(e.target as Node)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
        return;
      }
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [present, onCancel]);

  return (
    <motion.div
      inert={!present}
      aria-hidden={!present}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-(--ink-primary)/22 backdrop-blur-[3px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <motion.div
        initial={reduced ? false : { opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 6 }}
        ref={panel}
        role={warning ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-label={title}
        aria-describedby="close-description"
        aria-busy={pending}
        inert={pending}
        transition={reduced ? { duration: 0 } : panelSpring}
        className="w-full max-w-[380px] rounded-[18px] bg-white/95 backdrop-blur-xl border border-(--card-border) shadow-[0_24px_60px_rgba(110,45,65,0.2)] overflow-hidden"
      >
        <div className="px-5 pt-4 pb-3 flex items-center justify-between">
          <h3 className="font-display text-[21px] font-medium text-(--ink-primary)">
            {title}
          </h3>
          <button
            type="button"
            autoFocus={!warning}
            onClick={onCancel}
            aria-label={t("settings.close")}
            className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.7} />
          </button>
        </div>

        <div className="petal-divider mx-5" />

        <div className="px-5 py-4 space-y-4">
          <ContentHeight>
            <div id="close-description" className="space-y-2 text-[12.5px] text-(--ink-secondary) leading-relaxed">
              {mode && (!failed || warning) && <p>{t(description[mode])}</p>}
              {failed && <p role="alert" className="text-(--danger)">{t("closeModal.failed")}</p>}
            </div>
          </ContentHeight>

          {!mac && !unsaved && (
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
                <Check className="size-3 transition-opacity" style={{ opacity: remember ? 1 : 0 }} strokeWidth={2.4} />
              </span>
              <span>{t("closeModal.rememberChoice")}</span>
            </button>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              key={unsaved ? "discard" : "quit"}
              type="button"
              onClick={() => unsaved ? onChoose("discard") : onChoose("quit", remember)}
              className={`h-8 px-3.5 rounded-[10px] border border-[#EFE3E6] bg-white hover:bg-[#FFF5F7] hover:border-[#E5C5CF] text-[12.5px] font-medium transition-colors ${
                warning ? "mr-auto text-(--danger)" : "text-(--ink-secondary) hover:text-(--danger)"
              }`}
            >
              {t(warning ? "closeModal.discard" : "closeModal.quitApp")}
            </button>
            {warning && (
              <button
                ref={cancelButton}
                type="button"
                onClick={onCancel}
                className="h-8 px-3 rounded-[10px] hover:bg-(--accent-soft) text-[12.5px] text-(--ink-secondary)"
              >
                {t("sidebar.cancel")}
              </button>
            )}
            <button
              type="button"
              onClick={() => unsaved ? onChoose("retry") : onChoose("minimize", remember)}
              className="h-8 px-4 rounded-[10px] bg-(--accent) hover:bg-(--accent-hover) text-[12.5px] font-medium text-white shadow-[0_2px_8px_rgba(194,67,107,0.28)] transition-colors"
            >
              {t(unsaved ? "storage.retry" : mac ? "closeModal.hideWindow" : "closeModal.minimizeToTray")}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
