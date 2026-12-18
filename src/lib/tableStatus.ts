import type { TableStatusValue } from "@/types/workspace";

export const STATUS_VALUES: TableStatusValue[] = [
  "Active",
  "Ready",
  "Complete",
  "In Review",
  "Planned",
  "Paused",
];

export function tableStatus(value: string): TableStatusValue {
  return STATUS_VALUES.find((status) => status === value) ?? "Planned";
}
