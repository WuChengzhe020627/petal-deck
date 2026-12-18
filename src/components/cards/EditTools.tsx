import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
  type MotionStyle,
} from "framer-motion";
import { popoverMotion } from "@/lib/motion";

export function EditTools({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && <ToolsRow>{children}</ToolsRow>}
    </AnimatePresence>
  );
}

function ToolsRow({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.div
      inert={!present}
      className="shrink-0 overflow-hidden"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{
        duration: reduced ? 0 : 0.19,
        ease: [0.25, 0.72, 0.28, 1],
        opacity: { duration: reduced ? 0 : 0.15 },
      }}
    >
      {children}
    </motion.div>
  );
}

export function EditPopover({
  children, className, style, ref,
}: {
  children: ReactNode;
  className: string;
  style?: MotionStyle;
  ref?: Ref<HTMLDivElement>;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.div
      ref={ref}
      inert={!present}
      {...popoverMotion(reduced)}
      style={style}
      className={className}
    >
      {children}
    </motion.div>
  );
}

// Swap fields synchronously, then soften the change once for the whole viewport.
// Keep scroll positions and avoid a separate animation per row or cell.
export function useEditSurface(editMode: boolean) {
  const surface = useRef<HTMLDivElement>(null);
  const previous = useRef(editMode);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    if (previous.current === editMode) return;
    previous.current = editMode;
    if (reduced || !surface.current) return;
    const fade = surface.current.animate(
      { opacity: [0.72, 1] },
      { duration: 160, easing: "ease-out" },
    );
    return () => fade.cancel();
  }, [editMode, reduced]);
  return surface;
}
