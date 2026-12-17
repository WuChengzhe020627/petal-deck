import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronDown,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  CURATED_CHAT_MODELS,
  CURATED_EMBEDDING_MODELS,
  fetchOpenRouterChatModels,
  fetchOpenRouterEmbeddingModels,
} from "@/lib/openrouter";
import type { OpenRouterModelOption } from "@/types/workspace";
import { PetalTooltip } from "./PetalTooltip";

interface MorphingModelPickerProps {
  mode: "chat" | "embedding";
  apiKey: string;
  triggerLabel: string;
  selectedId?: string;
  existingIds?: string[];
  onSelect: (option: OpenRouterModelOption) => void;
}

export function MorphingModelPicker({
  mode,
  apiKey,
  triggerLabel,
  selectedId,
  existingIds = [],
  onSelect,
}: MorphingModelPickerProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<"idle" | "ok" | "fallback">(
    "idle",
  );
  const [catalog, setCatalog] = useState<OpenRouterModelOption[]>(
    mode === "chat" ? CURATED_CHAT_MODELS : CURATED_EMBEDDING_MODELS,
  );

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !e.target.isConnected) return;
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("click", onOutsideClick);
    return () => window.removeEventListener("click", onOutsideClick);
  }, [open]);

  const handleFetch = async () => {
    setFetching(true);
    try {
      const remote =
        mode === "chat"
          ? await fetchOpenRouterChatModels(apiKey)
          : await fetchOpenRouterEmbeddingModels(apiKey);
      if (remote.length > 0) {
        setCatalog(remote);
        setFetchStatus("ok");
      } else {
        setFetchStatus("fallback");
      }
    } catch {
      setFetchStatus("fallback");
    } finally {
      setFetching(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.slice(0, 80);
    return catalog
      .filter(
        (m) =>
          m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
      )
      .slice(0, 80);
  }, [catalog, query]);

  const trimmedQuery = query.trim();
  const showCustomAdd =
    trimmedQuery.includes("/") &&
    !catalog.some((m) => m.id.toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <div ref={containerRef} className="w-full">
      <motion.div
        layout
        transition={
          prefersReduced
            ? { duration: 0.08 }
            : { type: "spring", stiffness: 420, damping: 32 }
        }
        style={{ borderRadius: open ? 14 : 10 }}
        className={`w-full border overflow-hidden transition-colors ${
          open
            ? "bg-white border-[#D96B88] shadow-[0_10px_28px_rgba(110,45,65,0.1)]"
            : "bg-[#FFFDFD] border-[#EFE3E6] hover:border-[#DEC5CE]"
        }`}
      >
        {/* Morphing Header / Collapsed Trigger */}
        {!open ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setQuery("");
              setOpen(true);
            }}
            className="w-full h-8 px-3 flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {mode === "chat" && (
                <Plus className="w-3.5 h-3.5 text-[#D96B88] shrink-0" strokeWidth={1.9} />
              )}
              <span
                className={`text-[12.5px] truncate ${
                  mode === "embedding"
                    ? "font-mono-petal text-[#2D2226]"
                    : "font-medium text-[#7A686E]"
                }`}
              >
                {triggerLabel}
              </span>
            </span>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#A8959B] shrink-0"
              strokeWidth={1.7}
            />
          </button>
        ) : (
          <div className="flex flex-col">
            {/* Pinned Top Search + Fetch Row */}
            <div className="px-2.5 py-2 flex items-center gap-1.5 bg-[#FFF9FA]">
              <Search
                className="w-3.5 h-3.5 text-[#A8959B] shrink-0"
                strokeWidth={1.7}
              />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("settings.searchModelsPlaceholder")}
                className="flex-1 min-w-0 bg-transparent text-[12px] text-[#2D2226] placeholder:text-[#A8959B] outline-none"
              />
              {fetchStatus === "ok" && (
                <span className="text-[10px] font-mono-petal text-[#7A686E] bg-[#FCE8EE] px-1.5 py-0.5 rounded-full shrink-0">
                  {t("settings.fetchedCount", { count: catalog.length })}
                </span>
              )}
              {fetchStatus === "fallback" && (
                <span className="text-[10px] text-[#A8959B] shrink-0">
                  {t("settings.fetchFailed")}
                </span>
              )}
              <button
                type="button"
                disabled={fetching}
                onClick={() => void handleFetch()}
                className="h-6 px-2 rounded-[7px] bg-white border border-[#EFE3E6] hover:border-[#D96B88] text-[11px] font-medium text-[#2D2226] inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <RefreshCw
                  className={`w-3 h-3 text-[#D96B88] ${fetching ? "animate-spin" : ""}`}
                  strokeWidth={1.7}
                />
                <span>
                  {fetching
                    ? t("settings.fetchingModels")
                    : t("settings.fetchModels")}
                </span>
              </button>
              <PetalTooltip label={t("settings.close")}>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-[#7A686E]"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.7} />
                </button>
              </PetalTooltip>
            </div>

            {/* Inset Horizontal Divider (Does NOT touch left/right edges) */}
            <div className="petal-divider mx-3" />

            {/* Scrollable Options */}
            <AnimatePresence initial={false}>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="max-h-48 petal-scroll p-1.5 space-y-0.5"
              >
                {showCustomAdd && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelect({
                        id: trimmedQuery,
                        name: trimmedQuery.split("/").pop() ?? trimmedQuery,
                      });
                      setOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-[8px] bg-[#FFF5F7] hover:bg-[#FCE8EE] text-[12px] font-medium text-[#B34364] transition-colors"
                  >
                    {t("settings.useCustomId", { id: trimmedQuery })}
                  </button>
                )}

                {filtered.length === 0 && !showCustomAdd ? (
                  <div className="py-4 text-center text-[11.5px] text-[#A8959B]">
                    {t("settings.noModelResults")}
                  </div>
                ) : (
                  filtered.map((opt) => {
                    const isSelected =
                      selectedId === opt.id || existingIds.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSelect(opt);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-left transition-colors ${
                          isSelected
                            ? "bg-[#FCE8EE]/65 text-[#2D2226]"
                            : "hover:bg-[#FBF1F3] text-[#2D2226]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium truncate">
                            {opt.name}
                          </div>
                          <div className="font-mono-petal text-[10.5px] text-[#7A686E] truncate">
                            {opt.id}
                          </div>
                        </div>
                        {isSelected && (
                          <Check
                            className="w-3.5 h-3.5 text-[#D96B88] shrink-0"
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </motion.div>
    </div>
  );
}
