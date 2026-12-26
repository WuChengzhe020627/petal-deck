import type { ReactNode, Ref } from "react";
import { motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";

// Interpolating a grid track keeps the dialog's scroll range in sync with
// each frame. Measuring height:auto against zero can clamp scrollTop at once.
export function SettingsDrawer({ children, ref, id, className = "" }: {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  id?: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const closed = { gridTemplateRows: "0fr", opacity: 0 };
  return (
    <motion.div
      id={id}
      ref={ref}
      inert={!present}
      className={`grid ${className}`}
      initial={closed}
      animate={{ gridTemplateRows: "1fr", opacity: 1 }}
      exit={closed}
      transition={reduced ? { duration: 0 } : {
        duration: 0.25,
        ease: [0.32, 0.09, 0.24, 1],
        opacity: { duration: 0.19, ease: "easeInOut" },
      }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </motion.div>
  );
}
