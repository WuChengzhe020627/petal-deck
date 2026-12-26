import { invoke } from "@tauri-apps/api/core";
import type { PageRecord } from "@/types/workspace";

export interface PageGroups {
  indexed: number[];
  groups: number[][];
}

type Page = Pick<PageRecord, "id" | "createdAt">;

// Only integer ordinals from this exact selection can cross into the prompt.
// Keep local coverage separate. Never spread IPC objects into a chat request.
function ordinals(values: unknown, count: number) {
  if (!Array.isArray(values) || values.length > count) throw new Error();
  const seen = new Set<number>();
  for (const n of values) {
    if (!Number.isInteger(n) || n < 1 || n > count || seen.has(n)) throw new Error();
    seen.add(n);
  }
  return [...seen];
}

export function checkedGroups(groups: unknown, count: number) {
  if (!Array.isArray(groups) || groups.length > count / 2) throw new Error();
  const rows = Array.from(groups, g => ordinals(g, count));
  if (rows.some(group => group.length < 2)) throw new Error();
  ordinals(rows.flat(), count);
  return rows;
}

export async function cachedPageGroups(spaceId: string, model: string, selection: Page[]): Promise<PageGroups> {
  const pages = selection.map(({ id, createdAt }) => ({ id, createdAt }));
  const response = await invoke<PageGroups>("page_groups", { spaceId, model, pages });
  const indexed = ordinals(response.indexed, pages.length);
  const groups = checkedGroups(response.groups, pages.length);
  if (groups.some(row => row.some(n => !indexed.includes(n)))) throw new Error();
  return { indexed, groups };
}
