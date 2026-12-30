import { useId, useLayoutEffect, useRef, useState } from "react";
import { useDismissMenu } from "./useDismissMenu";

// Keep real button focus in sync with the highlight. Enter and Space then use
// the same click handler as pointer selection, including in the Lumen form.
export function useButtonMenu(collapsed = false) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const initial = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  useDismissMenu(open, root, setOpen);

  function dismiss() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function focusItem(index: number | null) {
    const panel = list.current;
    if (!panel || !panel.childElementCount) return;
    const count = panel.childElementCount;
    const checked = panel.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    const item = index === null && checked
      ? checked
      : panel.children[((index ?? 0) + count) % count] as HTMLButtonElement;
    item.focus({ preventScroll: true });
    // Measure before transforms so an opening spring cannot clip the last item.
    const bottom = item.offsetTop + item.offsetHeight;
    if (item.offsetTop < panel.scrollTop) panel.scrollTop = item.offsetTop;
    else if (bottom > panel.scrollTop + panel.clientHeight) {
      panel.scrollTop = bottom - panel.clientHeight;
    }
  }

  useLayoutEffect(() => {
    if (collapsed) setOpen(false);
    else if (open) focusItem(initial.current);
  }, [open, collapsed]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key } = event;
    if (open && (key === "Escape" || key === "Tab")) {
      if (key === "Escape") event.preventDefault();
      dismiss();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
    event.preventDefault();
    if (!open) {
      initial.current = key === "ArrowUp" || key === "End" ? -1 : 0;
      setOpen(true);
      return;
    }
    const current = Array.from(list.current?.children ?? []).indexOf(event.target as Element);
    if (key === "Home" || key === "End") focusItem(key === "Home" ? 0 : -1);
    else if (key === "ArrowUp") focusItem(current <= 0 ? -1 : current - 1);
    else focusItem(current + 1);
  }

  return {
    open, setOpen, dismiss,
    rootProps: {
      ref: root,
      onKeyDown,
      onBlur(event: React.FocusEvent) {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      },
    },
    triggerProps: {
      ref: trigger,
      id,
      // An explicit stop keeps the action row reachable on macOS WebKit
      // even when Tab normally visits only text inputs.
      tabIndex: 0,
      "aria-haspopup": "menu" as const,
      "aria-expanded": open,
      "aria-controls": open ? id + "-menu" : undefined,
      onClick() {
        initial.current = null;
        setOpen(!open);
      },
    },
    listProps: {
      ref: list,
      id: id + "-menu",
      role: "menu",
      "aria-labelledby": id,
    },
    itemProps: {
      tabIndex: -1,
      onMouseMove(event: React.MouseEvent<HTMLButtonElement>) {
        // WebKit emits mousemove under a stationary cursor when arrow keys scroll the list.
        if (!event.movementX && !event.movementY) return;
        if (open && event.currentTarget !== document.activeElement) {
          event.currentTarget.focus({ preventScroll: true });
        }
      },
    },
  };
}
