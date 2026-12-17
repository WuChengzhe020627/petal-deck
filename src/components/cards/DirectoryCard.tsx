import { useState } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { DirectoryCardData, DirectoryEntry } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";

interface DirectoryCardProps {
  data: DirectoryCardData;
  editMode: boolean;
  onChange: (next: DirectoryCardData) => void;
}

export function DirectoryCard({
  data,
  editMode,
  onChange,
}: DirectoryCardProps) {
  const { t } = useI18n();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const updateEntry = (entryId: string, patch: Partial<DirectoryEntry>) => {
    onChange({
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
    onChange({ entries: [...data.entries, next] });
  };

  const removeEntry = (entryId: string) => {
    onChange({ entries: data.entries.filter((x) => x.id !== entryId) });
  };

  const handleCopy = async (entry: DirectoryEntry) => {
    const text = [entry.primary, entry.secondary, entry.tag]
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
    <div className="h-full flex flex-col">
      {/* Borderless De-boxified Structured Rows separated by Hairline Dividers */}
      <div className="flex-1 petal-scroll pr-0.5 divide-y divide-[#EFE6E9]">
        {data.entries.map((entry) => {
          const isCopied = copiedId === entry.id;
          return (
            <div
              key={entry.id}
              className="group/dir py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                {editMode ? (
                  <>
                    <input
                      type="text"
                      value={entry.primary}
                      onChange={(e) =>
                        updateEntry(entry.id, { primary: e.target.value })
                      }
                      placeholder={t("directoryCard.primaryPlaceholder")}
                      className="w-full bg-transparent text-[13.5px] font-medium text-[#272127] placeholder:text-[#C5B4B9] outline-none"
                    />
                    <input
                      type="text"
                      value={entry.secondary ?? ""}
                      onChange={(e) =>
                        updateEntry(entry.id, { secondary: e.target.value })
                      }
                      placeholder={t("directoryCard.secondaryPlaceholder")}
                      className="w-full bg-transparent text-[12px] text-[#716770] placeholder:text-[#D0C1C5] outline-none"
                    />
                  </>
                ) : (
                  <>
                    <div className="text-[13.5px] font-medium text-[#272127] select-text">
                      {entry.primary}
                    </div>
                    {entry.secondary && (
                      <div className="text-[12px] text-[#716770] select-text">
                        {entry.secondary}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {editMode ? (
                  <input
                    type="text"
                    value={entry.tag ?? ""}
                    onChange={(e) =>
                      updateEntry(entry.id, { tag: e.target.value })
                    }
                    placeholder={t("directoryCard.tagPlaceholder")}
                    className="w-28 text-right bg-[#FEF1F5]/75 rounded-[7px] px-2 py-0.5 font-mono-petal text-[11.5px] font-medium text-[#463F45] placeholder:text-[#C5B4B9] outline-none focus:ring-1 focus:ring-[#C2436B]"
                  />
                ) : entry.tag ? (
                  <span className="font-mono-petal text-[12px] text-[#463F45] select-text">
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
                    onClick={() => void handleCopy(entry)}
                    className="opacity-0 group-hover/dir:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-[#9A8A92] hover:bg-[#FEF1F5] hover:text-[#C2436B] transition-opacity"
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
                      className="opacity-0 group-hover/dir:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-[#9A8A92] hover:bg-[#FFF0F3] hover:text-[#D1435B] transition-opacity"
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

      {editMode && (
        <div className="pt-2 shrink-0">
          <button
            type="button"
            onClick={addEntry}
            className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#716770] hover:text-[#272127] hover:bg-[#FEF1F5] inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-[#C2436B]" strokeWidth={1.9} />
            <span>{t("directoryCard.addItem")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
