import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/platform";
import type { SaveQueue } from "@/lib/saveQueue";
import type { CardRecord } from "@/types/workspace";

// The current page and unsaved edits are searchable immediately. Once SQLite
// responds, use its candidates and BM25 order for cross-page content matches.
export function useIndexedMatches(term: string, cards: CardRecord[], saves: SaveQueue) {
  const [last, setLast] = useState<{
    term: string;
    cards: CardRecord[];
    ranks?: Map<string, number>;
  }>();
  useEffect(() => {
    if (!term || !isTauriRuntime()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        await saves.flush();
        if (cancelled) return;
        const ids = await invoke<string[]>("search_cards", { query: term });
        if (!cancelled) setLast({ term, cards, ranks: new Map(ids.map((id, i) => [id, i])) });
      } catch {
        // Fall back to the loaded snapshot if SQLite is unavailable.
        if (!cancelled) setLast({ term, cards });
      }
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [term, cards, saves]);
  if (!term || !isTauriRuntime()) return;
  if (last?.term === term && last.cards === cards) return last.ranks;
  // Do not scan the text of every attachment on every keystroke.
  return null;
}
