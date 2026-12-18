import { Globe2 } from "lucide-react";
import { useI18n } from "@/i18n";
import type { BookmarkCardData } from "@/types/workspace";
import { CardField, EmptyCard, matchesFind, type CardProps } from "./CardFields";
import { useEditSurface } from "./EditTools";
import { WebAddress, WebLink } from "./WebLink";

export function BookmarkCard({ data, editMode, onChange, findQuery }: CardProps<BookmarkCardData>) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const titleStyle = "text-[14px] font-medium text-(--ink-primary)";
  const noteStyle = "text-[12.5px] leading-relaxed text-(--ink-body)";
  const heading = (
    <span className="min-w-0 flex-1 block">
      {data.title && (
        <span
          className={`block ${titleStyle} group-hover/link:text-(--accent-hover) transition-colors`}
        >
          {data.title}
        </span>
      )}
      {data.url && (
        <span
          className={`block text-[12px] text-(--ink-secondary) ${matchesFind(data.url, findQuery) ? "" : "truncate"}`}
        >
          {data.url}
        </span>
      )}
    </span>
  );

  return (
    <div ref={surface} className="h-full petal-scroll pr-0.5">
      {editMode ? (
        <div className="pt-1 space-y-2.5">
          <WebAddress
            label={t("bookmarkCard.url")}
            value={data.url}
            onChange={(url) => onChange({ ...data, url })}
          />
          <CardField
            label={t("bookmarkCard.title")}
            value={data.title}
            onChange={(title) => onChange({ ...data, title })}
            className={titleStyle}
          />
          <CardField
            multiline
            label={t("bookmarkCard.note")}
            value={data.note}
            onChange={(note) => onChange({ ...data, note })}
            className={noteStyle}
          />
        </div>
      ) : data.url || data.title || data.note ? (
        <div className="min-h-full flex flex-col justify-center gap-2.5 py-1 select-text [overflow-wrap:anywhere]">
          {data.url ? (
            <WebLink
              address={data.url}
              label={t("bookmarkCard.open")}
              className="w-full @max-[205px]/card:flex-wrap"
            >
              {/* A local icon avoids disclosing saved URLs to favicon services. */}
              <span className="grid place-items-center shrink-0 size-9 rounded-[11px] bg-(--accent-soft) text-(--accent) @max-[205px]/card:hidden">
                <Globe2 className="size-[18px]" strokeWidth={1.5} />
              </span>
              {heading}
            </WebLink>
          ) : (
            heading
          )}
          {data.note && <div className={`whitespace-pre-wrap ${noteStyle}`}>{data.note}</div>}
        </div>
      ) : (
        <EmptyCard>{t("bookmarkCard.empty")}</EmptyCard>
      )}
    </div>
  );
}
