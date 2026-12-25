import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as DocNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import {
  CellSelection, TableMap, addColumnAfter, addColumnBefore, addRowAfter, addRowBefore,
  deleteColumn, deleteRow, isInTable, mergeCells, selectedRect, splitCell, type TableRect,
} from "@tiptap/pm/tables";
import { surfaceEasing } from "@/lib/motion";

export const tableActions = {
  above: addRowBefore,
  below: addRowAfter,
  left: addColumnBefore,
  right: addColumnAfter,
  removeRow: deleteRow,
  removeColumn: deleteColumn,
};

export type TableAction = keyof typeof tableActions | "mergeDown" | "mergeRight" | "mergeRange" | "split" | "reset";

function at(rect: TableRect, row = rect.top, col = rect.left) {
  return rect.tableStart + rect.map.map[row * rect.map.width + col];
}

// A one-click merge may extend an existing group, but must never reach into
// a neighbouring group or swallow a table header by surprise.
function mergeTarget(state: EditorState, rect: TableRect, action: TableAction) {
  let target = state;
  if (action !== "mergeRange") {
    const down = action === "mergeDown";
    const row = down ? rect.bottom : rect.top;
    const col = down ? rect.left : rect.right;
    if (row >= rect.map.height || col >= rect.map.width) return;
    const pos = at(rect, row, col);
    const adjacent = rect.map.findCell(pos - rect.tableStart);
    if (down ? adjacent.left !== rect.left || adjacent.right !== rect.right
      : adjacent.top !== rect.top || adjacent.bottom !== rect.bottom) return;
    target = state.apply(state.tr.setSelection(CellSelection.create(state.doc, at(rect), pos)));
  }
  if (!mergeCells(target)) return;
  const area = selectedRect(target);
  const cell = state.doc.nodeAt(at(area));
  if (area.right - area.left > 32 || area.bottom - area.top > 512 ||
    area.map.cellsInRect(area).some(pos => area.table.nodeAt(pos)?.type !== cell?.type)) return;
  return target;
}

function groups(cell: DocNode) {
  const { colspan, rowspan, parts } = cell.attrs;
  const size = colspan * rowspan;
  if (parts?.length === size && parts.reduce((a: number, b: number) => a + b, 0) === cell.childCount)
    return parts as number[];
  const counts: number[] = Array(size).fill(0);
  const first = cell.firstChild;
  if (!(cell.childCount === 1 && first?.isTextblock && !first.childCount)) counts[0] = cell.childCount;
  return counts;
}

function merge(state: EditorState, dispatch: (tr: Transaction) => void) {
  const rect = selectedRect(state);
  const width = rect.right - rect.left;
  const blocks = Array.from({ length: width * (rect.bottom - rect.top) }, (): DocNode[] => []);
  const widths = Array<number>(width).fill(0);
  // Joining two vertical spans would otherwise append the entire left span
  // before the right one. Store visible blocks in logical row-major order.
  for (const pos of rect.map.cellsInRect(rect)) {
    const cell = rect.table.nodeAt(pos)!;
    const bounds = rect.map.findCell(pos);
    const start = bounds.left - rect.left;
    if (cell.attrs.colwidth && bounds.top === rect.top)
      widths.splice(start, cell.attrs.colspan, ...cell.attrs.colwidth);
    let offset = 0;
    groups(cell).forEach((n, i) => {
      const row = bounds.top - rect.top + Math.floor(i / cell.attrs.colspan);
      blocks[row * width + start + i % cell.attrs.colspan] = cell.content.content.slice(offset, offset + n);
      offset += n;
    });
  }
  mergeCells(state, tr => {
    const pos = at(rect);
    const merged = tr.doc.nodeAt(pos)!;
    const content = blocks.flat();
    const parts = blocks.map(nodes => nodes.length);
    if (content.length) tr.replaceWith(pos + 1, pos + merged.nodeSize - 1, content);
    tr.setNodeMarkup(pos, null, { ...merged.attrs, parts, colwidth: widths.some(Boolean) ? widths : null });
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
    dispatch(tr);
  });
}

function split(state: EditorState, rect: TableRect, dispatch: (tr: Transaction) => void) {
  const original = state.doc.nodeAt(at(rect))!;
  const counts = groups(original);
  splitCell(state, tr => {
    const table = tr.doc.nodeAt(rect.tableStart - 1)!;
    const map = TableMap.get(table);
    let end = original.childCount;
    for (let i = counts.length - 1; i >= 0; i--) {
      const row = rect.top + Math.floor(i / original.attrs.colspan);
      const col = rect.left + i % original.attrs.colspan;
      const pos = rect.tableStart + map.map[row * map.width + col];
      const cell = tr.doc.nodeAt(pos)!;
      const attrs = { ...cell.attrs, parts: null };
      const nodes = original.content.content.slice(end - counts[i], end);
      end -= counts[i];
      const restored = nodes.length ? cell.type.create(attrs, nodes) : cell.type.createAndFill(attrs)!;
      tr.replaceWith(pos, pos + cell.nodeSize, restored);
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(at(rect) + 1)));
    dispatch(tr);
  });
}

export function enabledActions(state: EditorState) {
  if (!isInTable(state)) return;
  const rect = selectedRect(state);
  const range = state.selection instanceof CellSelection &&
    state.selection.$anchorCell.pos !== state.selection.$headCell.pos;
  return {
    mergeDown: !range && !!mergeTarget(state, rect, "mergeDown"),
    mergeRight: !range && !!mergeTarget(state, rect, "mergeRight"),
    mergeRange: range && !!mergeTarget(state, rect, "mergeRange"),
    split: splitCell(state),
    above: rect.map.height < 512,
    below: rect.map.height < 512,
    left: rect.map.width < 32,
    right: rect.map.width < 32,
    reset: rect.table.firstChild?.content.content.some(node => node.attrs.colwidth) ?? false,
    removeRow: rect.bottom - rect.top < rect.map.height,
    removeColumn: rect.right - rect.left < rect.map.width,
  };
}

// Native row/column commands update spans, but they cannot know where a
// new blank belongs in the block counts used by Split. Map every surviving
// slot back to its old coordinates before committing the structural edit.
function remapParts(tr: Transaction, rect: TableRect, action: keyof typeof tableActions) {
  const vertical = action === "above" || action === "below" || action === "removeRow";
  const table = tr.doc.nodeAt(rect.tableStart - 1)!;
  const map = TableMap.get(table);
  const start = vertical ? (action === "below" ? rect.bottom : rect.top)
    : (action === "right" ? rect.right : rect.left);
  const delta = vertical ? map.height - rect.map.height : map.width - rect.map.width;
  const prior = (index: number) => index < start ? index : index < start + delta ? -1 : index - delta;
  for (const pos of new Set(map.map)) {
    const cell = table.nodeAt(pos)!;
    const { parts, colspan, rowspan } = cell.attrs;
    if (!parts || parts.length === colspan * rowspan) continue;
    const area = map.findCell(pos);
    const next: number[] = [];
    for (let row = area.top; row < area.bottom; row++) {
      for (let col = area.left; col < area.right; col++) {
        const y = vertical ? prior(row) : row;
        const x = vertical ? col : prior(col);
        if (y < 0 || x < 0) {
          next.push(0);
          continue;
        }
        const old = rect.map.findCell(rect.map.map[y * rect.map.width + x]);
        next.push(parts[(y - old.top) * (old.right - old.left) + x - old.left] ?? 0);
      }
    }
    // If a removed slot had content, keep all surviving rich text together.
    const valid = next.length > 1 && next.reduce((a, b) => a + b, 0) === cell.childCount;
    tr.setNodeMarkup(rect.tableStart + pos, null, { ...cell.attrs, parts: valid ? next : null });
  }
}

export function runTableAction(editor: Editor, action: TableAction, reduced: boolean) {
  const { state, view } = editor;
  if (!view.editable || view.composing || !enabledActions(state)?.[action]) return;
  const rect = selectedRect(state);
  const table = view.nodeDOM(rect.tableStart - 1) as HTMLElement | null;
  const before = new Map<Element, DOMRect>();
  if (!reduced && table && rect.map.map.length <= 512) {
    for (const cell of table.querySelectorAll("td,th")) before.set(cell, cell.getBoundingClientRect());
  }
  const dispatch = (tr: Transaction) => {
    view.dispatch(closeHistory(tr).scrollIntoView());
    view.dispatch(closeHistory(view.state.tr));
    view.focus();
  };
  if (action === "split") split(state, rect, dispatch);
  else if (action === "mergeDown" || action === "mergeRight" || action === "mergeRange") {
    const target = mergeTarget(state, rect, action);
    if (target) merge(target, dispatch);
  } else if (action === "reset") {
    const tr = state.tr;
    for (const pos of new Set(rect.map.map)) {
      const cell = rect.table.nodeAt(pos)!;
      if (cell.attrs.colwidth) tr.setNodeMarkup(rect.tableStart + pos, null, { ...cell.attrs, colwidth: null });
    }
    dispatch(tr);
  } else tableActions[action](state, tr => {
    remapParts(tr, rect, action);
    dispatch(tr);
  });
  if (reduced || !table) return;
  const timing = { id: "note-table-edit", duration: 200, easing: surfaceEasing };
  if (!before.size) {
    table.animate({ opacity: [0.72, 1] }, timing);
    return;
  }
  for (const cell of table.querySelectorAll("td,th")) {
    const prev = before.get(cell);
    const next = cell.getBoundingClientRect();
    const dx = prev ? prev.left - next.left : 0;
    const dy = prev ? prev.top - next.top : 5;
    if (prev && !dx && !dy && next.width === prev.width && next.height === prev.height) continue;
    cell.animate([{ translate: dx + "px " + dy + "px", opacity: prev ? 0.85 : 0.2 },
      { translate: "0 0", opacity: 1 }], timing);
  }
}
