import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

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
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const show = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const safeMargin = 112;
      const centerX = Math.min(
        window.innerWidth - safeMargin,
        Math.max(safeMargin, rect.left + rect.width / 2),
      );
      const top = side === "bottom" ? rect.bottom + 7 : rect.top - 7;
      setCoords({ left: centerX, top });
      setOpen(true);
    }, 300);
  };

  const hide = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setOpen(false);
  };

  return (
    <>
      <span
        ref={anchorRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onMouseDown={hide}
        onFocus={show}
        onBlur={hide}
        className="inline-flex items-center"
      >
        {children}
      </span>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && label && (
              <motion.div
                initial={
                  prefersReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.94,
                        y: side === "bottom" ? -3 : 3,
                      }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  left: coords.left,
                  top: coords.top,
                  transform:
                    side === "bottom"
                      ? "translateX(-50%)"
                      : "translate(-50%, -100%)",
                  zIndex: 9999,
                }}
                className="pointer-events-none px-2.5 py-1 rounded-[8px] bg-white/95 backdrop-blur-md border border-[#F0DFE3] shadow-[0_8px_22px_rgba(110,45,65,0.12)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="text-[11.5px] font-medium text-[#2D2226]">
                  {label}
                </span>
                {shortcut && (
                  <span className="font-mono-petal text-[10px] text-[#7A686E] bg-[#FBF1F3] border border-[#EFE3E6] px-1.5 py-0.2 rounded-[5px]">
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
