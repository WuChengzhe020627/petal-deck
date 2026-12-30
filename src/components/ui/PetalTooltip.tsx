import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";

interface PetalTooltipProps {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom";
  children: React.ReactElement;
}

export function PetalTooltip({
  label,
  shortcut,
  side = "bottom",
  children,
}: PetalTooltipProps) {
  const prefersReduced = useReducedMotion();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const updatePosition = () => {
      const anchorEl = anchorRef.current;
      const tipEl = tooltipRef.current;
      if (!anchorEl || !tipEl) return;

      const anchorRect = anchorEl.getBoundingClientRect();
      const tipRect = { width: tipEl.offsetWidth, height: tipEl.offsetHeight };
      const margin = 10;

      const desiredLeft =
        anchorRect.left + anchorRect.width / 2 - tipRect.width / 2;
      const maxLeft = Math.max(margin, window.innerWidth - tipRect.width - margin);
      const left = Math.max(margin, Math.min(maxLeft, desiredLeft));

      const desiredTop =
        side === "bottom"
          ? anchorRect.bottom + 7
          : anchorRect.top - tipRect.height - 7;
      const maxTop = Math.max(margin, window.innerHeight - tipRect.height - margin);
      const top = Math.max(margin, Math.min(maxTop, desiredTop));

      setPos({ left, top, ready: true });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [open, label, shortcut, side]);

  const show = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, 300);
  };

  const hide = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setOpen(false);
    setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  };

  return (
    <>
      <span
        ref={anchorRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onMouseDown={hide}
        onFocus={(e) => {
          if (e.target.matches(":focus-visible")) show();
        }}
        onBlur={hide}
        className="inline-flex min-w-0 items-center"
      >
        {children}
      </span>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && label && (
              <motion.div
                ref={tooltipRef}
                role="tooltip"
                initial={
                  prefersReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.94,
                        y: side === "bottom" ? -3 : 3,
                      }
                }
                animate={
                  pos.ready
                    ? { opacity: 1, scale: 1, y: 0 }
                    : { opacity: 0, scale: 0.96, y: 0 }
                }
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={{ duration: prefersReduced ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  left: pos.left,
                  top: pos.top,
                  visibility: pos.ready ? "visible" : "hidden",
                  zIndex: 9999,
                }}
                className="pointer-events-none px-2.5 py-1 rounded-[8px] bg-white/95 backdrop-blur-md border border-(--card-border) shadow-[0_8px_22px_rgba(110,45,65,0.12)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="max-w-[min(380px,80vw)] whitespace-normal [overflow-wrap:anywhere] text-[11.5px] font-medium text-(--ink-primary)">
                  {label}
                </span>
                {shortcut && (
                  <span className="font-mono-petal text-[10px] text-(--ink-secondary) bg-[#FBF1F3] border border-[#EFE3E6] px-1.5 py-0.2 rounded-[5px]">
                    {shortcut}
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
