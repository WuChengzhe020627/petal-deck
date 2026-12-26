import { limitText } from "./limitText";

type Editor = HTMLInputElement | HTMLTextAreaElement;

const textTypes = new Set(["text", "search", "url", "tel", "password"]);

export function captureField(node: EventTarget | null) {
  if (!(node instanceof Element)) return;
  if (node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && textTypes.has(node.type))) {
    if (node.disabled || node.readOnly) return;
    const start = node.selectionStart ?? 0;
    const end = node.selectionEnd ?? 0;
    const secret = node.type === "password";
    return {
      kind: "input" as const, el: node, start, end,
      value: secret ? undefined : node.value,
      selected: secret ? "" : node.value.slice(start, end),
      hasContent: !!node.value,
    };
  }

  const el = node.closest<HTMLElement>('[contenteditable="true"]');
  if (!el?.isContentEditable) return;
  const selection = window.getSelection();
  const range = selection?.rangeCount && el.contains(selection.anchorNode) && el.contains(selection.focusNode)
    ? selection.getRangeAt(0).cloneRange() : undefined;
  return {
    kind: "editor" as const, el, range,
    selected: range?.toString() ?? "",
    hasContent: !!el.textContent,
  };
}

export type ClipboardField = NonNullable<ReturnType<typeof captureField>>;

// A permission prompt or a slow OS clipboard can outlive a selection, a
// modal or even the page. Never restore an old selection over new input.
export function isCurrent(field: ClipboardField) {
  const { el } = field;
  if (!el.isConnected || el.closest("[inert]")) return false;
  if (field.kind === "input") {
    return !field.el.disabled && !field.el.readOnly &&
      (field.value === undefined || field.el.type !== "password" && field.el.value === field.value) &&
      field.el.selectionStart === field.start && field.el.selectionEnd === field.end;
  }
  if (!el.isContentEditable) return false;
  const { range } = field;
  const sel = window.getSelection();
  if (!range) return !sel?.rangeCount || !el.contains(sel.anchorNode);
  if (!sel?.rangeCount || !el.contains(range.commonAncestorContainer)) return false;
  const current = sel.getRangeAt(0);
  return range.startContainer === current.startContainer && range.startOffset === current.startOffset &&
    range.endContainer === current.endContainer && range.endOffset === current.endOffset &&
    field.selected === current.toString();
}

function fitText(el: Editor, raw: string, selectedLength: number) {
  const text = el instanceof HTMLTextAreaElement ? raw.replace(/\r\n?/g, "\n") : raw.replace(/[\r\n]/g, "");
  if (el.maxLength < 0) return text;
  const room = Math.max(0, el.maxLength - el.value.length + selectedLength);
  return room >= text.length ? text : limitText(text, room);
}

export function replaceSelection(field: ClipboardField, paste?: string) {
  if (!isCurrent(field)) return false;
  const { el } = field;
  el.focus({ preventScroll: true });
  if (paste !== undefined) {
    // Go through the same Markdown / TSV handlers as a keyboard paste.
    const data = new DataTransfer();
    data.setData("text/plain", paste);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    if (!el.dispatchEvent(event)) return true;
  }
  const text = paste && field.kind === "input"
    ? fitText(field.el, paste, field.end - field.start) : paste;
  if (text === "") return true;
  // Keep a cut or a plain-text paste in the platform's undo history.
  if (document.execCommand(text === undefined ? "delete" : "insertText", false, text)) return true;
  if (field.kind !== "input" || !isCurrent(field)) return false;
  field.el.setRangeText(text ?? "", field.start, field.end, "end");
  field.el.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
