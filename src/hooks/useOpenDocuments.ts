import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { CardRecord, MediaCardData, MediaItem } from "@/types/workspace";
import type { SaveQueue } from "@/lib/saveQueue";
import { openVaultFile, type DocumentStamp } from "@/lib/storage";
import { reviseAsset } from "@/lib/assetSearch";

type Notice = { state: "changed" | "updating" | "failed"; stamp: DocumentStamp };

// Only watch vault copies actually opened from this window. No watcher, disk
// scan, text extraction or automatic paid indexing on return from an editor.
export function useOpenDocuments(
  saves: SaveQueue,
  cards: RefObject<CardRecord[]>,
  updated: (id: string, size: number) => void,
) {
  const opened = useRef(new Map<string, DocumentStamp>());
  const [changes, setChanges] = useState(new Map<string, Notice>());
  const checking = useRef(0);
  const updating = useRef(new Set<string>());

  useEffect(() => {
    let timer = 0;
    const focus = () => {
      clearTimeout(timer);
      if (!opened.current.size) return;
      const check = ++checking.current;
      timer = window.setTimeout(async () => {
        const live = new Set<string>();
        for (const card of cards.current) {
          if (card.type !== "media") continue;
          for (const item of (card.data as MediaCardData).items) live.add(item.assetId ?? item.id);
        }
        const tracked = opened.current;
        for (const id of tracked.keys()) if (!live.has(id)) tracked.delete(id);
        const ids = [...tracked.keys()];
        const stamps = await invoke<Record<string, DocumentStamp>>("document_stamps", { ids }).catch(() => null);
        if (!stamps || check !== checking.current) return;
        setChanges(previous => {
          const next = new Map(previous);
          for (const id of previous.keys()) if (!tracked.has(id)) next.delete(id);
          for (const id of ids) {
            const old = tracked.get(id), stamp = stamps[id];
            if (!old || !stamp || previous.get(id)?.state === "updating") continue;
            if (old.modified === stamp.modified && old.sizeBytes === stamp.sizeBytes) next.delete(id);
            else next.set(id, { state: "changed", stamp });
          }
          return !next.size && !previous.size ? previous : next;
        });
      }, 180);
    };
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("focus", focus);
      clearTimeout(timer);
      checking.current++;
    };
  }, [cards]);

  async function open(item: MediaItem) {
    const tracked = opened.current;
    const id = item.assetId ?? item.id;
    const stamp = await openVaultFile(item);
    if (stamp && !tracked.has(id)) tracked.set(id, stamp);
  }

  async function refresh(id: string) {
    const notice = changes.get(id);
    if (!notice || updating.current.has(id)) return;
    const tracked = opened.current;
    const expected = notice.stamp;
    updating.current.add(id);
    checking.current++;
    setChanges(prev => new Map(prev).set(id, { state: "updating", stamp: expected }));
    try {
      await saves.transaction(async () => {
        if (tracked !== opened.current || !tracked.has(id)) return;
        const hasText = await invoke<boolean>("refresh_document", { assetId: id, expected });
        if (tracked !== opened.current) return;
        tracked.set(id, expected);
        reviseAsset(id, hasText);
        updated(id, expected.sizeBytes);
        setChanges(prev => {
          const next = new Map(prev);
          next.delete(id);
          return next;
        });
      });
    } catch {
      if (tracked === opened.current)
        setChanges(prev => new Map(prev).set(id, { state: "failed", stamp: expected }));
    } finally {
      updating.current.delete(id);
    }
  }

  function reset() {
    checking.current++;
    opened.current = new Map();
    setChanges(new Map());
  }
  return { changes, open, refresh, reset };
}

export type OpenDocuments = ReturnType<typeof useOpenDocuments>;
