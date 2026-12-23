import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import { STATUS_VALUES, tableStatus } from "@/lib/tableStatus";
import { useI18n } from "@/i18n";
import type { TableCardData, TableColumnDef, TableColumnKind, TableRowItem } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { InlineField } from "./CardFields";
import { EditPopover, EditTools, useEditSurface } from "./EditTools";

interface TableCardProps {
  data: TableCardData;
  editMode: boolean;
  onChange: (next: TableCardData) => void;
}

const STATUS_DOT_MAP: Record<string, { dot: string; text: string }> = {
  Active: { dot: "#29755D", text: "var(--ink-primary)" },
  Ready: { dot: "#B87528", text: "var(--ink-primary)" },
  Complete: { dot: "#29755D", text: "var(--ink-primary)" },
  "In Review": { dot: "#8552A1", text: "var(--ink-primary)" },
  Planned: { dot: "#8F8289", text: "var(--ink-body)" },
  Paused: { dot: "#B59CA5", text: "var(--ink-secondary)" },
};

const KIND_ORDER: TableColumnKind[] = ["text", "status", "mono"];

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
  const [activeColumn, setActiveColumn] = useState<string | null>(null);
  const columnTools = useRef<HTMLDivElement>(null);
  const [statusPopover, setStatusPopover] = useState<{
    rowId: string;
    colId: string;
    value: string;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editMode) {
      setStatusPopover(null);
      setActiveColumn(null);
    }
  }, [editMode]);

  useEffect(() => {
    if (!statusPopover && !activeColumn) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!popoverRef.current?.contains(e.target as Node)) setStatusPopover(null);
      if (!columnTools.current?.contains(e.target as Node)) setActiveColumn(null);
    };
    const dismiss = () => {
      setStatusPopover(null);
      setActiveColumn(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [statusPopover, activeColumn]);

  const updateColumn = (colId: string, patch: Partial<TableColumnDef>) => {
    onChange({
      ...data,
      columns: data.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)),
    });
  };

  const moveColumn = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= data.columns.length) return;
    const nextCols = [...data.columns];
    const [moved] = nextCols.splice(index, 1);
    nextCols.splice(target, 0, moved);
    onChange({ ...data, columns: nextCols });
  };

  const cycleColumnKind = (col: TableColumnDef) => {
    const nextIdx = (KIND_ORDER.indexOf(col.kind) + 1) % KIND_ORDER.length;
    updateColumn(col.id, { kind: KIND_ORDER[nextIdx] });
  };

  const removeColumn = (colId: string) => {
    if (data.columns.length <= 1) return;
    onChange({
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
      cells[col.id] = col.kind === "status" ? "Planned" : "";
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

  const handlePaste = (e: React.ClipboardEvent, startRowIdx: number, startColIdx: number) => {
    if (!editMode) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const isTabular = text.includes("\t") || text.includes("\n");
    if (!isTabular) return;

    const matrix = parseDelimitedText(text);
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

    onChange({ columns: nextCols, rows: nextRows });
  };

  return (
    <div className="h-full flex flex-col @container">
      {/* Open Borderless Editorial Table (Horizontal Hairlines Only) */}
      <div ref={surface} className="flex-1 petal-scroll">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-(--card-surface) shadow-[0_1px_var(--card-border)] transition-colors duration-200">
            <tr>
              {data.columns.map((col, colIdx) => (
                <th
                  key={col.id}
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
                    <div ref={activeColumn === col.id ? columnTools : undefined}>
                      <button
                        type="button"
                        aria-expanded={activeColumn === col.id}
                        aria-label={`${t("tableCard.columnNamePlaceholder")} · ${col.label}`}
                        onClick={() => setActiveColumn(activeColumn === col.id ? null : col.id)}
                        className="absolute right-0 top-1/2 -translate-y-1/2 grid size-4 place-items-center rounded-full text-(--ink-muted) hover:bg-(--accent-soft) hover:text-(--ink-primary) aria-expanded:text-(--accent) transition-colors"
                      >
                        <ChevronDown className="size-3" strokeWidth={1.8} />
                      </button>
                      <AnimatePresence>
                        {activeColumn === col.id && (
                          <EditPopover
                            className={`petal-fixed-ink absolute ${colIdx ? "right-0" : "left-0"} top-[calc(100%-4px)] flex items-center gap-0.5 bg-white/95 backdrop-blur-sm border border-(--card-border) rounded-full px-1 py-0.5 shadow-sm`}
                          >
                            <button
                              type="button"
                              onClick={() => cycleColumnKind(col)}
                              className="px-1.5 py-0.5 rounded-full text-[9.5px] uppercase font-mono-petal text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--ink-primary)"
                            >
                              {col.kind === "text"
                                ? t("tableCard.typeText")
                                : col.kind === "status"
                                  ? t("tableCard.typeStatus")
                                  : t("tableCard.typeMono")}
                            </button>
                            {colIdx > 0 && (
                              <PetalTooltip label={t("tableCard.moveLeft")}>
                                <button
                                  type="button"
                                  aria-label={t("tableCard.moveLeft")}
                                  onClick={() => moveColumn(colIdx, -1)}
                                  className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary)"
                                >
                                  <ArrowLeft className="w-2.5 h-2.5" strokeWidth={1.8} />
                                </button>
                              </PetalTooltip>
                            )}
                            {colIdx < data.columns.length - 1 && (
                              <PetalTooltip label={t("tableCard.moveRight")}>
                                <button
                                  type="button"
                                  aria-label={t("tableCard.moveRight")}
                                  onClick={() => moveColumn(colIdx, 1)}
                                  className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary)"
                                >
                                  <ArrowRight className="w-2.5 h-2.5" strokeWidth={1.8} />
                                </button>
                              </PetalTooltip>
                            )}
                            {data.columns.length > 1 && (
                              <PetalTooltip label={t("tableCard.deleteColumn")}>
                                <button
                                  type="button"
                                  aria-label={t("tableCard.deleteColumn")}
                                  onClick={() => {
                                    setActiveColumn(null);
                                    removeColumn(col.id);
                                  }}
                                  className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--danger)"
                                >
                                  <Trash2 className="w-2.5 h-2.5" strokeWidth={1.8} />
                                </button>
                              </PetalTooltip>
                            )}
                          </EditPopover>
                        )}
                      </AnimatePresence>
                    </div>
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
                    const normalizedStatus = tableStatus(val);
                    const dotTheme = STATUS_DOT_MAP[normalizedStatus] ?? {
                      dot: "#8F8289",
                      text: "var(--ink-body)",
                    };

                    return (
                      <td key={col.id} className="py-2.5 pr-4 @max-[440px]:pr-2 whitespace-nowrap">
                        {editMode ? (
                          <button
                            data-find-text
                            type="button"
                            onClick={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setStatusPopover({
                                rowId: row.id,
                                colId: col.id,
                                value: normalizedStatus,
                                left: Math.max(8, Math.min(window.innerWidth - 152, rect.left)),
                                ...(rect.top > window.innerHeight / 2
                                  ? { bottom: window.innerHeight - rect.top + 6 }
                                  : { top: rect.bottom + 6 }),
                              });
                            }}
                            className="relative pr-3.5 rounded-full hover:bg-(--accent-soft) text-[13px] inline-flex items-center gap-2 transition-colors"
                            style={{ color: dotTheme.text }}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotTheme.dot }}
                            />
                            <span>{t(`tableCard.statusOptions.${normalizedStatus}`)}</span>
                            <ChevronDown
                              className="absolute right-0 w-3 h-3 text-(--ink-muted)"
                              strokeWidth={1.8}
                            />
                          </button>
                        ) : (
                          <span
                            className="pr-3.5 text-[13px] inline-flex items-center gap-2"
                            style={{ color: dotTheme.text }}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotTheme.dot }}
                            />
                            <span>{t(`tableCard.statusOptions.${normalizedStatus}`)}</span>
                          </span>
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

      {/* Custom Sakura Rounded Status Popover */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {editMode && statusPopover && (
              <EditPopover
                ref={popoverRef}
                style={{
                  position: "fixed",
                  left: statusPopover.left,
                  top: statusPopover.top,
                  bottom: statusPopover.bottom,
                  zIndex: 9998,
                  transformOrigin: statusPopover.bottom ? "bottom left" : "top left",
                }}
                className="w-36 rounded-[14px] petal-popover p-1.5 space-y-0.5"
              >
                {STATUS_VALUES.map((status) => {
                  const selected = statusPopover.value === status;
                  const dotTheme = STATUS_DOT_MAP[status] ?? {
                    dot: "#8F8289",
                    text: "var(--ink-body)",
                  };
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => {
                        updateCell(statusPopover.rowId, statusPopover.colId, status);
                        setStatusPopover(null);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-[12px] transition-colors ${
                        selected
                          ? "bg-(--accent-soft) font-medium text-(--ink-primary)"
                          : "hover:bg-(--card-tint-rose) text-(--ink-body)"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: dotTheme.dot }}
                        />
                        <span>{t(`tableCard.statusOptions.${status}`)}</span>
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-(--accent)" strokeWidth={2} />}
                    </button>
                  );
                })}
              </EditPopover>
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
