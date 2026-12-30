import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { surfaceTransition } from "@/lib/motion";
import { restoreFocus } from "@/lib/restoreFocus";
import { PetalTooltip } from "../ui/PetalTooltip";
import { CardAction, EmptyCard } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";
import { EntryGrip, nudgeEntry } from "./EntryGrip";
import { useRemoval } from "./useRemoval";

export function AnimatedEntry({ count, className, children, entryId, mediaId }: {
  count: number;
  entryId?: string;
  mediaId?: string;
  className: string;
  children: ReactNode;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.li
      inert={!present}
      data-entry={present ? entryId : undefined}
      data-media-id={present ? mediaId : undefined}
      data-find-ignore={present ? undefined : ""}
      className={className + " motion-safe:transition-[padding-block] motion-safe:duration-200"}
      style={present ? undefined : { paddingBlock: 0, minHeight: 0, overflow: "hidden" }}
      initial={reduced ? false : { opacity: 0, y: 9 }}
      // A filter can restore this key mid-exit. Always hand height back to
      // layout so the next disclosure or line wrap can grow naturally.
      animate={{ opacity: 1, y: 0, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      layout={reduced ? false : "position"}
      layoutDependency={count}
      transition={reduced ? { duration: 0 } : {
        ...surfaceTransition, duration: 0.28, opacity: { duration: 0.19 },
      }}
    >
      {children}
    </motion.li>
  );
}

// The insertion target sits on the divider, so Edit never changes the
// available width, line height or address of an existing entry.
export function InsertHere({ label, onInsert }: { label: string; onInsert: () => void }) {
  return (
    <div className="petal-insert-point absolute z-10 -top-[10px] left-1/2 -translate-x-1/2 flex petal-reveal">
      <PetalTooltip label={label}>
        <button
          type="button"
          aria-label={label}
          onClick={onInsert}
          className="grid size-[19px] place-items-center rounded-full border border-(--accent)/25 bg-(--card-surface) text-(--accent) hover:bg-(--accent-soft) hover:border-(--accent)"
        >
          <Plus className="size-3" strokeWidth={1.6} />
        </button>
      </PetalTooltip>
    </div>
  );
}

export function focusEntry(surface: HTMLElement, row?: HTMLElement | null) {
  const first = row?.querySelector<HTMLElement>("input, textarea");
  first?.focus({ preventScroll: true });
  const target = row && row.offsetHeight <= surface.clientHeight ? row : first;
  if (!target) return;
  const box = surface.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const top = Math.min(0, rect.top - box.top - 10) + Math.max(0, rect.bottom - box.top - surface.clientHeight + 10);
  if (top) surface.scrollBy({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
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
          data-add-entry=""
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

export function useEntryRemoval<T extends { id: string }>(
  editMode: boolean, items: T[], editing: string | undefined,
  label: (item: T) => string | undefined, onRemove: (item: T) => void,
) {
  const { t } = useI18n();
  const removal = useRemoval<T>(editMode, items, editing);
  function remove(item: T, anchor: HTMLButtonElement) {
    const row = anchor.closest("li");
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    const add = anchor.closest("article")?.querySelector<HTMLButtonElement>("[data-add-entry]");
    onRemove(item);
    restoreFocus(() => neighbor?.querySelector<HTMLElement>("[data-edit-entry], textarea") ?? add);
  }

  function action(item: T, untouched = false) {
    const confirm = editMode && !untouched && Object.entries(item).some(([key, value]) =>
      key !== "id" && (typeof value === "string" ? value.trim() : value != null));
    return confirm ? removal.trigger(item) : {
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => remove(item, event.currentTarget),
    };
  }

  const prompt = removal.prompt(item => {
    const name = label(item)?.trim();
    return name ? t("listCard.confirmNamedEntry", { name }) : t("listCard.confirmEntry");
  }, remove);
  return { action, prompt };
}

// Reordering edits the underlying array, never a filtered view of the entries.
export function EntryList<T extends { id: string; title: string }>({
  items,
  onChange,
  editMode,
  sortable = false,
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
  sortable?: boolean;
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
  const reduced = !!useReducedMotion();
  const added = useRef<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; inserted?: T }>();
  const editingId = editMode ? editing?.id : undefined;
  const removal = useEntryRemoval(editMode, items, editingId, entry => entry.title, entry => {
    setEditing(undefined);
    onChange(items.filter(old => old !== entry));
  });

  useLayoutEffect(() => {
    if (!editMode) {
      setEditing(undefined);
      return;
    }
    if (!added.current || !surface.current) return;
    const row = surface.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(added.current)}"]`);
    focusEntry(surface.current, row);
    added.current = null;
  }, [items, editMode, surface]);

  function insert(index: number) {
    const entry = makeEntry();
    added.current = entry.id;
    // A filtered handbook can prefill the category. The first field edit
    // replaces the inserted object, even if its title is still blank.
    setEditing({ id: entry.id, inserted: entry });
    onChange([...items.slice(0, index), entry, ...items.slice(index)]);
  }

  function move(index: number, target: number) {
    const next = items.slice();
    next.splice(target, 0, ...next.splice(index, 1));
    onChange(next);
  }

  // Keep filters, the timeline rail and open disclosures mounted. Changing
  // modes alone must not expand every collapsed detail into a separate form.
  function render(entry: T, index: number, summary: ReactNode) {
    const opened = editingId === entry.id;
    return (
      <div className="relative min-w-0 flex-1" data-entry={entry.id}>
        <div className={sortable && items.length > 1 ? "pr-12" : "pr-6"} data-find-ignore={opened ? "" : undefined}>
          {summary}
        </div>
        <EditTools open={editMode} overlay="-top-0.5">
          {sortable && items.length > 1 && <EntryGrip onMove={move} />}
          <CardAction
            icon={Pencil}
            data-edit-entry=""
            label={opened ? t("listCard.finishEntry") : t("listCard.editEntry")}
            aria-expanded={opened}
            onClick={() => setEditing(opened ? undefined : { id: entry.id })}
          />
        </EditTools>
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
                onClick={e => nudgeEntry(e.currentTarget, reduced, () => move(index, index - 1))}
              />
              <CardAction
                icon={ArrowDown}
                label={t("listCard.down")}
                disabled={index === items.length - 1}
                onClick={e => nudgeEntry(e.currentTarget, reduced, () => move(index, index + 1))}
              />
              <CardAction
                icon={Trash2}
                label={removeLabel}
                danger
                {...removal.action(entry, entry === editing?.inserted)}
              />
            </div>
          </div>
        </EditTools>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div ref={surface} className="relative flex-1 petal-scroll pr-0.5 select-text [overflow-wrap:anywhere] [&>ol:empty]:hidden">
        {children(render, editingId, insert)}
        <EditTools open={!items.length} overlay="inset-0 items-center justify-center">
          <EmptyCard>{emptyLabel}</EmptyCard>
        </EditTools>
      </div>
      <div className={sortable ? "h-8 shrink-0" : "shrink-0"}>
        <AddEntry editMode={editMode} label={addLabel} onAdd={() => insert(items.length)} />
      </div>
      {removal.prompt}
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
