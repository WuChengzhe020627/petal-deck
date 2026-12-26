import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useI18n } from "@/i18n";
import { panelSpring } from "@/lib/motion";
import { restoreFocus } from "@/lib/restoreFocus";
import { PetalTooltip } from "./ui/PetalTooltip";

export function SidebarLabel({ children, hint }: { children: string; hint?: string }) {
  const [clipped, setClipped] = useState(false);

  return (
    <PetalTooltip label={clipped ? [children, hint].filter(Boolean).join(" · ") : ""}>
      <span
        className="truncate"
        onMouseEnter={({ currentTarget }) =>
          setClipped(currentTarget.scrollWidth > currentTarget.clientWidth)
        }
      >
        {children}
        {hint && <span aria-hidden className="petal-fade-in ml-2 text-[11.5px] font-normal text-(--ink-muted)">{hint}</span>}
      </span>
    </PetalTooltip>
  );
}

// Keep page navigation local to the list. scrollIntoView can also pan its
// ancestors horizontally while the drawer is still narrower than its content.
export function revealPage(row: HTMLDivElement | null) {
  const nav = row?.closest<HTMLElement>("nav, [data-spaces]");
  if (!row || !nav) return;
  const bounds = nav.getBoundingClientRect();
  const item = row.getBoundingClientRect();
  const edge = parseFloat(getComputedStyle(nav).scrollPaddingTop) || 0;
  const above = item.top - (bounds.top + edge);
  const below = item.bottom - (bounds.bottom - edge);
  if (above < 0) nav.scrollTop += above;
  else if (below > 0) nav.scrollTop += below;
}

export function SidebarRow({
  kind,
  position,
  children,
  title,
  confirming,
  onCancel,
  onDelete,
}: {
  kind: "page" | "folder" | "space";
  position?: number;
  children: React.ReactNode;
  title: string;
  confirming: boolean;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const origin = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (confirming && present) cancel.current?.focus({ preventScroll: true });
  }, [confirming, present]);
  function dismiss() {
    restoreFocus(() => origin.current?.querySelector<HTMLButtonElement>("[data-danger]"));
    onCancel();
  }
  const transition = reduced
    ? { duration: 0 }
    : { ...panelSpring, opacity: { duration: 0.13 } };
  const collapsed = kind !== "space"
    ? { height: 34, borderRadius: 17, opacity: 0 }
    : { height: 32, borderRadius: 9, opacity: 0 };
  // Measuring auto -> collapsed temporarily shortens a scrolled list and
  // jumps its last row. Measure the unscaled content separately instead.
  const [expandedHeight, setExpandedHeight] = useState(collapsed.height);
  const trackConfirmation = useCallback((panel: HTMLDivElement | null) => {
    const content = panel?.firstElementChild;
    if (!panel || !content) return;
    let lastHeight = 0;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === content) {
          setExpandedHeight(content.getBoundingClientRect().height + 2); // Both border edges
        } else {
          const height = entry.contentRect.height;
          if (height > lastHeight) revealPage(panel);
          lastHeight = height;
        }
      }
    });
    observer.observe(panel);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  const resize = {
    duration: reduced ? 0 : 0.25,
    ease: [0.32, 0.09, 0.24, 1] as const,
  };

  return (
    <motion.div
      inert={!present}
      aria-hidden={!present}
      layout={position !== undefined && !reduced ? "position" : false}
      layoutDependency={position}
      className={`petal-sidebar-row flow-root ${kind === "space" ? "[--label-start:24px]" : "[--label-start:26px]"} ${present ? "" : "overflow-clip"}`}
      initial={reduced || position === undefined ? false : { height: 0, opacity: 0 }}
      animate={position === undefined ? undefined : { height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transition}
    >
      {/* Share a single grid cell so the confirmation can grow from the row
          height without stretching the text or displacing the active dot. */}
      <div className="grid grid-cols-1 items-start">
        <div
          ref={origin}
          inert={confirming}
          className={`col-start-1 row-start-1 transition-opacity duration-150 ${
            confirming ? "opacity-0" : ""
          }`}
        >
          {children}
        </div>
        <div
          inert={!confirming}
          className="col-start-1 row-start-1 relative z-20"
          onKeyDown={event => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            dismiss();
          }}
        >
          <AnimatePresence initial={false}>
            {confirming && (
              <motion.div
                ref={trackConfirmation}
                initial={collapsed}
                animate={{ height: expandedHeight, borderRadius: 12, opacity: 1, pointerEvents: "auto" }}
                transition={{ ...resize, opacity: { duration: reduced ? 0 : 0.1 } }}
                exit={{
                  ...collapsed,
                  pointerEvents: "none",
                  transition: {
                    ...resize,
                    opacity: reduced ? { duration: 0 } : { delay: 0.1, duration: 0.15 },
                  },
                }}
                className="petal-delete-panel overflow-clip bg-white border border-[#F3CCD9]"
              >
                {/* Keep the curved bottom edge on the moving frame while the controls dissolve. */}
                <motion.div
                  className="pl-[calc(var(--label-start)-1px)] pr-2.5 py-2 space-y-1.5"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { delay: 0.06, duration: 0.14 }}
                  exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1 } }}
                >
                  <div className="text-[12px] text-(--ink-primary) line-clamp-3 [overflow-wrap:anywhere]">
                    {t(kind === "space" ? "sidebar.confirmDeleteSpace" : kind === "folder"
                      ? "sidebar.confirmDeleteFolder" : "sidebar.confirmDeletePage", { name: title })}
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <button
                      ref={cancel}
                      type="button"
                      onClick={dismiss}
                      className="px-2 py-0.5 rounded-[6px] text-[11px] text-(--ink-secondary) hover:bg-(--accent-soft)"
                    >
                      {t("sidebar.cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={onDelete}
                      className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-(--danger) text-white hover:opacity-90"
                    >
                      {t("sidebar.delete")}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}
