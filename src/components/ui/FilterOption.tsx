import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { motion, useIsPresent, useReducedMotion, type MotionStyle } from "framer-motion";
import { surfaceEasing, surfaceTransition } from "@/lib/motion";

// Keep a result mounted under its record ID. Its ordinal DOM ID belongs
// only to the active list, even while the previous result is fading. Keep
// hit testing tied to presence too. An interrupted exit can reuse this node
// before Motion has cleared inline styles from the previous animation.
export function FilterOption({ ref, id, selected, shortTravel, row, className, onHover, onChoose, children }: {
  ref?: Ref<HTMLDivElement>;
  id: string;
  selected: boolean;
  shortTravel?: boolean;
  row?: { index: number; total: number; windowed: boolean };
  className: string;
  onHover: () => void;
  onChoose: () => void;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const lastTop = useRef<number>(undefined);

  // Match by record, not by rank. A result previously below the fold
  // should be readable at once, without travelling through the whole list.
  useLayoutEffect(() => {
    const option = present && document.getElementById(id);
    if (!option) return;
    const list = option.parentElement;
    const from = lastTop.current;
    const top = option.offsetTop;
    lastTop.current = top;
    if (!list || reduced || from === undefined || from === top) return;
    const distance = from - top;
    const visible = from >= list.scrollTop && from < list.scrollTop + list.clientHeight;
    // Variable-height search hits can shift by different numbers of rows
    // together. Keep those movements short so survivors never cross.
    const dy = !shortTravel && visible && Math.abs(distance) <= option.offsetHeight + 4
      ? distance : Math.sign(distance) * 5;
    const movement = option.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }],
      { id: "filter-result", duration: 210, easing: surfaceEasing });
    return () => movement.cancel();
  }, [id, present, reduced, shortTravel]);

  return (
    <motion.div
      ref={ref}
      id={present ? id : undefined}
      role="option"
      aria-posinset={row && row.index + 1}
      aria-setsize={row?.total}
      style={row && { "--filter-row": row.index } as MotionStyle}
      tabIndex={-1}
      inert={!present}
      aria-hidden={!present}
      aria-selected={selected}
      onMouseDown={event => event.preventDefault()}
      onPointerMove={present ? onHover : undefined}
      onClick={present ? onChoose : undefined}
      className={`cursor-pointer shrink-0 aria-hidden:pointer-events-none ${className}`}
      initial={reduced || row?.windowed ? false : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: reduced || row?.windowed ? 0 : 0.1 } }}
      transition={reduced ? { duration: 0 } : { ...surfaceTransition, opacity: { duration: 0.16 } }}
    >
      {children}
    </motion.div>
  );
}

// A disappearing result can still be in the DOM while its successor has
// already become the active descendant. Never navigate by child index.
export function revealOption(list: HTMLElement | null, id: string) {
  const row = document.getElementById(id);
  if (!list || !row || !list.contains(row)) return;
  const top = row.offsetTop;
  const bottom = top + row.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}
