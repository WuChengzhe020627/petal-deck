import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
  type MotionStyle,
} from "framer-motion";
import { popoverMotion } from "@/lib/motion";

interface ToolsProps {
  children: ReactNode;
  inline?: boolean;
  overlay?: string;
}

export function EditTools({ open, ...props }: ToolsProps & { open: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {open && <ToolsRow {...props} />}
    </AnimatePresence>
  );
}

function ToolsRow({ children, inline, overlay }: ToolsProps) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  if (overlay) return (
    <motion.div
      className={`absolute right-0 flex ${overlay}`}
      inert={!present}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
    >
      {children}
    </motion.div>
  );
  const Row = inline ? motion.span : motion.div;
  return (
    <Row
      inert={!present}
      data-tools-row=""
      className="block shrink-0 overflow-clip"
      // With reduced motion, measure the final row before its children
      // reveal validation errors. A zero-duration tween still takes a frame.
      initial={reduced ? false : { height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{
        duration: reduced ? 0 : 0.19,
        ease: [0.25, 0.72, 0.28, 1],
        opacity: { duration: reduced ? 0 : 0.15 },
      }}
    >
      {children}
    </Row>
  );
}

export function EditPopover({
  children, className, style, ref, anchored,
}: {
  children: ReactNode;
  className: string;
  style?: MotionStyle;
  ref?: Ref<HTMLDivElement>;
  anchored?: boolean;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const animation = popoverMotion(reduced);
  return (
    <motion.div
      ref={ref}
      inert={!present}
      {...animation}
      initial={anchored && !reduced ? { opacity: 0, scale: 1, y: 0 } : animation.initial}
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
