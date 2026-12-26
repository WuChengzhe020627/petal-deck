import { useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { surfaceEasing } from "@/lib/motion";
import type { TableCardData } from "@/types/workspace";

// Limit measurement to the viewport, even when a paste added many rows.
function positions(table: HTMLTableElement) {
  const view = table.parentElement!.getBoundingClientRect();
  const cells = new Map<HTMLTableCellElement, DOMRect>();
  for (const row of table.rows) {
    const box = row.getBoundingClientRect();
    if (box.bottom < view.top) continue;
    if (box.top > view.bottom) break;
    for (const cell of row.cells) {
      const rect = cell.getBoundingClientRect();
      if (rect.right > view.left && rect.left < view.right) cells.set(cell, rect);
    }
  }
  return cells;
}

// Keep a short-lived, non-interactive text image of deleted cells. The real
// data and all search targets disappear synchronously with confirmation.
function fadeRemoved(table: HTMLTableElement, cells: Map<HTMLTableCellElement, DOMRect>, removed: Set<HTMLTableCellElement>) {
  const view = table.parentElement!;
  const bounds = view.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("data-find-ignore", "");
  layer.inert = true;
  Object.assign(layer.style, {
    position: "absolute", pointerEvents: "none", overflow: "clip",
    top: view.scrollTop + "px", left: view.scrollLeft + "px",
    width: view.clientWidth + "px", height: view.clientHeight + "px",
  });
  for (const cell of removed) {
    const rect = cells.get(cell);
    if (!rect) continue;
    const field = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    const text = field?.value ?? cell.textContent;
    if (!text) continue;
    const label = document.createElement("span");
    label.textContent = text;
    const style = getComputedStyle(field ?? cell.firstElementChild ?? cell);
    Object.assign(label.style, {
      position: "absolute", display: "flex", alignItems: "center", overflow: "hidden",
      left: rect.x - bounds.x + "px", top: rect.y - bounds.y + "px",
      width: rect.width - 12 + "px", height: rect.height + "px",
      color: style.color, fontFamily: style.fontFamily, fontSize: style.fontSize,
      fontWeight: style.fontWeight, lineHeight: style.lineHeight, overflowWrap: "anywhere",
    });
    layer.append(label);
  }
  view.append(layer);
  const fade = layer.animate({ opacity: [0.75, 0] }, { duration: 130, easing: "ease-out", fill: "forwards" });
  fade.onfinish = fade.oncancel = () => layer.remove();
}

function horizontalShift(cell: Element, field: Element | undefined | null, left: number, right: number) {
  // Prefer a complete cell. If a manual width exceeds the viewport, reveal
  // the focused control instead of toggling between the two clipped edges.
  let rect = cell.getBoundingClientRect();
  if (field && rect.width > right - left) rect = field.getBoundingClientRect();
  return rect.width > right - left || rect.left < left
    ? rect.left - left : Math.max(0, rect.right - right);
}

function revealMatrixControl(view: HTMLElement, field: Element) {
  const cell = field.closest("th, td");
  if (!cell?.nextElementSibling) return;
  const left = view.getBoundingClientRect().left;
  const right = left + view.clientWidth - (cell.parentElement?.lastElementChild?.clientWidth ?? 0);
  const dx = horizontalShift(cell, field, left, right);
  if (Math.abs(dx) >= 1) view.scrollLeft += dx;
}

export function useMatrixMotion(data: TableCardData) {
  const table = useRef<HTMLTableElement>(null);
  const focusCell = useRef<({ column: number } | { row: number }) & { adjacent?: boolean }>(undefined);
  const addRowButton = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const previous = useRef<Map<HTMLTableCellElement, DOMRect>>(undefined);

  function capture(removed?: { row?: number; column?: number; cell?: { row: number; column: number } }) {
    const grid = table.current;
    if (!grid || reduced) return;
    const cells = positions(grid);
    previous.current = cells;
    for (const animation of grid.getAnimations({ subtree: true })) {
      if (animation.id === "matrix-move") animation.cancel();
    }
    if (removed) {
      const leaving = new Set<HTMLTableCellElement>();
      for (const cell of cells.keys()) {
        const row = cell.parentElement as HTMLTableRowElement;
        const column = data.columns[removed.cell?.column ?? removed.column ?? -1];
        const inColumn = !!column && cell.dataset.column === column.id;
        if (row.rowIndex === removed.row || (inColumn && (!removed.cell || row.rowIndex === removed.cell.row))) leaving.add(cell);
      }
      fadeRemoved(grid, cells, leaving);
    }
  }

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = undefined;
    const grid = table.current;
    const target = focusCell.current;
    if (!grid) {
      focusCell.current = undefined;
      return;
    }
    if (target) {
      const view = grid.parentElement!;
      const box = view.getBoundingClientRect();
      const column = "column" in target;
      const cells = column ? grid.tHead?.rows[0]?.cells : grid.tBodies[0]?.rows[target.row]?.cells;
      const controls = cells?.[cells.length - 1];
      const right = box.left + view.clientWidth - (controls?.offsetWidth ?? 0);
      // Keep the visible columns in place on a horizontally scrolled matrix.
      // After removing an item, return to a non-destructive action.
      const cell = column ? cells?.[target.column] : target.adjacent ? controls :
        Array.from(cells ?? []).find(el => el !== controls && el.getBoundingClientRect().left >= box.left - 1) ?? controls;
      const field = cell?.querySelector<HTMLElement>(target.adjacent || cell === controls ? "button[aria-expanded]" : "input, textarea, button");
      field?.focus({ preventScroll: true });
      focusCell.current = undefined;
      if (!column && !cells) addRowButton.current?.focus({ preventScroll: true });
      if (field instanceof HTMLInputElement) field.select();
      // Keep the new editor below the sticky header. Only move the table's
      // own scroller, even when this card is low on the page.
      if (cell) {
        const rect = (cell === controls && field ? field : cell).getBoundingClientRect();
        const top = box.top + (column ? 0 : grid.tHead?.offsetHeight ?? 0);
        const dx = cell === controls ? 0 : horizontalShift(cell, field, box.left, right);
        const dy = column ? 0 : Math.min(0, rect.top - top) + Math.max(0, rect.bottom - box.top - view.clientHeight);
        if (dx || dy) view.scrollBy({ left: dx, top: dy, behavior: reduced ? "instant" : "smooth" });
      }
    } else if (document.activeElement?.matches('[role="separator"]:focus-visible') && grid.contains(document.activeElement)) {
      revealMatrixControl(grid.parentElement!, document.activeElement);
    }
    if (!before || reduced) return;
    const after = positions(grid);
    for (const [cell, rect] of after) {
      const old = before.get(cell);
      if (!old) {
        cell.animate({ opacity: [0, 1] }, { duration: 180, easing: "ease-out" });
        continue;
      }
      const dx = old.x - rect.x;
      const dy = (old.y + old.height / 2) - (rect.y + rect.height / 2);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      cell.animate([
        { transform: `translate(${dx}px, ${dy}px)`, opacity: 1 },
        { opacity: 0.6, offset: 0.35 },
        { transform: "translate(0, 0)", opacity: 1 },
      ], { id: "matrix-move", duration: 245, easing: surfaceEasing });
    }
  }, [data, reduced]);

  function onFocus(event: React.FocusEvent<HTMLTableElement>) {
    // Structural edits handle their own scroll after the focus change.
    if (!focusCell.current && event.target.matches(":focus-visible")) {
      revealMatrixControl(event.currentTarget.parentElement!, event.target);
    }
  }

  return { table, capture, onFocus, focusCell, addRowButton };
}
