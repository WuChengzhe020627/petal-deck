import { useState } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { DirectoryCardData, DirectoryEntry } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { EditTools, useEditSurface } from "./EditTools";

interface DirectoryCardProps {
  data: DirectoryCardData;
  editMode: boolean;
  onChange: (next: DirectoryCardData) => void;
}

// Early cards used the primary value as the label too.
const visibleLabel = (entry: DirectoryEntry) =>
  entry.label === entry.primary ? undefined : entry.label;

export function DirectoryCard({
  data,
  editMode,
  onChange,
}: DirectoryCardProps) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const updateEntry = (entryId: string, patch: Partial<DirectoryEntry>) => {
    onChange({
      ...data,
      entries: data.entries.map((item) =>
        item.id === entryId ? { ...item, ...patch } : item,
      ),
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
      <div ref={surface} className="flex-1 petal-scroll pr-0.5 divide-y divide-[#EFE6E9]">
        {data.entries.map((entry) => {
          const isCopied = copiedId === entry.id;
          const label = visibleLabel(entry);
          return (
            <div
              key={entry.id}
              className="group/dir py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 @max-[280px]:flex-col @max-[280px]:items-stretch @max-[280px]:gap-1"
            >
              <div className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
                {editMode ? (
                  <>
                    <input
                      type="text"
                      value={entry.label ?? ""}
                      onChange={(e) => updateEntry(entry.id, { label: e.target.value })}
                      aria-label={t("directoryCard.labelPlaceholder")}
                      placeholder={t("directoryCard.labelPlaceholder")}
                      className="w-full bg-transparent text-[11.5px] font-medium text-(--ink-secondary) placeholder:text-[#C5B4B9] outline-none"
                    />
                    <input
                      type="text"
                      value={entry.primary}
                      onChange={(e) =>
                        updateEntry(entry.id, { primary: e.target.value })
                      }
                      placeholder={t("directoryCard.primaryPlaceholder")}
                      className="w-full bg-transparent text-[13.5px] font-medium text-(--ink-primary) placeholder:text-[#C5B4B9] outline-none"
                    />
                    <input
                      type="text"
                      value={entry.secondary ?? ""}
                      onChange={(e) =>
                        updateEntry(entry.id, { secondary: e.target.value })
                      }
                      placeholder={t("directoryCard.secondaryPlaceholder")}
                      className="w-full bg-transparent text-[12px] text-(--ink-secondary) placeholder:text-[#D0C1C5] outline-none"
                    />
                  </>
                ) : (
                  <>
                    {label && (
                      <div className="text-[11.5px] font-medium text-(--ink-secondary) select-text">
                        {label}
                      </div>
                    )}
                    <div className="text-[13.5px] font-medium text-(--ink-primary) select-text">
                      {entry.primary}
                    </div>
                    {entry.secondary && (
                      <div className="text-[12px] text-(--ink-secondary) select-text">
                        {entry.secondary}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 max-w-[50%] @max-[280px]:max-w-none @max-[280px]:justify-end">
                {editMode ? (
                  <input
                    type="text"
                    value={entry.tag ?? ""}
                    onChange={(e) =>
                      updateEntry(entry.id, { tag: e.target.value })
                    }
                    placeholder={t("directoryCard.tagPlaceholder")}
                    className="min-w-0 w-28 text-right @max-[280px]:mr-auto @max-[280px]:text-left bg-(--accent-soft)/75 rounded-[7px] px-2 py-0.5 font-mono-petal text-[11.5px] font-medium text-(--ink-body) placeholder:text-[#C5B4B9] outline-none focus:ring-1 focus:ring-(--accent)"
                  />
                ) : entry.tag ? (
                  <span className="font-mono-petal text-[12px] text-(--ink-body) select-text [overflow-wrap:anywhere] @max-[280px]:mr-auto">
                    {entry.tag}
                  </span>
                ) : null}

                <PetalTooltip
                  label={
                    isCopied
                      ? t("directoryCard.copied")
                      : t("directoryCard.copy")
                  }
                >
                  <button
                    type="button"
                    aria-label={isCopied ? t("directoryCard.copied") : t("directoryCard.copy")}
                    onClick={() => void handleCopy(entry)}
                    className="opacity-0 group-hover/dir:opacity-100 focus-visible:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-(--ink-muted) hover:bg-(--accent-soft) hover:text-(--accent) transition-opacity"
                  >
                    {isCopied ? (
                      <Check
                        className="w-3.5 h-3.5 text-[#29755D]"
                        strokeWidth={2}
                      />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
                    )}
                  </button>
                </PetalTooltip>

                {editMode && (
                  <PetalTooltip label={t("directoryCard.remove")}>
                    <button
                      type="button"
                      onClick={() => removeEntry(entry.id)}
                      className="opacity-0 group-hover/dir:opacity-100 focus-visible:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-(--ink-muted) hover:bg-[#FFF0F3] hover:text-(--danger) transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  </PetalTooltip>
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
