import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion, useIsPresent, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { CardAction, EmptyCard } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";

export function AnimatedEntry({ count, className, children }: {
  count: number;
  className: string;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.li
      inert={!present}
      data-find-ignore={present ? undefined : ""}
      className={className}
      initial={reduced ? false : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, paddingBlock: 0, overflow: "hidden" }}
      layout={reduced ? false : "position"}
      layoutDependency={count}
      transition={{ duration: reduced ? 0 : 0.2, ease: "easeOut" }}
    >
      {children}
    </motion.li>
  );
}

export function AddEntry({ editMode, label, onAdd }: {
  editMode: boolean;
  label: string;
  onAdd: () => void;
}) {
  return (
    <EditTools open={editMode}>
      <div className="pt-2">
        <button
          type="button"
          className="h-6 px-2 rounded-[8px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
          onClick={onAdd}
        >
          <Plus className="size-3.5 text-(--accent)" strokeWidth={1.5} />
          {label}
        </button>
      </div>
    </EditTools>
  );
}

// Reordering edits the underlying array, never a filtered view of the entries.
export function EntryList<T extends { id: string }>({
  items,
  onChange,
  editMode,
  addLabel,
  makeEntry,
  removeLabel,
  emptyLabel,
  renderFields,
  children,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  editMode: boolean;
  addLabel: string;
  makeEntry: () => T;
  removeLabel: string;
  emptyLabel: string;
  renderFields: (entry: T, patch: (changes: Partial<T>) => void) => ReactNode;
  children: (
    render: (entry: T, index: number, summary: ReactNode) => ReactNode,
    editingId: string | undefined,
    insert: (index: number) => void,
  ) => ReactNode;
}) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const added = useRef<string | null>(null);
  const [editing, setEditing] = useState<string>();
  const editingId = editMode ? editing : undefined;

  useLayoutEffect(() => {
    if (!editMode) {
      setEditing(undefined);
      return;
    }
    if (!added.current || !surface.current) return;
    const row = surface.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(added.current)}"]`);
    const first = row?.querySelector("input");
    first?.focus({ preventScroll: true });
    const target = row && row.offsetHeight <= surface.current.clientHeight ? row : first;
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    added.current = null;
  }, [items, editMode, surface]);

  function insert(index: number) {
    const entry = makeEntry();
    added.current = entry.id;
    setEditing(entry.id);
    onChange([...items.slice(0, index), entry, ...items.slice(index)]);
  }

  function move(index: number, delta: number) {
    const next = items.slice();
    const target = index + delta;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  // Keep filters, the timeline rail and open disclosures mounted. Changing
  // modes alone must not expand every collapsed detail into a separate form.
  function render(entry: T, index: number, summary: ReactNode) {
    const opened = editingId === entry.id;
    return (
      <div className="relative min-w-0 flex-1" data-entry={entry.id}>
        <div className="pr-6" data-find-ignore={opened ? "" : undefined}>
          {summary}
        </div>
        {editMode && (
          <div className="absolute -top-0.5 right-0">
            <CardAction
              icon={Pencil}
              label={opened ? t("listCard.finishEntry") : t("listCard.editEntry")}
              aria-expanded={opened}
              onClick={() => setEditing(opened ? undefined : entry.id)}
            />
          </div>
        )}
        <EditTools open={opened}>
          <div className="pt-2 space-y-1.5">
            {renderFields(entry, (changes) =>
              onChange(items.map((old) => (old.id === entry.id ? { ...old, ...changes } : old))),
            )}
            <div className="flex justify-end gap-0.5">
              <CardAction
                icon={ArrowUp}
                label={t("listCard.up")}
                disabled={!index}
                onClick={() => move(index, -1)}
              />
              <CardAction
                icon={ArrowDown}
                label={t("listCard.down")}
                disabled={index === items.length - 1}
                onClick={() => move(index, 1)}
              />
              <CardAction
                icon={Trash2}
                label={removeLabel}
                danger
                onClick={() => onChange(items.filter((old) => old.id !== entry.id))}
              />
            </div>
          </div>
        </EditTools>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div ref={surface} className="flex-1 petal-scroll pr-0.5 select-text [overflow-wrap:anywhere]">
        {!items.length ? <EmptyCard>{emptyLabel}</EmptyCard> : children(render, editingId, insert)}
      </div>
      <AddEntry editMode={editMode} label={addLabel} onAdd={() => insert(items.length)} />
    </div>
  );
}

export function Disclosure({
  heading,
  children,
  reveal,
  initial = false,
}: {
  heading: ReactNode;
  children: ReactNode;
  reveal: boolean;
  initial?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initial);
  if (!children) return <div>{heading}</div>;
  // A find jump needs the full height on the first measurement.
  if (reveal)
    return (
      <div>
        {heading}
        {children}
      </div>
    );

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        data-find-text
        onClick={() => setOpen(!open)}
        className="flex items-start w-full gap-1 text-left rounded-[8px] group/entry select-text"
      >
        <span className="flex-1 min-w-0">{heading}</span>
        <ChevronDown
          aria-label={open ? t("listCard.hideDetail") : t("listCard.showDetail")}
          strokeWidth={1.5}
          className={`size-3.5 shrink-0 mt-1 text-(--ink-muted) group-hover/entry:text-(--accent) transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <EditTools open={open}>{children}</EditTools>
    </div>
  );
}
