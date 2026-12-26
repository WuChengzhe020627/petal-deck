import type { FolderRecord, PageRecord, SpaceRecord } from "@/types/workspace";
import { MAX_FOLDER_DEPTH } from "./folders";
import type { PlanPage } from "./workspacePlan";

// A selection is the exact branch the user saw, from the root to the leaf.
// Never resolve it by display name or split existing names on a slash.
export type FolderTrail = Pick<FolderRecord, "id" | "name">[];

export function availableLevels(parent?: FolderTrail) {
  return Math.min(4, MAX_FOLDER_DEPTH - (parent?.length ?? 0));
}

export function validFolderPart(value: unknown): value is string {
  return typeof value === "string" && !!value && value.length <= 160 && value.trim() === value &&
    [...value].length <= 80 && !/[\p{Cc}\u2028\u2029/]/u.test(value);
}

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

export type Destination = Pick<PlanPage, "existingFolder" | "path">;

export function sameDestination(a: Destination, b: Destination) {
  return sameTrail(a.existingFolder, b.existingFolder) && a.path.length === b.path.length &&
    a.path.every((part, i) => part === b.path[i]);
}

// Once a local parent is picked, even the names of its planned descendants
// belong to the local destination and stay out of prompts and token estimates.
export function generationPath(page: Destination) {
  return page.existingFolder ? [] : page.path;
}

// Count unique prefixes before Apply, including shared intermediate folders.
export function newFolderCount(pages: Destination[]) {
  const prefixes = new Set<string>();
  for (const { existingFolder, path } of pages) {
    const parent = existingFolder?.at(-1)?.id ?? null;
    for (let i = 1; i <= path.length; i++) {
      prefixes.add(JSON.stringify([parent, ...path.slice(0, i)]));
    }
  }
  return prefixes.size;
}

export function pageLocationKey(page: Pick<PlanPage, "existingFolder" | "path" | "title">) {
  return JSON.stringify([page.existingFolder?.at(-1)?.id ?? null, ...page.path, page.title]);
}

export type PlacementIssue = "planFolderChanged" | "planFolderTaken" | "planTitleTaken" | "planTitleRepeated" |
  "planPathDepth" | "planPathInvalid";

// Build once per workspace snapshot, not on every keystroke in the brief.
export function placementIndex(space: SpaceRecord | undefined, pages: PageRecord[]) {
  const folders = new Map<string, FolderRecord>();
  const children = new Map<string | undefined, Set<string>>();
  const titles = new Map<string | undefined, Set<string>>();
  if (space) {
    for (const folder of space.folders ?? []) {
      folders.set(folder.id, folder);
      let names = children.get(folder.parentId);
      if (!names) children.set(folder.parentId, names = new Set());
      names.add(folder.name.trim());
    }
    for (const page of pages) {
      if (page.spaceId !== space.id) continue;
      let names = titles.get(page.folderId);
      if (!names) titles.set(page.folderId, names = new Set());
      names.add(page.title.trim());
    }
  }
  return { folders, children, titles };
}

export function branchMatches(trail: FolderTrail | undefined, folders: Map<string, FolderRecord>) {
  return !trail || trail.every(({ id, name }, i) => {
    const current = folders.get(id);
    return current?.name === name && current.parentId === trail[i - 1]?.id;
  });
}

export function destinationIssue(page: Destination & { title: string },
  { folders, children, titles }: ReturnType<typeof placementIndex>) {
  const parent = page.existingFolder?.at(-1)?.id;
  if (!branchMatches(page.existingFolder, folders)) return "planFolderChanged";
  if (page.path.length > availableLevels(page.existingFolder)) return "planPathDepth";
  if (!page.path.every(validFolderPart)) return "planPathInvalid";
  if (page.path.length && children.get(parent)?.has(page.path[0])) return "planFolderTaken";
  if (!page.path.length && titles.get(parent)?.has(page.title.trim())) return "planTitleTaken";
}

// Newly generated pages also need distinct titles in the same destination.
export function placementIssues(plan: { pages: Pick<PlanPage, "id" | "title" | "path" | "existingFolder">[] },
  index: ReturnType<typeof placementIndex>) {
  const issues = new Map<string, PlacementIssue>();
  const proposed = new Map<string, string>();
  for (const page of plan.pages) {
    const key = pageLocationKey(page);
    const other = proposed.get(key);
    if (other) {
      issues.set(other, "planTitleRepeated");
      issues.set(page.id, "planTitleRepeated");
    }
    proposed.set(key, page.id);
    const issue = destinationIssue(page, index);
    if (issue) issues.set(page.id, issue);
  }
  return issues;
}
