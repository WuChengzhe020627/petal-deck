import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Plus, RefreshCw, Search } from "lucide-react";
import { useI18n } from "@/i18n";
import {
  CURATED_CHAT_MODELS,
  CURATED_EMBEDDING_MODELS,
  fetchOpenRouterChatModels,
  fetchOpenRouterEmbeddingModels,
} from "@/lib/openrouter";
import type { OpenRouterModelOption } from "@/types/workspace";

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

  useEffect(() => {
    if (!open) return;
    const ensureVisible = () => {
      const box = containerRef.current;
      const scrollParent = box?.closest(".petal-scroll");
      if (!box || !(scrollParent instanceof HTMLElement)) return;
      const boxRect = box.getBoundingClientRect();
      const parentRect = scrollParent.getBoundingClientRect();
      const overflow = boxRect.bottom + 24 - parentRect.bottom;
      if (overflow > 0) {
        scrollParent.scrollBy({
          top: overflow,
          behavior: prefersReduced ? "auto" : "smooth",
        });
      }
    };
    const t1 = window.setTimeout(ensureVisible, 90);
    const t2 = window.setTimeout(ensureVisible, 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, prefersReduced]);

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
      <div
        className={`w-full rounded-[12px] border overflow-hidden transition-[border-color,box-shadow,background-color] duration-200 ${
          open
            ? "bg-white border-[#C2436B] shadow-[0_10px_28px_rgba(95,35,58,0.1)]"
            : "bg-[#FFFDFD] border-[#EBE0E4] hover:border-[#D9C5CD]"
        }`}
      >
        {/* Anchored Top Header Row (Stays pinned; drawer opens downward below it) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!open) setQuery("");
            setOpen((prev) => !prev);
          }}
          className="w-full h-9 px-3 flex items-center justify-between gap-2 text-left"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {mode === "chat" && (
              <Plus
                className="w-3.5 h-3.5 text-[#C2436B] shrink-0"
                strokeWidth={1.9}
              />
            )}
            <span
              className={`text-[12.5px] truncate ${
                mode === "embedding"
                  ? "font-mono-petal text-[#272127]"
                  : "font-medium text-[#716770]"
              }`}
            >
              {triggerLabel}
            </span>
          </span>
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="inline-flex shrink-0"
          >
            <ChevronDown
              className="w-3.5 h-3.5 text-[#9A8A92]"
              strokeWidth={1.7}
            />
          </motion.span>
        </button>

        {/* Smooth Downward Drawer */}
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{
                duration: prefersReduced ? 0 : 0.24,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="overflow-hidden"
            >
              <div>
                <div className="petal-divider mx-3" />

                {/* Pinned Search + Fetch Row */}
                <div className="px-3 py-2 flex items-center gap-1.5 bg-[#FFF9FA]">
                  <Search
                    className="w-3.5 h-3.5 text-[#9A8A92] shrink-0"
                    strokeWidth={1.7}
                  />
                  <input
                    autoFocus
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("settings.searchModelsPlaceholder")}
                    className="flex-1 min-w-0 bg-transparent text-[12px] text-[#272127] placeholder:text-[#9A8A92] outline-none"
                  />
                  {fetchStatus === "ok" && (
                    <span className="text-[10px] font-mono-petal text-[#A83258] bg-[#FEF1F5] px-1.5 py-0.5 rounded-full shrink-0">
                      {t("settings.fetchedCount", { count: catalog.length })}
                    </span>
                  )}
                  {fetchStatus === "fallback" && (
                    <span className="text-[10px] text-[#9A8A92] shrink-0">
                      {t("settings.fetchFailed")}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={fetching}
                    onClick={() => void handleFetch()}
                    className="h-6 px-2 rounded-[7px] bg-white border border-[#EBE0E4] hover:border-[#C2436B] text-[11px] font-medium text-[#272127] inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3 h-3 text-[#C2436B] ${fetching ? "animate-spin" : ""}`}
                      strokeWidth={1.7}
                    />
                    <span>
                      {fetching
                        ? t("settings.fetchingModels")
                        : t("settings.fetchModels")}
                    </span>
                  </button>
                </div>

                <div className="petal-divider mx-3" />

                {/* Scrollable Model Options */}
                <div className="max-h-[152px] petal-scroll p-1.5 space-y-0.5">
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
                      className="w-full text-left px-2.5 py-1.5 rounded-[8px] bg-[#FEF1F5] hover:bg-[#FCE4EC] text-[12px] font-medium text-[#A83258] transition-colors"
                    >
                      {t("settings.useCustomId", { id: trimmedQuery })}
                    </button>
                  )}

                  {filtered.length === 0 && !showCustomAdd ? (
                    <div className="py-4 text-center text-[11.5px] text-[#9A8A92]">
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
                              ? "bg-[#FEF1F5] text-[#272127]"
                              : "hover:bg-[#FFF7F9] text-[#272127]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium truncate">
                              {opt.name}
                            </div>
                            <div className="font-mono-petal text-[10.5px] text-[#716770] truncate">
                              {opt.id}
                            </div>
                          </div>
                          {isSelected && (
                            <Check
                              className="w-3.5 h-3.5 text-[#C2436B] shrink-0"
                              strokeWidth={2}
                            />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
