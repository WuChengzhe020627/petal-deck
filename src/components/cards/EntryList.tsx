import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { CardAction, EmptyCard } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";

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
  children: ReactNode;
}) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const added = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!added.current || !editMode) return;
    const first = surface.current?.querySelector<HTMLInputElement>(
      `[data-entry="${CSS.escape(added.current)}"] input`,
    );
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "nearest" });
    added.current = null;
  }, [items, editMode, surface]);

  function move(index: number, delta: number) {
    const next = items.slice();
    const target = index + delta;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  return (
    <div className="h-full flex flex-col">
      <div
        ref={surface}
        className="flex-1 petal-scroll pr-0.5 select-text [overflow-wrap:anywhere]"
      >
        {!items.length ? (
          <EmptyCard>{emptyLabel}</EmptyCard>
        ) : editMode ? (
          <div className="divide-y divide-(--card-border)">
            {items.map((entry, index) => (
              <div
                key={entry.id}
                data-entry={entry.id}
                className="flex items-start gap-2 py-3 first:pt-1 last:pb-1 @max-[300px]/card:flex-col"
              >
                <div className="flex-1 w-full min-w-0 space-y-1.5">
                  {renderFields(entry, (changes) =>
                    onChange(
                      items.map((old) => (old.id === entry.id ? { ...old, ...changes } : old)),
                    ),
                  )}
                </div>
                <div className="flex shrink-0 gap-0.5 @max-[300px]/card:self-end">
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
            ))}
          </div>
        ) : (
          children
        )}
      </div>
      <EditTools open={editMode}>
        <div className="pt-2">
          <button
            type="button"
            className="h-6 px-2 rounded-[8px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
            onClick={() => {
              const entry = makeEntry();
              added.current = entry.id;
              onChange([...items, entry]);
            }}
          >
            <Plus className="size-3.5 text-(--accent)" strokeWidth={1.5} />
            {addLabel}
          </button>
        </div>
      </EditTools>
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
