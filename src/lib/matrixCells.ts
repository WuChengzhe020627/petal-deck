import type { TableCardData, TableColumnDef, TableRowItem } from "@/types/workspace";

// Remove a reset width entirely. Keeping an own key with undefined would
// make the in-memory card differ from a serialized Lumen baseline.
export function patchColumn(column: TableColumnDef, patch: Partial<TableColumnDef>) {
  const next = { ...column, ...patch };
  if (next.width === undefined) delete next.width;
  return next;
}

// Never infer a span from an absolute row number. Moving, deleting or
// inserting a row must not swallow a neighbour's value.
function group(row: TableRowItem | undefined, column: string) {
  const key = row?.mergeKeys?.[column];
  return typeof key === "string" && key ? key : undefined;
}

export function spanAt(rows: TableRowItem[], start: number, column: string) {
  const key = group(rows[start], column);
  if (!key) return 1;
  if (group(rows[start - 1], column) === key) return 0;
  let end = start + 1;
  while (group(rows[end], column) === key) end++;
  return end - start;
}

function setGroup(row: TableRowItem, column: string, key?: string) {
  const mergeKeys = { ...row.mergeKeys };
  if (key) mergeKeys[column] = key;
  else delete mergeKeys[column];
  const copy: TableRowItem = { ...row, mergeKeys };
  if (!Object.keys(mergeKeys).length) delete copy.mergeKeys;
  return copy;
}

export function changeSpan(rows: TableRowItem[], start: number, column: string, direction: -1 | 0 | 1) {
  const size = spanAt(rows, start, column);
  if (!rows[start] || !size) return rows;
  let end = start + size;
  if (direction > 0 && end < rows.length) end += spanAt(rows, end, column);
  if (direction < 0 && start > 0) {
    do { start--; } while (!spanAt(rows, start, column));
  }
  const key = direction ? crypto.randomUUID() : undefined;
  return rows.map((row, i) => i >= start && i < end ? setGroup(row, column, key) : row);
}

// Merge equal labels visually. Keep every different value in reading order,
// editable independently. Splitting never requires reconstructing cell data.
export function valueGroups(rows: TableRowItem[], start: number, size: number, column: string) {
  if (size === 1) return [[start]];
  const values = new Map<string, number[]>();
  for (let i = start; i < start + size; i++) {
    const value = rows[i].cells[column];
    if (!value) continue;
    const indices = values.get(value);
    if (indices) indices.push(i);
    else values.set(value, [i]);
  }
  return values.size ? [...values.values()] : [[start]];
}

export function insertMatrixRow(data: TableCardData, index: number) {
  const { rows } = data;
  const row: TableRowItem = { id: `row-${crypto.randomUUID()}`, cells: {} };
  for (const col of data.columns) {
    const key = group(rows[index], col.id);
    const inside = key && key === group(rows[index - 1], col.id);
    if (inside) row.mergeKeys = { ...row.mergeKeys, [col.id]: key };
    row.cells[col.id] = !inside && col.kind === "status" && !col.options ? "Planned" : "";
  }
  return [...rows.slice(0, index), row, ...rows.slice(index)];
}

export function removeMatrixColumn(row: TableRowItem, column: string) {
  const cells = { ...row.cells };
  delete cells[column];
  return { ...(row.mergeKeys ? setGroup(row, column) : row), cells };
}

// Removing a row with the sole label of a multi-row theme should leave
// that theme on the remaining blank member. Other columns remain independent.
export function removeMatrixRow(rows: TableRowItem[], index: number) {
  const next = rows.slice();
  const removed = rows[index];
  for (const column of Object.keys(removed.mergeKeys ?? {})) {
    const key = group(removed, column);
    if (!key || !removed.cells[column]) continue;
    let start = index;
    let end = index;
    while (group(rows[start - 1], column) === key) start--;
    while (group(rows[end + 1], column) === key) end++;
    if (end === start || rows.slice(start, end + 1).some(row => row !== removed && row.cells[column])) continue;
    const target = start === index ? start + 1 : start;
    const row = next[target];
    next[target] = { ...row, cells: { ...row.cells, [column]: removed.cells[column] } };
  }
  next.splice(index, 1);
  return next;
}
