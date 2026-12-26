import type { Ref } from "react";
import { motion, useIsPresent, type HTMLMotionProps } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { popoverMotion } from "@/lib/motion";

type Props = HTMLMotionProps<"div"> & {
  ref?: Ref<HTMLDivElement>;
  anchored?: boolean;
  offset?: number;
};

// AnimatePresence retains the previous props during exit. Read presence
// inside the child to release keyboard and pointer targets immediately.
export function PetalPopover({ ref, anchored, offset, inert, ...props }: Props) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const animation = popoverMotion(reduced, offset);
  return (
    <motion.div
      {...props}
      {...animation}
      ref={ref}
      initial={anchored && !reduced ? { opacity: 0, scale: 1, y: 0 } : animation.initial}
      inert={!present || inert}
      aria-hidden={!present || props["aria-hidden"]}
    />
  );
}
