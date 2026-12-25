import type { FolderRecord, PageRecord, SpaceRecord } from "../types/workspace";

export const MAX_FOLDER_DEPTH = 64;

export function firstPageId(pages: PageRecord[], spaceId?: string) {
  let first: PageRecord | undefined;
  for (const page of pages) {
    if (page.spaceId === spaceId && (!first || page.orderIndex < first.orderIndex)) first = page;
  }
  return first?.id ?? "";
}

// Global order indices can interleave siblings with pages in other folders.
// Prefer the next visible sibling, then the previous one, before leaving a folder.
export function neighborPage(pages: PageRecord[], pageId: string) {
  const index = pages.findIndex(page => page.id === pageId);
  if (index < 0) return pages[0];
  const siblings = pages.filter(page => page.folderId === pages[index].folderId);
  const i = siblings.indexOf(pages[index]);
  return siblings[i + 1] ?? siblings[i - 1] ?? pages[index + 1] ?? pages[index - 1];
}

export function validFolders(folders: FolderRecord[], pages: PageRecord[]): boolean {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  if (byId.size !== folders.length) return false;
  for (const folder of folders) {
    if (!folder.id.trim() || !folder.name.trim()) return false;
    let parent = folder.parentId;
    for (let depth = 1; parent !== undefined; depth++) {
      const ancestor = byId.get(parent);
      if (!ancestor || depth >= MAX_FOLDER_DEPTH) return false;
      parent = ancestor.parentId;
    }
  }
  return pages.every(({ folderId }) => folderId === undefined || byId.has(folderId));
}

// Folder arrays are immutable snapshots. Reuse their lookup across pages,
// search keystrokes and citation renders without retaining closed spaces.
const folderMaps = new WeakMap<FolderRecord[], Map<string, FolderRecord>>();

export function folderPath(space: SpaceRecord, page: PageRecord): string[] {
  if (!page.folderId || page.spaceId !== space.id) return [];
  const { folders } = space;
  if (!folders?.length) return [];
  let byId = folderMaps.get(folders);
  if (!byId) {
    byId = new Map(folders.map((folder) => [folder.id, folder]));
    folderMaps.set(folders, byId);
  }
  const path: string[] = [];
  let folder = byId.get(page.folderId);
  while (folder && path.length < MAX_FOLDER_DEPTH) {
    path.push(folder.name);
    folder = folder.parentId ? byId.get(folder.parentId) : undefined;
  }
  return path.reverse();
}
