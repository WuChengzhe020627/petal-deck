import { memo, useState, type RefObject } from "react";
import { ChevronDown, FoldVertical, UnfoldVertical } from "lucide-react";
import { useI18n } from "@/i18n";
import { valueGroups } from "@/lib/matrixCells";
import type { TableColumnDef, TableRowItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { InlineField } from "./CardFields";
import { OptionLabel } from "./TableOptions";

export interface MatrixActions {
  merge: (anchor: HTMLButtonElement, column: string, row: string) => void;
  options: (anchor: HTMLButtonElement, column: string, row: string, ids: string[]) => void;
  update: (indices: number[], column: string, value: string) => void;
  paste: (event: React.ClipboardEvent, index: number, column: number, option: boolean, indices: number[]) => void;
}

interface MatrixCellProps {
  row: TableRowItem;
  mergedRows?: TableRowItem[];
  rowCount: number;
  start: number;
  size: number;
  editMode: boolean;
  column: TableColumnDef;
  colIndex: number;
  active?: string;
  merging?: boolean;
  actions: RefObject<MatrixActions>;
}

// Only a merged cell needs its neighbours. Ordinary cells keep their own row
// identity when a value elsewhere changes in a large, pasted matrix.
export const MatrixCell = memo(function MatrixCell({
  row: origin, mergedRows, rowCount, start, size, editMode, column, colIndex, active, merging, actions,
}: MatrixCellProps) {
  const { t } = useI18n();
  // Don't coalesce a label with the next one halfway through typing, or
  // unmount the active field when the user clears it before replacing it.
  const [editing, setEditing] = useState<{ groups: number[][]; start: number; ids: string[] }>();
  const at = (i: number) => mergedRows?.[i] ?? origin;
  const locked = editMode && editing?.start === start && editing.ids.length === size &&
    editing.ids.every((id, index) => at(start + index).id === id);
  const groups = locked ? editing.groups : mergedRows ? valueGroups(mergedRows, start, size, column.id) : [[start]];
  const Icon = size > 1 ? UnfoldVertical : FoldVertical;
  return (
    <td
      rowSpan={size}
      data-column={column.id}
      className={`group/cell relative py-2.5 pr-5 align-middle ${start + size < rowCount ? "border-b border-(--card-border)" : ""}`}
      onFocus={event => {
        if (mergedRows && !locked && event.target instanceof HTMLTextAreaElement) {
          setEditing({ groups, start, ids: mergedRows.slice(start, start + size).map(row => row.id) });
        }
      }}
      onBlur={event => {
        if (editing && !event.currentTarget.contains(event.relatedTarget)) setEditing(undefined);
      }}
    >
      {groups.map(indices => {
        const index = indices[0];
        const row = at(index);
        const val = row.cells[column.id] ?? "";
        if (column.kind === "status") {
          const label = val.trim() ? (
            <span key={val} className="petal-fade-in min-w-0 flex gap-2 items-center">
              <OptionLabel column={column} value={val} />
            </span>
          ) : (
            <span aria-hidden className="petal-fade-in w-2.5 h-px bg-(--ink-muted)" />
          );
          const classes = "relative pr-3.5 flex w-fit max-w-full items-center gap-2 text-[13px] leading-5 text-(--ink-body) min-h-5 min-w-10";
          return editMode ? (
            <button
              key={row.id}
              data-find-text
              type="button"
              tabIndex={0}
              aria-label={val.trim() ? undefined : t("tableCard.choose")}
              aria-expanded={active === row.id}
              onPaste={event => actions.current.paste(event, index, colIndex, true, indices)}
              onClick={event => actions.current.options(event.currentTarget, column.id, origin.id, indices.map(i => at(i).id))}
              className={`${classes} text-left hover:bg-(--accent-soft) rounded-[7px] transition-colors`}
            >
              {label}
              <ChevronDown className="absolute right-0 w-3 h-3 text-(--ink-muted)" strokeWidth={1.5} />
            </button>
          ) : (
            <span key={row.id} className={classes}>{label}</span>
          );
        }
        return (
          <InlineField
            key={column.kind + row.id}
            label={t("tableCard.cellPlaceholder")}
            value={val}
            editMode={editMode}
            onChange={value => actions.current.update(indices, column.id, value)}
            onPaste={event => {
              actions.current.paste(event, index, colIndex, false, indices);
              if (event.defaultPrevented) setEditing(undefined);
            }}
            className={`petal-fade-in leading-5 min-w-0 ${column.kind === "mono"
              ? "petal-cell-code text-(--ink-secondary)"
              : colIndex === 0
                ? "text-[13px] font-medium text-(--ink-primary)"
                : "text-[13px] text-(--ink-body)"
            }`}
          />
        );
      })}
      {editMode && rowCount > 1 && (
        <div className="absolute right-0 top-1/2 -translate-y-1/2 flex">
          <PetalTooltip label={t("tableCard.cellActions")}>
            <button
              type="button"
              tabIndex={0}
              data-merge=""
              aria-label={t("tableCard.cellActions")}
              aria-expanded={!!merging}
              onClick={event => actions.current.merge(event.currentTarget, column.id, origin.id)}
              className={`grid size-5 place-items-center rounded-full hover:bg-(--accent-soft) hover:text-(--accent) transition-[color,background-color,opacity] duration-150 aria-expanded:text-(--accent) ${size > 1 ? "text-(--accent)" : "text-(--ink-muted) [@media(hover:hover)]:opacity-0 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100 aria-expanded:opacity-100"}`}
            >
              <Icon className="size-3.5 petal-fade-in" strokeWidth={1.5} />
            </button>
          </PetalTooltip>
        </div>
      )}
    </td>
  );
});
