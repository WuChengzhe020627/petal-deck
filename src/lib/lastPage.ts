import type { PageRecord, SpaceRecord } from "@/types/workspace";
import { firstPageId } from "./folders";

// Local navigation only. Never carry a previous machine's location in a vault.
const key = "petaldeck.lastPage.v1";

export function startupPage(spaces: SpaceRecord[], pages: PageRecord[]) {
  let saved: { spaceId?: string; pageId?: string } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch { /* An unavailable or corrupt preference must not block startup. */ }
  const space = spaces.find(s => s.id === saved?.spaceId);
  const spaceId = (space ?? spaces[0])?.id ?? "";
  const page = space && pages.find(p => p.id === saved?.pageId && p.spaceId === spaceId);
  return { spaceId, pageId: page?.id ?? firstPageId(pages, spaceId) };
}

export function rememberPage(spaceId: string, pageId: string) {
  try {
    localStorage.setItem(key, JSON.stringify({ spaceId, pageId }));
  } catch { /* The vault and its save queue are independent of this preference. */ }
}
