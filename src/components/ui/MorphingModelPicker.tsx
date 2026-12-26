import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  Check,
  ChevronDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { useSettingsRequest } from "@/hooks/useSettingsRequest";
import { selectionSpring } from "@/lib/motion";
import {
  CURATED_CHAT_MODELS,
  CURATED_EMBEDDING_MODELS,
  embeddingModelName,
  fetchModels,
} from "@/lib/openrouter";
import type { OpenRouterModelOption } from "@/types/workspace";
import { SettingsDrawer } from "./SettingsDrawer";
import { FilterOption, useFilterSelection, useOptionWindow } from "./FilterOption";
import { InlineRename } from "./InlineRename";
import { PetalTooltip } from "./PetalTooltip";

const modelHeight = () => 46;
const modelKey = (model: OpenRouterModelOption) => model.id;

interface MorphingModelPickerProps {
  ref: React.Ref<HTMLDivElement>;
  mode: "chat" | "embedding";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiKey: string;
  triggerLabel: string;
  savedNames?: Record<string, string>;
  onRename?: (name: string) => void;
  selectedId?: string;
  existingIds?: string[];
  onSelect: (option: OpenRouterModelOption) => void;
}

export function MorphingModelPicker({
  ref,
  mode,
  open,
  onOpenChange,
  apiKey,
  triggerLabel,
  savedNames,
  onRename,
  selectedId,
  existingIds = [],
  onSelect,
}: MorphingModelPickerProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = `${mode}-options`;
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState(false);
  const remote = useSettingsRequest(apiKey, open, signal => fetchModels(mode, apiKey, signal));
  const fetching = remote.status === "busy";
  const catalog = remote.value ?? (mode === "chat" ? CURATED_CHAT_MODELS : CURATED_EMBEDDING_MODELS);

  useLayoutEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlight(-1);
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  // Keep previously chosen remote and custom models available offline.
  const choices = useMemo(() => {
    if (mode === "chat") return catalog;
    const models = new Map(catalog.map((model) => [model.id, model]));
    for (const id of [selectedId, ...Object.keys(savedNames ?? {})]) {
      if (id && !models.has(id)) {
        models.set(id, { id, name: embeddingModelName(id) });
      }
    }
    return Array.from(models.values());
  }, [catalog, mode, savedNames, selectedId]);

  const { options, custom } = useMemo(() => {
    const id = query.trim();
    const q = id.toLowerCase();
    const matches = choices.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        savedNames?.[m.id]?.toLowerCase().includes(q),
    );
    const custom =
      /^[^\s/]+\/\S+$/.test(id) &&
      !matches.some((m) => m.id.toLowerCase() === q)
        ? {
            id,
            name:
              mode === "embedding"
                ? embeddingModelName(id)
                : id.split("/").pop() || id,
          }
        : null;
    if (custom) matches.push(custom);
    return { options: matches, custom };
  }, [choices, mode, query, savedNames]);

  const [highlight, setHighlight] = useFilterSelection(options, modelKey);
  const visible = useOptionWindow(options, listRef, modelHeight, highlight, query, open, 4);
  useLayoutEffect(() => { setHighlight(-1); }, [query]);

  const dismiss = () => {
    onOpenChange(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const choose = (option: OpenRouterModelOption) => {
    onSelect({ ...option, name: savedNames?.[option.id] ?? option.name });
    dismiss();
  };

  const handleSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      !options.length
    )
      return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (highlight >= 0) choose(options[highlight]);
      else if (query.trim()) choose(options[0]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const last = options.length - 1;
    const next =
      event.key === "ArrowDown"
        ? highlight === last
          ? 0
          : highlight + 1
        : highlight <= 0
          ? last
          : highlight - 1;
    setHighlight(next);
  };

  return (
    <div
      ref={open ? ref : undefined}
      data-model-picker={mode}
      data-editing={renaming}
      className="petal-field petal-name-line petal-embedding-name relative w-full rounded-[11px] overflow-hidden"
      onKeyDown={(event) => {
        if (
          open &&
          event.key === "Escape" &&
          !event.nativeEvent.isComposing &&
          event.keyCode !== 229
        ) {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      {renaming && onRename ? (
        <div className="h-[34px] pl-3 pr-2 flex items-center text-[13px] font-medium">
          <InlineRename
            id={`${mode}-trigger`}
            label={t("settings.displayNamePlaceholder")}
            name={triggerLabel}
            onSave={onRename}
            onClose={() => setRenaming(false)}
            returnFocus={triggerRef}
          />
        </div>
      ) : (
        <button
          id={`${mode}-trigger`}
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={open ? `${mode}-drawer` : undefined}
          onClick={() => onOpenChange(!open)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            if (open) inputRef.current?.focus({ preventScroll: true });
            else onOpenChange(true);
          }}
          className="w-full h-[34px] px-3 flex items-center justify-between gap-2 text-left"
        >
          <span
            className={`flex items-center gap-2 min-w-0 ${onRename ? "pr-7" : ""}`}
          >
            {mode === "chat" && (
              <Plus
                className="w-4 h-4 text-(--accent) shrink-0"
                strokeWidth={1.5}
              />
            )}
            <span className="truncate font-medium text-[13px] text-(--ink-body)">
              {triggerLabel}
            </span>
          </span>
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={prefersReduced ? { duration: 0 } : selectionSpring}
            className="inline-flex shrink-0"
          >
            <ChevronDown
              className="w-3.5 h-3.5 text-(--ink-secondary)"
              strokeWidth={1.5}
            />
          </motion.span>
        </button>
      )}
      {onRename && !renaming && (
        <div className="absolute right-8 top-[5px] flex">
          <PetalTooltip label={t("settings.renameEmbedding")}>
            <button
              type="button"
              aria-label={t("settings.renameEmbedding")}
              onClick={() => {
                onOpenChange(false);
                setRenaming(true);
              }}
              className="w-6 h-6 rounded-[7px] inline-flex items-center justify-center text-(--ink-muted) hover:text-(--accent) hover:bg-(--accent-soft) transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </PetalTooltip>
        </div>
      )}

      <div inert={!open}>
        <AnimatePresence initial={false}>
          {open && (
            <SettingsDrawer id={`${mode}-drawer`}>
              <div className="petal-divider mx-3" />
              <div className="pl-3 pr-2 h-[38px] flex items-center gap-2 bg-(--card-tint-rose)">
                <Search
                  className="w-3.5 h-3.5 text-(--ink-secondary) shrink-0"
                  strokeWidth={1.5}
                />
                <input
                  ref={inputRef}
                  type="text"
                  role="combobox"
                  aria-label={t("settings.searchModelsPlaceholder")}
                  aria-autocomplete="list"
                  aria-expanded={open}
                  aria-controls={listId}
                  aria-activedescendant={
                    visible.activeMounted ? `${listId}-${highlight}` : undefined
                  }
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={handleSearchKey}
                  placeholder={t("settings.searchModelsPlaceholder")}
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-(--ink-primary) placeholder:text-(--ink-secondary) outline-none"
                />
                <span
                  role="status"
                  className="text-[11px] text-(--ink-secondary) tabular-nums text-right min-w-[88px] shrink-0"
                >
                  <span key={remote.status} className="petal-fade-in">
                    {remote.status === "ok" && t("settings.fetchedCount", { count: catalog.length })}
                    {remote.status === "failed" && t("settings.fetchFailed")}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => {
                    inputRef.current?.focus({ preventScroll: true });
                    void remote.run();
                  }}
                  className="h-6 px-2 w-[94px] justify-center rounded-[7px] bg-white border border-(--card-border) hover:border-(--accent)/40 text-[11.5px] font-medium text-(--ink-body) inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <RefreshCw
                    className={`w-3 h-3 text-(--accent) ${fetching ? "motion-safe:animate-spin" : ""}`}
                    strokeWidth={1.5}
                  />
                  <span className="petal-fade-in" key={String(fetching)}>
                    {t(fetching ? "settings.fetchingModels" : "settings.fetchModels")}
                  </span>
                </button>
              </div>
              <div className="petal-divider mx-3" />

              <div
                id={listId}
                ref={listRef}
                role="listbox"
                aria-label={t(mode === "chat" ? "settings.chatModelsLabel" : "settings.embeddingModelLabel")}
                aria-multiselectable={mode === "chat"}
                tabIndex={-1}
                onScroll={visible.onScroll}
                onMouseLeave={() => setHighlight(-1)}
                style={{ overflowY: "scroll", overflowAnchor: "none" }}
                className="relative flex flex-col gap-0.5 h-[150px] [@media(max-height:855px)]:h-[102px] petal-scroll [scrollbar-gutter:stable_both-edges] overscroll-contain bg-white p-1"
              >
                {!options.length && (
                  <div role="status" className="h-full flex items-center justify-center text-[12px] text-(--ink-secondary) petal-fade-in">
                    {t("settings.noModelResults")}
                  </div>
                )}
                {visible.before}
                <AnimatePresence initial={false} mode="popLayout">
                  {visible.rows.map((opt, localIndex) => {
                    const index = visible.first + localIndex;
                    const selected = selectedId === opt.id || existingIds.includes(opt.id);
                    return (
                      <FilterOption
                        key={opt.id}
                        row={visible.row(index)}
                        id={`${listId}-${index}`}
                        selected={selected}
                        onHover={() => setHighlight(index)}
                        onChoose={() => choose(opt)}
                        className={`w-full h-[46px] flex items-center justify-between gap-2 px-2 rounded-[8px] text-left transition-colors ${highlight === index ? "bg-(--accent-soft)" : ""}`}
                      >
                        <span className="min-w-0">
                          <span className="block text-[13px] leading-[18px] text-(--ink-primary) font-medium truncate">
                            {opt === custom ? t("settings.useCustomId", { id: opt.id }) : (savedNames?.[opt.id] ?? opt.name)}
                          </span>
                          {opt !== custom && <span className="block petal-model-id truncate">{opt.id}</span>}
                        </span>
                        {selected && <Check className="w-4 h-4 text-(--accent) shrink-0" strokeWidth={1.5} />}
                      </FilterOption>
                    );
                  })}
                </AnimatePresence>
                {visible.after}
              </div>
            </SettingsDrawer>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
