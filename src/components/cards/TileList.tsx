import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import type { TileData } from "@/types/workspace";
import { orderedTiles, setTileOrder } from "@/lib/tiles";
import { EntryGrip } from "./EntryGrip";
import { CardAction, type CardProps } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";
import { AddEntry, AnimatedEntry, focusEntry, InsertHere } from "./EntryList";

function RemoveTile({ label, onRemove, children }: {
  label: string; onRemove: () => void; children: ReactNode;
}) {
  const { t } = useI18n();
  const actions = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  useDismissMenu(confirm, actions, setConfirm);
  return (
    <div className="flex @max-[265px]/card:flex-col">
      {/* The check borrows the pencil's slot. Cancel stays under the pointer,
          and a short entry never puts its confirmation on the next row. */}
      <div inert={confirm} className={`size-6 transition-opacity ${confirm ? "opacity-0" : ""}`}>
        {children}
      </div>
      <div ref={actions} className="relative flex">
        <CardAction
          icon={confirm ? X : Trash2}
          label={confirm ? t("cardActions.cancel") : label}
          aria-expanded={confirm}
          danger={!confirm}
          onClick={() => setConfirm(!confirm)}
        />
        <EditTools open={confirm} overlay="top-0 -translate-x-full @max-[265px]/card:translate-x-0 @max-[265px]/card:-translate-y-full">
          <CardAction
            icon={Check}
            label={t("listCard.confirmRemove")}
            danger
            onClick={() => {
              setConfirm(false);
              onRemove();
            }}
          />
        </EditTools>
      </div>
    </div>
  );
}

type Entry<T> = { id: string | null; value: T };

export function TileList<T extends object>({
  data, editMode, onChange, blank, addLabel, insertLabel, removeLabel, fallback, children,
}: CardProps<TileData<T>> & {
  blank: T;
  addLabel: string;
  insertLabel: string;
  removeLabel: string;
  fallback: ReactNode;
  children: (entry: T, full: boolean, patch: (key: keyof T, value: string) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const focusNew = useRef(false);
  const [draft, setDraft] = useState<Entry<T> & { before?: string | null }>();
  const [expanded, setExpanded] = useState<string | null>();
  const fields = Object.keys(blank) as (keyof T)[];
  const empty = (row: T) => !fields.some(field => String(row[field] ?? "").trim());
  const all = orderedTiles<T>(data);
  const supplied = all.filter(row => !empty(row.value));
  // A click on Add is just a request for a field. Do not write a placeholder
  // to the save queue, search index or a pending Lumen proposal's baseline.
  const rows = all.filter(row => !empty(row.value) ||
    (editMode && (row.id === expanded || (!supplied.length && row.id === null))));
  if (editMode && draft && !rows.some(row => row.id === draft.id)) {
    const position = rows.findIndex(item => item.id === draft.before);
    rows.splice(position < 0 ? rows.length : position, 0, draft);
  }
  const multiple = rows.length > 1;

  useLayoutEffect(() => {
    if (!editMode) {
      setExpanded(undefined);
      setDraft(undefined);
      return;
    }
    if (!focusNew.current || !surface.current) return;
    focusNew.current = false;
    focusEntry(surface.current, surface.current.querySelector<HTMLElement>("li:not([inert]):has([data-tile-draft])"));
  }, [editMode, draft, surface]);

  function add(before?: string | null) {
    const unused = all.find(row => empty(row.value));
    // Reuse an empty record from an older workspace without dropping its ID
    // or extension fields. Whitespace alone never promotes a new draft.
    const next = draft ?? unused ?? { id: crypto.randomUUID(), value: blank };
    if (!supplied.length || (!draft && rows.some(row => row.id === next.id))) {
      surface.current?.querySelector<HTMLElement>("li:not([inert]) :is(input, textarea)")?.focus();
      return;
    }
    focusNew.current = true;
    setExpanded(undefined);
    setDraft({ ...next, before });
  }

  function change(row: Entry<T>, field: keyof T, value: string) {
    const { id } = row;
    const next = { ...row.value, [field]: value };
    if (row === draft && empty(next)) {
      setDraft({ ...draft, value: next });
      return;
    }
    if (empty(row.value) || !value) setExpanded(id);
    if (row === draft) setDraft(undefined);
    const extra = data.additional ?? [];
    const updated = id === null
      ? { ...data, [field]: value }
      : { ...data, additional: extra.some(item => item.id === id)
          ? extra.map(item => item.id === id ? { ...item, [field]: value } : item)
          : [...extra, { ...next, id }] };
    if (row === draft) {
      // A legacy empty record can live anywhere. Place it relative to the
      // chosen neighbor on the first real edit. null is a valid root ID.
      const ids = all.filter(item => item.id !== id).map(item => item.id);
      const position = ids.findIndex(other => other === draft.before);
      ids.splice(position < 0 ? ids.length : position, 0, id);
      onChange(setTileOrder<T>(updated, ids));
    } else onChange(updated);
  }

  function remove(row: Entry<T>) {
    if (row === draft) setDraft(undefined);
    else if (row.id === null) {
      // Keep all surviving nested records keyed by their own stable IDs.
      onChange({ ...data, ...blank, primaryIndex: data.additional?.length ?? 0 });
    } else {
      onChange(setTileOrder<T>(data, all.filter(item => item.id !== row.id).map(item => item.id)));
    }
    setExpanded(undefined);
  }

  function move(from: number, to: number) {
    const ids = supplied.map(row => row.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    let next = 0;
    onChange(setTileOrder<T>(data, all.map(row => empty(row.value) ? row.id : ids[next++])));
  }

  return (
    <div className="h-full flex flex-col">
      <div ref={surface} className="flex-1 petal-scroll pr-0.5 select-text [overflow-wrap:anywhere]">
        {!rows.length ? fallback : (
          <ul className="petal-sort-list min-h-full flex flex-col justify-center divide-y divide-(--card-border)">
            <AnimatePresence initial={false}>
              {rows.map((row, index) => {
                const isEmpty = empty(row.value);
                const partial = !isEmpty && fields.some(field => !row.value[field]);
                const full = editMode && (isEmpty || (partial && expanded === row.id));
                const details = partial && (
                  <CardAction
                    icon={Pencil}
                    label={t(full ? "listCard.hideEmpty" : "listCard.showEmpty")}
                    aria-expanded={full}
                    onClick={() => setExpanded(full ? undefined : row.id)}
                  />
                );
                return (
                  <AnimatedEntry
                    key={row.id === null ? "primary" : "extra-" + row.id}
                    count={rows.length}
                    className="relative shrink-0 py-3"
                  >
                    {editMode && index > 0 && !draft && !isEmpty && (
                      <InsertHere label={insertLabel} onInsert={() => add(row.id)} />
                    )}
                    <div data-tile-draft={row === draft ? "" : undefined} className={multiple ? "pr-[72px] @max-[265px]/card:pr-12 @max-[265px]/card:min-h-9" : "pr-6"}>
                      {children(row.value, full, (field, value) => change(row, field, value))}
                    </div>
                    <EditTools open={editMode} overlay="top-2.5 items-start @max-[265px]/card:top-1.5">
                      {supplied.length > 1 && !isEmpty && <EntryGrip onMove={move} />}
                      {multiple ? (
                        <RemoveTile label={removeLabel} onRemove={() => remove(row)}>{details}</RemoveTile>
                      ) : details}
                    </EditTools>
                  </AnimatedEntry>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
      <div className="shrink-0 h-8">
        <AddEntry editMode={editMode} onAdd={() => add()} label={addLabel} />
      </div>
    </div>
  );
}
