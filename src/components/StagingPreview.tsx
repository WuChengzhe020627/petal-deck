import { memo } from "react";
import { AlertTriangle, Check, Layers } from "lucide-react";
import { useI18n } from "@/i18n";
import { changedData, type Stage } from "@/lib/staging";
import type {
  AccordionCardData,
  BookmarkCardData,
  CardRecord,
  DirectoryCardData,
  FlowchartCardData,
  MetricCardData,
  NoteCardData,
  TableCardData,
  TimelineCardData,
} from "@/types/workspace";
import { Disclosure } from "./cards/EntryList";

interface Props {
  stage: Stage;
  path: string;
  busy: boolean;
  conflict: boolean;
  onResolve: (apply: boolean) => void;
}

// Lists are patched by ID without reordering. The same row number on each
// side therefore describes the same item, even when an entry has been renamed.
function lines(card: CardRecord, t: ReturnType<typeof useI18n>["t"], showData: boolean, compact = false) {
  const fields = new Map<string, string>();
  fields.set(t("listCard.title"), card.title);
  fields.set(
    t("staging.layout"),
    t("staging.grid", {
      x: card.x + 1,
      y: card.y + 1,
      w: card.w,
      h: card.h,
    }),
  );
  if (!showData) return fields;
  function row(name: string, values: [string, string | undefined][]) {
    if (compact) {
      fields.set(name, values.map(([, value]) => value || t("staging.empty")).join(" · "));
    } else {
      // Keep individual edits visible even when two neighboring fields trade
      // values or contain the same separator as a compact preview.
      for (const [key, value] of values) fields.set(name + " · " + key, value ?? "");
    }
  }
  switch (card.type) {
    case "metric": {
      const data = card.data as MetricCardData;
      for (const key of ["label", "value", "caption", "citation"] as const)
        fields.set(t(`metricCard.${key}`), data[key]);
      break;
    }
    case "bookmark": {
      const data = card.data as BookmarkCardData;
      for (const key of ["title", "url", "note"] as const) fields.set(t(`bookmarkCard.${key}`), data[key]);
      break;
    }
    case "timeline":
      (card.data as TimelineCardData).events.forEach((event, i) =>
        row(t("staging.event", { n: i + 1 }), [
          [t("timelineCard.date"), event.date],
          [t("listCard.title"), event.title],
          [t("listCard.detail"), event.detail],
        ]),
      );
      break;
    case "directory":
      (card.data as DirectoryCardData).entries.forEach((item, i) =>
        row(t("staging.entry", { n: i + 1 }), [
          [t("staging.role"), item.label],
          [t("staging.primary"), item.primary],
          [t("staging.secondary"), item.secondary],
          [t("staging.tag"), item.tag],
        ]),
      );
      break;
    case "accordion":
      (card.data as AccordionCardData).entries.forEach((item, i) =>
        row(t("staging.entry", { n: i + 1 }), [
          [t("accordionCard.category"), item.category],
          [t("listCard.title"), item.title],
          [t("listCard.detail"), item.detail],
          [t("accordionCard.source"), item.source],
        ]),
      );
      break;
    case "table": {
      const data = card.data as TableCardData;
      const kinds = {
        text: t("tableCard.typeText"),
        mono: t("tableCard.typeMono"),
        status: t("tableCard.typeStatus"),
      };
      data.columns.forEach((column, i) =>
        row(t("staging.column", { n: i + 1 }), [
          [t("metricCard.label"), column.label],
          [t("staging.kind"), kinds[column.kind]],
        ]),
      );
      data.rows.forEach((entry, i) =>
        row(
          t("staging.row", { n: i + 1 }),
          data.columns.map((c, j) => [t("staging.column", { n: j + 1 }), entry.cells[c.id]]),
        ),
      );
      break;
    }
    case "flowchart": {
      const data = card.data as FlowchartCardData;
      const labels = new Map<string, string>();
      data.nodes.forEach((node, i) => {
        const name = t("staging.node", { n: i + 1 });
        labels.set(node.id, name);
        row(name, [
          [t("flowchartCard.nodeLabel"), node.label],
          [t("cardActions.tint"), node.tint],
          [t("staging.position"), `(${node.x}, ${node.y})`],
        ]);
      });
      data.edges.forEach((edge, i) => {
        row(t("staging.edge", { n: i + 1 }), [
          [t("staging.from"), labels.get(edge.source)],
          [t("staging.to"), labels.get(edge.target)],
          [t("flowchartCard.edgeLabel"), edge.label],
          [t("staging.direction"), t(edge.bidirectional ? "staging.bothWays" : "staging.oneWay")],
          [t("staging.style"), t(edge.dashed ? "staging.dashed" : "staging.solid")],
        ]);
      });
      break;
    }
  }
  return fields;
}

const Change = memo(function Change({ before, after }: Stage["changes"][number]) {
  const { t } = useI18n();
  const showData = changedData({ before, after });
  const previous = before && lines(before, t, showData);
  const proposed = lines(after, t, showData, !before);
  if (after.type === "note") {
    // Decode only the escaped, validated addition. Never render or reparse
    // either user-authored HTML or provider text as markup in chat.
    const prefix = (before?.data as NoteCardData | undefined)?.html ?? "";
    const addition = (after.data as NoteCardData).html.slice(prefix.length);
    if (addition)
      proposed.set(
        t(before ? "staging.append" : "staging.body"),
        addition
          .slice(3, -4)
          .replaceAll("</p><p>", "\n")
          .replaceAll("&lt;", "<")
          .replaceAll("&gt;", ">")
          .replaceAll("&amp;", "&"),
      );
  }
  return (
    <li className="py-2">
      <div className="text-[11.5px] font-medium text-(--accent-hover)">
        {t(before ? "staging.update" : "staging.create", { type: t(`cardTypes.${after.type}`) })}
      </div>
      <div className="font-medium text-(--ink-primary)">{after.title || t("canvas.untitledCard")}</div>
      <dl className="text-[12px] text-(--ink-body)">
        {Array.from(proposed, ([key, value]) => {
          const old = previous?.get(key);
          if (value === old || (!previous && (key === t("listCard.title") || !value))) return null;
          return (
            <div key={key} className="mt-1">
              <dt className="text-[11px] text-(--ink-secondary)">{key}</dt>
              <dd className="whitespace-pre-wrap">
                {old !== undefined ? (
                  <div className="grid grid-cols-[auto_1fr] gap-x-2">
                    <span className="text-[11px] text-(--ink-muted)">{t("staging.before")}</span>
                    <bdi className="text-(--ink-secondary)">{old || t("staging.empty")}</bdi>
                    <span className="text-[11px] text-(--accent-hover)">{t("staging.after")}</span>
                    <bdi>{value || t("staging.empty")}</bdi>
                  </div>
                ) : (
                  <bdi>{value || t("staging.empty")}</bdi>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
});

export function StagingPreview({ stage, path, busy, conflict, onResolve }: Props) {
  const { t } = useI18n();
  const pending = stage.status === "pending";
  return (
    <div className="petal-reveal mt-2 rounded-[14px] border border-(--card-border) bg-(--card-bg) px-3 py-2.5 text-[12.5px] leading-relaxed [overflow-wrap:anywhere]">
      <Disclosure
        key={stage.status}
        initial={pending}
        reveal={false}
        heading={
          <>
            <span className="flex items-center gap-1.5 font-medium text-(--ink-primary)">
              <Layers className="size-3.5 shrink-0 text-(--accent)" strokeWidth={1.5} />
              {t("staging.heading")}
            </span>
            <span className="block text-[11.5px] text-(--ink-secondary)">{path}</span>
          </>
        }
      >
        <div className="petal-divider mt-2" />
        <ol className="petal-scroll max-h-[min(32vh,280px)] divide-y divide-(--card-border) pr-1 select-text">
          {stage.changes.map(({ before, after }) => (
            <Change key={after.id} before={before} after={after} />
          ))}
        </ol>
      </Disclosure>
      {pending ? (
        <>
          <div className="petal-divider" />
          {conflict && (
            <div role="alert" className="mt-2 flex items-start gap-1.5 text-[12px] text-(--danger)">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
              {t("staging.conflict")}
            </div>
          )}
          <div className="mt-2 flex gap-1.5 justify-end flex-wrap text-[12px] font-medium">
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(false)}
              className="h-7 rounded-[9px] px-2.5 text-(--ink-secondary) hover:bg-(--accent-soft) transition-colors disabled:opacity-50"
            >
              {t("staging.discard")}
            </button>
            <button
              type="button"
              disabled={busy || conflict}
              onClick={() => onResolve(true)}
              className="h-7 rounded-[9px] px-3 text-white bg-(--accent) hover:bg-(--accent-hover) transition-colors disabled:opacity-40"
            >
              {t("staging.apply")}
            </button>
          </div>
        </>
      ) : (
        <div
          role="status"
          className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-(--ink-secondary)"
        >
          {stage.status === "applied" && <Check className="size-3.5 text-(--accent)" strokeWidth={1.5} />}
          {t(stage.status === "applied" ? "staging.applied" : "staging.discarded")}
        </div>
      )}
    </div>
  );
}
