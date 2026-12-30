import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, Copy, Pencil, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { DirectoryCardData, DirectoryEntry } from "@/types/workspace";
import { CardAction, InlineField } from "./CardFields";
import { useEditSurface } from "./EditTools";
import { AddEntry, AnimatedEntry, focusEntry, InsertHere, useEntryRemoval } from "./EntryList";

interface DirectoryCardProps {
  data: DirectoryCardData;
  editMode: boolean;
  onChange: (next: DirectoryCardData) => void;
}

// Early cards used the primary value as the label too.
const visibleLabel = (entry: DirectoryEntry) =>
  entry.label === entry.primary ? undefined : entry.label;

export function DirectoryCard({ data, editMode, onChange }: DirectoryCardProps) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [expanded, expand] = useState<string>();
  const removal = useEntryRemoval(editMode, data.entries, expanded, entry => entry.primary || entry.label, entry => {
    if (expanded === entry.id) expand(undefined);
    onChange({ ...data, entries: data.entries.filter(item => item !== entry) });
  });
  useEffect(() => {
    if (!editMode) expand(undefined);
  }, [editMode]);

  const updateEntry = (entryId: string, patch: Partial<DirectoryEntry>) => {
    if (
      Object.values(patch).includes("") ||
      (patch.label &&
        data.entries.some((entry) => entry.id === entryId && patch.label === entry.primary))
    ) {
      expand(entryId);
    }
    onChange({
      ...data,
      entries: data.entries.map((item) => (item.id === entryId ? { ...item, ...patch } : item)),
    });
  };

  const added = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!added.current || !surface.current) return;
    focusEntry(surface.current, surface.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(added.current)}"]`));
    added.current = undefined;
  }, [data.entries, surface]);

  const addEntry = (index: number) => {
    const next: DirectoryEntry = {
      id: `dir-${crypto.randomUUID()}`,
      label: "",
      primary: "",
      secondary: "",
      tag: "",
    };
    added.current = next.id;
    expand(next.id);
    onChange({ ...data, entries: [...data.entries.slice(0, index), next, ...data.entries.slice(index)] });
  };

  const handleCopy = async (entry: DirectoryEntry) => {
    const text = [visibleLabel(entry), entry.primary, entry.secondary, entry.tag]
      .filter(Boolean)
      .join(" — ");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(entry.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === entry.id ? null : prev));
      }, 1400);
    } catch {
      // Ignore clipboard denials in sandboxed previews
    }
  };

  return (
    <div className="h-full flex flex-col @container">
      <div ref={surface} className="flex-1 petal-scroll pr-0.5">
        <ul className="petal-sort-list divide-y divide-(--card-border)">
          <AnimatePresence initial={false}>
            {data.entries.map((entry, index) => {
              const isCopied = copiedId === entry.id;
              const label = visibleLabel(entry);
              const fieldsOpen = editMode && expanded === entry.id;
              const hasDetails = !label || !entry.secondary || !entry.tag;
              return (
                <AnimatedEntry
                  key={entry.id}
                  entryId={entry.id}
                  count={data.entries.length}
                  className="group/dir relative min-h-12 py-3 first:pt-1 last:pb-1 flex items-center gap-1.5 @max-[280px]:flex-col @max-[280px]:items-start @max-[280px]:pr-7 @max-[280px]:gap-1"
                >
                  {editMode && index > 0 && <InsertHere label={t("listCard.insert")} onInsert={() => addEntry(index)} />}
                  <div className="min-w-0 flex-1 space-y-0.5 @max-[280px]:w-full">
                    {(label || fieldsOpen) && (
                      <InlineField
                        label={t("directoryCard.labelPlaceholder")}
                        editMode={editMode}
                        value={entry.label ?? ""}
                        onChange={(label) => updateEntry(entry.id, { label })}
                        className="text-[11.5px] font-medium text-(--ink-secondary)"
                      />
                    )}
                    <InlineField
                      label={t("directoryCard.primaryPlaceholder")}
                      editMode={editMode}
                      value={entry.primary}
                      onChange={(primary) => updateEntry(entry.id, { primary })}
                      className="text-[13.5px] font-medium text-(--ink-primary)"
                    />
                    {(entry.secondary || fieldsOpen) && (
                      <InlineField
                        label={t("directoryCard.secondaryPlaceholder")}
                        editMode={editMode}
                        value={entry.secondary ?? ""}
                        onChange={(secondary) => updateEntry(entry.id, { secondary })}
                        className="text-[12px] text-(--ink-secondary)"
                      />
                    )}
                  </div>
                  {(entry.tag || fieldsOpen) && (
                    <div className="order-last max-w-[48%] @max-[280px]:max-w-full px-2 py-1 rounded-[7px] bg-(--ink-primary)/5">
                      <InlineField
                        label={t("directoryCard.tagPlaceholder")}
                        value={entry.tag ?? ""}
                        editMode={editMode}
                        onChange={(tag) => updateEntry(entry.id, { tag })}
                        className="min-w-5 font-mono-petal text-[11.5px] leading-4 text-(--ink-secondary)"
                      />
                    </div>
                  )}
                  <div className="size-6 shrink-0 flex flex-col justify-center @max-[280px]:absolute @max-[280px]:right-0 @max-[280px]:top-1/2 @max-[280px]:-translate-y-1/2 [&>button]:shrink-0 opacity-0 group-hover/dir:opacity-100 focus-within:opacity-100 [&:has([aria-haspopup=dialog][aria-expanded=true])]:opacity-100 transition-opacity">
                    {editMode ? (
                      <>
                        {(hasDetails || fieldsOpen) && (
                          <CardAction
                            label={t(fieldsOpen ? "listCard.hideDetail" : "listCard.showDetail")}
                            icon={Pencil}
                            aria-expanded={fieldsOpen}
                            onClick={() => expand(fieldsOpen ? undefined : entry.id)}
                          />
                        )}
                        <CardAction
                          label={t("directoryCard.remove")}
                          danger
                          icon={Trash2}
                          {...removal.action(entry)}
                        />
                      </>
                    ) : (
                      <CardAction
                        label={isCopied ? t("directoryCard.copied") : t("directoryCard.copy")}
                        icon={isCopied ? Check : Copy}
                        onClick={() => void handleCopy(entry)}
                      />
                    )}
                  </div>
                </AnimatedEntry>
              );
            })}
          </AnimatePresence>
        </ul>
      </div>

      <AddEntry editMode={editMode} label={t("directoryCard.addItem")} onAdd={() => addEntry(data.entries.length)} />
      {removal.prompt}
    </div>
  );
}
