import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion, useIsPresent } from "framer-motion";
import { Check } from "lucide-react";
import { panelSpring } from "@/lib/motion";
import { observePageFade } from "@/lib/cardFade";
import { observeSize } from "@/lib/observeSize";
import { restoreFocus } from "@/lib/restoreFocus";
import { useI18n } from "@/i18n";
import "./workspacePlan.css";

// The parent checkbox owns the state. Keep the mark mounted to animate
// deselection and mid-transition reversals as well as selection.
export function PlanTick() {
  return <span aria-hidden className="plan-tick shrink-0"><Check className="size-3" strokeWidth={1.5} /></span>;
}

// Outline creation and page organization have the same two-step discard
// flow. Escape backs out one level, including if the footer changed size.
export function usePlanReview() {
  const [step, setStep] = useState<"closed" | "review" | "confirm">("closed");
  const open = step !== "closed";
  const confirm = step === "confirm";
  const reduced = useReducedMotion();
  const review = useRef<HTMLButtonElement>(null);
  const discard = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (open) return () => review.current?.focus({ preventScroll: true });
  }, [open]);

  const show = () => setStep("review");
  const dismiss = () => setStep("closed");
  function back() {
    if (!confirm) return dismiss();
    show();
    restoreFocus(() => discard.current);
  }

  return { open, confirm, reduced, review, discard, show, dismiss, back, ask: () => setStep("confirm") };
}

export function PlanActions({ sheet, busy, prompt, onDiscard, children }: {
  sheet: ReturnType<typeof usePlanReview>;
  busy: boolean;
  prompt: string;
  onDiscard: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const description = useId();
  return (
    <div key={String(sheet.confirm)} className="plan-actions petal-fade-in">
      {sheet.confirm ? <>
        <span id={description} className="text-(--danger)">{prompt}</span>
        <button type="button" className="plan-button" autoFocus aria-describedby={description} onClick={sheet.back}>
          {t("sidebar.cancel")}
        </button>
        <button type="button" className="plan-button plan-danger" disabled={busy}
          onClick={() => { sheet.show(); onDiscard(); }}>
          {t("plan.discard")}
        </button>
      </> : <>
        <button ref={sheet.discard} type="button" className="plan-button" disabled={busy} onClick={sheet.ask}>
          {t("staging.discard")}
        </button>
        {children}
      </>}
    </div>
  );
}

export function Sheet({ children, close, reduced, label }: {
  children: ReactNode; close: () => void; reduced: boolean; label: string;
}) {
  const present = useIsPresent();
  const dialog = useRef<HTMLDivElement>(null);
  const dismiss = useEffectEvent(close);
  useLayoutEffect(() => {
    if (!present) return;
    const el = dialog.current!;
    el.focus({ preventScroll: true });
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (!el.contains(e.target as Node) && e.target !== document.body) return;
      // A just-disabled submit button can leave focus on the document.
      if (e.key === "Escape" && e.target === document.body) {
        e.preventDefault();
        dismiss();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ["f", "[", "]"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        return;
      }
      if (e.key !== "Tab") return;
      const controls = el.querySelectorAll<HTMLElement>(
        'button:enabled:not([tabindex="-1"], [inert] *), input:enabled:not([inert] *), textarea:enabled:not([inert] *)',
      );
      if (e.target === el || e.target === document.body ||
        e.target === controls[e.shiftKey ? 0 : controls.length - 1]) {
        e.preventDefault();
        controls[e.shiftKey ? controls.length - 1 : 0]?.focus();
      }
    }
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [present]);

  return (
    <motion.div
      inert={!present}
      aria-hidden={!present}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="fixed inset-0 z-50 grid place-items-center bg-[#231C20]/20 backdrop-blur-[5px] aria-hidden:pointer-events-none"
      onMouseDown={e => { if (e.target === e.currentTarget) close(); }}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); }}
    >
      <motion.div ref={dialog} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        onKeyDown={e => {
          if (e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            close();
          }
        }}
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduced ? 0 : 5, transition: { duration: reduced ? 0 : 0.15 } }}
        transition={reduced ? { duration: 0 } : { ...panelSpring, opacity: { duration: 0.16 } }}
        className="plan-dialog petal-island outline-none">
        {children}
      </motion.div>
    </motion.div>
  );
}

export function OutlineRow({ title, active, index, onSelect, children }: {
  title: string;
  active: boolean;
  index: number;
  onSelect: () => void;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const row = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const item = row.current?.closest("li");
    const list = item?.parentElement;
    if (!present || !active || !list || !item) return;
    // Use layout offsets, independent of the painted reorder animation.
    const reveal = () => {
      const { offsetTop, offsetHeight, offsetLeft, offsetWidth } = item;
      list.scrollTop = Math.max(offsetTop + offsetHeight - list.clientHeight, Math.min(offsetTop, list.scrollTop));
      list.scrollLeft = Math.max(offsetLeft + offsetWidth - list.clientWidth, Math.min(offsetLeft, list.scrollLeft));
    };
    reveal();
    return observeSize(list, reveal);
  }, [active, present, index]);
  return (
    <button ref={row} type="button" inert={!present} aria-hidden={!present} aria-label={title}
      aria-current={active && present ? "page" : undefined} className="plan-row" onClick={onSelect}>
      {children}
    </button>
  );
}

export function PagePanel({ id, children, reduced }: { id: string; children: ReactNode; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div ref={observePageFade} inert={!present} aria-hidden={!present}
      data-plan-page={id}
      initial={reduced ? false : { opacity: 0, y: 11 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.32, ease: [0.22, 0.52, 0.32, 1] }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.105 } }}
      className="petal-scroll petal-stage-contents plan-pane">
      {children}
    </motion.div>
  );
}
