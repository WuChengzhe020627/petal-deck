import { useI18n } from "@/i18n";
import type { TimelineCardData } from "@/types/workspace";
import { CardField, matchesFind, type CardProps } from "./CardFields";
import { Disclosure, EntryList } from "./EntryList";

export function TimelineCard({ data, editMode, onChange, findQuery }: CardProps<TimelineCardData>) {
  const { t } = useI18n();
  const dateStyle = "text-[11.5px] font-medium tabular-nums text-(--accent-hover)";
  const titleStyle = "text-[13.5px] font-medium text-(--ink-primary)";

  return (
    <EntryList
      items={data.events}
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
      {(render) => (
        <ol className="pt-1 pl-0.5">
          {data.events.map((event, index) => (
            <li key={event.id} className="relative pl-5 pb-4 last:pb-0">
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
            </li>
          ))}
        </ol>
      )}
    </EntryList>
  );
}
