import { MAX_FOLDER_DEPTH } from "@/lib/folders";
import type { FolderRecord, PageRecord } from "@/types/workspace";

export interface PageNode {
  kind: "page" | "folder";
  id: string;
  key: string;
  label: string;
  path: FolderRecord[];
  height: number;
  before?: string;
  after?: string;
}

// Retain one stable React key when a page (or an entire branch) moves.
// Sibling order comes from the snapshots, never from the expanded subset.
export function orderedTree(folders: FolderRecord[], pages: PageRecord[]) {
  function group<T>(items: T[], parentId: (item: T) => string | undefined) {
    const groups = new Map<string | undefined, T[]>();
    for (const item of items) {
      const key = parentId(item);
      const siblings = groups.get(key);
      if (siblings) siblings.push(item);
      else groups.set(key, [item]);
    }
    return groups;
  }
  const children = group(folders, folder => folder.parentId);
  const entries = group(pages, page => page.folderId);
  const rows: PageNode[] = [];
  function visit(path: FolderRecord[]): number {
    const parent = path.at(-1)?.id;
    let height = 0;
    const nested = children.get(parent) ?? [];
    nested.forEach((folder, index) => {
      const node: PageNode = {
        kind: "folder", id: folder.id, key: "folder:" + folder.id, label: folder.name,
        path, height: 1, before: nested[index - 1]?.id, after: nested[index + 1]?.id,
      };
      rows.push(node);
      node.height += visit([...path, folder]);
      height = Math.max(height, node.height);
    });
    const leaves = entries.get(parent) ?? [];
    leaves.forEach((page, index) => rows.push({
      kind: "page", id: page.id, key: "page:" + page.id, label: page.title,
      path, height: 0, before: leaves[index - 1]?.id, after: leaves[index + 1]?.id,
    }));
    return height;
  }
  visit([]);
  return rows;
}

export function canNest(item: PageNode, target: PageNode) {
  return target.kind === "folder" && target.id !== item.path.at(-1)?.id &&
    (item.kind === "page" || (item.id !== target.id &&
      target.path.length + 1 + item.height <= MAX_FOLDER_DEPTH &&
      !target.path.some(folder => folder.id === item.id)));
}

export function relocate<T extends { id: string }>(
  items: T[], id: string, patch: Partial<T>, anchor?: string, after = false,
) {
  const next = items.slice();
  const index = next.findIndex(item => item.id === id);
  if (index < 0) return items;
  const [moved] = next.splice(index, 1);
  const target = anchor ? next.findIndex(item => item.id === anchor) : next.length;
  if (target < 0) return items;
  next.splice(target + Number(after), 0, { ...moved, ...patch });
  return next;
}

export function dissolve(folders: FolderRecord[], pages: PageRecord[], id: string) {
  const parentId = folders.find(folder => folder.id === id)?.parentId;
  const promoted = folders.filter(folder => folder.parentId === id)
    .map(folder => ({ ...folder, parentId }));
  return {
    folders: folders.filter(folder => folder.parentId !== id)
      .flatMap(folder => folder.id === id ? promoted : [folder]),
    pages: pages.map(page => page.folderId === id ? { ...page, folderId: parentId } : page),
  };
}
