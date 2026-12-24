import { useLayoutEffect, useRef, useState } from "react";
import { useIsPresent } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { columnOptions, tableStatus } from "@/lib/tableStatus";
import type { TableCardData, TableColumnDef, TableColumnKind } from "@/types/workspace";
import { CardAction } from "./CardFields";
import { EditPopover, EditTools } from "./EditTools";

const statusColors = {
  Active: "#29755D", Ready: "#B87528", Complete: "#29755D",
  "In Review": "#8552A1", Planned: "#8F8289", Paused: "#B59CA5",
};

export function OptionLabel({ column, value }: { column: TableColumnDef; value: string }) {
  const { t } = useI18n();
  const status = tableStatus(value, column);
  const text = status ? t(`tableCard.statusOptions.${status}`) : value;
  return (
    <>
      <span
        className="size-2 rounded-full shrink-0"
        style={{ backgroundColor: status ? statusColors[status] : "var(--accent)" }}
      />
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>
    </>
  );
}

const kinds = ["text", "status", "mono"] as const;
const kindLabels = { text: "typeText", status: "typeStatus", mono: "typeMono" } as const;

interface TableOptionsProps {
  anchor: HTMLButtonElement;
  data: TableCardData;
  column: TableColumnDef;
  rowId?: string;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
  onChange: (data: TableCardData) => void;
  onClose: () => void;
}

export function TableOptions({
  anchor, data, column, rowId, onMove, onDelete, onChange, onClose,
}: TableOptionsProps) {
  const { t, locale } = useI18n();
  const present = useIsPresent();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef(anchor);
  const autoScroll = useRef<number | null>(null);
  const [editing, setEditing] = useState(!rowId);
  const selected = data.rows.find((row) => row.id === rowId)?.cells[column.id] ?? "";
  const options = columnOptions(column, data.rows);
  const position = data.columns.indexOf(column);
  useDismissMenu(present, trigger, onClose, panel);

  // Keep the picker outside the clipped table. A move keeps it anchored to
  // the same column even when the table is narrower than the picker.
  useLayoutEffect(() => {
    const menu = panel.current;
    if (!menu) return;
    let rect = anchor.getBoundingClientRect();
    const scroller = anchor.closest<HTMLElement>(".petal-scroll");
    if (scroller && !rowId) {
      // Keep the arrow reachable after moving a column off a narrow card.
      const view = scroller.getBoundingClientRect();
      const dx = Math.min(0, rect.left - view.left) + Math.max(0, rect.right - view.right);
      if (Math.abs(dx) >= 1) {
        scroller.scrollLeft += dx;
        autoScroll.current = scroller.scrollLeft;
        rect = anchor.getBoundingClientRect();
      }
    }
    const above = rect.top > innerHeight - rect.bottom;
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, rect.left + rect.width / 2 - menu.offsetWidth / 2)) + "px";
    menu.style.top = above ? "auto" : rect.bottom + 6 + "px";
    menu.style.bottom = above ? innerHeight - rect.top + 6 + "px" : "auto";
    menu.style.maxHeight = Math.max(rect.top, innerHeight - rect.bottom) - 14 + "px";
    menu.style.transformOrigin = above ? "bottom center" : "top center";
  }, [anchor, data, editing, locale, rowId]);

  useLayoutEffect(() => {
    const menu = panel.current;
    if (!menu) return;
    const target = menu.querySelector<HTMLButtonElement>('[aria-pressed="true"], [aria-selected="true"]')
      ?? menu.querySelector<HTMLButtonElement>("button");
    target?.focus({ preventScroll: true });
    if (target) target.scrollIntoView({ block: "nearest" });
  }, [editing]);

  useLayoutEffect(() => {
    if (!present) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.scrollLeft === autoScroll.current &&
          event.target === anchor.closest(".petal-scroll")) {
        autoScroll.current = null;
        return;
      }
      if (event.target === window || (event.target instanceof Node && event.target.contains(anchor))) onClose();
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [anchor, onClose, present]);

  function updateColumn(patch: Partial<TableColumnDef>, rows = data.rows) {
    onChange({
      ...data,
      columns: data.columns.map((col) => col === column ? { ...col, ...patch } : col),
      rows,
    });
  }

  function setKind(kind: TableColumnKind) {
    if (kind === column.kind) return;
    updateColumn(kind === "status" ? { kind, options } : { kind });
  }

  function select(value: string) {
    onChange({
      ...data,
      rows: data.rows.map(row => row.id === rowId
        ? { ...row, cells: { ...row.cells, [column.id]: value } }
        : row),
    });
    anchor.focus({ preventScroll: true });
    onClose();
  }

  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      anchor.focus({ preventScroll: true });
      onClose();
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    const { key } = event;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
    const root = (event.target as HTMLElement).closest('[role="listbox"]') ?? event.currentTarget;
    const buttons = [...root.querySelectorAll<HTMLButtonElement>("button:enabled")]
      .filter(button => !button.closest("[inert]"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    event.preventDefault();
    const next = key === "End" ? -1 : key === "Home" ? 0 : index + (key === "ArrowUp" ? -1 : 1);
    buttons.at(next % buttons.length)?.focus();
  }

  return (
    <EditPopover
      ref={panel}
      className="fixed z-50 petal-popover petal-scroll rounded-[15px] p-2 text-[12px] text-(--ink-body) transition-[left] duration-200 ease-out"
      style={{ width: editing ? 238 : 196 }}
    >
      <div aria-hidden={!present} onKeyDown={navigate} onBlur={event => {
        if (event.relatedTarget && event.relatedTarget !== anchor && !event.currentTarget.contains(event.relatedTarget)) onClose();
      }}>
        {editing ? (
          <>
            <div className="flex items-center gap-0.5 mb-1.5">
              <span className="flex-1 min-w-0 truncate px-1.5 font-medium text-(--ink-primary)">
                {column.label || t("tableCard.columnNamePlaceholder")}
              </span>
              <CardAction icon={ArrowLeft} label={t("tableCard.moveLeft")} disabled={position === 0} onClick={() => onMove(-1)} />
              <CardAction icon={ArrowRight} label={t("tableCard.moveRight")} disabled={position === data.columns.length - 1} onClick={() => onMove(1)} />
              <CardAction icon={Trash2} label={t("tableCard.deleteColumn")} danger disabled={data.columns.length === 1} onClick={onDelete} />
            </div>
            <div role="group" aria-label={t("tableCard.columnType")} className="grid grid-cols-3 rounded-full p-0.5 bg-(--card-tint-rose)">
              {kinds.map(kind => (
                <button
                  type="button"
                  key={kind}
                  aria-pressed={column.kind === kind}
                  onClick={() => setKind(kind)}
                  className="h-7 rounded-full text-(--ink-secondary) hover:text-(--accent-hover) aria-pressed:bg-white aria-pressed:text-(--accent) aria-pressed:shadow-(--shadow-active-pill) transition-colors"
                >
                  {t(`tableCard.${kindLabels[kind]}`)}
                </button>
              ))}
            </div>
            <EditTools open={column.kind === "status"}>
              <OptionEditor
                data={data}
                column={column}
                options={options}
                onChange={updateColumn}
              />
            </EditTools>
          </>
        ) : (
          <>
            <div role="listbox" aria-label={column.label || t("tableCard.choose")} className="petal-scroll max-h-44">
              {options.map(value => (
                <button
                  type="button"
                  role="option"
                  key={value}
                  aria-selected={selected === value}
                  onClick={() => select(value)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-left rounded-[8px] transition-colors hover:bg-(--card-tint-rose) aria-selected:bg-(--accent-soft)"
                >
                  <OptionLabel column={column} value={value} />
                  {selected === value && <Check className="ml-auto shrink-0 size-3.5 text-(--accent)" strokeWidth={1.5} />}
                </button>
              ))}
            </div>
            {options.length > 0 && <div className="petal-divider mx-1.5 my-1" />}
            {selected && (
              <button type="button" className="w-full px-2 h-7 text-left rounded-[8px] hover:bg-(--card-tint-rose)" onClick={() => select("")}>
                {t("tableCard.clear")}
              </button>
            )}
            <button type="button" className="w-full px-2 h-7 text-left rounded-[8px] text-(--accent) hover:bg-(--card-tint-rose)" onClick={() => setEditing(true)}>
              {t("tableCard.editOptions")}
            </button>
          </>
        )}
      </div>
    </EditPopover>
  );
}

function OptionEditor({ data, column, options, onChange }: {
  data: TableCardData;
  column: TableColumnDef;
  options: string[];
  onChange: (patch: Partial<TableColumnDef>, rows?: TableCardData["rows"]) => void;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");
  const [rename, setRename] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const value = draft.trim();
  const duplicate = !!value && options.some(name => name !== rename && name.trim() === value);
  const valid = !!value && !duplicate && value !== rename;
  const usage = removing ? data.rows.filter(row => row.cells[column.id] === removing).length : 0;

  function reset() {
    setDraft("");
    setRename(undefined);
    setRemoving(undefined);
    input.current?.focus({ preventScroll: true });
  }

  // Rename or delete in a single save, keeping row and column IDs intact.
  function replace(previous: string, next: string) {
    const choices = next
      ? options.map(name => name === previous ? next : name)
      : options.filter(name => name !== previous);
    onChange({ options: choices }, data.rows.map(row => row.cells[column.id] === previous
      ? { ...row, cells: { ...row.cells, [column.id]: next } }
      : row));
    reset();
  }

  function save() {
    if (!valid) return;
    if (rename !== undefined) replace(rename, value);
    else {
      onChange({ options: [...options, value] });
      reset();
      requestAnimationFrame(() => {
        if (list.current) list.current.scrollTop = list.current.scrollHeight;
      });
    }
  }

  return (
    <div
      className="pt-2"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape" && (draft || rename || removing)) {
          event.stopPropagation();
          event.preventDefault();
          reset();
        } else if (event.key === "Enter" && event.target === input.current) {
          event.preventDefault();
          save();
        }
      }}
    >
      <div className="petal-field flex h-8 items-center gap-0.5 pl-2 pr-1 rounded-[10px]">
        <input
          ref={input}
          value={draft}
          aria-invalid={duplicate}
          aria-label={t(rename ? "tableCard.renameOption" : "tableCard.addOption")}
          placeholder={t(rename ? "tableCard.renameOption" : "tableCard.addOption")}
          className="min-w-0 flex-1 text-[12px] outline-none placeholder:text-(--ink-muted)"
          onChange={event => {
            setRemoving(undefined);
            setDraft(event.target.value);
          }}
        />
        {rename && <CardAction icon={X} label={t("tableCard.cancel")} onClick={reset} />}
        <CardAction
          icon={rename ? Check : Plus}
          label={t(rename ? "tableCard.saveOption" : "tableCard.addOption")}
          disabled={!valid}
          onClick={save}
        />
      </div>
      {duplicate && <div role="alert" className="pt-1 px-1 text-[11px] text-(--danger)">{t("tableCard.duplicateOption")}</div>}
      {options.length > 0 && (
        <div ref={list} className="mt-1 max-h-36 petal-scroll">
          {options.map(name => removing === name ? (
            <div key={name} className="petal-reveal p-2 rounded-[10px] bg-(--accent-soft) text-[11px]">
              <div className="flex items-center gap-2 mb-1"><OptionLabel column={column} value={name} /></div>
              <div>{t("tableCard.clearCells", { count: usage })}</div>
              <div className="mt-1 flex justify-end gap-1">
                <button type="button" autoFocus className="h-6 px-2 rounded-full hover:bg-white" onClick={reset}>
                  {t("tableCard.cancel")}
                </button>
                <button type="button" className="h-6 px-2 rounded-full bg-(--danger) text-white" onClick={() => replace(name, "")}>
                  {t("tableCard.remove")}
                </button>
              </div>
            </div>
          ) : (
            <div key={name} data-option className="group/option flex items-center gap-1 min-h-7 pl-2 rounded-[8px] hover:bg-(--card-tint-rose) focus-within:bg-(--card-tint-rose)">
              <span className="flex-1 flex items-center min-w-0 gap-2">
                <OptionLabel column={column} value={name} />
              </span>
              <div className="flex transition-opacity [@media(hover:hover)]:opacity-0 group-hover/option:opacity-100 focus-within:opacity-100">
                <CardAction
                  icon={Pencil}
                  label={t("tableCard.renameOption")}
                  onClick={() => {
                    setRemoving(undefined);
                    setRename(name);
                    setDraft(name);
                    requestAnimationFrame(() => input.current?.select());
                  }}
                />
                <CardAction
                  icon={Trash2}
                  label={t("tableCard.removeOption")}
                  danger
                  onClick={() => {
                    if (data.rows.some(row => row.cells[column.id] === name)) setRemoving(name);
                    else replace(name, "");
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
