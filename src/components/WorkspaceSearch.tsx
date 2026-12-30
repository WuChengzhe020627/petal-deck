import { PetalPopover } from "@/components/ui/PetalPopover";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { ArrowUpRight, ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { observeSize } from "@/lib/observeSize";
import { searchWords, type SearchResult } from "@/lib/workspaceSearch";
import { findInAsset } from "@/lib/assetSearch";
import type { MediaItem } from "@/types/workspace";
import { ContentHeight } from "./ui/ContentHeight";
import { FilterOption, useFilterSelection, useOptionWindow } from "./ui/FilterOption";
import { PetalTooltip } from "./ui/PetalTooltip";

const resultHeight = (hit: SearchResult) => hit.excerpt || hit.documents ? 73 : 55;

function resultKey(hit: SearchResult) {
  return hit.cardId ? "card-" + hit.cardId : hit.path.length ? "page-" + hit.pageId : "space-" + hit.spaceId;
}

export interface WorkspaceSearchProps {
  searchQuery: string;
  activePageId: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  results: SearchResult[];
  indexPending: boolean;
  find: { current: number; total: number };
  onNavigate: (step: 1 | -1) => void;
  onSearchChange: (query: string) => void;
  onSelectResult: (result: SearchResult) => void;
}

function matchText(text: string, term: string, words?: string[]) {
  text = text.replace(/\s+/g, " ");
  const lower = text.toLowerCase();
  // At most one highlight per word, even for dense snippets.
  const hits = (words ?? [term]).map(word => ({ word, start: lower.indexOf(word) }))
    .filter(hit => hit.start >= 0).sort((a, b) => a.start - b.start);
  if (!hits.length) return text;
  const parts = [];
  let cursor = 0;
  for (const { start, word } of hits) {
    const end = start + word.length;
    if (end <= cursor) continue;
    parts.push(text.slice(cursor, start));
    parts.push(
      <mark key={end} className="bg-[#FBE6ED] text-(--ink-primary) rounded-[3px]">
        {text.slice(Math.max(cursor, start), end)}
      </mark>,
    );
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}

// FTS has already identified this card. Request its first matching document
// only when the option is visible, even for a query matching the whole vault.
function RemoteExcerpt({ items, term, revealTerm }: {
  items: MediaItem[]; term: string; revealTerm?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      for (const item of items) {
        if (controller.signal.aborted) return;
        const hit = await findInAsset(item, term, 0, controller.signal, revealTerm ? [revealTerm] : undefined);
        if (!controller.signal.aborted && hit) {
          setText((hit.leading ? "…" : "") + hit.text);
          return;
        }
      }
    });
    observer.observe(element);
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, [items, term, revealTerm]);
  return (
    <div ref={ref} className="truncate h-[18px] text-[12px] text-(--ink-body)">
      {matchText(text, term, revealTerm ? searchWords(term) : undefined)}
    </div>
  );
}

export function WorkspaceSearch({
  searchQuery,
  activePageId,
  searchInputRef,
  results,
  indexPending,
  find,
  onNavigate,
  onSearchChange,
  onSelectResult,
}: WorkspaceSearchProps) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useFilterSelection(results, resultKey);
  const [browsing, setBrowsing] = useState(true);
  const [draft, setDraft] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const deferredJump = useRef<1 | -1 | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = searchQuery.trim().replace(/\s+/g, " ").toLowerCase();
  const words = useMemo(() => searchWords(term), [term]);
  const pageZero = !find.total && (results.length > 0 || indexPending);
  const value = draft ?? searchQuery;
  const hasText = !!value.trim();
  const open = focused && !!term && browsing;
  const visible = useOptionWindow(results, list, resultHeight, active, term, open);
  const commit = useCallback((query: string) => {
    setDraft(null);
    setBrowsing(true);
    onSearchChange(query);
  }, [onSearchChange]);
  // Keep typing local to the pill. Coalesce intermediate terms before the
  // canvas builds DOM ranges, scrolls to a match or requests file excerpts.
  useLayoutEffect(() => {
    if (draft === null || composing) return;
    const timer = window.setTimeout(() => commit(draft), 100);
    return () => window.clearTimeout(timer);
  }, [draft, composing, commit]);

  const navigate = (step: 1 | -1) => {
    deferredJump.current = null;
    searchInputRef.current?.focus();
    setActive(-1);
    setBrowsing(false);
    onNavigate(step);
  };

  useLayoutEffect(() => {
    setActive(-1);
    deferredJump.current = null;
  }, [term, focused]);

  // While the popover contracts, let its animated edge clip moving results.
  // A second scroll clip at the final list height would hide them mid-flight.
  useLayoutEffect(() => {
    const view = list.current;
    if (!open || !view) return;
    const fit = () => {
      const limit = parseFloat(getComputedStyle(view).maxHeight);
      view.style.overflow = view.offsetHeight < limit - 1 ? "visible" : "";
    };
    fit();
    return observeSize(view, fit);
  }, [open]);

  // A local attachment may have returned before its excerpt mounts. Queue
  // the step for the canvas scan instead of jumping back to its first hit.
  const pageMatch = useMemo(() => find.total > 0 ||
    results.some(hit => hit.pageId === activePageId && hit.mediaId && !hit.revealTerm),
    [find.total, results, activePageId]);
  useEffect(() => {
    const step = deferredJump.current;
    if (indexPending || !step || !open) return;
    deferredJump.current = null;
    if (!pageMatch && !results.length) return;
    setBrowsing(false);
    if (pageMatch) onNavigate(step);
    else onSelectResult(results[0]);
  }, [indexPending, open, pageMatch, results, onSelectResult, onNavigate]);

  useEffect(() => {
    if (!focused) return;
    const dismiss = () => searchInputRef.current?.blur();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", dismiss);
    };
  }, [focused, searchInputRef]);

  function jump(result: SearchResult) {
    deferredJump.current = null;
    setActive(-1);
    setBrowsing(false);
    onSelectResult(result);
  }

  function handleKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey !== event.metaKey && event.key.toLowerCase() === "f") setBrowsing(true);
    if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.blur();
      commit("");
    }
    if (!term) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && active >= 0 && results[active] && !event.shiftKey) jump(results[active]);
      else if (pageMatch) navigate(event.shiftKey ? -1 : 1);
      else if (indexPending && (!results[0] || results[0].revealTerm))
        deferredJump.current = event.shiftKey ? -1 : 1;
      else if (results[0]) jump(results[0]);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      deferredJump.current = null;
      setBrowsing(true);
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const next =
        active < 0
          ? direction > 0
            ? 0
            : results.length - 1
          : (active + direction + results.length) % results.length;
      setActive(next);
    }
  }

  return (
    <div
      ref={root}
      style={{ width: hasText ? 310 : focused ? 240 : 152 }}
      className="petal-search relative z-40"
    >
      <div
        onClick={() => searchInputRef.current?.focus()}
        className="petal-field flex items-center h-[30px] rounded-full px-3 cursor-text"
      >
        <Search className="w-3.5 h-3.5 text-(--ink-muted) shrink-0 mr-2" strokeWidth={1.6} />
        <input
          ref={searchInputRef}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && draft === null}
          aria-controls={open ? "workspace-results" : undefined}
          aria-activedescendant={open && draft === null && visible.activeMounted ? `workspace-result-${active}` : undefined}
          aria-label={t("topbar.searchAll")}
          placeholder={t("topbar.findPlaceholder")}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onFocus={() => {
            setFocused(true);
            setBrowsing(true);
          }}
          onClick={() => setBrowsing(true)}
          onBlur={(event) => {
            setFocused(false);
            setComposing(false);
            if (event.currentTarget.value !== searchQuery) commit(event.currentTarget.value);
          }}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(event) => {
            deferredJump.current = null;
            setActive(-1);
            const next = event.target.value;
            if (!next.trim() || next === searchQuery) commit(next);
            else setDraft(next);
          }}
          onKeyDownCapture={(event) => {
            if (draft === null || event.nativeEvent.isComposing || event.keyCode === 229) return;
            // Let the normal bubbling handler see the latest results and count
            // even when Enter or an arrow arrives before the typing pause.
            if (["Enter", "ArrowUp", "ArrowDown"].includes(event.key)) flushSync(() => commit(draft));
          }}
          onKeyDown={handleKey}
          className="w-full min-w-0 bg-transparent text-[12.5px] text-(--ink-primary) placeholder:text-(--ink-secondary) outline-none"
        />
        <div className="petal-search-tools shrink-0" inert={!hasText}>
          <div className="flex items-center justify-end gap-1 whitespace-nowrap min-w-0 overflow-clip">
            <PetalTooltip label={t("find.exact")}>
              <span
                aria-label={t("find.page")}
                aria-description={t("find.exact")}
                aria-busy={draft !== null}
                aria-live="polite"
                data-zero-label={t("find.pageZero")}
                className="petal-find-count grid ml-1 text-center text-[11px] tabular-nums min-w-[60px] text-(--accent-hover) bg-(--accent-soft) px-1.5 rounded-full"
              >
                <span key={String(pageZero)} className="petal-fade-in">
                  {pageZero ? t("find.pageZero") : t("find.counter", find)}
                </span>
              </span>
            </PetalTooltip>
            {([-1, 1] as const).map((step) => {
              const Icon = step === 1 ? ChevronDown : ChevronUp;
              const label = t(step === 1 ? "find.next" : "find.previous");
              return (
                <PetalTooltip
                  key={step}
                  label={label}
                  shortcut={step === 1 ? "Enter" : "Shift+Enter"}
                >
                  <button
                    type="button"
                    disabled={draft !== null || !find.total}
                    aria-label={label}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => navigate(step)}
                    className="size-[18px] rounded-full grid place-items-center text-(--ink-secondary) enabled:hover:bg-(--accent-soft) enabled:hover:text-(--accent) disabled:opacity-35"
                  >
                    <Icon className="size-3.5" strokeWidth={1.5} />
                  </button>
                </PetalTooltip>
              );
            })}
            <PetalTooltip label={t("topbar.clearFind")}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commit("")}
                aria-label={t("topbar.clearFind")}
                className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary) hover:bg-[#FBECF0]"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
              </button>
            </PetalTooltip>
          </div>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <PetalPopover
            inert={draft !== null}
            aria-hidden={draft !== null}
            style={{ transformOrigin: "top right" }}
            onMouseDown={(event) => event.preventDefault()}
            className="absolute right-0 mt-2 w-[348px] rounded-[16px] bg-white border border-(--card-border) shadow-(--shadow-popover) p-1.5"
          >
            <ContentHeight>
              {results.length > 0 && (
                <div className="px-3 pt-1 pb-1.5 text-[11.5px] text-(--ink-secondary)">
                  {t("find.results", { count: results.length })}
                </div>
              )}
              <div
                id="workspace-results"
                ref={list}
                onScroll={visible.onScroll}
                role="listbox"
                aria-label={t("topbar.searchAll")}
                className="relative petal-scroll max-h-[min(390px,65vh)] overscroll-contain [overflow-anchor:none] flex flex-col gap-0.5"
              >
                {visible.before}
                <AnimatePresence initial={false} mode="popLayout">
                  {visible.rows.map((result, localIndex) => {
                    const index = visible.first + localIndex;
                    const highlight = result.revealTerm ? words : undefined;
                    return (
                      <FilterOption
                        shortTravel
                        key={resultKey(result)}
                        row={visible.row(index)}
                        id={`workspace-result-${index}`}
                        selected={index === active}
                        onHover={() => setActive(index)}
                        onChoose={() => jump(result)}
                        className="flex items-center gap-2 px-3 py-2 rounded-[10px] transition-colors aria-selected:bg-(--accent-soft)"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="truncate text-[13px] font-medium">
                            {matchText(result.title || t("canvas.untitledCard"), term, highlight)}
                            {result.hint && <span className="ml-2 text-[12px] font-normal text-(--ink-secondary)">{result.hint}</span>}
                          </div>
                          {result.excerpt && (
                            <div className="truncate text-[12px] text-(--ink-body)">
                              {matchText(result.excerpt, term, highlight)}
                            </div>
                          )}
                          {result.documents && <RemoteExcerpt key={term} items={result.documents} term={term} revealTerm={result.revealTerm} />}
                          <div className="truncate mt-0.5 text-[11.5px] text-(--ink-secondary)">
                            {result.path.join("  ›  ") || t("topbar.space")}
                          </div>
                        </div>
                        <ArrowUpRight
                          aria-hidden
                          className={`size-4 shrink-0 text-(--accent) transition-opacity duration-150 ${index === active ? "opacity-100" : "opacity-0"}`}
                          strokeWidth={1.5}
                        />
                      </FilterOption>
                    );
                  })}
                </AnimatePresence>
                {visible.after}
              </div>
              {!results.length && (
                <div role="status" className="petal-fade-in py-5 text-center text-[12.5px] text-(--ink-secondary)">
                  {t(indexPending ? "find.pending" : "topbar.noResults")}
                </div>
              )}
            </ContentHeight>
          </PetalPopover>
        )}
      </AnimatePresence>
    </div>
  );
}
