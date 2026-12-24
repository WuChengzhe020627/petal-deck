import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { CardAction, type CardProps } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";
import { AddEntry, AnimatedEntry } from "./EntryList";

type Tiles<T> = T & { additional?: (T & { id: string })[] };

function RemoveTile({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { t } = useI18n();
  const actions = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  useDismissMenu(confirm, actions, setConfirm);
  return (
    <div ref={actions} className="flex flex-col">
      <CardAction
        icon={confirm ? X : Trash2}
        label={confirm ? t("cardActions.cancel") : label}
        aria-expanded={confirm}
        danger={!confirm}
        onClick={() => setConfirm(!confirm)}
      />
      <EditTools open={confirm}>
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
  );
}

// The first entry uses the original fields. Keep every other entry keyed by
// its own ID and preserve extension fields on both the card and its entries.
export function TileList<T extends object>({
  data, editMode, onChange, blank, addLabel, removeLabel, fallback, children,
}: CardProps<Tiles<T>> & {
  blank: T;
  addLabel: string;
  removeLabel: string;
  fallback: ReactNode;
  children: (entry: T, full: boolean, patch: (key: keyof T, value: string) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const added = useRef(false);
  const [expanded, setExpanded] = useState<string>();
  const fields = Object.keys(blank) as (keyof T)[];
  const additional = data.additional ?? [];
  const multiple = additional.length > 0;
  const rows = [data, ...additional];
  const empty = (row: T) => !fields.some(field => row[field]);

  useLayoutEffect(() => {
    if (!editMode) setExpanded(undefined);
    if (!added.current || !surface.current) return;
    added.current = false;
    const row = surface.current.querySelector<HTMLElement>("li:not([inert]):last-child");
    const first = row?.querySelector<HTMLElement>("input, textarea");
    first?.focus({ preventScroll: true });
    const target = row && row.offsetHeight <= surface.current.clientHeight ? row : first;
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [editMode, additional.length, surface]);

  function add() {
    added.current = true;
    onChange({ ...data, additional: [...additional, { ...blank, id: crypto.randomUUID() }] });
  }

  function remove(index: number) {
    if (index === 0) {
      const [{ id: _id, ...first }, ...remaining] = additional;
      onChange({ ...data, ...first, additional: remaining });
    } else {
      onChange({ ...data, additional: additional.filter((_, i) => i !== index - 1) });
    }
    setExpanded(undefined);
  }

  return (
    <div className="h-full flex flex-col">
      <div ref={surface} className="flex-1 petal-scroll pr-0.5 select-text [overflow-wrap:anywhere]">
        {!editMode && rows.every(empty) ? fallback : (
          <ul className="min-h-full flex flex-col justify-center divide-y divide-(--card-border)">
            <AnimatePresence initial={false}>
              {rows.map((row, index) => {
                const isEmpty = empty(row);
                if (!editMode && isEmpty) return null;
                const key = index ? "extra-" + additional[index - 1].id : "first";
                const partial = !isEmpty && fields.some(field => !row[field]);
                const full = editMode && (isEmpty || (partial && expanded === key));
                function patch(field: keyof T, value: string) {
                  if (isEmpty || !value) setExpanded(key);
                  if (!index) onChange({ ...data, [field]: value });
                  else onChange({
                    ...data,
                    additional: additional.map((old, i) =>
                      i === index - 1 ? { ...old, [field]: value } : old),
                  });
                }
                return (
                  <AnimatedEntry
                    key={key}
                    count={rows.length}
                    className="flex items-start gap-1.5 shrink-0 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex-1 min-w-0">{children(row, full, patch)}</div>
                    {(partial || multiple || isEmpty) && (
                      <div className="w-6 shrink-0 flex flex-col">
                        {editMode && multiple && (
                          <RemoveTile label={removeLabel} onRemove={() => remove(index)} />
                        )}
                        {editMode && partial && (
                          <CardAction
                            icon={Pencil}
                            label={t(full ? "listCard.hideEmpty" : "listCard.showEmpty")}
                            aria-expanded={full}
                            onClick={() => setExpanded(full ? undefined : key)}
                          />
                        )}
                      </div>
                    )}
                  </AnimatedEntry>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
      {/* Keep the centered values stationary as the footer appears. */}
      <div className="shrink-0 h-8">
        <AddEntry editMode={editMode} onAdd={add} label={addLabel} />
      </div>
    </div>
  );
}
