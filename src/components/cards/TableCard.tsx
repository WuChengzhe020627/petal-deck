import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, useReducedMotion } from "framer-motion";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { columnOptions, STATUS_VALUES } from "@/lib/tableStatus";
import { useI18n } from "@/i18n";
import type { TableCardData, TableColumnDef, TableRowItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { InlineField } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";
import { OptionLabel, TableOptions } from "./TableOptions";

interface TableCardProps {
  data: TableCardData;
  editMode: boolean;
  onChange: (next: TableCardData) => void;
}

type Menu = { id: number; column: string; row?: string; anchor: HTMLButtonElement };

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
  const table = useRef<HTMLTableElement>(null);
  const reduced = useReducedMotion();
  const previous = useRef<Map<string, number> | null>(null);
  const column = menu && data.columns.find(c => c.id === menu.column);
  const close = () => setMenu(undefined);
  function toggle(anchor: HTMLButtonElement, column: string, row?: string) {
    if (menu?.anchor === anchor) close();
    else setMenu({ id: ++menuId.current, column, row, anchor });
  }

  useLayoutEffect(() => {
    if (menu && (!editMode || !menu.anchor.isConnected)) close();
  }, [editMode, menu, data]);

  // Measure the final track positions once, then animate just the visible
  // cells. All rows (including input fields) retain their IDs and values.
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = null;
    const grid = table.current;
    if (!grid || !before || reduced) return;
    const offsets = Array.from(grid.rows[0].cells, cell => {
      const old = before.get(cell.dataset.column ?? "");
      return old === undefined ? 0 : old - cell.getBoundingClientRect().left;
    });
    const viewport = surface.current!.getBoundingClientRect();
    const visible = [grid.rows[0]];
    for (const row of grid.tBodies[0].rows) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom < viewport.top) continue;
      if (rect.top > viewport.bottom) break;
      visible.push(row);
    }
    for (const row of visible) {
      offsets.forEach((dx, index) => {
        if (!dx) return;
        row.cells[index].animate([
          { transform: `translateX(${dx}px)`, opacity: 1 },
          { opacity: 0.5, offset: 0.4 },
          { transform: "translateX(0)", opacity: 1 },
        ], { id: "matrix-move", duration: 230, easing: "cubic-bezier(.28,.1,.25,1)" });
      });
    }
  }, [data.columns, reduced, surface]);

  const updateColumn = (colId: string, patch: Partial<TableColumnDef>) => {
    onChange({
      ...data,
      columns: data.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)),
    });
  };

  const moveColumn = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= data.columns.length) return;
    const grid = table.current;
    if (!reduced && grid) {
      previous.current = new Map(Array.from(grid.rows[0].cells, cell =>
        [cell.dataset.column ?? "", cell.getBoundingClientRect().left]));
      for (const animation of grid.getAnimations({ subtree: true })) {
        if (animation.id === "matrix-move") animation.cancel();
      }
    }
    const nextCols = [...data.columns];
    const [moved] = nextCols.splice(index, 1);
    nextCols.splice(target, 0, moved);
    onChange({ ...data, columns: nextCols });
  };

  const removeColumn = (colId: string) => {
    if (data.columns.length <= 1) return;
    onChange({
      ...data,
      columns: data.columns.filter((c) => c.id !== colId),
      rows: data.rows.map((r) => {
        const nextCells = { ...r.cells };
        delete nextCells[colId];
        return { ...r, cells: nextCells };
      }),
    });
  };

  const addColumn = () => {
    const newCol: TableColumnDef = {
      id: `col-${crypto.randomUUID().slice(0, 6)}`,
      label: `${t("tableCard.columnNamePlaceholder")} ${data.columns.length + 1}`,
      kind: "text",
    };
    onChange({
      ...data,
      columns: [...data.columns, newCol],
      rows: data.rows.map((r) => ({
        ...r,
        cells: { ...r.cells, [newCol.id]: "" },
      })),
    });
  };

  const addRow = () => {
    const cells: Record<string, string> = {};
    for (const col of data.columns) {
      cells[col.id] = col.kind === "status" && !col.options ? "Planned" : "";
    }
    const newRow: TableRowItem = {
      id: `row-${crypto.randomUUID().slice(0, 6)}`,
      cells,
    };
    onChange({ ...data, rows: [...data.rows, newRow] });
  };

  const removeRow = (rowId: string) => {
    onChange({ ...data, rows: data.rows.filter((r) => r.id !== rowId) });
  };

  const updateCell = (rowId: string, colId: string, value: string) => {
    onChange({
      ...data,
      rows: data.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r)),
    });
  };

  const handlePaste = (e: React.ClipboardEvent, startRowIdx: number, startColIdx: number, optionCell = false) => {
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
        id: `col-${crypto.randomUUID().slice(0, 6)}`,
        label: `${t("tableCard.columnNamePlaceholder")} ${nextCols.length + 1}`,
        kind: "text",
      });
    }

    const nextRows = data.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
    while (nextRows.length < startRowIdx + matrix.length) {
      nextRows.push({
        id: `row-${crypto.randomUUID().slice(0, 6)}`,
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

    // A paste can introduce new choices. Keep them selectable instead of
    // substituting a fallback or silently losing the incoming values.
    for (let i = startColIdx; i < maxColsNeeded; i++) {
      const col = nextCols[i];
      if (col.kind !== "status") continue;
      const options = columnOptions(col, nextRows);
      if (options.length > (col.options ?? STATUS_VALUES).length) nextCols[i] = { ...col, options };
    }
    onChange({ ...data, columns: nextCols, rows: nextRows });
  };

  return (
    <div className="h-full flex flex-col @container">
      {/* Open Borderless Editorial Table (Horizontal Hairlines Only) */}
      <div ref={surface} className="flex-1 petal-scroll">
        <table ref={table} className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-(--card-surface) shadow-[0_1px_var(--card-border)] transition-colors duration-200">
            <tr>
              {data.columns.map((col) => (
                <th
                  key={col.id}
                  data-column={col.id}
                  className="group/th relative py-2 pr-4 @max-[440px]:pr-2 first:pl-0 text-[12px] font-[550] text-(--ink-secondary)"
                >
                  <div className="petal-name-line min-w-[58px] max-w-[240px] whitespace-nowrap text-[12px] font-medium">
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
                      onClick={event => toggle(event.currentTarget, col.id)}
                      className="absolute right-0 top-1/2 -translate-y-1/2 grid size-4 place-items-center rounded-full text-(--ink-muted) hover:bg-(--accent-soft) hover:text-(--ink-primary) aria-expanded:text-(--accent) transition-colors"
                    >
                      <ChevronDown className="size-3" strokeWidth={1.5} />
                    </button>
                  )}
                </th>
              ))}
              <th aria-hidden className="w-5" />
            </tr>
          </thead>

          <tbody className="divide-y divide-(--card-border)">
            {data.rows.map((row, rowIdx) => (
              <tr key={row.id} className="group/tr hover:bg-(--accent-soft)/35 transition-colors">
                {data.columns.map((col, colIdx) => {
                  const val = row.cells[col.id] ?? "";
                  if (col.kind === "status") {
                    const label = val.trim() ? <OptionLabel column={col} value={val} /> : (
                      <span aria-hidden className="w-2.5 h-px bg-(--ink-muted)" />
                    );
                    const classes = "relative pr-3.5 inline-flex items-center gap-2 text-[13px] text-(--ink-body) min-h-5 min-w-[55px] max-w-[190px]";
                    return (
                      <td key={col.id} className="py-2.5 pr-4 @max-[440px]:pr-2">
                        {editMode ? (
                          <button
                            data-find-text
                            type="button"
                            aria-label={val.trim() ? undefined : t("tableCard.choose")}
                            aria-expanded={menu?.column === col.id && menu.row === row.id}
                            onPaste={event => handlePaste(event, rowIdx, colIdx, true)}
                            onClick={event => toggle(event.currentTarget, col.id, row.id)}
                            className={`${classes} text-left hover:bg-(--accent-soft) rounded-[7px] transition-colors`}
                          >
                            {label}
                            <ChevronDown className="absolute right-0 w-3 h-3 text-(--ink-muted)" strokeWidth={1.5} />
                          </button>
                        ) : (
                          <span className={classes}>{label}</span>
                        )}
                      </td>
                    );
                  }

                  return (
                    <td key={col.id} className="py-2.5 pr-4 @max-[440px]:pr-2">
                      <InlineField
                        label={t("tableCard.cellPlaceholder")}
                        value={val}
                        editMode={editMode}
                        onChange={(value) => updateCell(row.id, col.id, value)}
                        onPaste={(e) => handlePaste(e, rowIdx, colIdx)}
                        className={`${
                          val.length <= 16 && (colIdx === 0 || col.kind === "mono")
                            ? "petal-cell-short min-w-[58px]"
                            : "min-w-[120px] @max-[440px]:min-w-[78px]"
                        } ${
                          col.kind === "mono"
                            ? "font-mono-petal text-[12px] text-(--ink-body)"
                            : colIdx === 0
                              ? "text-[13px] font-medium text-(--ink-primary)"
                              : "text-[13px] text-(--ink-body)"
                        }`}
                      />
                    </td>
                  );
                })}
                <td className="relative w-5">
                  {editMode && (
                    <div className="absolute top-1/2 -translate-y-1/2 right-0 flex">
                      <PetalTooltip label={t("tableCard.deleteRow")}>
                        <button
                          type="button"
                          aria-label={t("tableCard.deleteRow")}
                          onClick={() => removeRow(row.id)}
                          className="opacity-0 group-hover/tr:opacity-100 focus-visible:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--danger) transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      </PetalTooltip>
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
          {editMode && menu && column && (
            <TableOptions
              key={menu.id}
              anchor={menu.anchor}
              column={column}
              rowId={menu.row}
              data={data}
              onMove={delta => moveColumn(data.columns.indexOf(column), delta)}
              onDelete={() => {
                close();
                removeColumn(column.id);
              }}
              onChange={onChange}
              onClose={close}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* Action Footer (Edit Mode Only) */}
      <EditTools open={editMode}>
        <div className="pt-2 flex items-center justify-between gap-2 @container">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={addRow}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-(--accent)" strokeWidth={1.9} />
              <span>{t("tableCard.addRow")}</span>
            </button>
            <button
              type="button"
              onClick={addColumn}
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
