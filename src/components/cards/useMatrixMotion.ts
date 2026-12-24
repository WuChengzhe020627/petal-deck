import { useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";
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

export function useMatrixMotion(data: TableCardData) {
  const table = useRef<HTMLTableElement>(null);
  const reduced = useReducedMotion();
  const previous = useRef<Map<HTMLTableCellElement, DOMRect>>(undefined);

  function capture(removed?: { row?: number; column?: number }) {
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
        if (row.rowIndex === removed.row || cell.cellIndex === removed.column) leaving.add(cell);
      }
      fadeRemoved(grid, cells, leaving);
    }
  }

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = undefined;
    const grid = table.current;
    if (!grid || !before || reduced) return;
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

  return { table, capture };
}
