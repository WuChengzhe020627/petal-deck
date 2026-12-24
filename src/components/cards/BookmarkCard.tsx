import { Globe2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { BookmarkCardData, BookmarkFields } from "@/types/workspace";
import { InlineField, EmptyCard, matchesFind, type CardProps } from "./CardFields";
import { TileList } from "./TileList";
import { WebAddress, WebLink } from "./WebLink";

const blank: BookmarkFields = { title: "", url: "", note: "" };

export function BookmarkCard(props: CardProps<BookmarkCardData>) {
  const { t } = useI18n();
  const { editMode, findQuery } = props;
  const icon = (
    <span className="grid place-items-center shrink-0 size-9 rounded-[11px] bg-(--accent-soft) text-(--accent) @max-[205px]/card:hidden">
      <Globe2 className="size-[18px]" strokeWidth={1.5} />
    </span>
  );

  return (
    <TileList<BookmarkFields>
      {...props}
      blank={blank}
      addLabel={t("bookmarkCard.add")}
      removeLabel={t("bookmarkCard.remove")}
      fallback={<EmptyCard>{t("bookmarkCard.empty")}</EmptyCard>}
    >
      {(entry, full, patch) => {
        const heading = (
          <span className="min-w-0 flex-1 block">
            {(entry.title || full) && (
              <InlineField
                label={t("bookmarkCard.title")}
                value={entry.title}
                editMode={editMode}
                onChange={(value) => patch("title", value)}
                className="text-[14px] font-medium text-(--ink-primary) group-hover/link:text-(--accent-hover) transition-colors"
              />
            )}
            {(entry.url || full) && (editMode ? (
              <WebAddress
                label={t("bookmarkCard.url")}
                value={entry.url}
                onChange={(value) => patch("url", value)}
              />
            ) : (
              <span className={`block text-[12px] text-(--ink-secondary) ${matchesFind(entry.url, findQuery) ? "" : "truncate"}`}>
                {entry.url}
              </span>
            ))}
          </span>
        );
        return (
          <div className="flex flex-col gap-2.5">
            {entry.url && !editMode ? (
              <WebLink address={entry.url} label={t("bookmarkCard.open")} className="w-full">
                {icon}
                {heading}
              </WebLink>
            ) : entry.title || entry.url || full ? (
              <div className={entry.url || full ? "flex items-start gap-2 w-full pr-[22px]" : undefined}>
                {(entry.url || full) && icon}
                {heading}
              </div>
            ) : null}
            {(entry.note || full) && (
              <InlineField
                label={t("bookmarkCard.note")}
                value={entry.note}
                editMode={editMode}
                multiline
                onChange={(value) => patch("note", value)}
                className="text-[12.5px] leading-relaxed text-(--ink-body)"
              />
            )}
          </div>
        );
      }}
    </TileList>
  );
}
