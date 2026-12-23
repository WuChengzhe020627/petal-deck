import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "framer-motion";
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
  preview?: Preview;
}

interface Preview {
  items: Layout;
  action: Action;
  index: number;
  left: number;
  top: number;
  span?: string;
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
  snapping: boolean;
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
      data-resize-snap={snapping || undefined}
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
  const [releasedResize, setReleasedResize] = useState<string | null>(null);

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
    root.setPointerCapture(event.pointerId);
    setReleasedResize(null);
    active.current = {
      action: (handle.dataset.resize ?? "drag") as Action,
      pointer: event.pointerId, start: layout[index], snapshot: layout, index,
      ox: event.clientX - rect.left, oy: event.clientY - rect.top,
      clientX: event.clientX, clientY: event.clientY,
    };
  }

  function update() {
    const state = active.current;
    if (!state || !grid.current) return;
    const { start, snapshot, index, action, clientX, clientY } = state;
    const rect = grid.current.getBoundingClientRect();
    const dx = clientX - rect.left - state.ox;
    const dy = clientY - rect.top - state.oy;
    if (!state.preview && Math.hypot(dx, dy) < 3) return;

    const step = (rect.width + gap) / columns;
    const x = Math.max(0, Math.min(columns - start.w, start.x + dx / step));
    const y = Math.max(0, start.y + dy / rowStep);
    const items = action === "drag"
      ? dragLayout(snapshot, start, x, y)
      : resizeLayout(snapshot, start, action, dx, dy, step);
    const slot = items[index];
    const wallX = items.some((other) =>
      other.y < slot.y + slot.h && other.y + other.h > slot.y &&
      (x < slot.x ? other.x + other.w === slot.x : other.x === slot.x + slot.w),
    );
    const wallY = items.some((other) =>
      other.x < slot.x + slot.w && other.x + other.w > slot.x &&
      (y < slot.y ? other.y + other.h === slot.y : other.y === slot.y + slot.h),
    );
    state.preview = {
      items, index, action,
      left: resisted(x, slot.x, step, wallX),
      top: resisted(y, slot.y, rowStep, wallY),
      // Unblocked resizes can fall on a half-pixel boundary. Round the original
      // columns plus the pointer delta together to avoid a 1 px WebKit wobble
      // from serializing a fractional number of columns as a percentage.
      span: Number.isInteger(slot.w) ? undefined : `calc(${boundary(start.w)} + ${dx}px)`,
    };
    show(state.preview);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const state = active.current;
    if (!state || event.pointerId !== state.pointer) return;
    state.clientX = event.clientX;
    state.clientY = event.clientY;
    update();
  }

  function cancel() {
    const state = active.current;
    if (!state) return;
    active.current = null;
    if (grid.current?.hasPointerCapture(state.pointer)) grid.current.releasePointerCapture(state.pointer);
    show(null);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const state = active.current;
    if (!state || event.pointerId !== state.pointer) return;
    move(event);
    cancel();
    if (!state.preview) return;
    if (state.action !== "drag") {
      // Only ease a release. Cancelling must restore the snapshot immediately.
      setReleasedResize(state.start.i);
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
    const viewport = grid.current?.closest(".petal-canvas");
    const escape = (event: KeyboardEvent) => {
      if (!active.current || event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    viewport?.addEventListener("scroll", update);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    return () => {
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
    };
  }, [editing]);

  const items = preview?.items ?? layout;
  const dragging = preview?.action === "drag";
  const height = Math.max(0, Math.max(bottom(items), bottom(layout)) * rowStep - gap);
  const previous = useRef({ height, count: layout.length });
  useLayoutEffect(() => {
    const node = grid.current;
    const old = previous.current;
    previous.current = { height, count: layout.length };
    if (!node) return;
    // Hold the scroll extent while the old card is fading. As the grid then
    // shrinks, the browser follows its bottom edge without moving other rows.
    const from = contraction.current?.playState === "running" ? node.offsetHeight : old.height;
    contraction.current?.cancel();
    if (!reduced && layout.length < old.count && from > height) {
      contraction.current = node.animate(
        [{ height: from + "px" }, { height: height + "px" }],
        { delay: removalMs, duration: 290, easing: "cubic-bezier(.3,0,.2,1)", fill: "backwards" },
      );
    }
  }, [height, layout.length, reduced]);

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
            snapping={releasedResize === item.i}
          >
            {children[index]}
          </GridCell>
        ))}
      </AnimatePresence>
      {dragging && <div aria-hidden="true" className="react-grid-item react-grid-placeholder" style={position(items[preview.index])} />}
    </div>
  );
}
