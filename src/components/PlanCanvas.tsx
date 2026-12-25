import { lazy, memo, Suspense, type SyntheticEvent } from "react";
import { useI18n } from "@/i18n";
import type {
  AccordionCardData, BookmarkCardData, CardRecord, DirectoryCardData, FlowchartCardData,
  MetricCardData, NoteCardData, TableCardData, TimelineCardData,
} from "@/types/workspace";
import { BentoCardShell } from "./BentoCardShell";
import { BentoGrid } from "./BentoGrid";
import { NotePreview } from "./cards/NoteCard";
import { AccordionCard } from "./cards/AccordionCard";
import { BookmarkCard } from "./cards/BookmarkCard";
import { DirectoryCard } from "./cards/DirectoryCard";
import { MetricCard } from "./cards/MetricCard";
import { TableCard } from "./cards/TableCard";
import { TimelineCard } from "./cards/TimelineCard";

const FlowchartCard = lazy(async () => ({
  default: (await import("./cards/FlowchartCard")).FlowchartCard,
}));
const ignore = () => {};
const readOnly = { editMode: false, onChange: ignore };

// Use exactly the same grid, shell and readers as the destination. Notes use
// the inert serializer and empty media cards never install a file drop zone.
function PreviewBody({ card }: { card: CardRecord }) {
  const { t } = useI18n();
  const data = card.data;
  switch (card.type) {
    case "note":
      return (
        <div className="h-full petal-scroll pr-1">
          <NotePreview html={(data as NoteCardData).html} />
        </div>
      );
    case "table": return <TableCard data={data as TableCardData} {...readOnly} />;
    case "metric": return <MetricCard data={data as MetricCardData} {...readOnly} />;
    case "timeline": return <TimelineCard data={data as TimelineCardData} {...readOnly} />;
    case "directory": return <DirectoryCard data={data as DirectoryCardData} {...readOnly} />;
    case "bookmark": return <BookmarkCard data={data as BookmarkCardData} {...readOnly} />;
    case "accordion": return <AccordionCard data={data as AccordionCardData} {...readOnly} />;
    case "flowchart": return (
      <Suspense fallback={null}>
        <FlowchartCard data={data as FlowchartCardData} {...readOnly} />
      </Suspense>
    );
    case "media": return (
      <div className="h-full grid place-items-center text-(--ink-muted) text-[13px]">{t("mediaCard.emptyVault")}</div>
    );
  }
}

// Disclosure rows and diagrams remain interactive. A generated URL must never
// leave the preview on a click or a keyboard activation.
function blockLink(event: SyntheticEvent) {
  if (event.target instanceof Element && event.target.closest('[role="link"], a')) {
    event.preventDefault();
    event.stopPropagation();
  }
}

export const PlanCanvas = memo(function PlanCanvas({ cards }: { cards: CardRecord[] }) {
  return (
    <div
      data-plan-canvas={cards[0].pageId}
      className="petal-grid-surface select-text"
      onClickCapture={blockLink}
      onKeyDownCapture={e => { if (e.key === "Enter" || e.key === " ") blockLink(e); }}
    >
      <BentoGrid layout={cards.map(({ id: i, x, y, w, h }) => ({ i, x, y, w, h }))} editing={false} onCommit={ignore}>
        {cards.map(card => (
          <BentoCardShell key={card.id} card={card} editMode={false} findQuery="" isSearchMatch={false}
            onDelete={ignore} onDuplicate={ignore} onUpdateCard={ignore}>
            <PreviewBody card={card} />
          </BentoCardShell>
        ))}
      </BentoGrid>
    </div>
  );
});
