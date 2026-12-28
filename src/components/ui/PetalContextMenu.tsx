import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useI18n } from "@/i18n";
import { captureField, isCurrent, replaceSelection, type ClipboardField } from "@/lib/editClipboard";
import { popoverMotion } from "@/lib/motion";
import { noteSelectionText } from "../cards/tiptapRich";

interface Menu {
  x: number;
  y: number;
  selected: string;
  field?: ClipboardField;
  clipboard?: string;
}

type Action = "cut" | "copy" | "paste" | "selectAll";
type Failure = "writeFailed" | "selectionChanged" | "editFailed";

function Actions({ menu, run }: { menu: Menu; run: (action: Action) => void }) {
  const { t } = useI18n();
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = panel.current!;
    const fit = (start: number, limit: number) => Math.max(10, Math.min(limit - 10, start));
    el.style.left = fit(menu.x, window.innerWidth - el.offsetWidth) + "px";
    el.style.top = fit(menu.y, window.innerHeight - el.offsetHeight) + "px";
  }, [menu.x, menu.y]);

  function action(id: Action, enabled: boolean) {
    return (
      <button
        type="button"
        role="menuitem"
        disabled={!enabled}
        onClick={() => run(id)}
        className="block w-full text-left px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-(--ink-primary) enabled:hover:bg-(--accent-soft) enabled:hover:text-(--accent-hover) disabled:text-(--ink-muted) disabled:opacity-60 transition-colors"
      >
        {t(`contextMenu.${id}`)}
      </button>
    );
  }

  return (
    <motion.div
      {...popoverMotion(reduced)}
      ref={panel}
      role="menu"
      inert={!present}
      data-clipboard-menu=""
      // Keep the input selection and editor focus while choosing an action.
      onMouseDown={e => e.preventDefault()}
      className="fixed z-[9999] min-w-[144px] rounded-[12px] origin-top-left petal-popover p-1 select-none"
    >
      {menu.field && action("cut", !!menu.selected)}
      {action("copy", !!menu.selected)}
      {menu.field && <>
        {action("paste", !!menu.clipboard)}
        <div className="petal-divider mx-2 my-1" />
        {action("selectAll", menu.field.hasContent)}
      </>}
    </motion.div>
  );
}

export function PetalContextMenu({ blocked }: { blocked: boolean }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const sequence = useRef(0);
  const offsets = useRef<Map<Element, { x: number; y: number }> | null>(null);
  const [menu, setMenu] = useState<Menu>();
  const [failure, setFailure] = useState<Failure>();

  useEffect(() => {
    if (!failure) return;
    const timer = window.setTimeout(() => setFailure(undefined), 3600);
    return () => window.clearTimeout(timer);
  }, [failure]);

  useLayoutEffect(() => {
    // A scroll event from revealing the field may arrive a frame after
    // contextmenu. Dismiss only if an ancestor actually moved since opening.
    const dismiss = () => {
      offsets.current = null;
      sequence.current++;
      setMenu(undefined);
    };
    // Portals can live outside the inert shell. Revoke any pending cut
    // before focus moves to a native quit or save-failure confirmation.
    if (blocked) {
      dismiss();
      setFailure(undefined);
    }
    const scroll = (event: Event) => {
      const el = event.target === document ? document.scrollingElement : event.target;
      if (!(el instanceof Element)) return;
      const start = offsets.current?.get(el);
      if (start && (el.scrollLeft !== start.x || el.scrollTop !== start.y)) dismiss();
    };
    const open = async (event: MouseEvent) => {
      event.preventDefault();
      if (blocked) return;
      dismiss();
      setFailure(undefined);
      const seq = sequence.current;
      const { clientX: x, clientY: y } = event;
      const field = captureField(event.target);
      const target = event.target instanceof Element ? event.target : null;
      const note = target?.closest(".petal-prosemirror");
      const selection = field ? null : window.getSelection();
      const range = field?.kind === "editor" ? field.range : selection?.rangeCount ? selection.getRangeAt(0) : null;
      // Keep the raw field snapshot intact for asynchronous cut validation.
      const selected = note && range && !range.collapsed && note.contains(range.commonAncestorContainer)
        ? noteSelectionText(range) : field?.selected ?? selection?.toString() ?? "";
      if (!field && !selected.trim()) return;
      offsets.current = new Map();
      for (let el = target; el; el = el.parentElement) {
        offsets.current.set(el, { x: el.scrollLeft, y: el.scrollTop });
      }

      // A delayed read must not block Cut, Copy or Select All. Enable Paste
      // only once plain text is available for this particular opening.
      setMenu({ x, y, selected, field });
      if (!field) return;
      try {
        const clipboard = await navigator.clipboard?.readText();
        if (clipboard && seq === sequence.current) {
          setMenu({ x, y, selected, field, clipboard });
        }
      } catch { /* Clipboard access is optional. */ }
    };
    const outside = (event: Event) => !(event.target instanceof Element && event.target.closest("[data-clipboard-menu]:not([inert])"));
    function pointer(event: PointerEvent) {
      if (outside(event)) dismiss();
    }
    function key(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector("[data-clipboard-menu]:not([inert])")) {
          event.preventDefault();
          event.stopPropagation();
        }
        dismiss();
      } else if (outside(event)) dismiss();
    }

    window.addEventListener("contextmenu", open, true);
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("blur", dismiss);
    return () => {
      sequence.current++;
      window.removeEventListener("contextmenu", open, true);
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("blur", dismiss);
    };
  }, [blocked]);

  async function run(action: Action) {
    if (blocked || !menu) return;
    const seq = ++sequence.current;
    offsets.current = null;
    setMenu(undefined);
    const { field, selected, clipboard } = menu;
    if (action === "cut" || action === "copy") {
      if (!selected) return;
      try {
        await navigator.clipboard.writeText(selected);
      } catch {
        if (seq === sequence.current) setFailure("writeFailed");
        return;
      }
      if (action === "copy") return;
    }
    if (seq !== sequence.current) return;
    if (!field || !isCurrent(field)) {
      setFailure("selectionChanged");
      return;
    }
    if (action === "selectAll") {
      field.el.focus({ preventScroll: true });
      if (field.kind === "input") field.el.select();
      else window.getSelection()?.selectAllChildren(field.el);
    } else if (action === "cut" || clipboard) {
      try {
        if (!replaceSelection(field, action === "cut" ? undefined : clipboard)) setFailure("editFailed");
      } catch {
        setFailure("editFailed");
      }
    }
  }

  return createPortal(
    <AnimatePresence>
      {menu && <Actions key="clipboard" menu={menu} run={run} />}
      {failure && (
        <motion.div
          key="failure"
          role="alert"
          {...popoverMotion(reduced, 4)}
          className="fixed z-[9999] bottom-5 left-1/2 -translate-x-1/2 petal-popover rounded-[12px] px-4 py-2 text-[13px]"
        >
          {t(`contextMenu.${failure}`)}
        </motion.div>
      )}
    </AnimatePresence>, document.body,
  );
}
