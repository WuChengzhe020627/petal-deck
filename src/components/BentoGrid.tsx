import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { bottom, type Layout, type LayoutItem } from "react-grid-layout/core";
import { columns, dragLayout, gap, resizeLayout, rowStep, type Action } from "@/lib/bentoLayout";
import type { CardLayoutPatch } from "@/types/workspace";

interface Props {
  layout: Layout;
  editing: boolean;
  children: ReactNode[];
  onCommit: (patches: CardLayoutPatch[]) => void;
}

interface Gesture {
  action: Action;
  pointer: number;
  start: LayoutItem;
  snapshot: Layout;
  index: number;
  ox: number;
  oy: number;
  clientX: number;
  clientY: number;
  scroll?: ReturnType<typeof gridScroll>;
  stopHorizontal?: (restore?: boolean) => void;
  preview?: Preview;
}

interface Preview {
  items: Layout;
  action: Action;
  index: number;
  left: number;
  top: number;
  span?: string;
  extent?: number;
}

// A trackpad can move the canvas without another pointermove. Refresh the
// preview on that scroll, including east-only resizes, before the next paint.
function followHorizontal(view: HTMLElement, advance: () => void) {
  const origin = view.scrollLeft;
  let previous = origin;
  const follow = () => {
    if (view.scrollLeft === previous) return;
    previous = view.scrollLeft;
    advance();
  };
  view.addEventListener("scroll", follow, { passive: true });
  return (restore = false) => {
    view.removeEventListener("scroll", follow);
    if (restore) view.scrollLeft = origin;
  };
}

// Wheel and edge scrolling intentionally advance the gesture. Scrolling just
// to reveal the card's foot must never feed back into the next pointer delta.
function gridScroll(view: HTMLElement, gridTop: number, advance: (dy: number) => boolean) {
  const origin = view.scrollTop;
  const inset = parseFloat(getComputedStyle(view).paddingBottom);
  const base = view.getBoundingClientRect().top + view.clientHeight - gridTop - origin - inset;
  let frame = 0;
  let last = 0;
  let speed = 0;
  let fraction = 0;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    fraction = 0;
  }
  function tick(time: number) {
    const distance = speed * Math.min(48, Math.max(0, time - last)) + fraction;
    last = time;
    const pixels = Math.trunc(distance);
    fraction = distance - pixels;
    if (pixels && !advance(pixels)) stop();
    else frame = requestAnimationFrame(tick);
  }
  function track(clientY: number, movement: number) {
    const top = view.getBoundingClientRect().top;
    const bottom = top + view.clientHeight;
    const zone = 24;
    const edge = Math.max(0, clientY - bottom + zone) - Math.max(0, top + zone - clientY);
    if (edge * movement <= 0) return stop();
    speed = Math.sign(edge) * 0.8 * Math.min(1, Math.abs(edge) / zone) ** 2;
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    stop();
    const unit = event.deltaMode === 1 ? rowStep : event.deltaMode === 2 ? view.clientHeight : 1;
    if (event.deltaX) view.scrollLeft += event.deltaX * unit;
    advance(event.deltaY * unit);
  }
  window.addEventListener("wheel", wheel, { capture: true, passive: false });
  return {
    view, origin, base, inset, track, follow: 0,
    dispose() {
      stop();
      window.removeEventListener("wheel", wheel, true);
    },
  };
}

// Percentages are resolved by layout in the same frame as either rail.
// Round the two boundaries independently, just like react-grid-layout/core.
const boundary = (n: number) => `calc((100% + ${gap}px) * ${n} / ${columns})`;
const position = ({ x, y, w, h }: LayoutItem, span?: string) => ({
  "--grid-left": boundary(x),
  "--grid-span": span ?? boundary(w),
  "--grid-height": `${h * rowStep - gap}px`,
  top: y * rowStep,
} as CSSProperties);

export function GridDots() {
  return (
    <div aria-hidden="true" className="petal-grid-dots" style={{ "--grid-row": `${rowStep}px` } as CSSProperties}>
      {Array.from({ length: columns }, (_, x) => (
        <span key={x} style={{ "--grid-left": boundary(x) } as CSSProperties} />
      ))}
    </div>
  );
}

function changed(a: LayoutItem, b: LayoutItem) {
  return a.i !== b.i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
}

const removalMs = 180;

interface CellProps {
  item: LayoutItem;
  index: number;
  editing: boolean;
  preview?: Preview;
  snapping?: "drag" | "resize";
  children: ReactNode;
}

// A drag reuses each stationary item's snapshot. Skip re-rendering those
// cells and hand off only the moving and displaced ones to the grid.
const GridCell = memo(function GridCell({ item, index, editing, preview, snapping, children }: CellProps) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const dragging = preview?.action === "drag";
  const style = position(item, preview?.span);
  if (dragging) {
    style.left = preview.left;
    style.top = preview.top;
  }
  // Retain just the previous visual until it fades. Release its hit area,
  // keyboard access and grid index the moment it leaves the live layout.
  return (
    <motion.div
      data-grid-index={present ? index : undefined}
      data-grid-snap={snapping}
      inert={!present}
      aria-hidden={!present}
      className={`react-grid-item ${preview ? dragging ? "react-draggable-dragging" : "resizing" : ""}`}
      style={style}
      initial={reduced ? false : { opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduced ? 1 : 0.955 }}
      transition={{ duration: reduced ? 0 : removalMs / 1000, ease: [0.3, 0, 0.35, 1] }}
    >
      {children}
      {editing && (["e", "s", "se"] as const).map((axis) => (
        <span key={axis} data-resize={axis} className={`react-resizable-handle react-resizable-handle-${axis}`} />
      ))}
    </motion.div>
  );
});

// Keep the free axis under the pointer. Pressing against a wall can take
// up half the gap, while the actual landing rectangle stays flush.
function resisted(value: number, cell: number, pitch: number, blocked: boolean) {
  if (!blocked) return value * pitch;
  const limit = gap / 2;
  return cell * pitch + limit * Math.tanh((value - cell) * pitch / limit);
}

// Use the headless grid engine. The interactive GridLayout mutates neighboring
// positions before onDrag runs and cannot roll back an intermediate collision.
export function BentoGrid({ layout, editing, children, onCommit }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const contraction = useRef<Animation | null>(null);
  const active = useRef<Gesture | null>(null);
  const [preview, show] = useState<Preview | null>(null);
  const [released, setReleased] = useState<{ id: string; kind: "drag" | "resize" }>();
  const [heldHeight, setHeldHeight] = useState(0);

  function start(event: PointerEvent<HTMLDivElement>) {
    const root = event.currentTarget;
    const node = event.target as Element;
    if (!editing || active.current || !event.isPrimary || event.button !== 0 || !root.contains(node)) return;
    const handle = node.closest<HTMLElement>(".bento-drag-handle, [data-resize]");
    const item = handle?.closest<HTMLElement>("[data-grid-index]");
    if (!handle || !item || node.closest(".bento-no-drag")) return;
    event.preventDefault();
    const index = Number(item.dataset.gridIndex);
    const rect = root.getBoundingClientRect();
    // Re-grabbing during contraction must not change the coordinate system
    // between pointerdown and pointerup, even for a click with no movement.
    const shrinking = contraction.current;
    if (shrinking && shrinking.playState !== "finished" && shrinking.playState !== "idle")
      setHeldHeight(rect.height);
    root.setPointerCapture(event.pointerId);
    setReleased(undefined);
    const action = (handle.dataset.resize ?? "drag") as Action;
    const view = root.closest<HTMLElement>(".petal-canvas");
    active.current = {
      action,
      scroll: view && action !== "e" ? gridScroll(view, rect.top, update) : undefined,
      stopHorizontal: view ? followHorizontal(view, () => update(0, true)) : undefined,
      pointer: event.pointerId, start: layout[index], snapshot: layout, index,
      ox: event.clientX - rect.left, oy: event.clientY - rect.top,
      clientX: event.clientX, clientY: event.clientY,
    };
  }

  function update(scrollBy = 0, horizontal = false) {
    const state = active.current;
    if (!state || !grid.current) return false;
    const { start, snapshot, index, action, clientX, clientY, scroll } = state;
    const rect = grid.current.getBoundingClientRect();
    const previous = scroll?.view.scrollTop ?? 0;
    if (scrollBy < 0 && !previous) return false;
    scrollBy = Math.max(-previous, scrollBy);
    const dx = clientX - rect.left - state.ox;
    const dy = clientY - rect.top - state.oy + scrollBy - (scroll?.follow ?? 0);
    if (!state.preview && !scrollBy && Math.hypot(dx, dy) < 3) return false;

    const step = (rect.width + gap) / columns;
    const x = Math.max(0, Math.min(columns - start.w, start.x + dx / step));
    const y = Math.max(0, start.y + dy / rowStep);
    const items = action === "drag"
      ? dragLayout(snapshot, start, x, y)
      : resizeLayout(snapshot, start, action, dx, dy, step);
    const slot = items[index];
    // A large wheel step may reach a neighbour or the minimum card size.
    // Scroll just the usable part so that the handle stays at the pointer.
    const blocked = dy - (slot.h - start.h) * rowStep;
    if (action !== "drag" && blocked * scrollBy > 0) {
      if (Math.abs(blocked) >= Math.abs(scrollBy)) return false;
      scrollBy -= blocked;
    }
    const wallX = items.some((other) =>
      other.y < slot.y + slot.h && other.y + other.h > slot.y &&
      (x < slot.x ? other.x + other.w === slot.x : other.x === slot.x + slot.w),
    );
    const wallY = items.some((other) =>
      other.x < slot.x + slot.w && other.x + other.w > slot.x &&
      (y < slot.y ? other.y + other.h === slot.y : other.y === slot.y + slot.h),
    );
    const top = resisted(y, slot.y, rowStep, wallY);
    const intended = previous + scrollBy - (scroll?.follow ?? 0);
    let offset = Math.max(0, intended);
    if (scroll) {
      // Reserve the page padding under a moving card. For a card taller
      // than the viewport, follow the grip instead of hiding it above us.
      const height = slot.h * rowStep - gap;
      const grip = state.oy - start.y * rowStep;
      const tail = action === "drag" && height > scroll.view.clientHeight ? grip + gap : height;
      // Spend the page gutters before giving up on showing a nearly full-height card.
      const excess = action === "drag" ? Math.max(0, tail - scroll.base) : 0;
      const headroom = Math.min(excess, scroll.inset);
      const foot = (action === "drag" ? top : slot.y * rowStep) + tail - (excess - headroom);
      // If a card begins partially clipped, bring the hidden part into view
      // over the first two rows of vertical travel. Leave sideways moves alone.
      const initialFoot = action === "drag" ? foot - top + start.y * rowStep : (start.y + start.h) * rowStep - gap;
      const hidden = Math.max(0, initialFoot - scroll.origin - scroll.base);
      const remaining = Math.max(0, 1 - Math.abs(dy) / (2 * rowStep));
      const upper = action === "drag" ? top + headroom : foot - gap;
      offset = Math.max(0, Math.min(Math.floor(upper),
        Math.max(offset, Math.ceil(foot - scroll.base - hidden * remaining ** 2))));
    }
    const next = {
      items, index, action,
      extent: scroll ? Math.ceil(scroll.base + offset) : undefined,
      left: resisted(x, slot.x, step, wallX),
      top,
      // Unblocked resizes can fall on a half-pixel boundary. Round the original
      // columns plus the pointer delta together to avoid a 1 px WebKit wobble
      // from serializing a fractional number of columns as a percentage.
      span: Number.isInteger(slot.w) ? undefined : `calc(${boundary(start.w)} + ${dx}px)`,
    };
    state.preview = next;
    if (action === "drag" && offset === previous && !horizontal) show(next);
    else {
      // Settle the new bounds before descendant ResizeObservers (including
      // React Flow) run, and before scrollTop could be clamped to the old end.
      flushSync(() => show(next));
      if (scroll && offset !== previous) scroll.view.scrollTop = offset;
    }
    if (scroll) scroll.follow = scroll.view.scrollTop - intended;
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const state = active.current;
    if (!state || event.pointerId !== state.pointer) return;
    const movement = event.clientY - state.clientY;
    state.clientX = event.clientX;
    state.clientY = event.clientY;
    if (update() && movement) state.scroll?.track(event.clientY, movement);
  }

  function end(restore: boolean) {
    const state = active.current;
    if (!state) return;
    active.current = null;
    setHeldHeight(0);
    state.scroll?.dispose();
    state.stopHorizontal?.(restore);
    if (restore && state.scroll) state.scroll.view.scrollTop = state.scroll.origin;
    if (grid.current?.hasPointerCapture(state.pointer)) grid.current.releasePointerCapture(state.pointer);
    show(null);
  }

  function cancel() {
    end(true);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const state = active.current;
    if (!state || event.pointerId !== state.pointer) return;
    move(event);
    end(false);
    if (!state.preview) return;
    setReleased({ id: state.start.i, kind: state.action === "drag" ? "drag" : "resize" });
    if (state.action !== "drag") {
      // Only ease a release. Cancelling must restore the snapshot immediately.
      const { i: id, x, y, w, h } = state.preview.items[state.index];
      const width = Math.round(w);
      const height = Math.round(h);
      if (width !== state.start.w || height !== state.start.h) {
        onCommit([{ id, x, y, w: width, h: height }]);
      }
      return;
    }
    const patches = state.preview.items.flatMap((item, index) => {
      const { i: id, x, y, w, h } = item;
      return changed(item, state.snapshot[index]) ? [{ id, x, y, w, h }] : [];
    });
    if (patches.length) onCommit(patches);
  }

  useLayoutEffect(() => {
    const state = active.current;
    if (state && (!editing || layout.length !== state.snapshot.length ||
      layout.some((item, index) => changed(item, state.snapshot[index])))) cancel();
  }, [layout, editing]);

  useLayoutEffect(() => {
    if (!editing) return;
    const escape = (event: KeyboardEvent) => {
      if (!active.current || event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    return () => {
      active.current?.scroll?.dispose();
      active.current?.stopHorizontal?.();
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
    };
  }, [editing]);

  const items = preview?.items ?? layout;
  const dragging = preview?.action === "drag";
  const height = Math.max(heldHeight, preview?.extent ?? 0, Math.max(bottom(items), bottom(layout)) * rowStep - gap);
  const previous = useRef({ height, count: layout.length, released, heldHeight });
  useLayoutEffect(() => {
    const node = grid.current;
    const old = previous.current;
    previous.current = { height, count: layout.length, released, heldHeight };
    if (!node) return;
    // Hold the scroll extent while the old card is fading. As the grid then
    // shrinks, the browser follows its bottom edge without moving other rows.
    const from = contraction.current?.playState === "running" ? node.offsetHeight : old.height;
    contraction.current?.cancel();
    const removal = layout.length < old.count;
    const drop = (released && released !== old.released) || (old.heldHeight && !heldHeight);
    if (!reduced && (removal || drop) && from > height) {
      const duration = removal ? 290 : Math.min(430, 130 + Math.sqrt(from - height) * 11);
      contraction.current = node.animate(
        [{ height: from + "px" }, { height: height + "px" }],
        { delay: removal ? removalMs : 0, duration, easing: "cubic-bezier(.3,0,.2,1)", fill: "backwards" },
      );
    }
  }, [height, layout.length, reduced, released, heldHeight]);

  return (
    <div
      ref={grid}
      className="react-grid-layout"
      data-dragging={dragging || undefined}
      style={{ height }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onLostPointerCapture={(e) => { if (active.current?.pointer === e.pointerId) cancel(); }}
      onPointerCancel={(e) => { if (active.current?.pointer === e.pointerId) cancel(); }}
    >
      <AnimatePresence initial={false} presenceAffectsLayout={false}>
        {items.map((item, index) => (
          <GridCell
            key={item.i}
            item={item}
            index={index}
            editing={editing}
            preview={preview?.index === index ? preview : undefined}
            snapping={released?.id === item.i ? released.kind : undefined}
          >
            {children[index]}
          </GridCell>
        ))}
      </AnimatePresence>
      {dragging && <div aria-hidden="true" className="react-grid-item react-grid-placeholder" style={position(items[preview.index])} />}
    </div>
  );
}
