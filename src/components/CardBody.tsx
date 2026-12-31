import { lazy, Suspense } from "react";
import { useI18n } from "@/i18n";
import type { AssetSnippet } from "@/lib/assetSearch";
import type { MediaUpload } from "@/lib/storage";
import type { OpenDocuments } from "@/hooks/useOpenDocuments";
import type {
  AccordionCardData, BookmarkCardData, CardRecord, DirectoryCardData, FlowchartCardData,
  MediaCardData, MediaItem, MetricCardData, NoteCardData, TableCardData, TimelineCardData,
} from "@/types/workspace";
import { AccordionCard } from "./cards/AccordionCard";
import { BookmarkCard } from "./cards/BookmarkCard";
import { DirectoryCard } from "./cards/DirectoryCard";
import { MediaCard } from "./cards/MediaCard";
import { MetricCard } from "./cards/MetricCard";
import { NoteCard, NotePreview } from "./cards/NoteCard";
import { TableCard } from "./cards/TableCard";
import { TimelineCard } from "./cards/TimelineCard";

const FlowchartCard = lazy(async () => ({
  default: (await import("./cards/FlowchartCard")).FlowchartCard,
}));

export interface CanvasActions {
  documents: OpenDocuments;
  onUpdateCard: (cardId: string, patch: Partial<CardRecord>) => void;
  onUpload: (cardId: string, files: (File | string)[], beforeItemId?: string) => void;
  onDismissUpload: (cardId: string) => void;
  onOpenLightbox: (images: MediaItem[], index: number) => void;
}

type BodyProps = { card: CardRecord } & ({ preview: true } | (CanvasActions & {
  preview?: false;
  editMode: boolean;
  findQuery: string;
  fileMatches?: Map<string, AssetSnippet>;
  upload?: MediaUpload;
}));

// Preview shares the destination readers, but cannot receive write callbacks,
// install a file drop target, or mount a live editor.
export function CardBody(props: BodyProps) {
  const { t } = useI18n();
  const { id, data, type } = props.card;
  const shared = {
    editMode: !props.preview && props.editMode,
    findQuery: props.preview ? "" : props.findQuery,
    onChange: (data: CardRecord["data"]) => {
      if (!props.preview) props.onUpdateCard(id, { data });
    },
  };
  switch (type) {
    case "note": return props.preview ? (
      <div className="h-full petal-scroll pr-1">
        <NotePreview html={(data as NoteCardData).html} />
      </div>
    ) : <NoteCard data={data as NoteCardData} {...shared} />;
    case "media": return props.preview ? (
      <div className="h-full grid place-items-center text-(--ink-muted) text-[13px]">{t("mediaCard.emptyVault")}</div>
    ) : (
      <MediaCard data={data as MediaCardData} {...shared} fileActions={props.documents}
        fileMatches={props.fileMatches} upload={props.upload}
        onUpload={(files, before) => props.onUpload(id, files, before)}
        onDismissUpload={() => props.onDismissUpload(id)}
        onOpenLightbox={props.onOpenLightbox} />
    );
    case "table": return <TableCard data={data as TableCardData} {...shared} />;
    case "metric": return <MetricCard data={data as MetricCardData} {...shared} />;
    case "timeline": return <TimelineCard data={data as TimelineCardData} {...shared} />;
    case "directory": return <DirectoryCard data={data as DirectoryCardData} {...shared} />;
    case "bookmark": return <BookmarkCard data={data as BookmarkCardData} {...shared} />;
    case "accordion": return <AccordionCard data={data as AccordionCardData} {...shared} />;
    case "flowchart": return (
      <Suspense fallback={null}>
        <FlowchartCard data={data as FlowchartCardData} {...shared} />
      </Suspense>
    );
  }
}
