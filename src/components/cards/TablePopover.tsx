import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { surfaceEasing } from "@/lib/motion";
import { PetalPopover } from "../ui/PetalPopover";

type Placement = "column" | "cell" | "row" | "removal";

type Offset = { left: number; top: number };
function offset(view: HTMLElement) {
  return { left: view.scrollLeft, top: view.scrollTop };
}

// A column near the bottom of the window may have room inside the card
// but very little room on screen. Move the page and its portal together.
function revealMenu(canvas: HTMLElement, menu: HTMLElement, origin: Offset, distance: number, reduced: boolean) {
  const start = performance.now();
  const from = origin.top;
  let frame = 0;
  function advance(now: number) {
    if (canvas.scrollTop !== origin.top) return;
    const progress = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / 230));
    canvas.scrollTop = from + distance * (1 - (1 - progress) ** 3);
    origin.top = canvas.scrollTop;
    menu.style.translate = progress === 1 ? "" : "0 " + (from + distance - origin.top) + "px";
    if (progress < 1) frame = requestAnimationFrame(advance);
  }
  advance(start);
  return () => cancelAnimationFrame(frame);
}

export function TablePopover({ anchor, placement, children, onClose, position, origin }: {
  anchor: HTMLButtonElement;
  origin?: Element;
  placement: Placement;
  children: ReactNode;
  onClose: () => void;
  position?: number;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const previous = useRef<{ placement: Placement; height: number }>(undefined);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef(anchor);
  const scrollOrigin = useRef(new Map<HTMLElement, Offset>());
  useDismissMenu(present, trigger, onClose, panel);

  // Portal past the scrolling table, but position relative to the visible
  // card. Column actions open into the card even in the lower window half.
  useLayoutEffect(() => {
    const menu = panel.current;
    const card = anchor.closest("article");
    const scroller = anchor.closest<HTMLElement>(".petal-scroll");
    if (!menu || !card || !scroller || !present) return;
    trigger.current = anchor;
    let rect = anchor.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const tools = anchor.closest("tr")?.lastElementChild?.getBoundingClientRect().width ?? 0;
    const dx = Math.min(0, rect.left - view.left) + Math.max(0, rect.right - view.left - scroller.clientWidth + tools);
    if (Math.abs(dx) >= 1 && placement === "column") {
      scroller.scrollLeft += dx;
      rect = anchor.getBoundingClientRect();
    }
    // A browser can deliver the scroll used to reveal the trigger *after*
    // the opening click. Dismiss only on an actual subsequent displacement.
    scrollOrigin.current.set(scroller, offset(scroller));
    const canvas = card.closest<HTMLElement>(".petal-canvas");
    if (canvas) scrollOrigin.current.set(canvas, offset(canvas));
    if (placement === "removal") {
      // Keyboard deletion can originate on a diagram node while the toolbar
      // is offscreen. Keep the confirmation clear of a second click, even
      // when the card itself is narrower than the filename.
      const target = (origin ?? anchor).getBoundingClientRect();
      const width = Math.min(innerWidth - 16, 224);
      const left = target.left + (target.width - width) / 2;
      menu.style.width = width + "px";
      const above = target.top - 13;
      const below = innerHeight - target.bottom - 13;
      const up = below < menu.scrollHeight + 2 && above > below;
      menu.style.maxHeight = Math.max(120, up ? above : below) + "px";
      const top = up ? target.top - 5 - menu.offsetHeight : target.bottom + 5;
      menu.style.left = Math.max(8, Math.min(innerWidth - width - 8, left)) + "px";
      menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, top)) + "px";
      return;
    }
    const bounds = card.getBoundingClientRect();
    const left = Math.max(8, bounds.left + 8);
    const right = Math.min(innerWidth - 8, bounds.right - 8);
    const width = Math.min(innerWidth - 16, Math.max(144, Math.min(placement === "column" ? 248 : 206, right - left)));
    const x = width > right - left ? (left + right - width) / 2
      : Math.min(right - width, Math.max(left, rect.left + (rect.width - width) / 2));
    const page = canvas?.getBoundingClientRect();
    const edge = Math.min(innerHeight - 8, page?.bottom ?? innerHeight);
    const room = edge - rect.bottom - 5;
    const reveal = canvas && placement === "column" && room < 148
      ? Math.max(0, Math.min(canvas.scrollHeight - canvas.clientHeight - canvas.scrollTop,
          Math.ceil(Math.min(232, canvas.clientHeight - 50, bounds.bottom - rect.bottom - 11) - room)))
      : 0;
    const top = Math.max(8, page?.top ?? 0, bounds.top - reveal + 6);
    const bottom = Math.min(edge, bounds.bottom - reveal - 6);
    const above = rect.top - reveal - top - 5;
    const below = bottom - Math.max(top, rect.bottom - reveal + 5);
    const up = placement !== "column" && below < (placement === "row" ? 92 : 148) && above > below;
    const height = Math.min(370, Math.max(120, up ? above : below));
    const y = up ? Math.max(top + height, rect.top - 5) : Math.min(bottom - height, Math.max(top, rect.bottom - reveal + 5));
    menu.toggleAttribute("data-compact", height < 160 || width < 185);
    menu.style.width = width + "px";
    menu.style.maxHeight = height + "px";
    menu.style.left = Math.max(8, Math.min(innerWidth - width - 8, x)) + "px";
    menu.style.top = Math.max(8, up ? y - menu.offsetHeight : y) + "px";
    menu.style.translate = "";
    const stopReveal = canvas && reveal > 0
      ? revealMenu(canvas, menu, scrollOrigin.current.get(canvas)!, reveal, !!reduced)
      : undefined;
    const last = previous.current;
    previous.current = { placement, height: menu.offsetHeight };
    let grow: Animation | undefined;
    if (!reduced && last?.placement === "cell" && placement === "column") {
      grow = menu.animate(
        { height: [last.height + "px", menu.offsetHeight + "px"] },
        { duration: 230, easing: surfaceEasing },
      );
    }
    return () => {
      grow?.cancel();
      stopReveal?.();
    };
  }, [anchor, origin, placement, position, present, reduced]);

  useLayoutEffect(() => {
    const menu = panel.current;
    if (!menu || !present) return;
    const target = menu.querySelector<HTMLButtonElement>('[aria-pressed="true"], [aria-selected="true"]')
      ?? menu.querySelector<HTMLButtonElement>("button:enabled");
    target?.focus({ preventScroll: true });
    if (target) {
      const bounds = menu.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      menu.scrollTop += Math.min(0, box.top - bounds.top - 4) + Math.max(0, box.bottom - bounds.bottom + 4);
    }
  }, [placement, present]);

  useLayoutEffect(() => {
    if (!present) return;
    const width = innerWidth;
    const height = innerHeight;
    const dismiss = (event: Event) => {
      // A resize queued before opening can be dispatched after placement.
      if (event.type === "resize" && innerWidth === width && innerHeight === height) return;
      if (event.target instanceof HTMLElement) {
        const origin = scrollOrigin.current.get(event.target);
        if (origin && event.target.scrollLeft === origin.left && event.target.scrollTop === origin.top) return;
      }
      if (event.target === window || (event.target instanceof Node && event.target.contains(anchor))) onClose();
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    if (placement === "removal") window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [anchor, onClose, placement, present]);

  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      anchor.focus({ preventScroll: true });
      onClose();
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    const { key } = event;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
    const root = (event.target as HTMLElement).closest('[role="listbox"]') ?? event.currentTarget;
    const buttons = [...root.querySelectorAll<HTMLButtonElement>("button:enabled")]
      .filter(button => !button.closest("[inert]"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    event.preventDefault();
    const next = key === "End" ? -1 : key === "Home" ? 0 : index + (key === "ArrowUp" ? -1 : 1);
    buttons.at(next % buttons.length)?.focus();
  }

  return (
    <PetalPopover
      anchored
      ref={panel}
      className="petal-matrix-menu fixed z-50 petal-popover petal-scroll overscroll-contain rounded-[15px] p-2 text-[12px] text-(--ink-body) [scrollbar-gutter:stable]"
    >
      <div aria-hidden={!present} onKeyDown={navigate} onBlur={event => {
        if (event.relatedTarget && event.relatedTarget !== anchor && !event.currentTarget.contains(event.relatedTarget)) onClose();
      }}>
        {children}
      </div>
    </PetalPopover>
  );
}

// Following the expanding row keeps a low confirmation or validation error
// readable without scrolling the card or disturbing the user's input focus.
function followMenuEdge(node: HTMLElement) {
  const menu = node.closest<HTMLElement>(".petal-matrix-menu");
  const row = node.closest<HTMLElement>("[data-tools-row]");
  if (!row || !menu) return;
  const reveal = () => {
    if (row.inert || (node instanceof HTMLButtonElement && node !== document.activeElement)) return;
    const edge = Math.min(node.getBoundingClientRect().bottom + 5, row.getBoundingClientRect().bottom);
    const overflow = edge - menu.getBoundingClientRect().top - parseFloat(menu.style.maxHeight) + 3;
    if (overflow > 0) menu.scrollTop += Math.ceil(overflow);
  };
  reveal();
  const observer = new ResizeObserver(reveal);
  observer.observe(row);
  return () => observer.disconnect();
}

export function DuplicateOption() {
  const { t } = useI18n();
  const warning = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => followMenuEdge(warning.current!), []);
  return (
    <div ref={warning} role="alert" className="px-2 py-1 text-[11px] text-(--danger)">
      {t("tableCard.duplicateOption")}
    </div>
  );
}

export function ConfirmRemoval({ message, onCancel, onConfirm, choice, detail, confirmLabel }: {
  message: string;
  detail?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  choice?: boolean;
}) {
  const { t } = useI18n();
  const cancel = useRef<HTMLButtonElement>(null);
  const description = useId();
  useLayoutEffect(() => {
    const button = cancel.current!;
    button.focus({ preventScroll: true });
    return followMenuEdge(button);
  }, []);
  return (
    <div role="alertdialog" aria-label={message} aria-describedby={detail ? description : undefined}
      className="px-2 pt-1.5 pb-1.5 text-[11.5px] [overflow-wrap:anywhere]"
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <p>{message}</p>
      {detail && <p id={description} className="mt-1 text-(--ink-secondary)">{detail}</p>}
      <div className="flex justify-end gap-1 mt-1.5">
        <button ref={cancel} type="button" tabIndex={0} className="h-6 px-2 rounded-full text-(--ink-secondary) hover:bg-white" onClick={onCancel}>
          {t("tableCard.cancel")}
        </button>
        <button type="button" tabIndex={0} className="h-6 px-2.5 rounded-full bg-(--danger) text-white font-medium" onClick={onConfirm}>
          {confirmLabel ?? t(choice ? "tableCard.remove" : "sidebar.delete")}
        </button>
      </div>
    </div>
  );
}
