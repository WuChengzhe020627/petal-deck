import { memo, useState } from "react";
import { AlertTriangle, Check, Layers } from "lucide-react";
import { useI18n } from "@/i18n";
import { changedData, deletionCount, noteDiff, type Stage } from "@/lib/staging";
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
import { NotePreview } from "./cards/NoteCard";
import { orderedTiles } from "@/lib/tiles";
import { observePageFade } from "@/lib/cardFade";

interface Props {
  stage: Stage;
  path: string;
  busy: boolean;
  conflict: boolean;
  onResolve: (apply: boolean, confirmedDeletions: number) => void;
}

type Translator = ReturnType<typeof useI18n>["t"];
type Row = { label: string; values: Map<string, string> };
type Difference = { key: string; label: string; old?: string; next?: string };

// Match by collection and ID. Array indexes are only for the labels the
// person sees: deleting the first row must not turn every survivor into an edit.
function rows(card: CardRecord, t: Translator, showData: boolean) {
  const result = new Map<string, Row>();
  function row(key: string, label: string, fields: [string, string | undefined][]) {
    result.set(key, { label, values: new Map(fields.map(([k, v]) => [k, v ?? ""])) });
  }
  function field(key: string, value: string) {
    row(key, key, [["", value]]);
  }
  function tileLabel(index: number, name: string) {
    return [t("staging.entry", { n: index + 1 }), name].filter(Boolean).join(" · ");
  }
  field(t("listCard.title"), card.title);
  field(t("staging.layout"), t("staging.grid", { x: card.x + 1, y: card.y + 1, w: card.w, h: card.h }));
  if (!showData) return result;
  switch (card.type) {
    case "metric": {
      const data = card.data as MetricCardData;
      orderedTiles(data).forEach(({ id, value: entry }, i) =>
        row(id === null ? "primary" : "additional:" + id, tileLabel(i, entry.label), [
          [t("metricCard.label"), entry.label],
          [t("metricCard.value"), entry.value],
          [t("metricCard.caption"), entry.caption],
          [t("metricCard.citation"), entry.citation],
        ]),
      );
      break;
    }
    case "bookmark": {
      const data = card.data as BookmarkCardData;
      orderedTiles(data).forEach(({ id, value: entry }, i) =>
        row(id === null ? "primary" : "additional:" + id, tileLabel(i, entry.title), [
          [t("bookmarkCard.title"), entry.title],
          [t("bookmarkCard.url"), entry.url],
          [t("bookmarkCard.note"), entry.note],
        ]),
      );
      break;
    }
    case "timeline":
      (card.data as TimelineCardData).events.forEach((event, i) =>
        row("event:" + event.id, t("staging.event", { n: i + 1 }), [
          [t("timelineCard.date"), event.date],
          [t("listCard.title"), event.title],
          [t("listCard.detail"), event.detail],
        ]),
      );
      break;
    case "directory":
      (card.data as DirectoryCardData).entries.forEach((item, i) =>
        row("entry:" + item.id, t("staging.entry", { n: i + 1 }), [
          [t("staging.role"), item.label],
          [t("staging.primary"), item.primary],
          [t("staging.secondary"), item.secondary],
          [t("staging.tag"), item.tag],
        ]),
      );
      break;
    case "accordion":
      (card.data as AccordionCardData).entries.forEach((item, i) =>
        row("entry:" + item.id, t("staging.entry", { n: i + 1 }), [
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
        row("column:" + column.id, t("staging.column", { n: i + 1 }), [
          [t("metricCard.label"), column.label],
          [t("staging.kind"), kinds[column.kind]],
          [t("tableCard.typeStatus"), column.options && JSON.stringify(column.options)],
        ]),
      );
      // Columns cannot be removed or reordered by a proposal.
      data.rows.forEach((entry, i) =>
        row(
          "row:" + entry.id,
          t("staging.row", { n: i + 1 }),
          data.columns.map((c, j) => [t("staging.column", { n: j + 1 }), entry.cells[c.id]]),
        ),
      );
      break;
    }
    case "flowchart": {
      const data = card.data as FlowchartCardData;
      data.nodes.forEach((node, i) => {
        row("node:" + node.id, t("staging.node", { n: i + 1 }), [
          [t("flowchartCard.nodeLabel"), node.label],
          [t("cardActions.tint"), node.tint],
          [t("staging.position"), `(${node.x}, ${node.y})`],
        ]);
      });
      data.edges.forEach((edge, i) => {
        row("edge:" + edge.id, t("staging.edge", { n: i + 1 }), [
          [t("staging.from"), edge.source],
          [t("staging.to"), edge.target],
          [t("flowchartCard.edgeLabel"), edge.label],
          [t("staging.direction"), t(edge.bidirectional ? "staging.bothWays" : "staging.oneWay")],
          [t("staging.style"), t(edge.dashed ? "staging.dashed" : "staging.solid")],
        ]);
      });
      break;
    }
  }
  return result;
}

function differences(change: Stage["changes"][number], t: Translator) {
  const { before, after } = change;
  const showData = changedData(change);
  const previous = before ? rows(before, t, showData) : new Map<string, Row>();
  const proposed = rows(after, t, showData);
  const result: Difference[] = [];
  function describe(map: Map<string, Row>, id: string, field: string, value?: string) {
    if (!id.startsWith("edge:") || !value || (field !== t("staging.from") && field !== t("staging.to")))
      return value;
    const node = map.get("node:" + value);
    return node
      ? [node.label, node.values.get(t("flowchartCard.nodeLabel"))].filter(Boolean).join(" · ")
      : value;
  }
  for (const key of new Set([...previous.keys(), ...proposed.keys()])) {
    if (!before && key === t("listCard.title")) continue;
    const old = previous.get(key);
    const next = proposed.get(key);
    if (!old || !next) {
      const item = (old ?? next)!;
      const values = Array.from(item.values, ([name, v]) => {
        const value = describe(old ? previous : proposed, key, name, v);
        return name ? name + " · " + (value || t("staging.empty")) : value;
      }).join("\n");
      if (old) result.push({ key, label: t("staging.removed", { item: item.label }), old: values });
      else if (values)
        result.push({
          key,
          label: before ? t("staging.add", { item: item.label }) : item.label,
          next: values,
        });
      continue;
    }
    for (const [name, value] of next.values) {
      const initial = old.values.get(name);
      if (value === initial) continue;
      result.push({
        key: JSON.stringify([key, name]),
        label: [old.label, name].filter(Boolean).join(" · "),
        old: describe(previous, key, name, initial),
        next: describe(proposed, key, name, value),
      });
    }
  }
  if (change.noteEdits) {
    for (const edit of noteDiff(change)) {
      const item = t("staging.paragraph", { n: edit.index });
      result.push({
        key: "paragraph:" + edit.index,
        label: edit.after === null ? t("staging.removed", { item }) : item,
        old: edit.before,
        next: edit.after ?? undefined,
      });
    }
  }
  return result;
}

// Keep shared context unmarked so a one-digit price change stands out.
function highlight(old?: string, next?: string) {
  const left = [...(old ?? "")],
    right = [...(next ?? "")];
  let start = 0,
    end = 0;
  const limit = Math.min(left.length, right.length);
  while (start < limit && left[start] === right[start]) start++;
  while (end < limit - start && left.at(-1 - end) === right.at(-1 - end)) end++;
  const marked = (text: string[], removed: boolean) => {
    const delta = text.slice(start, text.length - end).join("");
    return (
      <>
        {text.slice(0, start).join("")}
        {delta &&
          (removed ? (
            <del className="rounded-sm bg-[#ffedf0] text-[#a23351]">{delta}</del>
          ) : (
            <ins className="rounded-sm bg-[#e8f6ef] text-[#216344] no-underline">{delta}</ins>
          ))}
        {text.slice(text.length - end).join("")}
      </>
    );
  };
  return [marked(left, true), marked(right, false)];
}

const Change = memo(function Change({ change }: { change: Stage["changes"][number] }) {
  const { t } = useI18n();
  const { before, after } = change;
  // Show the exact inserted blocks for an append. For a rewrite keep the
  // textual diff above the final rendering so changes in marks are visible.
  const prefix = before?.type === "note" && !change.noteEdits ? (before.data as NoteCardData).html : "";
  const note = after.type === "note" && changedData(change)
    ? (after.data as NoteCardData).html.slice(prefix.length) : "";
  return (
    <li className="py-2">
      <div className="text-[11.5px] font-medium text-(--accent-hover)">
        {t(before ? "staging.update" : "staging.create", { type: t(`cardTypes.${after.type}`) })}
      </div>
      <div className="font-medium text-(--ink-primary)">{after.title || t("canvas.untitledCard")}</div>
      <dl className="text-[12px] text-(--ink-body)">
        {differences(change, t).map(({ key, label, old, next }) => {
          const [removed, inserted] = before ? highlight(old, next) : [undefined, next];
          return (
            <div key={key} className="mt-1">
              <dt
                className={
                  next === undefined ? "text-[11px] text-(--danger)" : "text-[11px] text-(--ink-secondary)"
                }
              >
                {label}
              </dt>
              <dd className="whitespace-pre-wrap">
                {old !== undefined && next !== undefined ? (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
                    <span className="text-[11px] text-(--ink-muted)">{t("staging.before")}</span>
                    <bdi>{old ? removed : t("staging.empty")}</bdi>
                    <span className="text-[11px] text-(--accent-hover)">{t("staging.after")}</span>
                    <bdi>{next ? inserted : t("staging.empty")}</bdi>
                  </div>
                ) : (
                  <bdi>{next === undefined ? removed : inserted}</bdi>
                )}
              </dd>
            </div>
          );
        })}
        {note && (
          <div className="mt-1 min-w-0">
            <dt className="text-[11px] text-(--ink-secondary)">
              {t(change.noteEdits ? "staging.after" : before ? "staging.append" : "staging.body")}
            </dt>
            <dd className="mt-1"><NotePreview html={note} /></dd>
          </div>
        )}
      </dl>
    </li>
  );
});

export function StagingPreview({ stage, path, busy, conflict, onResolve }: Props) {
  const { t } = useI18n();
  const [reviewed, setReviewed] = useState<Stage>();
  const count = deletionCount(stage);
  const checked = reviewed === stage;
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
        <ol ref={observePageFade}
          className="petal-stage-contents petal-scroll max-h-[min(45vh,420px)] divide-y divide-(--card-border) pr-1 select-text">
          {stage.changes.map((change) => (
            <Change key={change.after.id} change={change} />
          ))}
        </ol>
      </Disclosure>
      {pending ? (
        <>
          <div className="petal-divider" />
          {count > 0 && (
            <button
              type="button"
              role="checkbox"
              aria-checked={checked}
              disabled={busy || conflict}
              onClick={() => setReviewed(checked ? undefined : stage)}
              className="mt-2 flex items-start gap-2 text-left text-[12px] text-(--accent-hover) rounded-[6px] focus-visible:outline-2 focus-visible:outline-(--accent)"
            >
              <span
                aria-hidden
                className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-[5px] border border-(--accent) ${checked ? "bg-(--accent) text-white" : ""}`}
              >
                {checked && <Check strokeWidth={1.5} className="size-3.5" />}
              </span>
              {t(count === 1 ? "staging.confirmOneRemoval" : "staging.confirmRemoval", { count })}
            </button>
          )}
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
              onClick={() => onResolve(false, 0)}
              className="h-7 rounded-[9px] px-2.5 text-(--ink-secondary) hover:bg-(--accent-soft) transition-colors disabled:opacity-50"
            >
              {t("staging.discard")}
            </button>
            <button
              type="button"
              disabled={busy || conflict || (count > 0 && !checked)}
              onClick={() => onResolve(true, checked ? count : 0)}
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
