import { useLayoutEffect, useRef } from "react";
import { motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ArrowDown, ArrowUp, FilePlus2, Folder, FolderPlus, Layers } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { MAX_FOLDER_DEPTH } from "@/lib/folders";
import { popoverMotion } from "@/lib/motion";
import { canNest, type PageNode } from "./pageOrder";
import { PetalTooltip } from "./ui/PetalTooltip";

interface Props {
  anchor: HTMLButtonElement;
  item: PageNode;
  rows: PageNode[];
  onNew: (kind: PageNode["kind"]) => void;
  onMove: (parentId?: string, anchor?: string, after?: boolean) => void;
  onClose: () => void;
}

export function PageActions({ anchor, item, rows, onNew, onMove, onClose }: Props) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef(anchor);
  const parent = item.path.at(-1)?.id;
  const destinations = rows.filter(row => canNest(item, row));
  useDismissMenu(present, trigger, onClose, panel);

  useLayoutEffect(() => {
    const menu = panel.current;
    const rail = anchor.closest("aside");
    const list = anchor.closest("nav");
    if (!present || !menu || !rail || !list) return;
    const bounds = rail.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    // Keep the menu beside its trigger, outside the masked scroll area.
    menu.style.left = Math.min(innerWidth - menu.offsetWidth - 8, bounds.right + 3) + "px";
    menu.style.top = Math.max(8, Math.min(rect.top - 6, innerHeight - menu.offsetHeight - 8)) + "px";
    menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    const top = list.scrollTop;
    const dismiss = () => { if (top !== list.scrollTop) onClose(); };
    list.addEventListener("scroll", dismiss);
    window.addEventListener("resize", onClose);
    return () => {
      list.removeEventListener("scroll", dismiss);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, present, onClose]);

  const action = "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-(--accent-soft) hover:text-(--accent-hover) transition-colors disabled:opacity-40 disabled:pointer-events-none";
  return (
    <motion.div
      ref={panel}
      {...popoverMotion(reduced, 0)}
      inert={!present}
      aria-hidden={!present}
      role="menu"
      aria-label={item.label}
      className="petal-tree-menu petal-popover petal-scroll fixed z-50 w-[210px] max-h-[min(380px,80vh)] rounded-[14px] p-1.5 text-[12.5px] text-(--ink-body)"
      style={{ transformOrigin: "left center" }}
      onKeyDown={event => {
        if (event.key === "Tab") {
          anchor.focus({ preventScroll: true });
          onClose();
          return;
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? -1 :
          index + (event.key === "ArrowDown" ? 1 : -1);
        buttons.at(next % buttons.length)?.focus();
      }}
    >
      {item.kind === "folder" && <>
        <button className={action} type="button" role="menuitem" onClick={() => onNew("page")}>
          <FilePlus2 className="size-3.5" strokeWidth={1.5} /> {t("sidebar.newPage")}
        </button>
        {item.path.length + 1 < MAX_FOLDER_DEPTH &&
          <button className={action} type="button" role="menuitem" onClick={() => onNew("folder")}>
            <FolderPlus className="size-3.5" strokeWidth={1.5} /> {t("sidebar.newFolder")}
          </button>}
        <div className="petal-divider mx-2 my-1" />
      </>}
      <button className={action} type="button" role="menuitem" disabled={!item.before}
        onClick={() => onMove(parent, item.before)}>
        <ArrowUp className="size-3.5" strokeWidth={1.5} /> {t("sidebar.moveUp")}
      </button>
      <button className={action} type="button" role="menuitem" disabled={!item.after}
        onClick={() => onMove(parent, item.after, true)}>
        <ArrowDown className="size-3.5" strokeWidth={1.5} /> {t("sidebar.moveDown")}
      </button>
      {(parent || destinations.length > 0) && <>
        <div className="petal-divider mx-2 my-1" />
        <div className="px-2 py-1 text-[11px] font-medium text-(--ink-secondary)">{t("sidebar.moveTo")}</div>
        {parent && <button className={action} type="button" role="menuitem" onClick={() => onMove()}>
          <Layers className="size-3.5" strokeWidth={1.5} /> {t("sidebar.root")}
        </button>}
        {destinations.map(row => {
          const path = [...row.path.map(folder => folder.name), row.label].join(" / ");
          return (
            <PetalTooltip key={row.key} label={path}>
              <button className={action} type="button" role="menuitem" aria-label={path}
                style={{ paddingLeft: 8 + Math.min(row.path.length, 5) * 12 }}
                onClick={() => onMove(row.id)}>
                <Folder className="size-3.5 shrink-0" strokeWidth={1.5} />
                <span className="truncate">{row.label}</span>
              </button>
            </PetalTooltip>
          );
        })}
      </>}
    </motion.div>
  );
}
