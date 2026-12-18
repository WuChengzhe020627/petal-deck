import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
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
}

// Percentages are resolved by layout in the same frame as either rail.
// Round the two boundaries independently, just like react-grid-layout/core.
const boundary = (n: number) => `calc((100% + ${gap}px) * ${n} / ${columns})`;
const position = ({ x, y, w, h }: LayoutItem) => ({
  "--grid-left": boundary(x),
  "--grid-span": boundary(w),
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
  return (
    <div
      ref={grid}
      className="react-grid-layout petal-page-enter"
      data-dragging={dragging || undefined}
      style={{ height: Math.max(bottom(items), bottom(layout)) * rowStep - gap }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onLostPointerCapture={(e) => { if (active.current?.pointer === e.pointerId) cancel(); }}
      onPointerCancel={(e) => { if (active.current?.pointer === e.pointerId) cancel(); }}
    >
      {items.map((item, index) => {
        const current = preview?.index === index;
        const style = position(item);
        if (current && dragging) {
          style.left = preview.left;
          style.top = preview.top;
        }
        return (
          <div
            key={item.i}
            data-grid-index={index}
            data-resize-snap={releasedResize === item.i || undefined}
            className={`react-grid-item ${current ? dragging ? "react-draggable-dragging" : "resizing" : ""}`}
            style={style}
          >
            {children[index]}
            {editing && (["e", "s", "se"] as const).map((axis) => (
              <span key={axis} data-resize={axis} className={`react-resizable-handle react-resizable-handle-${axis}`} />
            ))}
          </div>
        );
      })}
      {dragging && <div aria-hidden="true" className="react-grid-item react-grid-placeholder" style={position(items[preview.index])} />}
    </div>
  );
}
