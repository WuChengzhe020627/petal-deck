import { collides, type LayoutItem, type Layout } from "react-grid-layout/core";

export const columns = 12;
export const gap = 16;
const rowHeight = 4;
export const rowStep = rowHeight + gap;
const crossing = 0.6;

export type Action = "drag" | "e" | "s" | "se";
type Axis = "x" | "y";

// Append at the right edge of the last row only. A taller card starting
// higher up may still occupy that row. Never backfill a deliberate gap.
export function appendPosition(cards: Pick<LayoutItem, "x" | "y" | "w" | "h">[], width: number) {
  const y = cards.reduce((top, card) => Math.max(top, card.y), 0);
  let x = 0;
  let bottom = 0;
  for (const card of cards) {
    bottom = Math.max(bottom, card.y + card.h);
    if (card.y + card.h > y) x = Math.max(x, card.x + card.w);
  }
  return x + width <= columns ? { x, y } : { x: 0, y: bottom };
}

const size = { x: "w", y: "h" } as const;

interface Contact {
  obstacle: LayoutItem;
  axis: Axis;
  direction: 1 | -1;
  depth: number;
  edge: number;
  diagonal: boolean;
}

// Only consider sides facing the original rectangle. At a corner, the
// shallower penetration wins so a glancing diagonal can slide along a wall.
function contact(start: LayoutItem, pointer: { x: number; y: number }, obstacle: LayoutItem) {
  let best: Contact | undefined;
  for (const axis of ["x", "y"] as const) {
    const span = size[axis];
    const before = start[axis] + start[span] <= obstacle[axis];
    if (!before && start[axis] < obstacle[axis] + obstacle[span]) continue;
    const direction = before ? 1 : -1;
    const edge = before ? obstacle[axis] - start[span] : obstacle[axis] + obstacle[span];
    const depth = direction * (pointer[axis] - edge) / obstacle[span];
    const diagonal = !!best;
    if (!best || depth < best.depth) best = { obstacle, axis, direction, depth, edge, diagonal };
    else best.diagonal = true;
  }
  return best;
}

// Resolve only the chain touched by an insertion. A gap below the chain
// absorbs the displacement. Nothing is ever compacted toward the top.
function insert(layout: Layout, target: LayoutItem, hit: Contact): Layout {
  const { obstacle, axis, direction } = hit;
  const span = size[axis];
  const anchor = direction === 1
    ? obstacle[axis] + obstacle[span] - target[span]
    : obstacle[axis];
  // Once the leading edge has passed the entire neighbor, keep following
  // the pointer instead of snapping backwards to an earlier row.
  if (hit.depth <= 1) target = { ...target, [axis]: anchor };

  const opposite = {
    ...obstacle,
    [axis]: direction === 1 ? target[axis] - obstacle[span] : target[axis] + target[span],
  };
  const free = (item: LayoutItem) =>
    item.x >= 0 && item.y >= 0 && item.x + item.w <= columns &&
    layout.every((other) => other.i === target.i || other.i === obstacle.i || !collides(item, other));
  if (free(target) && free(opposite)) {
    return layout.map((item) =>
      item.i === target.i ? target : item.i === obstacle.i ? opposite : item,
    );
  }

  // Different sizes or several neighbors may leave no room for a direct swap.
  // Fall back to forward placement with a per-column floor, in original order.
  const floor = Array<number>(columns).fill(0);
  const moved = new Map([[target.i, target]]);
  for (const item of [...layout].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (item.i === target.i) continue;
    let y = Math.max(item.y, ...floor.slice(item.x, item.x + item.w));
    if (collides({ ...item, y }, target)) y = target.y + target.h;
    if (item.y !== y) moved.set(item.i, { ...item, y });
    floor.fill(y + item.h, item.x, item.x + item.w);
  }
  return layout.map((item) => moved.get(item.i) ?? item);
}

export function dragLayout(layout: Layout, start: LayoutItem, x: number, y: number): Layout {
  const pointer = { x, y };
  const target = { ...start, x: Math.round(x), y: Math.round(y) };
  // Each shallow projection moves one coordinate strictly toward the
  // snapshot. Recheck at the projected position before displacing anyone.
  for (;;) {
    let first: Contact | undefined;
    for (const item of layout) {
      if (!collides(item, target)) continue;
      const hit = contact(start, pointer, item);
      if (!hit) continue;
      // When sliding along a shared edge, resolve the facing wall before
      // its corner. Otherwise each column seam would catch the moving card.
      if (first && first.depth < crossing && hit.depth < crossing && hit.diagonal !== first.diagonal) {
        if (!hit.diagonal) first = hit;
      } else if (!first || hit.depth < first.depth) first = hit;
    }
    if (!first) return layout.map((item) => item.i === start.i ? target : item);
    if (first.depth >= crossing) return insert(layout, target, first);
    target[first.axis] = first.edge;
    pointer[first.axis] = first.edge;
  }
}

// Follow the pointer between grid lines. The closest clear rectangle ends
// either at the pointer or at a neighbor's (whole-column) edge.
export function resizeLayout(
  layout: Layout, start: LayoutItem, action: Exclude<Action, "drag">,
  dx: number, dy: number, columnStep: number,
): Layout {
  const wantedW = action === "s" ? start.w
    : Math.min(columns - start.x, Math.max(start.minW ?? 1, start.w + dx / columnStep));
  const wantedH = action === "e" ? start.h : Math.max(start.minH ?? 1, start.h + dy / rowStep);
  let best = start;
  let distance = Infinity;
  // A corner pulled outward must never shrink along the other axis.
  const minW = Math.min(start.w, wantedW);
  const minH = Math.min(start.h, wantedH);
  for (let w = wantedW; w >= minW; w = Math.ceil(w) - 1) {
    let h = wantedH;
    for (const item of layout) {
      if (collides(item, { ...start, w, h })) h = item.y - start.y;
    }
    if (h < minH) continue;
    const error = ((w - wantedW) * columnStep) ** 2 + ((h - wantedH) * rowStep) ** 2;
    if (error < distance) {
      distance = error;
      best = { ...start, w, h };
    }
  }
  return layout.map((item) => item.i === start.i ? best : item);
}
