import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Plus,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type {
  TableCardData,
  TableColumnDef,
  TableColumnKind,
  TableRowItem,
  TableStatusValue,
} from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";

interface TableCardProps {
  data: TableCardData;
  editMode: boolean;
  onChange: (next: TableCardData) => void;
}

const STATUS_VALUES: TableStatusValue[] = [
  "Active",
  "Ready",
  "Complete",
  "In Review",
  "Planned",
  "Paused",
];

const STATUS_DOT_MAP: Record<string, { dot: string; text: string }> = {
  Active: { dot: "#29755D", text: "#272127" },
  Ready: { dot: "#B87528", text: "#272127" },
  Complete: { dot: "#29755D", text: "#272127" },
  "In Review": { dot: "#8552A1", text: "#272127" },
  Planned: { dot: "#8F8289", text: "#463F45" },
  Paused: { dot: "#B59CA5", text: "#716770" },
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
  const prefersReduced = useReducedMotion();
  const [statusPopover, setStatusPopover] = useState<{
    rowId: string;
    colId: string;
    value: string;
    left: number;
    top: number;
  } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editMode) setStatusPopover(null);
  }, [editMode]);

  useEffect(() => {
    if (!statusPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setStatusPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStatusPopover(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [statusPopover]);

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
      rows: data.rows.map((r) =>
        r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r,
      ),
    });
  };

  const handlePaste = (
    e: React.ClipboardEvent,
    startRowIdx: number,
    startColIdx: number,
  ) => {
    if (!editMode) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const isTabular = text.includes("\t") || text.includes("\n");
    if (!isTabular) return;

    const matrix = parseDelimitedText(text);
    if (matrix.length === 0) return;

    e.preventDefault();
    const maxColsNeeded =
      startColIdx + Math.max(...matrix.map((r) => r.length));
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
    <div className="h-full flex flex-col">
      {/* Open Borderless Editorial Table (Horizontal Hairlines Only) */}
      <div className="flex-1 petal-scroll">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-inherit border-b border-[#EBE0E4]">
            <tr>
              {data.columns.map((col, colIdx) => (
                <th
                  key={col.id}
                  className="group/th relative py-2 pr-4 first:pl-0 text-[12px] font-medium text-[#716770]"
                >
                  {editMode ? (
                    <div className="flex items-center">
                      <input
                        type="text"
                        value={col.label}
                        onChange={(e) =>
                          updateColumn(col.id, { label: e.target.value })
                        }
                        placeholder={t("tableCard.columnNamePlaceholder")}
                        className="w-full min-w-[60px] bg-transparent text-[12px] font-medium text-[#272127] placeholder:text-[#9A8A92] outline-none"
                      />
                      <div className="opacity-0 group-hover/th:opacity-100 focus-within:opacity-100 absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 bg-white/95 backdrop-blur-sm border border-[#EBE0E4] rounded-full px-1 py-0.5 shadow-sm transition-opacity">
                        <button
                          type="button"
                          onClick={() => cycleColumnKind(col)}
                          className="px-1.5 py-0.5 rounded-full text-[9.5px] uppercase font-mono-petal text-[#716770] hover:bg-[#FEF1F5] hover:text-[#272127]"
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
                              onClick={() => moveColumn(colIdx, -1)}
                              className="w-4 h-4 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#272127]"
                            >
                              <ArrowLeft className="w-2.5 h-2.5" strokeWidth={1.8} />
                            </button>
                          </PetalTooltip>
                        )}
                        {colIdx < data.columns.length - 1 && (
                          <PetalTooltip label={t("tableCard.moveRight")}>
                            <button
                              type="button"
                              onClick={() => moveColumn(colIdx, 1)}
                              className="w-4 h-4 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#272127]"
                            >
                              <ArrowRight className="w-2.5 h-2.5" strokeWidth={1.8} />
                            </button>
                          </PetalTooltip>
                        )}
                        {data.columns.length > 1 && (
                          <PetalTooltip label={t("tableCard.deleteColumn")}>
                            <button
                              type="button"
                              onClick={() => removeColumn(col.id)}
                              className="w-4 h-4 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#D1435B]"
                            >
                              <Trash2 className="w-2.5 h-2.5" strokeWidth={1.8} />
                            </button>
                          </PetalTooltip>
                        )}
                      </div>
                    </div>
                  ) : (
                    <span className="block text-[12px] font-medium text-[#716770] whitespace-nowrap">
                      {col.label}
                    </span>
                  )}
                </th>
              ))}
              {editMode && <th className="w-6" />}
            </tr>
          </thead>

          <tbody className="divide-y divide-[#EFE6E9]">
            {data.rows.map((row, rowIdx) => (
              <tr
                key={row.id}
                className="group/tr hover:bg-[#FEF1F5]/35 transition-colors"
              >
                {data.columns.map((col, colIdx) => {
                  const val = row.cells[col.id] ?? "";
                  if (col.kind === "status") {
                    const normalizedStatus = STATUS_VALUES.includes(
                      val as TableStatusValue,
                    )
                      ? (val as TableStatusValue)
                      : "Planned";
                    const dotTheme = STATUS_DOT_MAP[normalizedStatus] ?? {
                      dot: "#8F8289",
                      text: "#463F45",
                    };

                    return (
                      <td
                        key={col.id}
                        className="py-2.5 pr-4 whitespace-nowrap"
                      >
                        {editMode ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              const rect =
                                e.currentTarget.getBoundingClientRect();
                              setStatusPopover({
                                rowId: row.id,
                                colId: col.id,
                                value: normalizedStatus,
                                left: Math.min(
                                  window.innerWidth - 150,
                                  rect.left,
                                ),
                                top: rect.bottom + 6,
                              });
                            }}
                            className="px-2 py-0.5 -ml-2 rounded-full hover:bg-[#FEF1F5] text-[13px] inline-flex items-center gap-1.5 transition-colors"
                            style={{ color: dotTheme.text }}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotTheme.dot }}
                            />
                            <span>
                              {t(`tableCard.statusOptions.${normalizedStatus}`)}
                            </span>
                            <ChevronDown
                              className="w-3 h-3 text-[#9A8A92]"
                              strokeWidth={1.8}
                            />
                          </button>
                        ) : (
                          <span
                            className="text-[13px] inline-flex items-center gap-2"
                            style={{ color: dotTheme.text }}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotTheme.dot }}
                            />
                            <span>
                              {t(`tableCard.statusOptions.${normalizedStatus}`)}
                            </span>
                          </span>
                        )}
                      </td>
                    );
                  }

                  return (
                    <td key={col.id} className="py-2.5 pr-4">
                      {editMode ? (
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            updateCell(row.id, col.id, e.target.value)
                          }
                          onPaste={(e) => handlePaste(e, rowIdx, colIdx)}
                          placeholder={t("tableCard.cellPlaceholder")}
                          className={`w-full min-w-[64px] bg-transparent text-[13px] text-[#272127] placeholder:text-[#C5B4B9] outline-none ${
                            col.kind === "mono"
                              ? "font-mono-petal text-[12px] text-[#463F45]"
                              : colIdx === 0
                                ? "font-medium text-[#272127]"
                                : "text-[#463F45]"
                          }`}
                        />
                      ) : (
                        <span
                          className={`block text-[13px] select-text ${
                            col.kind === "mono"
                              ? "font-mono-petal text-[12px] text-[#463F45]"
                              : colIdx === 0
                                ? "font-medium text-[#272127]"
                                : "text-[#463F45]"
                          }`}
                        >
                          {val}
                        </span>
                      )}
                    </td>
                  );
                })}
                {editMode && (
                  <td className="px-1 text-center">
                    <PetalTooltip label={t("tableCard.deleteRow")}>
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        className="opacity-0 group-hover/tr:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-[#9A8A92] hover:text-[#D1435B] transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </PetalTooltip>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Custom Sakura Rounded Status Popover */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {statusPopover && (
              <motion.div
                ref={popoverRef}
                initial={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.94, y: -4 }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.95 }
                }
                transition={{ type: "spring", stiffness: 460, damping: 32 }}
                style={{
                  position: "fixed",
                  left: statusPopover.left,
                  top: statusPopover.top,
                  zIndex: 9998,
                  transformOrigin: "top left",
                }}
                className="w-36 rounded-[12px] bg-white/96 backdrop-blur-xl border border-[#EBE0E4] shadow-[var(--shadow-popover)] p-1.5 space-y-0.5"
              >
                {STATUS_VALUES.map((status) => {
                  const selected = statusPopover.value === status;
                  const dotTheme = STATUS_DOT_MAP[status] ?? {
                    dot: "#8F8289",
                    text: "#463F45",
                  };
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => {
                        updateCell(
                          statusPopover.rowId,
                          statusPopover.colId,
                          status,
                        );
                        setStatusPopover(null);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-[12px] transition-colors ${
                        selected
                          ? "bg-[#FEF1F5] font-medium text-[#272127]"
                          : "hover:bg-[#FFF7F9] text-[#463F45]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: dotTheme.dot }}
                        />
                        <span>{t(`tableCard.statusOptions.${status}`)}</span>
                      </span>
                      {selected && (
                        <Check
                          className="w-3.5 h-3.5 text-[#C2436B]"
                          strokeWidth={2}
                        />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      {/* Action Footer (Edit Mode Only) */}
      {editMode && (
        <div className="pt-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={addRow}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#716770] hover:text-[#272127] hover:bg-[#FEF1F5] inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-[#C2436B]" strokeWidth={1.9} />
              <span>{t("tableCard.addRow")}</span>
            </button>
            <button
              type="button"
              onClick={addColumn}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#716770] hover:text-[#272127] hover:bg-[#FEF1F5] inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-[#C2436B]" strokeWidth={1.9} />
              <span>{t("tableCard.addColumn")}</span>
            </button>
          </div>
          <span className="text-[10.5px] text-[#9A8A92]">
            {t("tableCard.pasteHint")}
          </span>
        </div>
      )}
    </div>
  );
}
