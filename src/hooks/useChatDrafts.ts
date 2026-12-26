import { useEffect, useReducer, useState } from "react";
import type { Scope, Session } from "@/lib/chat";
import { composer, emptyComposer, type Composer } from "@/lib/lumenComposer";

type Draft = { input: Composer; scope: Scope };

// One unsent composer per chat, including the unnamed new-chat slot. Nothing
// here is written to the database or duplicated in the chat transcript.
export function useChatDrafts(current: Session | undefined, sessions: Session[]) {
  const [input, dispatch] = useReducer(composer, emptyComposer);
  const [scope, changeScope] = useState<Scope>("page");
  const [parked, setParked] = useState(() => new Map<string | undefined, Draft>());
  const dirty = !!input.draft.text.trim() || !!input.draft.files.length || !!input.alternate;

  // A refreshed list can also reflect deletion in a second window. Do not
  // keep inaccessible files or block an update after that chat is gone.
  useEffect(() => {
    if (!parked.size) return;
    const ids = new Set(sessions.map(s => s.id));
    const missing = [...parked.keys()].filter(id => id !== undefined && !ids.has(id));
    if (missing.length) {
      const next = new Map(parked);
      for (const id of missing) next.delete(id);
      setParked(next);
    }
  }, [sessions, parked]);

  function switchDraft(session?: Session, discardCurrent = false) {
    if (session?.id === current?.id) return;
    const saved = parked.get(session?.id);
    if (saved || (dirty && !discardCurrent)) {
      const next = new Map(parked);
      next.delete(session?.id);
      if (dirty && !discardCurrent) next.set(current?.id, { input, scope });
      setParked(next);
    }
    dispatch({ type: "restore", value: saved?.input ?? emptyComposer });
    changeScope(saved?.scope ?? (session?.scope === "global" ? "global" : "page"));
  }

  const hasDraft = (id?: string) => id === current?.id ? dirty : parked.has(id);
  return { input, dispatch, scope, changeScope, switchDraft, hasDraft, unfinished: dirty || !!parked.size };
}
