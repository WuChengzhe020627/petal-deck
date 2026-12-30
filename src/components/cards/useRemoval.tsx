import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, useIsPresent } from "framer-motion";
import { ConfirmRemoval, TablePopover } from "./TablePopover";

interface Request<T> {
  item: T;
  anchor: HTMLButtonElement;
  origin: HTMLElement | SVGElement;
  source: object;
  selection: unknown;
}

// Bind permission to the exact record and selection shown in the popover.
// A changed card or an interrupted exit must never retarget a confirmation.
export function useRemoval<T extends { id: string }>(enabled: boolean, source: object, selection?: unknown) {
  const present = useIsPresent();
  const [request, setRequest] = useState<Request<T>>();
  const live = useRef<Request<T>>(undefined);
  const pending = enabled && present && request?.source === source && request.selection === selection
    ? request : undefined;

  useLayoutEffect(() => {
    live.current = pending;
    if (request && !pending) setRequest(undefined);
    return () => { live.current = undefined; };
  }, [pending, request]);

  function close() {
    if (!pending || live.current !== pending) return false;
    live.current = undefined;
    setRequest(undefined);
    return true;
  }

  function ask(item: T, anchor: HTMLButtonElement, origin: HTMLElement | SVGElement = anchor) {
    if (!enabled || !present) return;
    if (pending?.anchor === anchor) {
      if (close()) anchor.focus({ preventScroll: true });
      return;
    }
    setRequest({ item, anchor, origin, source, selection });
  }

  function trigger(item: T) {
    const open = pending?.item === item;
    return {
      "aria-haspopup": "dialog" as const,
      "aria-expanded": open,
      // On a second click WebKit can focus the card before the button.
      // Avoid closing on blur and immediately reopening on click.
      onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => {
        if (open && event.button === 0) event.preventDefault();
      },
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => ask(item, event.currentTarget),
    };
  }

  function prompt(
    message: (item: T) => string,
    remove: (item: T, anchor: HTMLButtonElement) => void,
    copy?: { detail: string; confirmLabel: string },
  ) {
    return createPortal(
      <AnimatePresence>
        {pending && (
          <TablePopover key={pending.item.id} placement="removal" anchor={pending.anchor} origin={pending.origin} onClose={close}>
            <ConfirmRemoval choice message={message(pending.item)} {...copy}
              onCancel={() => {
                if (close()) pending.origin.focus({ preventScroll: true });
              }}
              onConfirm={() => {
                if (close() && pending.anchor.isConnected && !pending.anchor.closest("[inert]")) {
                  remove(pending.item, pending.anchor);
                }
              }}
            />
          </TablePopover>
        )}
      </AnimatePresence>,
      document.body,
    );
  }

  return { trigger, ask, prompt };
}
