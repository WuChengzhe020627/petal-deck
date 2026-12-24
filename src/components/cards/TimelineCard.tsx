import { AnimatePresence } from "framer-motion";
import { Plus } from "lucide-react";
import { useI18n } from "@/i18n";
import type { TimelineCardData } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { CardField, matchesFind, type CardProps } from "./CardFields";
import { AnimatedEntry, Disclosure, EntryList } from "./EntryList";

export function TimelineCard({ data, editMode, onChange, findQuery }: CardProps<TimelineCardData>) {
  const { t } = useI18n();
  const dateStyle = "text-[11.5px] font-medium tabular-nums text-(--accent-hover)";
  const titleStyle = "text-[13.5px] font-medium text-(--ink-primary)";

  return (
    <EntryList
      items={data.events}
      sortable
      editMode={editMode}
      onChange={(events) => onChange({ ...data, events })}
      addLabel={t("timelineCard.add")}
      removeLabel={t("listCard.removeEvent")}
      emptyLabel={t("timelineCard.empty")}
      makeEntry={() => ({ id: crypto.randomUUID(), date: "", title: "", detail: "" })}
      renderFields={(event, patch) => (
        <>
          <CardField
            label={t("timelineCard.date")}
            value={event.date}
            className={dateStyle}
            onChange={(date) => patch({ date })}
          />
          <CardField
            label={t("listCard.title")}
            value={event.title}
            className={titleStyle}
            onChange={(title) => patch({ title })}
          />
          <CardField
            multiline
            label={t("listCard.detail")}
            value={event.detail}
            onChange={(detail) => patch({ detail })}
          />
        </>
      )}
    >
      {(render, _editingId, insert) => (
        <ol className="petal-sort-list pt-1 pl-1.5">
          <AnimatePresence initial={false}>
            {data.events.map((event, index) => (
              <AnimatedEntry
                key={event.id}
                count={data.events.length}
                className="relative pl-5 pb-4"
              >
                {index < data.events.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute left-[4px] top-3 -bottom-2 w-px bg-(--accent)/25"
                  />
                )}
                <span
                  aria-hidden
                  className="absolute left-0 top-[5px] size-[9px] rounded-full border-2 border-(--accent) bg-(--card-surface)"
                />
                {render(
                  event,
                  index,
                  <Disclosure
                    initial={index === 0}
                    reveal={matchesFind(event.detail, findQuery)}
                    heading={
                      <>
                        {event.date && <span className={`block ${dateStyle}`}>{event.date}</span>}
                        <span className={`block ${titleStyle}`}>
                          {event.title ||
                            (!event.date && <span data-find-ignore>{t("timelineCard.untitled")}</span>)}
                        </span>
                      </>
                    }
                  >
                    {event.detail && (
                      <div className="pt-1 text-[12.5px] leading-relaxed text-(--ink-body) whitespace-pre-wrap">
                        {event.detail}
                      </div>
                    )}
                  </Disclosure>,
                )}
                {editMode && index < data.events.length - 1 && (
                  <div className="absolute -left-[4.5px] -bottom-0.5 z-10 flex petal-reveal">
                    <PetalTooltip label={t("timelineCard.insert")}>
                      <button
                        type="button"
                        aria-label={t("timelineCard.insert")}
                        onClick={() => insert(index + 1)}
                        className="size-[18px] grid place-items-center rounded-full border border-(--accent)/25 text-(--accent) bg-(--card-surface) hover:bg-(--accent-soft) hover:border-(--accent) transition-colors"
                      >
                        <Plus className="size-3" strokeWidth={1.5} />
                      </button>
                    </PetalTooltip>
                  </div>
                )}
              </AnimatedEntry>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </EntryList>
  );
}
