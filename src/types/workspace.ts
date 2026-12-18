export type HexColor = `#${string}`;
export type CardTint = "white" | "rose" | "cream" | "lilac" | "sage" | HexColor;

export type CardType = "note" | "table" | "media" | "directory";

export type PageTemplateId = "blank" | "architecture" | "comparison" | "research";

export type PresetAccent = "rose" | "plum" | "amber" | "sage";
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

export interface SpaceRecord {
  id: string;
  name: string;
  icon: string;
  accent: SpaceAccent | string;
  orderIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface PageRecord {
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
}

export interface TableRowItem {
  id: string;
  cells: Record<string, string>;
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
  label: string;
  primary: string;
  secondary?: string;
  tag?: string;
}

export interface DirectoryCardData {
  entries: DirectoryEntry[];
}

export type CardDataPayload =
  | NoteCardData
  | TableCardData
  | MediaCardData
  | DirectoryCardData;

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
  extractedText: string;
  sizeBytes: number;
  createdAt: number;
}

export interface AppConfig {
  openrouterApiKey: string;
  llmModel: string;
  chatModels: SavedChatModel[];
  activeChatModelId: string;
  embeddingModel: string;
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
