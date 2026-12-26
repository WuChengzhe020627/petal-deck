import { useId, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useI18n } from "@/i18n";
import { selectionSpring } from "@/lib/motion";
import type { AccordionCardData } from "@/types/workspace";
import { CardField, matchesFind, type CardProps } from "./CardFields";
import { AnimatedEntry, Disclosure, EntryList, InsertHere } from "./EntryList";
import { WebAddress, WebLink } from "./WebLink";

// Preserve the exact source text, including whitespace around units. Inline
// spans allow a find range to cross the boundary of a highlighted measurement.
function WithMetrics({ text }: { text: string }) {
  return text
    .split(
      /(\bp\d{1,2}(?:\.\d+)?\b|[+-]?\d+(?:[.,]\d+)*(?:[ \t]?(?:%|×|°[CF]|(?:[kmgt]i?)?b\b|ms\b|s\b|hz\b|min\b))?)/gi,
    )
    .map((part, index) =>
      index % 2 === 0 ? (
        part
      ) : (
        <span
          key={index}
          className="font-mono-petal bg-(--accent-soft) text-(--accent-hover) rounded-[5px] px-1 py-px text-[12px]"
        >
          {part}
        </span>
      ),
    );
}

export function AccordionCard({ data, editMode, onChange, findQuery }: CardProps<AccordionCardData>) {
  const { t } = useI18n();
  const springId = useId();
  const reduced = useReducedMotion();
  const [category, setCategory] = useState("");
  const categories = Array.from(
    new Set(data.entries.map((entry) => entry.category.trim()).filter(Boolean)),
  );
  // Search can reveal a filtered entry without changing the reader's selection.
  const active = !findQuery && categories.includes(category) ? category : "";
  const titleStyle = "text-[13.5px] font-medium text-(--ink-primary)";
  const categoryStyle = "text-[11.5px] text-(--ink-secondary)";

  return (
    <EntryList
      items={data.entries}
      editMode={editMode}
      onChange={(entries) => onChange({ ...data, entries })}
      addLabel={t("accordionCard.add")}
      removeLabel={t("listCard.remove")}
      emptyLabel={t("accordionCard.empty")}
      makeEntry={() => ({
        id: crypto.randomUUID(),
        category: active,
        title: "",
        detail: "",
        source: "",
      })}
      renderFields={(entry, patch) => (
        <>
          <CardField
            label={t("accordionCard.category")}
            value={entry.category}
            className={categoryStyle}
            onChange={(category) => patch({ category })}
          />
          <CardField
            label={t("listCard.title")}
            value={entry.title}
            className={titleStyle}
            onChange={(title) => patch({ title })}
          />
          <CardField
            multiline
            label={t("listCard.detail")}
            value={entry.detail}
            onChange={(detail) => patch({ detail })}
          />
          <WebAddress
            label={t("accordionCard.source")}
            value={entry.source}
            onChange={(source) => patch({ source })}
          />
        </>
      )}
    >
      {(render, editingId, insert) => (
        <>
          {!findQuery && categories.length > 0 && (
            <div className="petal-scroll flex gap-1 pb-2" data-find-ignore>
              {["", ...categories].map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={active === name}
                  onClick={() => setCategory(name)}
                  className="relative isolate shrink-0 max-w-full truncate rounded-full text-[11.5px] font-medium h-6 px-2.5 text-(--ink-secondary) hover:bg-(--accent-soft)/60 aria-pressed:text-(--accent-hover) transition-colors"
                >
                  {active === name && (
                    <motion.span
                      layoutId={springId}
                      transition={reduced ? { duration: 0 } : selectionSpring}
                      className="absolute inset-0 -z-10 rounded-full bg-(--accent-soft)"
                    />
                  )}
                  {name || t("accordionCard.all")}
                </button>
              ))}
            </div>
          )}
          <ol className="petal-sort-list divide-y divide-(--card-border) [&>li:first-child>.petal-insert-point]:hidden">
            <AnimatePresence initial={false}>
              {data.entries.map((entry, index) => {
                if (active && active !== entry.category.trim() && editingId !== entry.id) return null;
                return (
                  <AnimatedEntry key={entry.id} count={data.entries.length} className="relative flex items-start gap-2.5 py-2.5 last:pb-0">
                    {editMode && <InsertHere label={t("listCard.insert")} onInsert={() => insert(index)} />}
                    <span
                      data-find-ignore
                      className="font-mono-petal text-[11px] text-(--accent-hover) bg-(--accent-soft) rounded-full h-[21px] min-w-[24px] px-1.5 grid place-items-center shrink-0"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {render(
                      entry,
                      index,
                      <Disclosure
                        reveal={
                          matchesFind(entry.detail, findQuery) || matchesFind(entry.source, findQuery)
                        }
                        heading={
                          <>
                            <span className={`block ${titleStyle}`}>
                              {entry.title || <span data-find-ignore>{t("accordionCard.untitled")}</span>}
                            </span>
                            {!active && entry.category && (
                              <span className={`block ${categoryStyle}`}>{entry.category}</span>
                            )}
                          </>
                        }
                      >
                        {(entry.detail || entry.source) && (
                          <div className="pt-1.5 space-y-1.5">
                            {entry.detail && (
                              <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-(--ink-body)">
                                <WithMetrics text={entry.detail} />
                              </div>
                            )}
                            {entry.source && (
                              <WebLink
                                address={entry.source}
                                label={t("accordionCard.openSource")}
                                className="text-[11.5px] text-(--accent-hover)"
                              >
                                <span
                                  className={
                                    matchesFind(entry.source, findQuery) ? "min-w-0" : "min-w-0 truncate"
                                  }
                                >
                                  {entry.source}
                                </span>
                              </WebLink>
                            )}
                          </div>
                        )}
                      </Disclosure>,
                    )}
                  </AnimatedEntry>
                );
              })}
            </AnimatePresence>
          </ol>
        </>
      )}
    </EntryList>
  );
}
