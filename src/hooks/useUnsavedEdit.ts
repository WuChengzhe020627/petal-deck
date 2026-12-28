import { createContext, useContext, useLayoutEffect, type Dispatch, type SetStateAction } from "react";

// Explicit-save editors own their drafts. Register only changes in dirty
// state, including when several plan previews are mounted at the same time.
export const UnsavedEdits = createContext<Dispatch<SetStateAction<number>> | null>(null);

export function useUnsavedEdit(dirty: boolean) {
  const count = useContext(UnsavedEdits);
  useLayoutEffect(() => {
    if (!dirty || !count) return;
    count(n => n + 1);
    return () => count(n => n - 1);
  }, [count, dirty]);
}
