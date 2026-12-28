import { useEffect, useLayoutEffect, useState } from "react";
import type { Message, Session } from "@/lib/chat";
import type { Organization } from "@/lib/pageOrganization";
import type { WorkspacePlan } from "@/lib/workspacePlan";
import { useUnsavedEdit } from "./useUnsavedEdit";

export type OutlineDraft = { value: WorkspacePlan; budget: string; limited: boolean };
type Review = OutlineDraft | Organization;
type Entry = { sessionId: string; base: Message["stage"]; draft: Review };

// serde_json may reorder object keys on a round trip through SQLite.
function revision(stage: Message["stage"]) {
  return JSON.stringify(stage, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value);
}

// Only edited proposals survive a transcript unmount. They never become
// chat messages, request context or writes until the user confirms an action.
export function usePlanDrafts(sessions: Session[]) {
  const [dirty, setDirty] = useState(new Set<string>());
  useUnsavedEdit(dirty.size > 0);
  const [cache] = useState(() => {
    const entries = new Map<string, Entry>();
    const refresh = () => setDirty(new Set(Array.from(entries.values(), e => e.sessionId)));
    function prune(keep: (id: string, entry: Entry) => boolean) {
      const before = entries.size;
      for (const [id, entry] of entries) if (!keep(id, entry)) entries.delete(id);
      if (entries.size === before) return false;
      refresh();
      return true;
    }
    return {
      prune,
      // The stored proposal is still the optimistic concurrency baseline.
      // Never replay local edits onto a different revision from another window.
      reconcile(sessionId: string, rows: Message[]) {
        return prune((id, entry) => {
          if (entry.sessionId !== sessionId) return true;
          const row = rows.find(m => m.id === id && m.sessionId === sessionId);
          if (!row || revision(row.stage) !== revision(entry.base)) return false;
          entry.base = row.stage;
          return true;
        });
      },
      read(message: Message) {
        const entry = entries.get(message.id);
        if (entry?.sessionId === message.sessionId && entry.base === message.stage) return entry.draft;
      },
      remember(message: Message, draft?: Review) {
        const { id, sessionId, stage: base } = message;
        const before = entries.size;
        if (draft) entries.set(id, { sessionId, base, draft });
        else entries.delete(id);
        // Typing remains local to the editor.
        if (entries.size !== before) refresh();
      },
    };
  });
  useEffect(() => {
    cache.prune((_, entry) => sessions.some(s => s.id === entry.sessionId));
  }, [cache, sessions]);
  return { cache, dirty };
}

export interface ReviewProps {
  message: Message;
  cache: ReturnType<typeof usePlanDrafts>["cache"];
}

export function useReviewDraft<T extends Review>(
  { message, cache }: ReviewProps, initial: (saved?: Review) => T,
) {
  const source = message.stage;
  const [local, setLocal] = useState(() => ({ source, draft: initial(cache.read(message)) }));
  // The editor can stay mounted while a revision changes the page list.
  // Never render the previous draft against those new page identities.
  const draft = source === local.source ? local.draft : initial(cache.read(message));
  if (source !== local.source) setLocal({ source, draft });
  return [draft, (next: T) => setLocal({ source, draft: next })] as const;
}

export function useRememberReview({ message, cache }: ReviewProps, draft?: Review) {
  useLayoutEffect(() => cache.remember(message, draft), [message, cache, draft]);
}
