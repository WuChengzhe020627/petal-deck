import type { TableColumnDef, TableRowItem, TableStatusValue } from "@/types/workspace";
import { zhCN } from "@/i18n/zh-CN";

export const STATUS_VALUES: TableStatusValue[] = [
  "Active",
  "Ready",
  "Complete",
  "In Review",
  "Planned",
  "Paused",
];

// Tone indexes map to a fixed palette, never to CSS supplied by a file.
const tones = ["#29755D", "#B87528", "#8552A1", "#8F8289", "#B59CA5", "#4E779D", "#C2436B"];
const presetTone: Record<TableStatusValue, number> = {
  Active: 0, Ready: 1, Complete: 0, "In Review": 2, Planned: 3, Paused: 4,
};

// Only built-in labels are localized. A custom value named "Ready" is user text.
export function tableStatus(value: string, column?: TableColumnDef) {
  const labels = column?.options ? column.presetLabels ?? [] : STATUS_VALUES;
  const preset = labels.find(status => status === value && STATUS_VALUES.includes(status));
  // A custom choice can match a preset's translation in another locale.
  // Keep both visible values distinct, including in page and global search.
  if (preset && column?.options && optionIndex(column).has(zhCN.tableCard.statusOptions[preset]))
    return undefined;
  return preset;
}

export function showsDots(column: TableColumnDef) {
  if (column.showDots !== undefined) return column.showDots;
  if (!column.options) return column.kind === "status";
  // Older customized status columns had no separate display preference.
  const indexes = optionIndex(column);
  return STATUS_VALUES.filter(name => indexes.has(name)).length >= 2;
}

function tone(column: TableColumnDef, name: string, index: number) {
  const saved = column.dotTones?.[index];
  if (saved !== undefined) return saved % tones.length;
  const builtin = STATUS_VALUES.find(value => value === name);
  return builtin ? presetTone[builtin] : (Math.max(0, index) + 5) % tones.length;
}

export function dotColor(column: TableColumnDef, name: string) {
  return tones[tone(column, name, optionIndex(column).get(name) ?? -1)];
}

// Column definitions are immutable. Share a lookup across visible cells
// rather than scanning a long pasted vocabulary for every row.
const optionIndexes = new WeakMap<TableColumnDef, ReadonlyMap<string, number>>();
function optionIndex(column: TableColumnDef) {
  let index = optionIndexes.get(column);
  if (!index) {
    index = new Map(column.options?.map((value, i) => [value, i]));
    optionIndexes.set(column, index);
  }
  return index;
}

// Editing an option list must not change the style or translation of every
// other value. Rename carries the old color, but the new name is user text.
export function withOptions(column: TableColumnDef, options: string[], rename?: { from: string; to: string }) {
  const original = column.options ?? (column.kind === "status" ? STATUS_VALUES : []);
  const indexes = new Map(original.map((value, index) => [value, index]));
  const labels = column.options ? column.presetLabels ?? [] : column.kind === "status" ? STATUS_VALUES : [];
  const saved = options.map(value => {
    const previous = rename?.to === value ? rename.from : value;
    const old = indexes.get(previous);
    return old === undefined ? undefined : tone(column, previous, old);
  });
  const used = new Set(saved);
  // Spend unused tones first so adding a choice after Paused is distinct.
  const dotTones = saved.map((existing, i) => {
    if (existing !== undefined) return existing;
    const start = (i + 5) % tones.length;
    let next = start;
    while (used.has(next)) {
      next = (next + 1) % tones.length;
      if (next === start) break;
    }
    used.add(next);
    return next;
  });
  return {
    options,
    showDots: showsDots(column),
    presetLabels: labels.filter(value => options.includes(value) && value !== rename?.from),
    dotTones,
  };
}

// Keep pasted values and all existing cells when changing a column's type.
export function columnOptions(column: TableColumnDef, rows: TableRowItem[]) {
  const options = new Set(column.options ?? (column.kind === "status" ? STATUS_VALUES : []));
  for (const row of rows) {
    const value = row.cells[column.id];
    if (value?.trim()) options.add(value);
  }
  return [...options];
}
