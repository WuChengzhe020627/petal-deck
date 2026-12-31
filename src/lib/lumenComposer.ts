import type { Attachment } from "./knowledge";

// Only the submitted turn goes into history. A follow-up and one recoverable
// draft may hold temporary Blobs in memory until they are sent or dismissed.
interface Draft {
  text: string;
  files: Attachment[];
  web: boolean;
}
export interface Composer {
  draft: Draft;
  state: "editing" | "queued" | "paused";
  alternate?: { draft: Draft; reason: "stopped" | "failed"; resume: boolean };
}

export const emptyComposer: Composer = {
  draft: { text: "", files: [], web: false },
  state: "editing",
};

type ComposerAction =
  | { type: "change"; patch: Partial<Draft> }
  | { type: "restore"; value: Composer }
  | { type: "attach"; files: Attachment[] }
  | { type: "queue" | "pause" | "edit" | "clear" | "start" | "swap" | "dismiss" }
  | { type: "recover"; reason: "stopped" | "failed"; request: Draft; attaching: boolean };

function occupied(draft: Draft) {
  return draft.text.length > 0 || draft.files.length > 0 || draft.web;
}

export function composer(state: Composer, action: ComposerAction): Composer {
  const { draft, alternate } = state;
  switch (action.type) {
    case "restore":
      // Restoring a different chat is never consent to send a queued turn.
      return action.value.state === "queued" ? { ...action.value, state: "paused" } : action.value;
    case "change":
      if (state.state === "queued") return state;
      return { ...state, draft: { ...draft, ...action.patch }, state: "editing" };
    case "attach":
      return { ...state, draft: { ...draft, files: [...draft.files, ...action.files] } };
    case "queue":
      return draft.text.trim() ? { ...state, state: "queued" } : state;
    case "pause":
      return state.state === "queued" ? { ...state, state: "paused" } : state;
    case "edit":
      return { ...state, state: "editing" };
    case "clear":
      return emptyComposer;
    case "start":
      // Sending a revised request must not discard a follow-up put aside for it.
      return alternate?.resume ? { draft: alternate.draft, state: "editing" } : emptyComposer;
    case "recover":
      if (action.reason === "failed" && !occupied(draft) && !action.attaching) {
        return { draft: action.request, state: "editing" };
      }
      return {
        draft,
        state: state.state === "queued" ? "paused" : state.state,
        alternate: { draft: action.request, reason: action.reason, resume: false },
      };
    case "swap":
      if (!alternate) return state;
      return {
        draft: alternate.draft,
        state: "editing",
        alternate: occupied(draft) ? { ...alternate, draft, resume: !alternate.resume } : undefined,
      };
    case "dismiss":
      return { ...state, alternate: undefined };
  }
}
