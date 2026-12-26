import { memo, type SyntheticEvent } from "react";
import type { CardRecord } from "@/types/workspace";
import { BentoCardShell } from "./BentoCardShell";
import { BentoGrid } from "./BentoGrid";
import { CardBody } from "./CardBody";

const ignore = () => {};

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
            <CardBody card={card} preview />
          </BentoCardShell>
        ))}
      </BentoGrid>
    </div>
  );
});
