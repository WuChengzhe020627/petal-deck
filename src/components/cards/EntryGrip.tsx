import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { GripVertical } from "lucide-react";
import { useI18n } from "@/i18n";
import { surfaceEasing } from "@/lib/motion";
import { PetalTooltip } from "../ui/PetalTooltip";

type Move = (from: number, to: number) => void;

function rowsFor(handle: HTMLElement) {
  const current = handle.closest<HTMLElement>("li, tr")!;
  const rows = Array.from(current.parentElement!.querySelectorAll<HTMLElement>(":scope > :is(li, tr):not([inert]):has([data-entry-grip])"));
  return { current, rows, from: rows.indexOf(current) };
}

function visibleRows(view: HTMLElement, control: HTMLElement) {
  const box = view.getBoundingClientRect();
  const header = control.closest("table")?.tHead?.offsetHeight ?? 0;
  return { top: box.top + header, bottom: box.top + view.clientHeight, height: view.clientHeight - header };
}

// Read the painted position before changing DOM order. The residual distance
// is usually just a few pixels after a drag, or a whole row for a key move.
function settle(rows: HTMLElement[], reduced: boolean, change: () => void, focus?: HTMLElement) {
  const before = rows.map(row => row.getBoundingClientRect().top);
  for (const row of rows) {
    row.removeAttribute("data-moving");
    row.style.removeProperty("transition");
    row.style.removeProperty("translate");
    for (const animation of row.getAnimations()) {
      if (animation.id === "entry-order") animation.cancel();
    }
  }
  flushSync(change);
  if (focus?.isConnected) {
    focus.focus({ preventScroll: true });
    const view = focus.closest<HTMLElement>(".petal-scroll");
    if (view) {
      const box = visibleRows(view, focus);
      const grip = focus.getBoundingClientRect();
      view.scrollTop += Math.min(0, grip.top - box.top - 3) + Math.max(0, grip.bottom - box.bottom + 3);
    }
  }
  if (reduced) return;
  const delta = rows.map((row, i) => before[i] - row.getBoundingClientRect().top);
  rows.forEach((row, i) => {
    if (Math.abs(delta[i]) < 0.5) return;
    row.animate(
      [{ translate: "0 " + delta[i] + "px" }, { translate: "0 0" }],
      { id: "entry-order", duration: 220, easing: surfaceEasing },
    );
  });
}

export function nudgeEntry(control: HTMLElement, reduced: boolean, change: () => void) {
  const list = control.closest("li")?.parentElement;
  if (!list) return change();
  const rows = Array.from(list.querySelectorAll<HTMLLIElement>(":scope > li:not([inert])"));
  settle(rows, reduced, change, control);
}

// Only the dedicated grip captures a pointer. Text selection, entry editing
// and moving the containing card use independent gestures.
export function EntryGrip({ onMove, label }: { onMove: Move; label?: string }) {
  const { t } = useI18n();
  const reduced = !!useReducedMotion();
  const cancel = useRef<() => void>(undefined);
  const commit = useRef(onMove);
  useLayoutEffect(() => { commit.current = onMove; });
  useLayoutEffect(() => () => cancel.current?.(), []);

  function start(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || cancel.current) return;
    const handle = event.currentTarget;
    const { current, rows, from } = rowsFor(handle);
    const view = handle.closest<HTMLElement>(".petal-scroll");
    if (!view || from === -1 || rows.length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    handle.focus({ preventScroll: true });
    const pointer = event.pointerId;
    handle.setPointerCapture(pointer);
    for (const row of rows) {
      for (const animation of row.getAnimations()) {
        if (animation.id === "entry-order") animation.cancel();
      }
    }
    const rects = rows.map(row => row.getBoundingClientRect());
    const bounds = visibleRows(view, handle);
    const origin = view.scrollTop;
    const startY = event.clientY;
    let y = startY;
    let to = from;
    let dragging = false;
    let frame = 0;
    let time = 0;

    function preview() {
      const card = rects[from];
      const dy = Math.max(rects[0].top - card.top,
        Math.min(rects[rects.length - 1].bottom - card.bottom, y - startY + view!.scrollTop - origin));
      current.style.translate = "0 " + dy + "px";
      // Use the pointer's original row bands. A long expanded entry can be
      // several times taller than the row under its grip.
      const pointerY = y + view!.scrollTop - origin;
      let target = to;
      while (target + 1 < rows.length && pointerY >= rects[target].bottom) target++;
      while (target > 0 && pointerY < rects[target].top) target--;
      if (target === to) return;
      to = target;
      rows.forEach((row, i) => {
        if (i === from) return;
        const shift = i >= to && i < from ? card.height : i <= to && i > from ? -card.height : 0;
        row.style.translate = "0 " + shift + "px";
      });
    }

    function autoScroll(now: number) {
      frame = 0;
      const edge = Math.min(32, bounds.height / 4);
      const amount = Math.max(0, y - bounds.bottom + edge) - Math.max(0, bounds.top + edge - y);
      if (!amount) return;
      const prior = view!.scrollTop;
      const step = Math.min(40, now - time) * Math.min(1, Math.abs(amount) / edge) * .55;
      time = now;
      view!.scrollTop += Math.sign(amount) * Math.max(1, step);
      if (prior !== view!.scrollTop) {
        preview();
        frame = requestAnimationFrame(autoScroll);
      }
    }

    function move(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      y = e.clientY;
      if (!dragging) {
        if (Math.abs(y - startY) < 4) return;
        dragging = true;
        current.dataset.moving = "";
        for (const row of rows) {
          if (row !== current && !reduced) row.style.transition = "translate 190ms " + surfaceEasing;
        }
      }
      preview();
      if (!frame) {
        time = performance.now();
        frame = requestAnimationFrame(autoScroll);
      }
    }

    function end(save: boolean, unmount = false) {
      if (!cancel.current) return;
      cancel.current = undefined;
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("lostpointercapture", abort);
      handle.removeEventListener("pointercancel", abort);
      window.removeEventListener("blur", abort);
      window.removeEventListener("keydown", escape, true);
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      if (!dragging) return;
      const sameRows = unmount || !handle.isConnected ? [] : rowsFor(handle).rows;
      const valid = sameRows.length === rows.length && rows.every((row, i) => row === sameRows[i]);
      if (unmount || !valid) {
        rows.forEach(row => {
          row.removeAttribute("data-moving");
          row.style.removeProperty("transition");
          row.style.removeProperty("translate");
        });
        return;
      }
      if (!save) view!.scrollTop = origin;
      const moved = save && from !== to;
      settle(rows, reduced, () => { if (moved) commit.current(from, to); }, moved ? handle : undefined);
    }
    function up(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      move(e);
      end(true);
    }
    function abort() { end(false); }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.stopPropagation();
      e.preventDefault();
      abort();
    }
    cancel.current = () => end(false, true);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("lostpointercapture", abort);
    handle.addEventListener("pointercancel", abort);
    window.addEventListener("blur", abort);
    window.addEventListener("keydown", escape, true);
  }

  return (
    <PetalTooltip label={t("listCard.reorderHint")}>
      <button
        type="button"
        data-entry-grip=""
        aria-label={label ?? t("listCard.reorder")}
        aria-keyshortcuts="ArrowUp ArrowDown"
        onPointerDown={start}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (cancel.current) return;
          const handle = event.currentTarget;
          const { rows, from } = rowsFor(handle);
          const to = from + (event.key === "ArrowUp" ? -1 : 1);
          if (from < 0 || !rows[to]) return;
          settle(rows, reduced, () => onMove(from, to), handle);
        }}
        className="petal-entry-grip size-6 shrink-0 grid place-items-center rounded-full touch-none select-none text-(--ink-muted) hover:text-(--accent) hover:bg-(--accent-soft) transition-colors"
      >
        <GripVertical className="size-3.5" strokeWidth={1.5} />
      </button>
    </PetalTooltip>
  );
}
