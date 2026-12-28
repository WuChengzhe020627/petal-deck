import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { useI18n } from "@/i18n";
import type { TableColumnDef } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";

const min = 80;
const max = 640;
const clamp = (width: number) => Math.round(Math.max(min, Math.min(width, max)));

export function columnWidth(value?: number) {
  return value && Number.isFinite(value) ? clamp(value) : undefined;
}

// A resized column changes only its own track. All other automatic columns
// continue responding to the card, even after Lumen or a side rail opens.
export function matrixWidth(columns: TableColumnDef[], resizing?: TableColumnDef, width?: number) {
  let fixed = 44; // sticky row tools
  let auto = 0;
  for (const col of columns) {
    const size = col === resizing ? width : columnWidth(col.width);
    if (size) fixed += size;
    else auto++;
  }
  const responsive = `max(clamp(60px, 100cqw - 44px, 105px), (100cqw - 44px) / ${columns.length || 1})`;
  return `calc(${fixed}px + ${auto} * ${responsive})`;
}

export function MatrixColumnResize({ columns, column, onWidth }: {
  columns: TableColumnDef[];
  column: TableColumnDef;
  onWidth: (width?: number, animate?: boolean) => void;
}) {
  const { t } = useI18n();
  const cancel = useRef<() => void>(undefined);
  const commit = useRef(onWidth);
  useLayoutEffect(() => { commit.current = onWidth; });
  useLayoutEffect(() => () => cancel.current?.(), [columns]);

  function start(event: PointerEvent<HTMLSpanElement>) {
    if (event.button !== 0 || !event.isPrimary || cancel.current) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const header = handle.closest("th")!;
    const table = header.closest("table")!;
    const startX = event.clientX;
    const startWidth = header.getBoundingClientRect().width;
    const oldTable = table.style.width;
    const oldHeader = header.style.width;
    const origin = table.parentElement!.scrollLeft;
    const pointer = event.pointerId;
    let width: number | undefined;
    handle.setPointerCapture(pointer);
    handle.focus({ preventScroll: true });
    function preview(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointer || (width === undefined && Math.abs(e.clientX - startX) < 3)) return;
      width = clamp(startWidth + e.clientX - startX);
      header.style.width = width + "px";
      table.style.width = matrixWidth(columns, column, width);
    }
    function end(save: boolean) {
      if (!cancel.current) return;
      cancel.current = undefined;
      handle.removeEventListener("pointermove", preview);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", abort);
      handle.removeEventListener("lostpointercapture", abort);
      window.removeEventListener("blur", abort);
      window.removeEventListener("keydown", escape, true);
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      if (width === undefined) return;
      header.style.width = oldHeader;
      table.style.width = oldTable;
      if (save) commit.current(width);
      else if (table.parentElement) table.parentElement.scrollLeft = origin;
    }
    function up(e: globalThis.PointerEvent) {
      preview(e);
      end(true);
    }
    function abort() { end(false); }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      abort();
    }
    cancel.current = abort;
    handle.addEventListener("pointermove", preview);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", abort);
    handle.addEventListener("lostpointercapture", abort);
    window.addEventListener("blur", abort);
    window.addEventListener("keydown", escape, true);
  }

  return (
    <span className="absolute right-0 inset-y-1 grid place-items-center">
      <PetalTooltip label={t("tableCard.widthHint")}>
        <span
          tabIndex={0}
          role="separator"
          aria-orientation="vertical"
          aria-label={`${t("tableCard.resizeColumn")} · ${column.label}`}
          aria-keyshortcuts="ArrowLeft ArrowRight Home"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={columnWidth(column.width)}
          className="grid w-2 h-6 place-items-center cursor-col-resize touch-none select-none rounded-full text-(--ink-muted)/40 group-hover/th:text-(--ink-muted) hover:text-(--accent) active:text-(--accent) transition-colors"
          onPointerDown={start}
          onDoubleClick={() => onWidth(undefined, true)}
          onKeyDown={event => {
            if (cancel.current || !["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const width = event.currentTarget.closest("th")!.getBoundingClientRect().width;
            onWidth(event.key === "Home" ? undefined : clamp(width + (event.key === "ArrowLeft" ? -8 : 8)), true);
          }}
        >
          <span className="h-3.5 w-px rounded-full bg-current" />
        </span>
      </PetalTooltip>
    </span>
  );
}
