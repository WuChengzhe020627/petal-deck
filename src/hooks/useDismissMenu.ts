import { useEffect, type RefObject } from "react";

// A pointer click in WebKit does not always put focus on the trigger.
export function useDismissMenu(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
  portal?: RefObject<HTMLElement | null>,
  opener?: HTMLButtonElement,
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target instanceof Element && target.closest('[role="menu"]')) return;
      if (!root.current?.contains(target) && !portal?.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      // Portalled menus may pass the trigger itself. A descendant query
      // alone misses it when WebKit sends Escape to the document body.
      const trigger = opener ?? (root.current instanceof HTMLButtonElement
        ? root.current : root.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]'));
      setOpen(false);
      trigger?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, root, setOpen, portal, opener]);
}
