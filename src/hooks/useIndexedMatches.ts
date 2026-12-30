import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/platform";
import type { SaveQueue } from "@/lib/saveQueue";
import { findInAsset, type AssetSnippet } from "@/lib/assetSearch";
import { searchWords, type SearchRanks } from "@/lib/workspaceSearch";
import type { CardRecord, MediaCardData } from "@/types/workspace";

// The current page and unsaved edits are searchable immediately. Once SQLite
// responds, use its candidates and BM25 order for cross-page content matches.
export function useIndexedMatches(term: string, cards: CardRecord[], saves: SaveQueue, pageId: string) {
  const native = isTauriRuntime();
  const previousTerm = useRef("");
  const [last, setLast] = useState<{
    term: string;
    pageId: string;
    cards: CardRecord[];
    ranks?: SearchRanks;
    files: Map<string, AssetSnippet>;
    pending: boolean;
  }>();
  useEffect(() => {
    // WorkspaceSearch has already coalesced keystrokes. Only debounce
    // subsequent edits to cards while the same search stays active.
    const delay = previousTerm.current === term ? (native ? 90 : 40) : 0;
    previousTerm.current = term;
    if (!term) {
      setLast(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      const words = searchWords(term.toLowerCase());
      let ranks: SearchRanks | undefined;
      if (native) {
        try {
          await saves.flush();
          if (signal.aborted) return;
          const result = await invoke<string[] | { ids: string[]; exactCount: number }>(
            "search_cards", { query: term, includeExactCount: !!words.length },
          );
          const { ids, exactCount } = Array.isArray(result)
            ? { ids: result, exactCount: result.length } : result;
          ranks = new Map(ids.map((id, order) => [id, { order, exact: order < exactCount }]));
        } catch {
          // Fall back to loaded fields and current-page documents, never the entire vault.
        }
      }
      if (signal.aborted) return;
      // Remote results already have an FTS rank. Let the menu request only
      // visible snippets. The browser preview has no index, so search its data.
      const media = cards.filter((card) => card.type === "media" &&
        (!native || (card.pageId === pageId && (!ranks || ranks.has(card.id)))));
      const files = new Map<string, AssetSnippet>();
      const seen = new Set<string>();
      for (const card of media) {
        for (const item of (card.data as MediaCardData).items) {
          if (signal.aborted) return;
          const id = item.assetId ?? item.id;
          if (seen.has(id) || item.mimeType.startsWith("image/")) continue;
          seen.add(id);
          const match = await findInAsset(item, term, 0, signal, words);
          if (match) files.set(id, match);
        }
      }
      if (!signal.aborted) setLast({ term, pageId, cards, ranks, files, pending: false });
    }, delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [term, cards, saves, native, pageId]);
  if (term && last?.term === term && last.cards === cards && last.pageId === pageId) return last;
  return { ranks: native && term ? null : undefined, files: undefined, pending: !!term };
}
