import { useEffect, useState } from "react";
import { Globe2, Pencil } from "lucide-react";
import { useI18n } from "@/i18n";
import type { BookmarkCardData } from "@/types/workspace";
import { CardAction, InlineField, EmptyCard, matchesFind, type CardProps } from "./CardFields";
import { useEditSurface } from "./EditTools";
import { WebAddress, WebLink } from "./WebLink";

export function BookmarkCard({ data, editMode, onChange, findQuery }: CardProps<BookmarkCardData>) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const titleStyle = "text-[14px] font-medium text-(--ink-primary)";
  const noteStyle = "text-[12.5px] leading-relaxed text-(--ink-body)";
  const [details, setDetails] = useState(false);
  useEffect(() => {
    if (!editMode) setDetails(false);
  }, [editMode]);
  const empty = !data.title && !data.url && !data.note;
  const full = editMode && (details || empty);
  function patch(field: keyof BookmarkCardData, value: string) {
    if (full || !value) setDetails(true);
    onChange({ ...data, [field]: value });
  }

  const heading = (
    <span className="min-w-0 flex-1 block">
      {(data.title || full) && (
        <InlineField
          label={t("bookmarkCard.title")}
          value={data.title}
          editMode={editMode}
          onChange={(value) => patch("title", value)}
          className={`${titleStyle} group-hover/link:text-(--accent-hover) transition-colors`}
        />
      )}
      {(data.url || full) &&
        (editMode ? (
          <WebAddress
            label={t("bookmarkCard.url")}
            value={data.url}
            onChange={(value) => patch("url", value)}
          />
        ) : (
          <span
            className={`block text-[12px] text-(--ink-secondary) ${matchesFind(data.url, findQuery) ? "" : "truncate"}`}
          >
            {data.url}
          </span>
        ))}
    </span>
  );
  const icon = (
    <span className="grid place-items-center shrink-0 size-9 rounded-[11px] bg-(--accent-soft) text-(--accent) @max-[205px]/card:hidden">
      <Globe2 className="size-[18px]" strokeWidth={1.5} />
    </span>
  );

  return (
    <div ref={surface} className="h-full petal-scroll pr-0.5">
      {empty && !editMode ? (
        <EmptyCard>{t("bookmarkCard.empty")}</EmptyCard>
      ) : (
        <div className="min-h-full flex flex-col justify-center gap-2.5 py-1 select-text [overflow-wrap:anywhere]">
          {data.url && !editMode ? (
            <WebLink address={data.url} label={t("bookmarkCard.open")} className="w-full">
              {icon}
              {heading}
            </WebLink>
          ) : data.url || full ? (
            <div className="flex items-start gap-2 w-full pr-[22px]">
              {icon}
              {heading}
            </div>
          ) : (
            heading
          )}
          {(data.note || full) && (
            <InlineField
              label={t("bookmarkCard.note")}
              value={data.note}
              editMode={editMode}
              multiline
              onChange={(value) => patch("note", value)}
              className={noteStyle}
            />
          )}
        </div>
      )}
      {editMode && (!data.title || !data.url || !data.note || details) && (
        <div className="absolute left-0 top-11">
          <CardAction
            icon={Pencil}
            label={t(full ? "listCard.hideDetail" : "listCard.showDetail")}
            aria-expanded={full}
            onClick={() => setDetails(!full)}
          />
        </div>
      )}
    </div>
  );
}
