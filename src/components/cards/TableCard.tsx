import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Rows2PlusBottom, Rows2PlusTop, Trash2, UnfoldVertical } from "lucide-react";
import { columnOptions, STATUS_VALUES, withOptions } from "@/lib/tableStatus";
import { changeSpan, insertMatrixRow, patchColumn, removeMatrixColumn, removeMatrixRow, spanAt } from "@/lib/matrixCells";
import { useI18n } from "@/i18n";
import type { TableCardData, TableColumnDef } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { EditTools, useEditSurface } from "./EditTools";
import { EntryGrip } from "./EntryGrip";
import { MatrixCell, type MatrixActions } from "./MatrixCell";
import { MatrixColumnResize, columnWidth, matrixWidth } from "./MatrixColumnResize";
import { TableOptions } from "./TableOptions";
import { ConfirmRemoval, TablePopover } from "./TablePopover";
import { useMatrixMotion } from "./useMatrixMotion";

interface TableCardProps {
  data: TableCardData;
  editMode: boolean;
  onChange: (next: TableCardData) => void;
}

type Menu = {
  id: number;
  anchor: HTMLButtonElement;
  column?: string;
  row?: string;
  insert?: boolean;
  merge?: boolean;
  optionsFor?: string[];
};

function parseDelimitedText(raw: string): string[][] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd();
  if (!normalized) return [];
  const delimiter = normalized.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"' && normalized[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  rows.push(row);
  return rows;
}

export function TableCard({ data, editMode, onChange }: TableCardProps) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const [menu, setMenu] = useState<Menu>();
  const menuId = useRef(0);
  const { table, capture, focusCell, addRowButton } = useMatrixMotion(data);
  const activeRow = menu?.row && !menu.column ? data.rows.findIndex(row => row.id === menu.row) : -1;
  const column = menu && data.columns.find(c => c.id === menu.column);
  const mergeRow = menu?.merge ? data.rows.findIndex(row => row.id === menu.row) : -1;
  const span = column && mergeRow >= 0 ? spanAt(data.rows, mergeRow, column.id) : 0;
  const close = () => setMenu(undefined);
  function toggle(anchor: HTMLButtonElement, context: Omit<Menu, "id" | "anchor">) {
    if (menu?.anchor === anchor) close();
    else setMenu({ id: ++menuId.current, ...context, anchor });
  }

  useLayoutEffect(() => {
    if (menu && (!editMode || !menu.anchor.isConnected)) close();
  }, [editMode, menu, data]);

  const updateColumn = (colId: string, patch: Partial<TableColumnDef>) => {
    onChange({
      ...data,
      columns: data.columns.map((c) => (c.id === colId ? patchColumn(c, patch) : c)),
    });
  };

  const moveColumn = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= data.columns.length) return;
    capture();
    const nextCols = [...data.columns];
    const [moved] = nextCols.splice(index, 1);
    nextCols.splice(target, 0, moved);
    onChange({ ...data, columns: nextCols });
  };

  const removeColumn = (colId: string) => {
    if (data.columns.length <= 1) return;
    const index = data.columns.findIndex(col => col.id === colId);
    focusCell.current = { column: Math.min(index, data.columns.length - 2), adjacent: true };
    capture({ column: index });
    onChange({
      ...data,
      columns: data.columns.filter((c) => c.id !== colId),
      rows: data.rows.map(row => removeMatrixColumn(row, colId)),
    });
  };

  const addColumn = (index = data.columns.length) => {
    close();
    capture();
    focusCell.current = { column: index };
    const newCol: TableColumnDef = {
      id: `col-${crypto.randomUUID()}`,
      label: `${t("tableCard.columnNamePlaceholder")} ${data.columns.length + 1}`,
      kind: "text",
    };
    onChange({
      ...data,
      columns: [...data.columns.slice(0, index), newCol, ...data.columns.slice(index)],
      rows: data.rows.map((r) => ({
        ...r,
        cells: { ...r.cells, [newCol.id]: "" },
      })),
    });
  };

  const addRow = (index = data.rows.length) => {
    close();
    capture();
    focusCell.current = { row: index };
    onChange({ ...data, rows: insertMatrixRow(data, index) });
  };

  const moveRow = (from: number, to: number) => {
    const rows = data.rows.slice();
    rows.splice(to, 0, ...rows.splice(from, 1));
    onChange({ ...data, rows });
  };

  const removeRow = () => {
    if (activeRow < 0 || menu?.insert) return;
    close();
    focusCell.current = { row: Math.min(activeRow, data.rows.length - 2), adjacent: true };
    capture({ row: activeRow + 1 });
    onChange({ ...data, rows: removeMatrixRow(data.rows, activeRow) });
  };

  const merge = (direction: -1 | 0 | 1) => {
    if (!column || !span) return;
    const col = data.columns.indexOf(column);
    let start = mergeRow;
    if (direction < 0) {
      do { start--; } while (start > 0 && !spanAt(data.rows, start, column.id));
    }
    const cells = table.current?.tBodies[0]?.rows[start]?.cells;
    const anchor = Array.from(cells ?? []).find(cell => cell.dataset.column === column.id);
    anchor?.querySelector<HTMLButtonElement>("[data-merge]")?.focus({ preventScroll: true });
    close();
    if (direction) capture({ cell: { row: (direction < 0 ? mergeRow : mergeRow + span) + 1, column: col } });
    else capture();
    onChange({ ...data, rows: changeSpan(data.rows, mergeRow, column.id, direction) });
  };

  const updateCell = (indices: number[], colId: string, value: string) => {
    const targets = new Set(indices);
    onChange({
      ...data,
      rows: data.rows.map((r, i) => (targets.has(i) ? { ...r, cells: { ...r.cells, [colId]: value } } : r)),
    });
  };

  const handlePaste = (e: React.ClipboardEvent, startRowIdx: number, startColIdx: number, optionCell: boolean, indices: number[]) => {
    if (!editMode) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const isTabular = text.includes("\t") || text.includes("\n");
    if (!isTabular && !optionCell) return;

    const matrix = isTabular ? parseDelimitedText(text) : [[text.trim()]];
    if (matrix.length === 0) return;

    e.preventDefault();
    const maxColsNeeded = startColIdx + Math.max(...matrix.map((r) => r.length));
    const nextCols = [...data.columns];
    while (nextCols.length < maxColsNeeded) {
      nextCols.push({
        id: `col-${crypto.randomUUID()}`,
        label: `${t("tableCard.columnNamePlaceholder")} ${nextCols.length + 1}`,
        kind: "text",
      });
    }

    const nextRows = data.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
    while (nextRows.length < startRowIdx + matrix.length) {
      nextRows.push({
        id: `row-${crypto.randomUUID()}`,
        cells: {},
      });
    }

    matrix.forEach((pastedRow, rOffset) => {
      const targetRow = nextRows[startRowIdx + rOffset];
      pastedRow.forEach((val, cOffset) => {
        const targetCol = nextCols[startColIdx + cOffset];
        if (targetCol) {
          targetRow.cells[targetCol.id] = val;
        }
      });
    });
    if (optionCell && !isTabular) {
      for (const i of indices) nextRows[i].cells[nextCols[startColIdx].id] = matrix[0][0];
    }

    // A paste can introduce new choices. Keep them selectable instead of
    // substituting a fallback or silently losing the incoming values.
    for (let i = startColIdx; i < maxColsNeeded; i++) {
      const col = nextCols[i];
      if (col.kind !== "status") continue;
      const options = columnOptions(col, nextRows);
      if (options.length > (col.options ?? STATUS_VALUES).length) nextCols[i] = { ...col, ...withOptions(col, options) };
    }
    capture();
    onChange({ ...data, columns: nextCols, rows: nextRows });
  };

  // Committed handlers always reference the latest data, including when
  // the user starts editing a second cell before the first save completes.
  const handlers: MatrixActions = {
    merge: (anchor, column, row) => toggle(anchor, { column, row, merge: true }),
    options: (anchor, column, row, optionsFor) => toggle(anchor, { column, row, optionsFor }),
    update: updateCell,
    paste: handlePaste,
  };
  const actions = useRef(handlers);
  useLayoutEffect(() => { actions.current = handlers; });

  return (
    <div className="h-full flex flex-col @container">
      {/* Open Borderless Editorial Table (Horizontal Hairlines Only) */}
      <div ref={surface} className={`relative flex-1 petal-scroll @container/matrix ${editMode ? "scroll-pr-11" : ""}`}>
        <table
          ref={table}
          className="table-fixed border-separate border-spacing-0 text-left"
          style={{ width: matrixWidth(data.columns) }}
          onFocus={event => {
            // WebKit's Tab navigation can leave a header behind the sticky
            // tools. Structural edits already reveal their field smoothly.
            if (focusCell.current) return;
            const view = surface.current;
            const cell = event.target.closest<HTMLTableCellElement>("th, td");
            if (!view || !cell?.nextElementSibling || !event.target.matches(":focus-visible")) return;
            const rect = cell.getBoundingClientRect();
            const left = view.getBoundingClientRect().left;
            const right = left + view.clientWidth - (cell.parentElement?.lastElementChild?.clientWidth ?? 0);
            const dx = rect.left < left ? rect.left - left : Math.max(0, rect.right - right);
            if (Math.abs(dx) >= 1) view.scrollLeft += dx;
          }}
        >
          <thead className="sticky top-0 z-10 bg-(--card-surface) shadow-[0_1px_var(--card-border)] transition-colors duration-200">
            <tr>
              {data.columns.map((col) => (
                <th
                  key={col.id}
                  data-column={col.id}
                  style={{ width: columnWidth(col.width) }}
                  className="group/th relative py-2 pr-6 first:pl-0 text-[12px] font-[550] text-(--ink-secondary)"
                >
                  <div className="petal-name-line min-w-0 whitespace-nowrap text-[12px] font-medium">
                    <span
                      className={editMode ? "block truncate invisible" : "block truncate"}
                      data-find-ignore={editMode ? "" : undefined}
                      aria-hidden={editMode}
                    >
                      {col.label || <br />}
                    </span>
                    {editMode && (
                      <input
                        type="text"
                        value={col.label}
                        onChange={(e) => updateColumn(col.id, { label: e.target.value })}
                        aria-label={t("tableCard.columnNamePlaceholder")}
                        placeholder={t("tableCard.columnNamePlaceholder")}
                        className="absolute inset-0 block w-full bg-transparent placeholder:text-(--ink-muted) outline-none"
                      />
                    )}
                  </div>
                  {editMode && (
                    <button
                      type="button"
                      aria-expanded={menu?.column === col.id && !menu.row}
                      aria-label={`${t("tableCard.columnNamePlaceholder")} · ${col.label}`}
                      onClick={event => toggle(event.currentTarget, { column: col.id })}
                      className="absolute right-2 top-1/2 -translate-y-1/2 grid size-4 place-items-center rounded-full text-(--ink-muted) hover:bg-(--accent-soft) hover:text-(--ink-primary) aria-expanded:text-(--accent) transition-colors"
                    >
                      <ChevronDown className="size-3" strokeWidth={1.5} />
                    </button>
                  )}
                  {editMode && (
                    <MatrixColumnResize
                      columns={data.columns}
                      column={col}
                      onWidth={(width, animate) => {
                        if (col.width === width) return;
                        if (animate) capture();
                        updateColumn(col.id, { width });
                      }}
                    />
                  )}
                </th>
              ))}
              <th aria-hidden className={`sticky right-0 z-10 w-11 transition-colors duration-150 ${editMode ? "bg-(--card-surface)" : "pointer-events-none bg-transparent"}`} />
            </tr>
          </thead>

          <tbody className="petal-sort-list">
            {data.rows.map((row, rowIdx) => (
              <tr key={row.id} data-row={row.id} className="h-10 hover:bg-(--accent-soft)/35 transition-colors">
                {data.columns.map((col, colIdx) => {
                  const size = spanAt(data.rows, rowIdx, col.id);
                  if (!size) return null;
                  return (
                    <MatrixCell
                      key={col.id}
                      row={row}
                      rowCount={data.rows.length}
                      mergedRows={size > 1 ? data.rows : undefined}
                      start={rowIdx}
                      size={size}
                      editMode={editMode}
                      column={col}
                      colIndex={colIdx}
                      active={menu?.column === col.id ? menu.optionsFor?.[0] : undefined}
                      merging={menu?.column === col.id && mergeRow === rowIdx}
                      actions={actions}
                    />
                  );
                })}
                <td className={`sticky right-0 z-[1] w-11 transition-colors duration-150 ${editMode ? "petal-row-actions" : "pointer-events-none bg-transparent"}`}>
                  {editMode && (
                    <div className="petal-row-tools absolute top-1/2 -translate-y-1/2 right-0 flex items-center">
                      {data.rows.length > 1 && <EntryGrip label={t("tableCard.reorder")} onMove={moveRow} />}
                      <div className="flex flex-col">
                        {[true, false].map(insert => {
                          const Icon = insert ? Plus : Trash2;
                          const label = t(insert ? "tableCard.insertRow" : "tableCard.deleteRow");
                          return (
                            <PetalTooltip key={label} label={label}>
                              <button
                                type="button"
                                aria-label={label}
                                aria-expanded={activeRow === rowIdx && menu?.insert === insert}
                                onClick={event => toggle(event.currentTarget, { row: row.id, insert })}
                                className={`size-5 rounded-full grid place-items-center text-(--ink-muted) transition-colors hover:bg-(--accent-soft) ${insert ? "hover:text-(--accent)" : "hover:text-(--danger)"}`}
                              >
                                <Icon className="size-3" strokeWidth={1.6} />
                              </button>
                            </PetalTooltip>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {createPortal(
        <AnimatePresence>
          {editMode && menu && column && !menu.merge && (
            <TableOptions
              key={menu.id}
              anchor={menu.anchor}
              column={column}
              rowIds={menu.optionsFor}
              data={data}
              onEditOptions={() => {
                // The cell button disappears when a choice column becomes
                // text. Keep this same editor attached to the column header.
                const cell = table.current?.tHead?.rows[0]?.cells[data.columns.indexOf(column)];
                const anchor = cell?.querySelector("button");
                if (anchor) setMenu({ id: menu.id, column: column.id, anchor });
              }}
              onMove={delta => moveColumn(data.columns.indexOf(column), delta)}
              onInsert={addColumn}
              onDelete={() => {
                close();
                removeColumn(column.id);
              }}
              onChange={next => {
                capture();
                onChange(next);
              }}
              onClose={close}
            />
          )}
          {editMode && menu?.merge && span > 0 && (
            <TablePopover key={menu.id} anchor={menu.anchor} placement="cell" onClose={close}>
              {([-1, 1, 0] as const).map(direction => {
                if (direction === -1 && mergeRow === 0) return null;
                if (direction === 1 && mergeRow + span === data.rows.length) return null;
                if (!direction && span === 1) return null;
                const Icon = direction === -1 ? ArrowUp : direction === 1 ? ArrowDown : UnfoldVertical;
                return (
                  <button
                    type="button"
                    key={direction}
                    className="flex items-center gap-2 text-left min-h-8 w-full px-2 rounded-[8px] hover:bg-(--accent-soft) transition-colors"
                    onClick={() => merge(direction)}
                  >
                    <Icon className="size-3.5 shrink-0 text-(--accent)" strokeWidth={1.5} />
                    {t(direction === -1 ? "tableCard.mergeAbove" : direction === 1 ? "tableCard.mergeBelow" : "tableCard.splitCell")}
                  </button>
                );
              })}
            </TablePopover>
          )}
          {editMode && menu && activeRow >= 0 && (
            <TablePopover key={menu.id} anchor={menu.anchor} placement="row" onClose={close}>
              {menu.insert ? ([Rows2PlusTop, Rows2PlusBottom].map((Icon, delta) => (
                <button
                  key={delta}
                  type="button"
                  className="flex items-center gap-2 text-left h-8 w-full px-2 rounded-[8px] hover:bg-(--accent-soft) transition-colors"
                  onClick={() => addRow(activeRow + delta)}
                >
                  <Icon className="size-3.5 text-(--accent)" strokeWidth={1.6} />
                  {t(delta ? "tableCard.below" : "tableCard.above")}
                </button>
              ))) : <ConfirmRemoval
                message={t("tableCard.confirmRow", { n: activeRow + 1 })}
                onCancel={() => {
                  menu.anchor.focus({ preventScroll: true });
                  close();
                }}
                onConfirm={removeRow}
              />}
            </TablePopover>
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* Action Footer (Edit Mode Only) */}
      <EditTools open={editMode}>
        <div className="pt-2 flex items-center justify-between gap-2 @container">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              ref={addRowButton}
              type="button"
              onClick={() => addRow()}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-(--accent)" strokeWidth={1.9} />
              <span>{t("tableCard.addRow")}</span>
            </button>
            <button
              type="button"
              onClick={() => addColumn()}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-(--accent)" strokeWidth={1.9} />
              <span>{t("tableCard.addColumn")}</span>
            </button>
          </div>
          <span className="text-[10.5px] text-(--ink-muted) @max-[310px]:hidden">
            {t("tableCard.pasteHint")}
          </span>
        </div>
      </EditTools>
    </div>
  );
}
