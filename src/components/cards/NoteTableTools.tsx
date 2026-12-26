import { followScroll } from "@/lib/observeSize";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorState, type Editor } from "@tiptap/react";
import { isInTable } from "@tiptap/pm/tables";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  ArrowDownToLine, ArrowRightToLine, Columns2, Combine, Grid2X2, PanelLeftOpen,
  PanelRightOpen, Rows2, SeparatorHorizontal, Table2, Trash2, Undo2,
} from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { PetalTooltip } from "../ui/PetalTooltip";
import { PetalPopover } from "../ui/PetalPopover";
import { EditTools } from "./EditTools";
import { enabledActions, runTableAction, type TableAction } from "./noteTable";

const items = [
  ["mergeDown", ArrowDownToLine], ["mergeRight", ArrowRightToLine],
  ["mergeRange", Combine], ["split", Grid2X2],
  ["above", Rows2], ["below", SeparatorHorizontal],
  ["left", PanelLeftOpen], ["right", PanelRightOpen],
  ["reset", Undo2], ["removeRow", Trash2], ["removeColumn", Columns2],
] as const;

export function NoteTableTools({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<TableAction>();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const inTable = useEditorState({ editor, selector: ({ editor }) => isInTable(editor.state) });
  const enabled = open && enabledActions(editor.state);
  useDismissMenu(open, trigger, setOpen, menu);

  useLayoutEffect(() => {
    if (!open) {
      setConfirm(undefined);
      return;
    }
    // A confirmation is valid only for the exact original cell range.
    const close = () => setOpen(false);
    const position = (event?: Event) => {
      const rect = trigger.current?.getBoundingClientRect();
      const popover = menu.current;
      if (!rect || !popover) return;
      // Scrolling to reach the confirmation should not flip the menu.
      if (event?.target instanceof Node && popover.contains(event.target)) return;
      const below = window.innerHeight - rect.bottom - 14;
      const top = rect.top - 14;
      const flip = below < popover.scrollHeight && top > below;
      popover.style.left = Math.max(8, Math.min(rect.left - 8, window.innerWidth - popover.offsetWidth - 8)) + "px";
      popover.style.top = flip ? "auto" : rect.bottom + 6 + "px";
      popover.style.bottom = flip ? window.innerHeight - rect.top + 6 + "px" : "auto";
      popover.style.maxHeight = (flip ? top : below) + "px";
      popover.style.transformOrigin = flip ? "bottom left" : "top left";
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    editor.on("selectionUpdate", close);
    editor.on("update", close);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      editor.off("selectionUpdate", close);
      editor.off("update", close);
    };
  }, [open, editor]);

  useLayoutEffect(() => {
    const panel = menu.current;
    if (!open || !confirm || !panel) return;
    const row = panel.querySelector<HTMLElement>(`[data-confirm="${confirm}"]`);
    const clip = row?.closest<HTMLElement>("[data-tools-row]");
    if (!row || !clip) return;
    row.querySelector("button")?.focus({ preventScroll: true });
    // Follow the clip as it opens, never scroll the editor behind the portal.
    const follow = () => {
      const space = panel.getBoundingClientRect();
      const end = clip.getBoundingClientRect().bottom;
      if (end > space.bottom - 6) panel.scrollTop += Math.ceil(end - space.bottom + 6);
    };
    return followScroll(panel, clip, follow);
  }, [open, confirm]);

  function cancel() {
    origin.current?.focus({ preventScroll: true });
    setConfirm(undefined);
  }

  function apply(action: TableAction) {
    setOpen(false);
    runTableAction(editor, action, !!reduced);
  }

  return <>
    <AnimatePresence>
      {inTable && <motion.span className="flex overflow-clip"
        initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }}
        exit={{ opacity: 0, width: 0 }} transition={{ duration: reduced ? 0 : 0.17 }}>
        <PetalTooltip label={t("noteTable.tools")}>
          <button ref={trigger} type="button" aria-expanded={open} aria-label={t("noteTable.tools")}
            className="w-6 h-6 shrink-0 rounded-[6px] flex items-center justify-center transition-colors text-(--accent) hover:bg-white aria-expanded:bg-white"
            onMouseDown={event => event.preventDefault()}
            onClick={event => {
              // Keep editor selection intact while moving Tab into the menu.
              event.currentTarget.focus({ preventScroll: true });
              setOpen(!open);
              if (!open) requestAnimationFrame(() =>
                menu.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true }));
            }}>
            <Table2 size={15} />
          </button>
        </PetalTooltip>
      </motion.span>}
    </AnimatePresence>
    {createPortal(<AnimatePresence>
      {enabled && <PetalPopover ref={menu} className="petal-fixed-ink petal-popover petal-scroll fixed z-50 w-56 max-w-[calc(100vw-16px)] rounded-[14px] p-1.5 overscroll-contain">
        <div data-note-table-tools="" className="text-[13px]" onMouseDown={e => e.preventDefault()}
          onKeyDown={event => {
            if (event.key === "Escape" && confirm) {
              event.preventDefault();
              cancel();
              return;
            }
            if (!["Tab", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled:not([inert] *)"));
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (event.key === "Tab") {
              const next = buttons[index + (event.shiftKey ? -1 : 1)];
              if (next) next.focus();
              else {
                trigger.current?.focus({ preventScroll: true });
                setOpen(false);
              }
              return;
            }
            const next = event.key === "Home" ? 0 : event.key === "End" ? -1 : index + (event.key === "ArrowUp" ? -1 : 1);
            buttons.at(next % buttons.length)?.focus();
          }}>
          {items.map(([action, Icon]) => {
            const remove = action === "removeRow" || action === "removeColumn";
            if ((action === "mergeRange" && !enabled.mergeRange) ||
              ((action === "mergeRight" || action === "mergeDown") && enabled.mergeRange)) return null;
            return <div key={action}>
              <button type="button" disabled={!enabled[action]}
                className={"flex items-center gap-2 w-full text-left rounded-[8px] px-2 py-1.5 transition-colors disabled:opacity-40 enabled:hover:bg-(--accent-soft) " +
                  (remove ? "text-(--danger)" : "text-(--ink-primary)")}
                onClick={event => {
                  if (!remove) return apply(action);
                  origin.current = event.currentTarget;
                  setConfirm(action);
                }}>
                <Icon size={14} />{t("noteTable." + action as `noteTable.${TableAction}`)}
              </button>
              {remove && <EditTools open={confirm === action}>
                <div data-confirm={action} className="rounded-[8px] p-2 bg-(--accent-soft)">
                  {t("noteTable.confirm")}
                  <div className="flex justify-end gap-1 mt-1">
                    <button className="petal-tool" type="button" onClick={cancel}>{t("tableCard.cancel")}</button>
                    <button className="rounded-full px-2 bg-(--danger) text-white" type="button" onClick={() => apply(action)}>{t("tableCard.remove")}</button>
                  </div>
                </div>
              </EditTools>}
            </div>;
          })}
        </div>
      </PetalPopover>}
    </AnimatePresence>, document.body)}
  </>;
}
