export type HexColor = `#${string}`;
export type PresetTint = "white" | "rose" | "sakura" | "peony" | "camellia";
export type CardTint = PresetTint | "cream" | "lilac" | "sage" | HexColor;

export type CardType =
  | "note"
  | "table"
  | "media"
  | "directory"
  | "flowchart"
  | "timeline"
  | "accordion"
  | "metric"
  | "bookmark";

export type PageTemplateId = "blank" | "architecture" | "comparison" | "research";

export type PresetAccent = "petal" | "coral" | "rose" | "berry";
export type SpaceAccent = PresetAccent | HexColor;

export type CloseBehavior = "ask" | "minimize" | "quit";

export interface SavedChatModel {
  id: string;
  displayName: string;
  modelId: string;
}

export interface OpenRouterModelOption {
  id: string;
  name: string;
  contextLength?: number;
}

export interface FolderRecord {
  id: string;
  name: string;
  parentId?: string;
}

export interface SpaceRecord {
  folders?: FolderRecord[];
  id: string;
  name: string;
  icon: string;
  accent: SpaceAccent | string;
  orderIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface PageRecord {
  folderId?: string;
  id: string;
  spaceId: string;
  title: string;
  icon: string;
  orderIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface NoteCardData {
  html: string;
}

export type TableColumnKind = "text" | "status" | "mono";

export type TableStatusValue =
  | "Active"
  | "Ready"
  | "Complete"
  | "In Review"
  | "Planned"
  | "Paused";

export interface TableColumnDef {
  id: string;
  label: string;
  kind: TableColumnKind;
  /** Omit to keep this column responsive to the card width. */
  width?: number;
  /** Omit for the localized status presets. Custom labels are user content. */
  options?: string[];
  /** Only original status labels follow the app language. */
  presetLabels?: TableStatusValue[];
  showDots?: boolean;
  /** The palette index follows its option when the label changes. */
  dotTones?: number[];
}

export interface TableRowItem {
  id: string;
  cells: Record<string, string>;
  /** Consecutive rows sharing a key in the same column form one visual cell. */
  mergeKeys?: Record<string, string>;
}

export interface TableCardData {
  columns: TableColumnDef[];
  rows: TableRowItem[];
}

export interface MediaItem {
  id: string;
  assetId?: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  relPath?: string;
  absPath?: string;
  previewUrl?: string;
  createdAt: number;
}

export interface MediaCardData {
  items: MediaItem[];
}

export interface DirectoryEntry {
  id: string;
  label?: string;
  primary: string;
  secondary?: string;
  tag?: string;
}

export interface DirectoryCardData {
  entries: DirectoryEntry[];
}

// Store only document data. React Flow's viewport, measured sizes and selection
// belong to the current view, as do disclosure and filter choices below.
export interface FlowNode {
  id: string;
  x: number;
  y: number;
  label: string;
  tint: CardTint;
  // User preferences in diagram coordinates. Text can exceed the minimum height.
  width?: number;
  height?: number;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  bidirectional: boolean;
  dashed: boolean;
}

export interface FlowchartCardData {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  detail: string;
}

export interface TimelineCardData {
  events: TimelineEvent[];
}

export interface HandbookEntry {
  id: string;
  category: string;
  title: string;
  detail: string;
  source: string;
}

export interface AccordionCardData {
  entries: HandbookEntry[];
}

export interface MetricFields {
  value: string;
  label: string;
  caption: string;
  citation: string;
}

export interface BookmarkFields {
  url: string;
  title: string;
  note: string;
}

// Reordering must not turn a nested record into a different root record.
// Old cards omit primaryIndex and keep their original item at position zero.
export type TileData<T> = T & {
  primaryIndex?: number;
  additional?: (T & { id: string })[];
};
export type BookmarkEntry = BookmarkFields & { id: string };
export type MetricEntry = MetricFields & { id: string };
export type BookmarkCardData = TileData<BookmarkFields>;
export type MetricCardData = TileData<MetricFields>;

export type CardDataPayload =
  | NoteCardData
  | TableCardData
  | MediaCardData
  | DirectoryCardData
  | FlowchartCardData
  | TimelineCardData
  | AccordionCardData
  | MetricCardData
  | BookmarkCardData;

export interface CardRecord {
  id: string;
  pageId: string;
  type: CardType;
  title: string;
  showTitle: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  tint: CardTint;
  data: CardDataPayload;
  createdAt: number;
  updatedAt: number;
}

export interface CardLayoutPatch {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AssetRecord {
  id: string;
  spaceId: string;
  pageId: string;
  cardId: string;
  originalName: string;
  mimeType: string;
  relPath: string;
  absPath: string;
  hasText: boolean;
  sizeBytes: number;
  createdAt: number;
}

export interface AppConfig {
  openrouterApiKey: string;
  llmModel: string;
  chatModels: SavedChatModel[];
  activeChatModelId: string;
  embeddingModel: string;
  semanticSearch: boolean;
  embeddingModelNames: Record<string, string>;
  locale: string;
  sidebarWidth: number;
  aiPanelWidth: number;
  sidebarCollapsed: boolean;
  aiPanelCollapsed: boolean;
  closeBehavior: CloseBehavior;
}

export interface WorkspaceSnapshot {
  spaces: SpaceRecord[];
  pages: PageRecord[];
  cards: CardRecord[];
  assets: AssetRecord[];
  config: AppConfig;
  dataDir: string;
}
