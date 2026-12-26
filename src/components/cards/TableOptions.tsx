import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ArrowLeft, ArrowRight, Check, Columns2PlusLeft, Columns2PlusRight, Pencil, Plus, Rows2PlusTop, Trash2, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { selectionSpring, surfaceTransition } from "@/lib/motion";
import { patchColumn } from "@/lib/matrixCells";
import { columnOptions, dotColor, showsDots, tableStatus, withOptions } from "@/lib/tableStatus";
import type { TableCardData, TableColumnDef, TableColumnKind } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { CardAction } from "./CardFields";
import { EditTools } from "./EditTools";
import { ConfirmRemoval, DuplicateOption, TablePopover } from "./TablePopover";

const kinds = ["text", "status", "mono"] as const;
const kindLabels = { text: "typeText", status: "typeStatus", mono: "typeMono" } as const;

function OptionDot({ column, value }: { column: TableColumnDef; value: string }) {
  const shown = showsDots(column);
  return (
    <span
      aria-hidden
      data-option-dot={shown ? "" : undefined}
      className={`h-2 rounded-full shrink-0 transition-[width,margin,opacity] duration-200 ${shown ? "w-2 mr-2" : "w-0 opacity-0"}`}
      style={{ backgroundColor: dotColor(column, value) }}
    />
  );
}

export function OptionLabel({ column, value }: { column: TableColumnDef; value: string }) {
  const { t } = useI18n();
  const status = tableStatus(value, column);
  return (
    <span className="flex items-center min-w-0">
      <OptionDot column={column} value={value} />
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {status ? t(`tableCard.statusOptions.${status}`) : value}
      </span>
    </span>
  );
}

interface TableOptionsProps {
  anchor: HTMLButtonElement;
  data: TableCardData;
  column: TableColumnDef;
  rowIds?: string[];
  onEditOptions: () => void;
  onMove: (delta: -1 | 1) => void;
  onInsert: (index: number) => void;
  onDelete: () => void;
  onChange: (data: TableCardData) => void;
  onClose: () => void;
}

export function TableOptions({
  anchor, data, column, rowIds, onEditOptions, onMove, onInsert, onDelete, onChange, onClose,
}: TableOptionsProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const editing = !rowIds;
  const [deleting, setDeleting] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const selected = data.rows.find(row => row.id === rowIds?.[0])?.cells[column.id] ?? "";
  const options = columnOptions(column, data.rows);
  const position = data.columns.indexOf(column);
  const label = column.label || t("tableCard.columnNamePlaceholder");

  function updateColumn(patch: Partial<TableColumnDef>, rows = data.rows) {
    onChange({
      ...data,
      columns: data.columns.map(col => col === column ? patchColumn(col, patch) : col),
      rows,
    });
  }

  function setKind(kind: TableColumnKind) {
    if (kind === column.kind) return;
    // Materialize the defaults before leaving a preset column, including
    // values not yet selected. Switching back keeps the entire vocabulary.
    if (kind === "status" || column.kind === "status") {
      updateColumn({ ...withOptions(column, options), kind });
    } else updateColumn({ kind });
  }

  function select(value: string) {
    if (value !== selected) {
      const targets = new Set(rowIds);
      onChange({
        ...data,
        rows: data.rows.map(row => targets.has(row.id)
          ? { ...row, cells: { ...row.cells, [column.id]: value } }
          : row),
      });
    }
    anchor.focus({ preventScroll: true });
    onClose();
  }

  return (
    <TablePopover anchor={anchor} position={position} placement={editing ? "column" : "cell"} onClose={onClose}>
      {editing ? (
        <div className="petal-fade-in @container/column">
          <div className="flex flex-wrap items-center gap-0.5 mb-1">
            <span className="flex-1 min-w-0 @max-[188px]/column:basis-full truncate px-1.5 font-medium text-(--ink-primary)">{label}</span>
            <CardAction icon={Columns2PlusLeft} label={t("tableCard.insertLeft")} disabled={deleting} onClick={() => onInsert(position)} />
            <CardAction icon={Columns2PlusRight} label={t("tableCard.insertRight")} disabled={deleting} onClick={() => onInsert(position + 1)} />
            <CardAction icon={ArrowLeft} label={t("tableCard.moveLeft")} disabled={deleting || position === 0} onClick={() => onMove(-1)} />
            <CardAction icon={ArrowRight} label={t("tableCard.moveRight")} disabled={deleting || position === data.columns.length - 1} onClick={() => onMove(1)} />
            <CardAction icon={Trash2} label={t("tableCard.deleteColumn")} aria-expanded={deleting} danger
              disabled={data.columns.length === 1}
              onClick={event => {
                deleteTrigger.current = event.currentTarget;
                setDeleting(!deleting);
              }}
            />
          </div>
          <EditTools open={deleting}>
            <div className="rounded-[10px] bg-(--accent-soft) mb-1.5">
              <ConfirmRemoval
                message={t("tableCard.confirmColumn", { column: label })}
                onCancel={() => {
                  setDeleting(false);
                  deleteTrigger.current?.focus({ preventScroll: true });
                }}
                onConfirm={onDelete}
              />
            </div>
          </EditTools>
          <div inert={deleting}>
            {column.width !== undefined && (
              <button
                type="button"
                className="block w-full h-7 mb-1 px-2 rounded-lg text-left text-(--accent) hover:bg-(--accent-soft) transition-colors"
                onClick={() => {
                  updateColumn({ width: undefined });
                  onClose();
                  anchor.focus({ preventScroll: true });
                }}
              >
                {t("tableCard.resetWidth")}
              </button>
            )}
            <div role="group" aria-label={t("tableCard.columnType")} className="relative grid grid-cols-3 rounded-full p-0.5 bg-(--card-tint-rose)">
              <motion.span
                aria-hidden
                initial={false}
                animate={{ x: kinds.indexOf(column.kind) * 100 + "%" }}
                transition={reduced ? { duration: 0 } : selectionSpring}
                className="absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] bg-white rounded-full shadow-(--shadow-active-pill) pointer-events-none"
              />
              {kinds.map(kind => {
                const button = (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={column.kind === kind}
                    onClick={() => setKind(kind)}
                    className="relative w-full h-7 rounded-full text-(--ink-secondary) hover:text-(--accent-hover) aria-pressed:text-(--accent) transition-colors"
                  >
                    {t(`tableCard.${kindLabels[kind]}`)}
                  </button>
                );
                return kind === "mono" ? (
                  <PetalTooltip key={kind} label={t("tableCard.codeHint")}>{button}</PetalTooltip>
                ) : button;
              })}
            </div>
            <EditTools open={column.kind === "status"}>
              <OptionEditor data={data} column={column} options={options} onChange={updateColumn} />
            </EditTools>
          </div>
        </div>
      ) : (
        <>
          <div role="listbox" aria-label={label}>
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
          <button type="button" className="w-full px-2 h-7 text-left rounded-[8px] text-(--accent) hover:bg-(--card-tint-rose)" onClick={onEditOptions}>
            {t("tableCard.editOptions")}
          </button>
        </>
      )}
    </TablePopover>
  );
}

function ChoiceRow({ children, confirming, added }: {
  children: ReactNode;
  confirming: boolean;
  added: boolean;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const row = useRef<HTMLDivElement>(null);
  return (
    <motion.div
      ref={row}
      data-option={present ? "" : undefined}
      inert={!present}
      className={`group/option overflow-clip rounded-[10px] transition-colors ${confirming ? "bg-(--accent-soft)" : "hover:bg-(--card-tint-rose) focus-within:bg-(--card-tint-rose)"}`}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={reduced ? { duration: 0 } : { ...surfaceTransition, opacity: { duration: 0.15 } }}
      onAnimationComplete={() => {
        if (added && present && row.current?.closest(".petal-matrix-menu")?.contains(document.activeElement))
          row.current.scrollIntoView({ block: "nearest" });
      }}
    >
      {children}
    </motion.div>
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
  const [draft, setDraft] = useState("");
  const [inserting, setInserting] = useState<{ before: string; draft: string }>();
  const insertField = useRef<HTMLInputElement>(null);
  const [rename, setRename] = useState<{ name: string; draft: string }>();
  const [removing, setRemoving] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const restore = useRef<{ index: number; action: "rename" | "remove" | "insert" }>(undefined);
  // A label can change. Keep the row and its underline alive until the
  // editor closes, including when a renamed value becomes available again.
  const added = useRef<string>(undefined);
  const [keys, setKeys] = useState(() => options.map((_, index) => String(index)));
  const display = (value: string) => {
    const preset = tableStatus(value, column);
    return preset ? t(`tableCard.statusOptions.${preset}`) : value;
  };
  const duplicate = (value: string, except?: string) => !!value && options.some(name =>
    name !== except && (name.trim() === value || display(name).trim() === value));
  const value = draft.trim();
  const conflict = duplicate(value);
  const inserted = inserting?.draft.trim() ?? "";
  const insertConflict = duplicate(inserted);
  const renamed = rename?.draft.trim() ?? "";
  const collision = duplicate(renamed, rename?.name);
  const usage = removing ? data.rows.filter(row => row.cells[column.id] === removing).length : 0;

  // Returning from inline actions must leave the keyboard inside the menu.
  useLayoutEffect(() => {
    const target = restore.current;
    if (!target || !list.current) return;
    restore.current = undefined;
    const actions = list.current.querySelectorAll<HTMLButtonElement>(
      `[data-option] [data-action="${target.action}"]`,
    );
    const button = actions[Math.min(actions.length - 1, target.index)];
    (button ?? input.current)?.focus({ preventScroll: true });
  });

  function cancel() {
    if (inserting) restore.current = { index: options.indexOf(inserting.before), action: "insert" };
    else if (rename) restore.current = { index: options.indexOf(rename.name), action: "rename" };
    else if (removing) restore.current = { index: options.indexOf(removing), action: "remove" };
    else setDraft("");
    setRename(undefined);
    setRemoving(undefined);
    setInserting(undefined);
  }

  function add(index = options.length, name = value) {
    if (!name || duplicate(name) || index < 0) return;
    setRename(undefined);
    setRemoving(undefined);
    setInserting(undefined);
    added.current = crypto.randomUUID();
    setKeys([...keys.slice(0, index), added.current, ...keys.slice(index)]);
    onChange(withOptions(column, [...options.slice(0, index), name, ...options.slice(index)]));
    if (index === options.length) {
      setDraft("");
      input.current?.focus({ preventScroll: true });
    } else {
      restore.current = { index, action: "insert" };
    }
  }

  function replace(previous: string, next: string) {
    restore.current = { index: options.indexOf(previous), action: "rename" };
    const choices = next
      ? options.map(name => name === previous ? next : name)
      : options.filter(name => name !== previous);
    if (!next) setKeys(keys.filter((_, i) => options[i] !== previous));
    onChange(withOptions(column, choices, { from: previous, to: next }), data.rows.map(row =>
      row.cells[column.id] === previous ? { ...row, cells: { ...row.cells, [column.id]: next } } : row));
    setRemoving(undefined);
    setRename(undefined);
  }

  function save() {
    if (!rename || !renamed || collision) return;
    if (renamed === display(rename.name)) cancel();
    else replace(rename.name, renamed);
  }

  return (
    <div className="pt-1" onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && (rename || removing || inserting || draft)) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        if (event.target === input.current) add();
        else if (inserting) add(options.indexOf(inserting.before), inserted);
        else save();
      }
    }}>
      <button
        type="button"
        role="switch"
        aria-checked={showsDots(column)}
        onClick={() => onChange({ showDots: !showsDots(column) })}
        className="group/dots flex items-center justify-between w-full h-8 rounded-lg px-2 text-(--ink-secondary) hover:bg-(--card-tint-rose) transition-colors"
      >
        {t("tableCard.dots")}
        <span className="rounded-full w-7 p-0.5 shrink-0 transition-colors bg-[#CFC6CA] group-aria-checked/dots:bg-(--accent)">
          <span className="block size-3.5 rounded-full bg-white transition-transform group-aria-checked/dots:translate-x-2.5" />
        </span>
      </button>
      <div className="petal-field flex h-8 items-center gap-0.5 pl-2 pr-1 mt-1 rounded-[10px]">
        <input
          ref={input}
          value={draft}
          aria-invalid={conflict}
          aria-label={t("tableCard.addOption")}
          placeholder={t("tableCard.addOption")}
          className="min-w-0 flex-1 text-[12px] outline-none placeholder:text-(--ink-muted)"
          onChange={event => setDraft(event.target.value)}
        />
        <CardAction icon={Plus} label={t("tableCard.addOption")} disabled={!value || conflict} onClick={() => add()} />
      </div>
      <EditTools open={conflict}>
        <DuplicateOption />
      </EditTools>
      <div ref={list} className="mt-1">
        <AnimatePresence initial={false}>
          {options.map((name, index) => {
            const editing = rename?.name === name;
            const confirming = removing === name;
            return (
              <ChoiceRow key={keys[index] ?? name} added={!!added.current && added.current === keys[index]} confirming={confirming}>
                <EditTools open={inserting?.before === name}>
                  <div className="flex items-center gap-1 pl-2 min-h-7">
                    <span className="petal-name-line min-w-0 flex-1">
                      <input
                        ref={insertField}
                        autoFocus
                        aria-label={t("tableCard.insertOption")}
                        aria-invalid={insertConflict}
                        placeholder={t("tableCard.addOption")}
                        className="block w-full bg-transparent outline-none placeholder:text-(--ink-muted)"
                        value={inserting?.draft ?? ""}
                        onChange={event => setInserting({ before: name, draft: event.target.value })}
                      />
                    </span>
                    <CardAction icon={X} label={t("tableCard.cancel")} onClick={cancel} />
                    <CardAction icon={Check} label={t("tableCard.saveOption")} disabled={!inserted || insertConflict}
                      onClick={() => add(index, inserted)} />
                  </div>
                  <EditTools open={insertConflict}>
                    <DuplicateOption />
                  </EditTools>
                </EditTools>
                <div className="flex gap-1 items-center min-h-7 pl-2">
                  <span className="flex-1 flex items-center min-w-0">
                    <OptionDot column={column} value={name} />
                    <span className="petal-name-line flex-1 min-w-0" data-editing={editing}>
                      <span className={`block truncate ${editing ? "invisible" : ""}`} aria-hidden={editing}>{display(name)}</span>
                      {editing && (
                        <input
                          autoFocus
                          aria-label={t("tableCard.renameOption")}
                          aria-invalid={collision}
                          className="absolute inset-0 w-full bg-transparent outline-none"
                          value={rename.draft}
                          onFocus={e => e.currentTarget.select()}
                          onChange={e => setRename({ name, draft: e.target.value })}
                        />
                      )}
                    </span>
                  </span>
                  {editing ? (
                    <div className="flex petal-fade-in">
                      <CardAction icon={X} label={t("tableCard.cancel")} onClick={cancel} />
                      <CardAction icon={Check} label={t("tableCard.saveOption")} disabled={!renamed || collision} onClick={save} />
                    </div>
                  ) : (
                    <div inert={confirming} className={`flex transition-opacity ${confirming ? "opacity-0" : "[@media(hover:hover)]:opacity-0 group-hover/option:opacity-100 focus-within:opacity-100"}`}>
                      <CardAction icon={Rows2PlusTop} data-action="insert" label={t("tableCard.insertOption")} onClick={() => {
                        if (inserting?.before === name) {
                          insertField.current?.focus({ preventScroll: true });
                          return;
                        }
                        setRemoving(undefined);
                        setRename(undefined);
                        setInserting({ before: name, draft: inserting?.draft ?? "" });
                      }} />
                      <CardAction icon={Pencil} data-action="rename" label={t("tableCard.renameOption")} onClick={() => {
                        setInserting(undefined);
                        setRemoving(undefined);
                        setRename({ name, draft: display(name) });
                      }} />
                      <CardAction icon={Trash2} data-action="remove" label={t("tableCard.removeOption")} danger onClick={() => {
                        setInserting(undefined);
                        setRename(undefined);
                        if (data.rows.some(row => row.cells[column.id] === name)) setRemoving(name);
                        else replace(name, "");
                      }} />
                    </div>
                  )}
                </div>
                <EditTools open={editing && collision}>
                  <DuplicateOption />
                </EditTools>
                <EditTools open={confirming}>
                  <ConfirmRemoval choice message={t("tableCard.clearCells", { count: usage })}
                    onCancel={cancel} onConfirm={() => replace(name, "")} />
                </EditTools>
              </ChoiceRow>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
