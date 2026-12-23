import { useEffect, useState } from "react";
import { Check, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { DirectoryCardData, DirectoryEntry } from "@/types/workspace";
import { CardAction, InlineField } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";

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

  const addEntry = () => {
    const next: DirectoryEntry = {
      id: `dir-${crypto.randomUUID().slice(0, 6)}`,
      label: "",
      primary: "",
      secondary: "",
      tag: "",
    };
    expand(next.id);
    onChange({ ...data, entries: [...data.entries, next] });
  };

  const removeEntry = (entryId: string) => {
    onChange({ ...data, entries: data.entries.filter((x) => x.id !== entryId) });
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
      {/* Borderless De-boxified Structured Rows separated by Hairline Dividers */}
      <div ref={surface} className="flex-1 petal-scroll pr-0.5 divide-y divide-(--card-border)">
        {data.entries.map((entry) => {
          const isCopied = copiedId === entry.id;
          const label = visibleLabel(entry);
          const fieldsOpen = editMode && expanded === entry.id;
          const hasDetails = !label || !entry.secondary || !entry.tag;
          return (
            <div
              key={entry.id}
              data-entry={entry.id}
              className="group/dir relative min-h-12 py-3 first:pt-1 last:pb-1 flex items-center gap-1.5 @max-[280px]:flex-col @max-[280px]:items-start @max-[280px]:pr-7 @max-[280px]:gap-1"
            >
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
              <div className="size-6 shrink-0 flex flex-col justify-center @max-[280px]:absolute @max-[280px]:right-0 @max-[280px]:top-1/2 @max-[280px]:-translate-y-1/2 [&>button]:shrink-0 opacity-0 group-hover/dir:opacity-100 focus-within:opacity-100 transition-opacity">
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
                      onClick={() => removeEntry(entry.id)}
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
            </div>
          );
        })}
      </div>

      <EditTools open={editMode}>
        <div className="pt-2">
          <button
            type="button"
            onClick={addEntry}
            className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) hover:bg-(--accent-soft) inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-(--accent)" strokeWidth={1.9} />
            <span>{t("directoryCard.addItem")}</span>
          </button>
        </div>
      </EditTools>
    </div>
  );
}
