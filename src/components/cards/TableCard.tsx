import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type {
  TableCardData,
  TableColumnDef,
  TableColumnKind,
  TableRowItem,
  TableStatusValue,
} from "@/types/workspace";

interface TableCardProps {
  data: TableCardData;
  arrangeMode: boolean;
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

const STATUS_STYLE_MAP: Record<string, string> = {
  Active: "bg-[#FCE8EE] text-[#B34364] border-[#F4C8D6]",
  Ready: "bg-[#E9F5EE] text-[#2F6F4E] border-[#CBE5D5]",
  Complete: "bg-[#E9F5EE] text-[#2F6F4E] border-[#CBE5D5]",
  "In Review": "bg-[#F3EEFA] text-[#664C88] border-[#DFD3EE]",
  Planned: "bg-[#FFF4E5] text-[#8B5D2B] border-[#F0D9BA]",
  Paused: "bg-[#F5F1F2] text-[#7A686E] border-[#E5DADF]",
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

export function TableCard({ data, arrangeMode, onChange }: TableCardProps) {
  const { t } = useI18n();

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
      <div className="flex-1 overflow-auto petal-scroll rounded-[8px] border border-[#EFE3E6] bg-white/75">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#FFF7F9] border-b border-[#EFE3E6]">
            <tr>
              {data.columns.map((col, colIdx) => (
                <th
                  key={col.id}
                  className="group/th px-2.5 py-2 text-[11.5px] font-semibold text-[#7A686E] border-r border-[#EFE3E6] last:border-r-0 min-w-[110px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <input
                      type="text"
                      readOnly={arrangeMode}
                      value={col.label}
                      onChange={(e) =>
                        updateColumn(col.id, { label: e.target.value })
                      }
                      placeholder={t("tableCard.columnNamePlaceholder")}
                      className="w-full bg-transparent text-[11.5px] font-semibold text-[#2D2226] placeholder:text-[#A8959B] outline-none"
                    />
                    {!arrangeMode && (
                      <div className="flex items-center gap-0.5 opacity-0 group-hover/th:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => cycleColumnKind(col)}
                          className="px-1 py-0.5 rounded text-[9.5px] uppercase font-mono-petal bg-white border border-[#EFE3E6] text-[#7A686E] hover:border-[#D96B88]"
                        >
                          {col.kind === "text"
                            ? t("tableCard.typeText")
                            : col.kind === "status"
                              ? t("tableCard.typeStatus")
                              : t("tableCard.typeMono")}
                        </button>
                        {colIdx > 0 && (
                          <button
                            type="button"
                            title={t("tableCard.moveLeft")}
                            onClick={() => moveColumn(colIdx, -1)}
                            className="w-4 h-4 rounded flex items-center justify-center text-[#A8959B] hover:text-[#2D2226]"
                          >
                            <ArrowLeft className="w-2.5 h-2.5" strokeWidth={1.8} />
                          </button>
                        )}
                        {colIdx < data.columns.length - 1 && (
                          <button
                            type="button"
                            title={t("tableCard.moveRight")}
                            onClick={() => moveColumn(colIdx, 1)}
                            className="w-4 h-4 rounded flex items-center justify-center text-[#A8959B] hover:text-[#2D2226]"
                          >
                            <ArrowRight className="w-2.5 h-2.5" strokeWidth={1.8} />
                          </button>
                        )}
                        {data.columns.length > 1 && (
                          <button
                            type="button"
                            title={t("tableCard.deleteColumn")}
                            onClick={() => removeColumn(col.id)}
                            className="w-4 h-4 rounded flex items-center justify-center text-[#A8959B] hover:text-[#D1435B]"
                          >
                            <Trash2 className="w-2.5 h-2.5" strokeWidth={1.8} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </th>
              ))}
              <th className="w-7 bg-[#FFF7F9]" />
            </tr>
          </thead>

          <tbody className="divide-y divide-[#EFE3E6]/75">
            {data.rows.map((row, rowIdx) => (
              <tr
                key={row.id}
                className="group/tr hover:bg-[#FFF7F9]/55 transition-colors"
              >
                {data.columns.map((col, colIdx) => {
                  const val = row.cells[col.id] ?? "";
                  if (col.kind === "status") {
                    const pillStyle =
                      STATUS_STYLE_MAP[val] ??
                      "bg-[#F5F1F2] text-[#7A686E] border-[#E5DADF]";
                    return (
                      <td
                        key={col.id}
                        className="px-2.5 py-1.5 border-r border-[#EFE3E6]/70 last:border-r-0"
                      >
                        <select
                          disabled={arrangeMode}
                          value={STATUS_VALUES.includes(val as TableStatusValue) ? val : "Planned"}
                          onChange={(e) =>
                            updateCell(row.id, col.id, e.target.value)
                          }
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-medium outline-none cursor-pointer ${pillStyle}`}
                        >
                          {STATUS_VALUES.map((status) => (
                            <option key={status} value={status}>
                              {t(`tableCard.statusOptions.${status}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  }

                  return (
                    <td
                      key={col.id}
                      className="px-2.5 py-1.5 border-r border-[#EFE3E6]/70 last:border-r-0"
                    >
                      <input
                        type="text"
                        readOnly={arrangeMode}
                        value={val}
                        onChange={(e) =>
                          updateCell(row.id, col.id, e.target.value)
                        }
                        onPaste={(e) => handlePaste(e, rowIdx, colIdx)}
                        placeholder={t("tableCard.cellPlaceholder")}
                        className={`w-full bg-transparent text-[12.5px] text-[#2D2226] placeholder:text-[#C5B4B9] outline-none ${
                          col.kind === "mono" ? "font-mono-petal text-[11.5px]" : ""
                        }`}
                      />
                    </td>
                  );
                })}
                <td className="px-1 text-center">
                  {!arrangeMode && (
                    <button
                      type="button"
                      title={t("tableCard.deleteRow")}
                      onClick={() => removeRow(row.id)}
                      className="opacity-0 group-hover/tr:opacity-100 w-5 h-5 rounded flex items-center justify-center text-[#A8959B] hover:text-[#D1435B] transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Compact Action Footer */}
      {!arrangeMode && (
        <div className="pt-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={addRow}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#7A686E] hover:text-[#2D2226] hover:bg-[#FBF1F3] inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-[#D96B88]" strokeWidth={1.9} />
              <span>{t("tableCard.addRow")}</span>
            </button>
            <button
              type="button"
              onClick={addColumn}
              className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#7A686E] hover:text-[#2D2226] hover:bg-[#FBF1F3] inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3 text-[#D96B88]" strokeWidth={1.9} />
              <span>{t("tableCard.addColumn")}</span>
            </button>
          </div>
          <span className="text-[10.5px] text-[#A8959B]">
            {t("tableCard.pasteHint")}
          </span>
        </div>
      )}
    </div>
  );
}
