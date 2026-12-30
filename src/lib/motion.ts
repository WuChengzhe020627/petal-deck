// Selection can settle softly. Panel edges must stay in step with the grid.
export const surfaceTransition = { duration: 0.23, ease: [0.22, 0.72, 0.28, 1] } as const;
export const surfaceEasing = "cubic-bezier(0.22, 0.72, 0.28, 1)";

export const selectionSpring = {
  type: "spring",
  stiffness: 500,
  damping: 37,
  mass: 0.8,
} as const;

export const panelSpring = {
  type: "spring",
  stiffness: 400,
  damping: 38,
  mass: 0.9,
} as const;

// In WebKit an interrupted spring can leave a finished transform attached
// to an invisible dialog. Finish all tracks together inside the mask fade.
export function dialogExit(reduced: boolean, scale: number, y: number) {
  return {
    opacity: 0,
    scale: reduced ? 1 : scale,
    y: reduced ? 0 : y,
    transition: { duration: reduced ? 0 : 0.15 },
  };
}

export const railTransition = {
  duration: 0.26,
  ease: [0.25, 0.85, 0.25, 1],
} as const;

// Release the hit area immediately, even if the opening spring is interrupted.
export function popoverMotion(reduced: boolean | null, offset = -3) {
  return {
    initial: reduced ? false : { opacity: 0, scale: 0.975, y: offset },
    // AnimatePresence may reuse a still-exiting popover on a rapid reopen.
    animate: { opacity: 1, scale: 1, y: 0, pointerEvents: "auto" },
    transition: reduced
      ? { duration: 0 }
      : { ...selectionSpring, opacity: { duration: 0.13 } },
    exit: {
      opacity: 0,
      pointerEvents: "none",
      transition: { duration: reduced ? 0 : 0.11 },
    },
  } as const;
}
