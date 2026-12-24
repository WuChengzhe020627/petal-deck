import type { TableColumnDef, TableRowItem, TableStatusValue } from "@/types/workspace";

export const STATUS_VALUES: TableStatusValue[] = [
  "Active",
  "Ready",
  "Complete",
  "In Review",
  "Planned",
  "Paused",
];

// Only built-in labels are localized. A custom value named "Ready" is user text.
export function tableStatus(value: string, column?: TableColumnDef) {
  return column?.options ? undefined : STATUS_VALUES.find((status) => status === value);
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
