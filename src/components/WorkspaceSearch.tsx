import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Search, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { popoverMotion, selectionSpring } from "@/lib/motion";
import type { SearchResult } from "@/lib/workspaceSearch";
import { PetalTooltip } from "./ui/PetalTooltip";

export interface WorkspaceSearchProps {
  searchQuery: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  results: SearchResult[];
  onSearchChange: (query: string) => void;
  onSelectResult: (result: SearchResult) => void;
}

function matchText(text: string, term: string) {
  const start = text.toLowerCase().indexOf(term);
  if (start < 0) return text;
  const end = start + term.length;
  return (
    <>
      {text.slice(0, start)}
      <mark className="bg-[#FAD5E0] text-(--ink-primary) rounded-[3px]">
        {text.slice(start, end)}
      </mark>
      {text.slice(end)}
    </>
  );
}

export function WorkspaceSearch({
  searchQuery,
  searchInputRef,
  results,
  onSearchChange,
  onSelectResult,
}: WorkspaceSearchProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = searchQuery.trim().replace(/\s+/g, " ").toLowerCase();
  const open = focused && !!term;

  useLayoutEffect(() => {
    setActive(0);
    if (list.current) list.current.scrollTop = 0;
  }, [term, open]);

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
    searchInputRef.current?.blur();
    onSelectResult(result);
  }

  function handleKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onSearchChange("");
      event.currentTarget.blur();
    }
    if (!open || !results.length) return;
    if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      jump(results[active]);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const next = (active + direction + results.length) % results.length;
      setActive(next);
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <motion.div
      ref={root}
      initial={false}
      animate={{ width: focused || term ? 240 : 152 }}
      transition={reduced ? { duration: 0 } : selectionSpring}
      className="relative z-40"
    >
      <div
        onClick={() => searchInputRef.current?.focus()}
        className="petal-field flex items-center h-[30px] rounded-full px-3 cursor-text"
      >
        <Search
          className="w-3.5 h-3.5 text-(--ink-muted) shrink-0 mr-2"
          strokeWidth={1.6}
        />
        <input
          ref={searchInputRef}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? "workspace-results" : undefined}
          aria-activedescendant={
            open && results[active] ? `workspace-result-${active}` : undefined
          }
          aria-label={t("topbar.searchAll")}
          placeholder={t("topbar.findPlaceholder")}
          autoComplete="off"
          spellCheck={false}
          value={searchQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={handleKey}
          className="w-full min-w-0 bg-transparent text-[12.5px] text-(--ink-primary) placeholder:text-(--ink-secondary) outline-none"
        />
        {term && (
          <div className="petal-reveal flex items-center gap-1 ml-1 shrink-0">
            <span
              aria-live="polite"
              className="text-[11px] tabular-nums text-(--accent-hover) bg-(--accent-soft) px-1.5 rounded-full"
            >
              {results.length}
            </span>
            <PetalTooltip label={t("topbar.clearFind")}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSearchChange("")}
                aria-label={t("topbar.clearFind")}
                className="w-4 h-4 rounded-full flex items-center justify-center text-(--ink-muted) hover:text-(--ink-primary) hover:bg-[#FBECF0]"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
              </button>
            </PetalTooltip>
          </div>
        )}
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            {...popoverMotion(reduced)}
            style={{ transformOrigin: "top right" }}
            onMouseDown={(event) => event.preventDefault()}
            className="absolute right-0 mt-2 w-[348px] rounded-[16px] bg-white border border-(--card-border) shadow-(--shadow-popover) p-1.5"
          >
            <div
              id="workspace-results"
              ref={list}
              role="listbox"
              aria-label={t("topbar.searchAll")}
              className="petal-scroll max-h-[min(390px,65vh)] overscroll-contain space-y-0.5"
            >
              {results.map((result, index) => (
                <div
                  key={
                    result.cardId ??
                    (result.path.length ? result.pageId : result.spaceId)
                  }
                  id={`workspace-result-${index}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => jump(result)}
                  className="cursor-pointer flex items-center gap-2 px-3 py-2 rounded-[10px] transition-colors aria-selected:bg-(--accent-soft)"
                >
                  <div className="flex-1 min-w-0">
                    <div className="truncate text-[13px] font-medium">
                      {matchText(
                        result.title || t("canvas.untitledCard"),
                        term,
                      )}
                    </div>
                    {result.excerpt && (
                      <div className="truncate text-[12px] text-(--ink-body)">
                        {matchText(result.excerpt, term)}
                      </div>
                    )}
                    <div className="truncate mt-0.5 text-[11.5px] text-(--ink-secondary)">
                      {result.path.join("  ›  ") || t("topbar.space")}
                    </div>
                  </div>
                  {index === active && (
                    <ArrowUpRight
                      className="size-4 text-(--accent)"
                      strokeWidth={1.5}
                    />
                  )}
                </div>
              ))}
            </div>
            {!results.length && (
              <div
                role="status"
                className="py-5 text-center text-[12.5px] text-(--ink-secondary)"
              >
                {t("topbar.noResults")}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
