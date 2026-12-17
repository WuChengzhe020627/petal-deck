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
    const text = [entry.primary, entry.secondary].filter(Boolean).join(" — ");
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
      <div className="flex-1 petal-scroll pr-0.5">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(142px,1fr))] gap-2">
          {data.entries.map((entry) => {
            const isCopied = copiedId === entry.id;
            return (
              <div
                key={entry.id}
                className="group/dir relative rounded-[10px] bg-white/85 hover:bg-white border border-[#EFE3E6] px-3 py-2.5 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-1.5">
                  {editMode ? (
                    <input
                      type="text"
                      value={entry.label}
                      onChange={(e) =>
                        updateEntry(entry.id, { label: e.target.value })
                      }
                      placeholder={t("directoryCard.labelPlaceholder")}
                      className="w-full bg-transparent text-[10.5px] font-semibold uppercase tracking-wider text-[#A8959B] placeholder:text-[#CBBBC0] outline-none"
                    />
                  ) : (
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8C7B80] truncate">
                      {entry.label}
                    </span>
                  )}

                  <div className="flex items-center gap-0.5 shrink-0">
                    {entry.tag !== undefined &&
                      (editMode ? (
                        <input
                          type="text"
                          value={entry.tag}
                          onChange={(e) =>
                            updateEntry(entry.id, { tag: e.target.value })
                          }
                          placeholder={t("directoryCard.tagPlaceholder")}
                          className="w-16 text-right bg-[#FCE8EE]/75 rounded-full px-1.5 py-0.5 font-mono-petal text-[10px] font-medium text-[#9D3957] placeholder:text-[#D19CAD] outline-none"
                        />
                      ) : entry.tag ? (
                        <span className="bg-[#FCE8EE]/85 rounded-full px-2 py-0.5 font-mono-petal text-[10px] font-medium text-[#9D3957]">
                          {entry.tag}
                        </span>
                      ) : null)}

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
                        className="opacity-0 group-hover/dir:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-[#7A686E] hover:text-[#D96B88] transition-opacity"
                      >
                        {isCopied ? (
                          <Check
                            className="w-3 h-3 text-[#2F6F4E]"
                            strokeWidth={2}
                          />
                        ) : (
                          <Copy className="w-3 h-3" strokeWidth={1.6} />
                        )}
                      </button>
                    </PetalTooltip>

                    {editMode && (
                      <PetalTooltip label={t("directoryCard.remove")}>
                        <button
                          type="button"
                          onClick={() => removeEntry(entry.id)}
                          className="opacity-0 group-hover/dir:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-[#A8959B] hover:text-[#D1435B] transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                        </button>
                      </PetalTooltip>
                    )}
                  </div>
                </div>

                {editMode ? (
                  <>
                    <input
                      type="text"
                      value={entry.primary}
                      onChange={(e) =>
                        updateEntry(entry.id, { primary: e.target.value })
                      }
                      placeholder={t("directoryCard.primaryPlaceholder")}
                      className="w-full bg-transparent text-[13px] font-medium text-[#2D2226] placeholder:text-[#C5B4B9] outline-none"
                    />
                    <input
                      type="text"
                      value={entry.secondary ?? ""}
                      onChange={(e) =>
                        updateEntry(entry.id, { secondary: e.target.value })
                      }
                      placeholder={t("directoryCard.secondaryPlaceholder")}
                      className="w-full bg-transparent text-[11.5px] text-[#7A686E] placeholder:text-[#D0C1C5] outline-none"
                    />
                  </>
                ) : (
                  <>
                    <div className="text-[13px] font-medium text-[#2D2226] select-text">
                      {entry.primary}
                    </div>
                    {entry.secondary && (
                      <div className="text-[11.5px] text-[#7A686E] select-text">
                        {entry.secondary}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {editMode && (
        <div className="pt-2 shrink-0">
          <button
            type="button"
            onClick={addEntry}
            className="h-6 px-2 rounded-[6px] text-[11.5px] font-medium text-[#7A686E] hover:text-[#2D2226] hover:bg-[#FBF1F3] inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3 text-[#D96B88]" strokeWidth={1.9} />
            <span>{t("directoryCard.addItem")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
