import { useMemo } from "react";
import GridLayout, {
  noCompactor,
  useContainerWidth,
  type Layout,
} from "react-grid-layout";
import {
  FileText,
  Image as ImageIcon,
  Pencil,
  Table2,
  Users,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type {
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
  spaceId: string;
  page: PageRecord | undefined;
  cards: CardRecord[];
  editMode: boolean;
  matchedCardIds: Set<string>;
  onRenamePage: (pageId: string, title: string) => void;
  onAddCard: (type: CardType) => void;
  onUpdateCard: (cardId: string, patch: Partial<CardRecord>) => void;
  onDuplicateCard: (cardId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCommitLayout: (patches: CardLayoutPatch[]) => void;
  onOpenLightbox: (images: MediaItem[], index: number) => void;
}

const EMPTY_QUICK_CARDS: Array<{
  type: CardType;
  icon: typeof FileText;
  labelKey:
    | "cardTypes.note"
    | "cardTypes.table"
    | "cardTypes.media"
    | "cardTypes.directory";
}> = [
  { type: "note", icon: FileText, labelKey: "cardTypes.note" },
  { type: "table", icon: Table2, labelKey: "cardTypes.table" },
  { type: "media", icon: ImageIcon, labelKey: "cardTypes.media" },
  { type: "directory", icon: Users, labelKey: "cardTypes.directory" },
];

export function MainCanvas({
  spaceId,
  page,
  cards,
  editMode,
  matchedCardIds,
  onRenamePage,
  onAddCard,
  onUpdateCard,
  onDuplicateCard,
  onDeleteCard,
  onCommitLayout,
  onOpenLightbox,
}: MainCanvasProps) {
  const { t } = useI18n();
  const { width, containerRef, mounted } = useContainerWidth({
    measureBeforeMount: false,
    initialWidth: 860,
    debounceTimeout: 0,
  });

  const layout = useMemo<Layout>(
    () =>
      cards.map((card) => ({
        i: card.id,
        x: card.x,
        y: card.y,
        w: card.w,
        h: card.h,
        minW: 3,
        minH: 4,
      })),
    [cards],
  );

  const handleLayoutInteractionStop = (nextLayout: Layout) => {
    const patches: CardLayoutPatch[] = nextLayout.map((item) => ({
      id: item.i,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
    }));
    onCommitLayout(patches);
  };

  return (
    <main className="flex-1 min-w-0 h-full rounded-[20px] petal-island flex flex-col overflow-hidden">
      {/* Editorial Page Header + Inset Non-Touching Divider */}
      <div className="shrink-0">
        <div className="px-6 pt-4 pb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {page ? (
              editMode ? (
                <input
                  type="text"
                  value={page.title}
                  onChange={(e) => onRenamePage(page.id, e.target.value)}
                  placeholder={t("canvas.untitledPage")}
                  className="w-full max-w-[460px] bg-transparent text-[22px] font-semibold tracking-[-0.025em] text-[#272127] placeholder:text-[#9A8A92] outline-none"
                />
              ) : (
                <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[#272127] truncate m-0">
                  {page.title || t("canvas.untitledPage")}
                </h1>
              )
            ) : null}
          </div>

          {editMode && (
            <span className="h-6 px-2.5 rounded-full bg-[#FEF1F5] border border-[#F3CCD9] text-[#A83258] text-[11.5px] font-medium inline-flex items-center gap-1.5 shrink-0">
              <Pencil className="w-3 h-3" strokeWidth={1.8} />
              <span>{t("canvas.editBadge")}</span>
            </span>
          )}
        </div>
        <div className="petal-divider mx-6" />
      </div>

      {/* Scrollable 12-Column Free-Placement Bento Surface */}
      <div
        className={`flex-1 petal-scroll px-6 py-4 transition-colors duration-150 ${
          editMode ? "arrange-dot-grid arrange-active" : ""
        }`}
      >
        <div ref={containerRef} className="w-full min-h-full">
          {cards.length === 0 ? (
            <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center px-6">
              <div className="text-[15px] font-semibold text-[#272127]">
                {t("canvas.emptyTitle")}
              </div>
              <div className="mt-1 text-[12.5px] text-[#716770]">
                {t("canvas.emptyActionHint")}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {EMPTY_QUICK_CARDS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => onAddCard(item.type)}
                      className="h-8 px-3 rounded-full bg-[#FFF7F9] hover:bg-[#FEF1F5] border border-[#EBE0E4] text-[12.5px] font-medium text-[#272127] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Icon
                        className="w-3.5 h-3.5 text-[#C2436B]"
                        strokeWidth={1.6}
                      />
                      <span>{t(item.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            mounted && (
              <GridLayout
                width={width}
                layout={layout}
                compactor={noCompactor}
                gridConfig={{
                  cols: 12,
                  rowHeight: 44,
                  margin: [16, 16],
                  containerPadding: [0, 0],
                }}
                dragConfig={{
                  enabled: editMode,
                  handle: ".bento-drag-handle",
                  cancel: ".bento-no-drag",
                  bounded: false,
                }}
                resizeConfig={{
                  enabled: editMode,
                  handles: ["se", "e", "s"],
                }}
                onDragStop={(nextLayout) =>
                  handleLayoutInteractionStop(nextLayout)
                }
                onResizeStop={(nextLayout) =>
                  handleLayoutInteractionStop(nextLayout)
                }
              >
                {cards.map((card) => (
                  <div key={card.id} className="h-full">
                    <BentoCardShell
                      card={card}
                      editMode={editMode}
                      isSearchMatch={matchedCardIds.has(card.id)}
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
                          spaceId={spaceId}
                          pageId={card.pageId}
                          cardId={card.id}
                          data={card.data as MediaCardData}
                          editMode={editMode}
                          onChange={(data) => onUpdateCard(card.id, { data })}
                          onOpenLightbox={onOpenLightbox}
                        />
                      )}
                      {card.type === "directory" && (
                        <DirectoryCard
                          data={card.data as DirectoryCardData}
                          editMode={editMode}
                          onChange={(data) => onUpdateCard(card.id, { data })}
                        />
                      )}
                    </BentoCardShell>
                  </div>
                ))}
              </GridLayout>
            )
          )}
        </div>
      </div>
    </main>
  );
}
