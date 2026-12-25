import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "@/i18n";

type EditableContext =
  | {
      kind: "input";
      el: HTMLInputElement | HTMLTextAreaElement;
      selStart: number;
      selEnd: number;
      selectedText: string;
      isPassword: boolean;
      hasContent: boolean;
    }
  | {
      kind: "contenteditable";
      el: HTMLElement;
      range: Range | null;
      selectedText: string;
      hasContent: boolean;
    };

type MenuState =
  | {
      mode: "selection";
      x: number;
      y: number;
      selectedText: string;
    }
  | {
      mode: "editable";
      x: number;
      y: number;
      target: EditableContext;
      clipboardText: string;
    };

const EDITABLE_INPUT_TYPES = new Set([
  "",
  "text",
  "search",
  "url",
  "email",
  "tel",
  "password",
]);

function setReactInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  caretPos: number,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.setSelectionRange(caretPos, caretPos);
}

function captureEditableContext(
  eventTarget: EventTarget | null,
): EditableContext | null {
  if (!(eventTarget instanceof Node)) return null;
  const element =
    eventTarget instanceof Element
      ? eventTarget
      : eventTarget.parentElement;
  if (!element) return null;

  if (
    element instanceof HTMLInputElement &&
    EDITABLE_INPUT_TYPES.has((element.type || "").toLowerCase()) &&
    !element.disabled &&
    !element.readOnly
  ) {
    const selStart = element.selectionStart ?? 0;
    const selEnd = element.selectionEnd ?? 0;
    return {
      kind: "input",
      el: element,
      selStart,
      selEnd,
      selectedText: element.value.slice(selStart, selEnd),
      isPassword: element.type.toLowerCase() === "password",
      hasContent: element.value.length > 0,
    };
  }

  if (
    element instanceof HTMLTextAreaElement &&
    !element.disabled &&
    !element.readOnly
  ) {
    const selStart = element.selectionStart ?? 0;
    const selEnd = element.selectionEnd ?? 0;
    return {
      kind: "input",
      el: element,
      selStart,
      selEnd,
      selectedText: element.value.slice(selStart, selEnd),
      isPassword: false,
      hasContent: element.value.length > 0,
    };
  }

  const editableRoot = element.closest<HTMLElement>('[contenteditable="true"]');
  if (editableRoot && editableRoot.isContentEditable) {
    const selection = window.getSelection();
    const range =
      selection &&
      selection.rangeCount > 0 &&
      editableRoot.contains(selection.anchorNode)
        ? selection.getRangeAt(0).cloneRange()
        : null;
    const selectedText = range ? selection?.toString() ?? "" : "";
    return {
      kind: "contenteditable",
      el: editableRoot,
      range,
      selectedText,
      hasContent: (editableRoot.textContent ?? "").trim().length > 0,
    };
  }

  return null;
}

export function PetalContextMenu() {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const menuRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  useEffect(() => {
    const handleContextMenu = async (e: MouseEvent) => {
      // Suppress native browser/OS right-click menu unconditionally across the entire app
      e.preventDefault();
      const seq = ++requestSeqRef.current;

      const editable = captureEditableContext(e.target);
      if (editable) {
        let clipboardText = "";
        try {
          if (navigator.clipboard?.readText) {
            clipboardText = await navigator.clipboard.readText();
          }
        } catch {
          clipboardText = "";
        }
        if (seq !== requestSeqRef.current) return;
        setCoords({ left: e.clientX, top: e.clientY, ready: false });
        setMenu({
          mode: "editable",
          x: e.clientX,
          y: e.clientY,
          target: editable,
          clipboardText,
        });
        return;
      }

      const selectedText = window.getSelection()?.toString() ?? "";
      if (selectedText.trim().length > 0) {
        setCoords({ left: e.clientX, top: e.clientY, ready: false });
        setMenu({
          mode: "selection",
          x: e.clientX,
          y: e.clientY,
          selectedText,
        });
        return;
      }

      // Disabled on non-interactive/non-selected chrome
      setMenu(null);
    };

    const dismiss = () => {
      requestSeqRef.current++;
      setMenu(null);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      dismiss();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      if (menuRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
      dismiss();
    };

    const onContextListener = (e: MouseEvent) => {
      void handleContextMenu(e);
    };

    window.addEventListener("contextmenu", onContextListener, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("contextmenu", onContextListener, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("blur", dismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 10;
    const left = Math.max(
      margin,
      Math.min(window.innerWidth - rect.width - margin, menu.x),
    );
    const top = Math.max(
      margin,
      Math.min(window.innerHeight - rect.height - margin, menu.y),
    );
    setCoords({ left, top, ready: true });
  }, [menu]);

  const closeMenu = () => setMenu(null);

  const runCopy = () => {
    if (!menu) return;
    if (menu.mode === "selection") {
      void navigator.clipboard?.writeText(menu.selectedText).catch(() => {});
      closeMenu();
      return;
    }
    if (!menu.target.selectedText || (menu.target.kind === "input" && menu.target.isPassword)) {
      closeMenu();
      return;
    }
    void navigator.clipboard?.writeText(menu.target.selectedText).catch(() => {});
    closeMenu();
  };

  const runCut = () => {
    if (!menu || menu.mode !== "editable") return;
    const target = menu.target;
    if (!target.selectedText || (target.kind === "input" && target.isPassword)) {
      closeMenu();
      return;
    }
    void navigator.clipboard?.writeText(target.selectedText).catch(() => {});

    if (target.kind === "input") {
      target.el.focus({ preventScroll: true });
      const nextValue =
        target.el.value.slice(0, target.selStart) +
        target.el.value.slice(target.selEnd);
      setReactInputValue(target.el, nextValue, target.selStart);
    } else {
      target.el.focus({ preventScroll: true });
      const sel = window.getSelection();
      if (target.range && sel) {
        sel.removeAllRanges();
        sel.addRange(target.range);
      }
      document.execCommand("insertText", false, "");
    }
    closeMenu();
  };

  const runPaste = () => {
    if (!menu || menu.mode !== "editable" || !menu.clipboardText) return;
    const { target, clipboardText } = menu;
    if (target.kind === "input") {
      target.el.focus({ preventScroll: true });
      const nextValue =
        target.el.value.slice(0, target.selStart) +
        clipboardText +
        target.el.value.slice(target.selEnd);
      setReactInputValue(
        target.el,
        nextValue,
        target.selStart + clipboardText.length,
      );
    } else {
      target.el.focus({ preventScroll: true });
      const sel = window.getSelection();
      if (target.range && sel) {
        sel.removeAllRanges();
        sel.addRange(target.range);
      }
      // Use the editor's paste pipeline for Notes. execCommand("insertText")
      // would bypass Markdown parsing and split a table into unrelated lines.
      if (target.el.matches(".petal-prosemirror")) {
        if (!target.el.isConnected || !target.el.isContentEditable) return closeMenu();
        const data = new DataTransfer();
        data.setData("text/plain", clipboardText);
        const event = new Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "clipboardData", { value: data });
        target.el.dispatchEvent(event);
      } else {
        document.execCommand("insertText", false, clipboardText);
      }
    }
    closeMenu();
  };

  const runSelectAll = () => {
    if (!menu || menu.mode !== "editable") return;
    const { target } = menu;
    target.el.focus({ preventScroll: true });
    if (target.kind === "input") {
      target.el.select();
    } else {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(target.el);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    closeMenu();
  };

  if (typeof document === "undefined") return null;

  const canCutOrCopy =
    menu?.mode === "editable" &&
    menu.target.selectedText.length > 0 &&
    !(menu.target.kind === "input" && menu.target.isPassword);
  const canPaste = menu?.mode === "editable" && menu.clipboardText.length > 0;
  const canSelectAll = menu?.mode === "editable" && menu.target.hasContent;

  return createPortal(
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={menuRef}
          role="menu"
          initial={
            prefersReduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.94, y: -3 }
          }
          animate={
            coords.ready
              ? { opacity: 1, scale: 1, y: 0 }
              : { opacity: 0, scale: 0.96, y: 0 }
          }
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: "fixed",
            left: coords.left,
            top: coords.top,
            visibility: coords.ready ? "visible" : "hidden",
            transformOrigin: "top left",
            zIndex: 9999,
          }}
          className="min-w-[144px] rounded-[12px] petal-popover p-1 select-none"
        >
          {menu.mode === "selection" ? (
            <button
              type="button"
              role="menuitem"
              onClick={runCopy}
              className="w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-(--ink-primary) hover:bg-(--accent-soft) hover:text-(--accent-hover) transition-colors"
            >
              {t("contextMenu.copy")}
            </button>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={!canCutOrCopy}
                onClick={runCut}
                className={`w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors ${
                  canCutOrCopy
                    ? "text-(--ink-primary) hover:bg-(--accent-soft) hover:text-(--accent-hover)"
                    : "text-[#B8A9B0] cursor-default"
                }`}
              >
                {t("contextMenu.cut")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canCutOrCopy}
                onClick={runCopy}
                className={`w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors ${
                  canCutOrCopy
                    ? "text-(--ink-primary) hover:bg-(--accent-soft) hover:text-(--accent-hover)"
                    : "text-[#B8A9B0] cursor-default"
                }`}
              >
                {t("contextMenu.copy")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canPaste}
                onClick={runPaste}
                className={`w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors ${
                  canPaste
                    ? "text-(--ink-primary) hover:bg-(--accent-soft) hover:text-(--accent-hover)"
                    : "text-[#B8A9B0] cursor-default"
                }`}
              >
                {t("contextMenu.paste")}
              </button>
              <div className="petal-divider mx-2 my-1" />
              <button
                type="button"
                role="menuitem"
                disabled={!canSelectAll}
                onClick={runSelectAll}
                className={`w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors ${
                  canSelectAll
                    ? "text-(--ink-primary) hover:bg-(--accent-soft) hover:text-(--accent-hover)"
                    : "text-[#B8A9B0] cursor-default"
                }`}
              >
                {t("contextMenu.selectAll")}
              </button>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
