import { lazy, Suspense, useLayoutEffect, useMemo, useRef } from "react";
import type { Layout } from "react-grid-layout/core";
import { BentoGrid, GridDots } from "./BentoGrid";
import { Pencil } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { useI18n } from "@/i18n";
import { usePageFind } from "@/hooks/usePageFind";
import { cardMenu } from "./cardMenu";
import { TimelineCard } from "./cards/TimelineCard";
import { AccordionCard } from "./cards/AccordionCard";
import { MetricCard } from "./cards/MetricCard";
import { BookmarkCard } from "./cards/BookmarkCard";
import type { SearchJump } from "@/lib/workspaceSearch";
import type { AssetSnippet } from "@/lib/assetSearch";
import type {
  TimelineCardData,
  AccordionCardData,
  MetricCardData,
  BookmarkCardData,
  FlowchartCardData,
  CardLayoutPatch,
  CardRecord,
  CardType,
  DirectoryCardData,
  MediaCardData,
  MediaItem,
  NoteCardData,
  PageRecord,
  TableCardData,
} from "@/types/workspace";
import { BentoCardShell } from "./BentoCardShell";
import { DirectoryCard } from "./cards/DirectoryCard";
import { MediaCard } from "./cards/MediaCard";
import { NoteCard } from "./cards/NoteCard";
import { TableCard } from "./cards/TableCard";

interface MainCanvasProps {
  page: PageRecord | undefined;
  cards: CardRecord[];
  editMode: boolean;
  matchedCardIds: Set<string>;
  searchJump: SearchJump | null;
  findQuery: string;
  fileMatches?: Map<string, AssetSnippet>;
  onFind: (count: { current: number; total: number }) => void;
  uploads: Record<string, "busy" | "failed">;
  onUpload: (cardId: string, files: (File | string)[]) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onAddCard: (type: CardType) => void;
  onUpdateCard: (cardId: string, patch: Partial<CardRecord>) => void;
  onDuplicateCard: (cardId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCommitLayout: (patches: CardLayoutPatch[]) => void;
  onOpenLightbox: (images: MediaItem[], index: number) => void;
}

const FlowchartCard = lazy(async () => ({
  default: (await import("./cards/FlowchartCard")).FlowchartCard,
}));

export function MainCanvas({
  page,
  cards,
  editMode,
  matchedCardIds,
  searchJump,
  findQuery,
  fileMatches,
  onFind,
  uploads,
  onUpload,
  onRenamePage,
  onAddCard,
  onUpdateCard,
  onDuplicateCard,
  onDeleteCard,
  onCommitLayout,
  onOpenLightbox,
}: MainCanvasProps) {
  const { t } = useI18n();

  const viewportRef = useRef<HTMLDivElement>(null);
  const previous = useRef({ pageId: page?.id, count: cards.length, jump: searchJump });
  const prefersReduced = useReducedMotion();

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const { pageId, count, jump } = previous.current;
    previous.current = { pageId: page?.id, count: cards.length, jump: searchJump };
    if (!viewport) return;
    if (pageId !== page?.id) {
      viewport.scrollTo(0, 0);
      return;
    }
    if (cards.length <= count || (searchJump !== jump && searchJump?.cardId && !searchJump.query)) return;

    // The grid can mount an appended card one commit after its layout changes.
    const reveal = () => {
      const articles = viewport.querySelectorAll(".react-grid-item > article");
      const card = articles[cards.length - 1];
      if (!card) return;
      observer.disconnect();
      card.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: prefersReduced ? "instant" : "smooth",
      });
    };
    const observer = new MutationObserver(reveal);
    observer.observe(viewport, { childList: true, subtree: true });
    reveal();
    return () => observer.disconnect();
  }, [page?.id, cards.length, prefersReduced, searchJump]);

  usePageFind(viewportRef, cards, page?.id, editMode, findQuery, searchJump, onFind, prefersReduced);

  const layout = useMemo<Layout>(
    () =>
      cards.map((card) => ({
        i: card.id,
        x: card.x,
        y: card.y,
        w: card.w,
        h: card.h,
        minW: card.type === "flowchart" ? 5 : 3,
        minH: card.type === "flowchart" ? 15 : 12,
      })),
    [cards],
  );

  return (
    <main className="flex-1 min-w-0 h-full rounded-[20px] petal-island flex flex-col overflow-hidden">
      {/* Editorial Page Header + Inset Non-Touching Divider */}
      <div key={page?.id} className="petal-page-enter shrink-0">
        <div className="relative px-6 pt-4 pb-3 flex items-center justify-between gap-3">
          <div className="flex items-center min-w-0 flex-1 pr-24">
            {page ? (
              editMode ? (
                <div className="petal-name-line w-full">
                  <input
                    type="text"
                    value={page.title}
                    onChange={(e) => onRenamePage(page.id, e.target.value)}
                    placeholder={t("canvas.untitledPage")}
                    className="block w-full h-[34px] bg-transparent font-display text-[28px] leading-[34px] font-[540] text-(--ink-primary) text-ellipsis focus:text-clip placeholder:text-(--ink-muted) outline-none"
                  />
                </div>
              ) : (
                <h1 className="w-full font-display text-[28px] leading-[34px] font-[540] text-(--ink-primary) truncate m-0">
                  {page.title || t("canvas.untitledPage")}
                </h1>
              )
            ) : null}
          </div>

          <span aria-hidden={!editMode} className="petal-edit-badge absolute right-6 h-6 px-2.5 rounded-full bg-(--accent-soft) border border-[#F3CCD9] text-(--accent-hover) text-[11.5px] font-medium inline-flex items-center gap-1.5 shrink-0">
            <Pencil className="w-3 h-3" strokeWidth={1.8} />
            <span>{t("canvas.editBadge")}</span>
          </span>
        </div>
        <div className="petal-divider mx-6" />
      </div>

      {/* Scrollable 12-Column Free-Placement Bento Surface */}
      <div
        ref={viewportRef}
        className={`petal-canvas flex-1 petal-scroll px-6 py-4 ${
          editMode ? "arrange-dot-grid arrange-active" : ""
        }`}
      >
        <div className={`relative w-full min-h-full ${cards.length ? "min-w-[640px]" : ""}`}>
          <GridDots />
          {cards.length === 0 ? (
            <div key={page?.id} className="petal-page-enter h-full min-h-[360px] flex flex-col items-center justify-center text-center px-6">
              <div className="font-display text-[21px] font-medium text-(--ink-primary)">
                {t("canvas.emptyTitle")}
              </div>
              <div className="mt-1 text-[12.5px] text-(--ink-secondary)">
                {t("canvas.emptyActionHint")}
              </div>
              <div className="mt-4 max-w-[560px] flex flex-wrap items-center justify-center gap-2">
                {cardMenu.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => onAddCard(item.type)}
                      className="h-8 px-3 rounded-full bg-(--card-tint-rose) hover:bg-(--accent-soft) border border-(--card-border) text-[12.5px] font-medium text-(--ink-primary) inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Icon
                        className="w-3.5 h-3.5 text-(--accent)"
                        strokeWidth={1.6}
                      />
                      <span>{t(item.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <BentoGrid key={page?.id} layout={layout} editing={editMode} onCommit={onCommitLayout}>
              {cards.map((card) => (
                <BentoCardShell
                  key={card.id}
                  card={card}
                  editMode={editMode}
                  isSearchMatch={matchedCardIds.has(card.id)}
                  findQuery={findQuery}
                  onUpdateCard={(patch) => onUpdateCard(card.id, patch)}
                  onDuplicate={() => onDuplicateCard(card.id)}
                  onDelete={() => onDeleteCard(card.id)}
                >
                  {card.type === "note" && (
                    <NoteCard
                      data={card.data as NoteCardData}
                      editMode={editMode}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  {card.type === "table" && (
                    <TableCard
                      data={card.data as TableCardData}
                      editMode={editMode}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  {card.type === "media" && (
                    <MediaCard
                      findQuery={findQuery}
                      fileMatches={fileMatches}
                      upload={uploads[card.id]}
                      onUpload={(files) => onUpload(card.id, files)}
                      data={card.data as MediaCardData}
                      editMode={editMode}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                      onOpenLightbox={onOpenLightbox}
                    />
                  )}
                  {card.type === "timeline" && (
                    <TimelineCard
                      data={card.data as TimelineCardData}
                      editMode={editMode}
                      findQuery={findQuery}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  {card.type === "accordion" && (
                    <AccordionCard
                      data={card.data as AccordionCardData}
                      editMode={editMode}
                      findQuery={findQuery}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  {card.type === "metric" && (
                    <MetricCard
                      data={card.data as MetricCardData}
                      editMode={editMode}
                      findQuery={findQuery}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  {card.type === "bookmark" && (
                    <BookmarkCard
                      data={card.data as BookmarkCardData}
                      editMode={editMode}
                      findQuery={findQuery}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                  <Suspense fallback={null}>
                    {card.type === "flowchart" && (
                      <FlowchartCard
                        data={card.data as FlowchartCardData}
                        editMode={editMode}
                        findQuery={findQuery}
                        onChange={(data) => onUpdateCard(card.id, { data })}
                      />
                    )}
                  </Suspense>
                  {card.type === "directory" && (
                    <DirectoryCard
                      data={card.data as DirectoryCardData}
                      editMode={editMode}
                      onChange={(data) => onUpdateCard(card.id, { data })}
                    />
                  )}
                </BentoCardShell>
              ))}
            </BentoGrid>
          )}
        </div>
      </div>
    </main>
  );
}
