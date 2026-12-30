import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { motion, useIsPresent, type MotionStyle } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { surfaceEasing, surfaceTransition } from "@/lib/motion";

// A delayed index or model catalog can reorder a list between ArrowDown
// and Enter. Keep the same record selected across both mouse and key input.
export function useFilterSelection<T>(items: T[], keyOf: (item: T) => string) {
  const [key, setKey] = useState<string>();
  const index = useMemo(() => key === undefined ? -1 :
    items.findIndex(item => keyOf(item) === key), [items, keyOf, key]);
  useLayoutEffect(() => {
    if (index < 0 && key !== undefined) setKey(undefined);
  }, [index, key]);
  return [index, (next: number) => setKey(items[next] ? keyOf(items[next]) : undefined)] as const;
}

const windowSize = 16;
const gap = 2; // both result lists use gap-0.5

// WebKit replays pointermove at a stationary mouse when a drawer opens or
// a keyboard scroll replaces the row under it. The first move into the
// window can also have zero deltas, so recognize that event at the root.
const mouseEntries = new WeakSet<PointerEvent>();
export function useOptionMouseEntry(open: boolean) {
  useLayoutEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const mark = (event: PointerEvent) => mouseEntries.add(event);
    function enter(event: PointerEvent) {
      if (event.pointerType === "mouse") root.addEventListener("pointermove", mark, { capture: true, once: true });
    }
    root.addEventListener("pointerenter", enter);
    return () => {
      root.removeEventListener("pointerenter", enter);
      root.removeEventListener("pointermove", mark, true);
    };
  }, [open]);
}

// Only mount a few rows beyond the visible list, even on a jump to the last
// match. Search hits can have a second line, so count their actual tracks.
export function useOptionWindow<T>(
  items: T[], list: RefObject<HTMLElement | null>, height: (item: T) => number,
  active: number, query: string, open: boolean, inset = 0,
) {
  useOptionMouseEntry(open);
  const [offset, setOffset] = useState(0);
  const edges = useMemo(() => {
    const values = [0];
    for (const item of items) values.push(values[values.length - 1] + height(item) + gap);
    return values;
  }, [items, height]);
  const total = items.length;
  const max = Math.max(0, total - windowSize);
  const first = Math.min(offset, max);
  const end = Math.min(total, first + windowSize);
  function track(top: number) {
    let low = 0;
    let high = total;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (edges[mid + 1] <= top) low = mid + 1;
      else high = mid;
    }
    setOffset(Math.max(0, Math.min(max, low - 4)));
  }
  useLayoutEffect(() => {
    setOffset(0);
    if (list.current) list.current.scrollTop = 0;
  }, [list, query, open]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !open) return;
    if (active >= 0) {
      const bottom = edges[active + 1] - gap + 2 * inset;
      el.scrollTop = Math.max(bottom - el.clientHeight, Math.min(el.scrollTop, edges[active]));
    }
    track(el.scrollTop);
  }, [list, open, active, edges, inset]);
  return {
    first, rows: items.slice(first, end),
    activeMounted: active >= first && active < end,
    onScroll: () => track(list.current?.scrollTop ?? 0),
    before: first > 0 && <div aria-hidden className="shrink-0" style={{ height: edges[first] - gap }} />,
    after: end < total && <div aria-hidden className="shrink-0" style={{ height: edges[total] - edges[end] - gap }} />,
    row: (index: number) => ({ index, total, height: height(items[index]), windowed: max > 0 }),
  };
}

// Keep a result mounted under its record ID. Its ordinal DOM ID belongs
// only to the active list, even while the previous result is fading. Keep
// hit testing tied to presence too. An interrupted exit can reuse this node
// before Motion has cleared inline styles from the previous animation.
export function FilterOption({ ref, id, selected, shortTravel, row, className, onHover, onChoose, children }: {
  ref?: Ref<HTMLDivElement>;
  id: string;
  selected: boolean;
  shortTravel?: boolean;
  row?: { index: number; total: number; height?: number; windowed: boolean };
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
      style={row && { "--filter-row": row.index, height: row.height } as MotionStyle}
      tabIndex={-1}
      inert={!present}
      aria-hidden={!present}
      aria-selected={selected}
      onMouseDown={event => event.preventDefault()}
      onPointerMove={present ? event => {
        if (event.pointerType !== "mouse" || event.movementX || event.movementY || mouseEntries.has(event.nativeEvent)) onHover();
      } : undefined}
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
