import type { FolderRecord, PageRecord, SpaceRecord } from "@/types/workspace";
import { MAX_FOLDER_DEPTH } from "./folders";
import type { PlanPage, WorkspacePlan } from "./workspacePlan";

// A selection is the exact branch the user saw, from the root to the leaf.
// Never resolve it by display name or split existing names on a slash.
export type FolderTrail = Pick<FolderRecord, "id" | "name">[];

export function validTrail(value: unknown): value is FolderTrail {
  if (!Array.isArray(value) || !value.length || value.length > MAX_FOLDER_DEPTH) return false;
  const ids = new Set<string>();
  for (const part of value) {
    if (!part || typeof part !== "object" || Array.isArray(part) ||
        Object.keys(part).length !== 2 || typeof part.id !== "string" || typeof part.name !== "string" ||
        !part.id.trim() || !part.name.trim() || part.id.includes("\0") || part.name.includes("\0") ||
        ids.has(part.id)) return false;
    ids.add(part.id);
  }
  return true;
}

export function sameTrail(a?: FolderTrail, b?: FolderTrail) {
  return a === b || (!!a && !!b && a.length === b.length &&
    a.every((part, i) => part.id === b[i].id && part.name === b[i].name));
}

export function pageLocationKey(page: Pick<PlanPage, "existingFolder" | "path" | "title">) {
  return JSON.stringify([page.existingFolder?.at(-1)?.id ?? null, ...page.path, page.title]);
}

export type PlacementIssue = "planFolderChanged" | "planFolderTaken" | "planTitleTaken" | "planTitleRepeated";

// Build once per workspace snapshot, not on every keystroke in the brief.
export function placementIndex(space: SpaceRecord | undefined, pages: PageRecord[]) {
  const folders = new Map<string, FolderRecord>();
  const roots = new Set<string>();
  const titles = new Map<string | undefined, Set<string>>();
  if (space) {
    for (const folder of space.folders ?? []) {
      folders.set(folder.id, folder);
      if (!folder.parentId) roots.add(folder.name.trim());
    }
    for (const page of pages) {
      if (page.spaceId !== space.id) continue;
      let names = titles.get(page.folderId);
      if (!names) titles.set(page.folderId, names = new Set());
      names.add(page.title.trim());
    }
  }
  return { folders, roots, titles };
}

// Also used while editing an incomplete draft, so the user can fix the
// offending page before any billable generation request.
export function placementIssues(plan: WorkspacePlan, { folders, roots, titles }: ReturnType<typeof placementIndex>) {
  const issues = new Map<string, PlacementIssue>();
  const proposed = new Map<string, string>();
  for (const page of plan.pages) {
    const key = pageLocationKey(page);
    const other = proposed.get(key);
    if (other && page.title) {
      issues.set(other, "planTitleRepeated");
      issues.set(page.id, "planTitleRepeated");
    }
    proposed.set(key, page.id);
    if (page.existingFolder?.some(({ id, name }, i, trail) => {
      const current = folders.get(id);
      return !current || current.name !== name || current.parentId !== trail[i - 1]?.id;
    })) {
      issues.set(page.id, "planFolderChanged");
    } else if (page.path.length && roots.has(page.path[0])) {
      issues.set(page.id, "planFolderTaken");
    } else if (!page.path.length && titles.get(page.existingFolder?.at(-1)?.id)?.has(page.title)) {
      issues.set(page.id, "planTitleTaken");
    }
  }
  return issues;
}
