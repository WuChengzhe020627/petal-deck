import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { en } from "@/i18n/en";
import { sampleArtwork } from "@/data/seed";
import { detectHostPlatform, isTauriRuntime } from "./platform";
import { railWidth } from "./railWidth";
import assetTypes from "./assetTypes.json";
import { registerAsset, resetAssetSearch } from "./assetSearch";
import type { ChatHistory } from "./chat";
import type {
  AppConfig,
  AssetRecord,
  FolderRecord,
  CardLayoutPatch,
  CardRecord,
  MediaItem,
  PageRecord,
  SavedChatModel,
  SpaceRecord,
  WorkspaceSnapshot,
} from "@/types/workspace";

const LS_WORKSPACE_KEY = "petaldeck.workspace.v1";

export const acceptedFiles = Object.keys(assetTypes).map((ext) => "." + ext).join(",");
const assetPaths = new Map<string, string>();
let previewApiKey = "";

export function fileType(name: string): string {
  if (/[/\\:\x00-\x1f\x7f-\x9f]/.test(name)) throw new Error("Invalid file name");
  const ext = name.match(/^.+\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  if (!ext || !Object.hasOwn(assetTypes, ext)) throw new Error("Unsupported file type");
  return assetTypes[ext as keyof typeof assetTypes];
}

// Store only localizable reasons and a short suffix. Native I/O errors can
// include absolute paths, and a selection may contain several rejected files.
type MediaFailure = {
  reason: "unsupportedExtension" | "unsupportedFile" | "invalidFile" | "invalidPath" |
    "internalFile" | "browserFull" | "uploadFailed" | "missingTarget";
  extension?: string;
};
export type MediaUpload = "busy" | (MediaFailure & { skipped: number; total: number });

export function mediaFailure(file: File | string, error: unknown): MediaFailure {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return { reason: "browserFull" };
  switch (error instanceof Error ? error.message : error) {
    case "Unsupported file type": {
      const name = typeof file === "string" ? file.trim().replace(/"+$/, "") : file.name;
      const extension = name.match(/\.[a-z0-9]{1,16}$/i)?.[0].toLowerCase();
      return extension ? { reason: "unsupportedExtension", extension } : { reason: "unsupportedFile" };
    }
    case "Invalid file name": return { reason: "invalidFile" };
    case "Expected an absolute path to a regular file": return { reason: "invalidPath" };
    case "Cannot attach application data": return { reason: "internalFile" };
    case "Media insertion target no longer exists": return { reason: "missingTarget" };
    default: return { reason: "uploadFailed" };
  }
}

const DEFAULT_CHAT_MODELS: SavedChatModel[] = [
  {
    id: "preset-gemini-flash",
    displayName: "Gemini 2.5 Flash",
    modelId: "google/gemini-2.5-flash",
  },
  {
    id: "preset-claude-sonnet",
    displayName: "Claude Sonnet 4",
    modelId: "anthropic/claude-sonnet-4",
  },
  {
    id: "preset-gpt-4o-mini",
    displayName: "GPT-4o Mini",
    modelId: "openai/gpt-4o-mini",
  },
];

export const DEFAULT_APP_CONFIG: AppConfig = {
  openrouterApiKey: "",
  llmModel: "google/gemini-2.5-flash",
  chatModels: DEFAULT_CHAT_MODELS,
  activeChatModelId: "preset-gemini-flash",
  embeddingModel: "qwen/qwen3-embedding-8b",
  semanticSearch: false,
  embeddingModelNames: {},
  locale: "en",
  sidebarWidth: railWidth("left"),
  aiPanelWidth: railWidth("right"),
  sidebarCollapsed: false,
  aiPanelCollapsed: true,
  closeBehavior: detectHostPlatform() === "macos" ? "minimize" : "ask",
};

function normalizeConfig(raw?: Partial<AppConfig>): AppConfig {
  const merged = { ...DEFAULT_APP_CONFIG, ...(raw ?? {}) };
  if (merged.locale !== "zh-CN") merged.locale = "en";
  merged.sidebarWidth = railWidth("left", merged.sidebarWidth);
  merged.aiPanelWidth = railWidth("right", merged.aiPanelWidth);
  if (!Array.isArray(merged.chatModels) || merged.chatModels.length === 0) {
    merged.chatModels = DEFAULT_CHAT_MODELS;
  }
  if (
    !merged.activeChatModelId ||
    !merged.chatModels.some((m) => m.id === merged.activeChatModelId)
  ) {
    merged.activeChatModelId = merged.chatModels[0]?.id ?? "";
  }
  const active = merged.chatModels.find(
    (m) => m.id === merged.activeChatModelId,
  );
  if (active) {
    merged.llmModel = active.modelId;
  }
  return merged;
}

type Preview = WorkspaceSnapshot & { chat?: ChatHistory };
export function readLocalSnapshot(): Preview {
  if (typeof window === "undefined") {
    return {
      spaces: [],
      pages: [],
      cards: [],
      assets: [],
      config: DEFAULT_APP_CONFIG,
      dataDir: en.storage.browser,
    };
  }
  const raw = window.localStorage.getItem(LS_WORKSPACE_KEY);
  // Keep the marker and the coordinates in one atomic write. A read or
  // migration error must reach bootstrap instead of reseeding an empty vault.
  const parsed: Partial<Preview> & { gridScale?: number } = raw ? JSON.parse(raw) : {};
  const cards = parsed.cards ?? [];
  const legacy = parsed.gridScale === undefined;
  const snapshot = {
    spaces: parsed.spaces ?? [],
    pages: parsed.pages ?? [],
    cards: legacy
      ? cards.map((card) => ({ ...card, y: card.y * 3, h: card.h * 3 }))
      : cards,
    assets: parsed.assets ?? [],
    chat: parsed.chat,
    config: normalizeConfig({ ...parsed.config, openrouterApiKey: previewApiKey }),
    dataDir: parsed.dataDir ?? en.storage.browser,
  };
  if (raw && legacy) writeLocalSnapshot(snapshot);
  return snapshot;
}

export function writeLocalSnapshot(snapshot: Preview): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LS_WORKSPACE_KEY, JSON.stringify({
    ...snapshot, gridScale: 3, config: { ...snapshot.config, openrouterApiKey: "" },
  }));
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  if (isTauriRuntime()) {
    const snap = await invoke<WorkspaceSnapshot>("load_workspace");
    resetAssetSearch();
    assetPaths.clear();
    for (const asset of snap.assets) {
      assetPaths.set(asset.id, asset.absPath);
      registerAsset(asset);
    }
    return {
      ...snap,
      config: normalizeConfig(snap.config),
    };
  }
  return readLocalSnapshot();
}

export async function seedWorkspace(
  spaces: SpaceRecord[],
  pages: PageRecord[],
  cards: CardRecord[],
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("seed_workspace", { spaces, pages, cards });
    return;
  }
  const snap = readLocalSnapshot();
  const spaceMap = new Map(snap.spaces.map((s) => [s.id, s]));
  const pageMap = new Map(snap.pages.map((p) => [p.id, p]));
  const cardMap = new Map(snap.cards.map((c) => [c.id, c]));
  spaces.forEach((s) => spaceMap.set(s.id, s));
  pages.forEach((p) => pageMap.set(p.id, p));
  cards.forEach((c) => cardMap.set(c.id, c));
  writeLocalSnapshot({
    ...snap,
    spaces: Array.from(spaceMap.values()),
    pages: Array.from(pageMap.values()),
    cards: Array.from(cardMap.values()),
  });
}

export async function upsertSpace(space: SpaceRecord): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("upsert_space", { space });
    return;
  }
  const snap = readLocalSnapshot();
  const previous = snap.spaces.find(s => s.id === space.id);
  const next = snap.spaces.filter((s) => s.id !== space.id);
  next.push(previous ? { ...space, folders: previous.folders } : space);
  next.sort((a, b) => a.orderIndex - b.orderIndex);
  writeLocalSnapshot({ ...snap, spaces: next });
}

export async function deleteSpace(spaceId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("delete_space", { spaceId });
    return;
  }
  const snap = readLocalSnapshot();
  const pageIds = new Set(
    snap.pages.filter((p) => p.spaceId === spaceId).map((p) => p.id),
  );
  writeLocalSnapshot({
    ...snap,
    spaces: snap.spaces.filter((s) => s.id !== spaceId),
    pages: snap.pages.filter((p) => p.spaceId !== spaceId),
    cards: snap.cards.filter((c) => !pageIds.has(c.pageId)),
    assets: snap.assets.filter((a) => a.spaceId !== spaceId),
  });
}

export async function upsertPage(page: PageRecord): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("upsert_page", { page });
    return;
  }
  const snap = readLocalSnapshot();
  const previous = snap.pages.find(p => p.id === page.id);
  const next = snap.pages.filter((p) => p.id !== page.id);
  next.push(previous ? { ...previous, title: page.title, icon: page.icon, updatedAt: page.updatedAt } : page);
  next.sort((a, b) => a.orderIndex - b.orderIndex);
  writeLocalSnapshot({ ...snap, pages: next });
}

export async function organizePages(
  spaceId: string,
  folders: FolderRecord[],
  ordered: PageRecord[],
): Promise<void> {
  const placements = ordered.map(({ id, folderId }) => ({ id, folderId }));
  if (isTauriRuntime()) {
    await invoke("organize_pages", { spaceId, folders, placements });
    return;
  }
  const snap = readLocalSnapshot();
  const order = new Map(placements.map(({ id, folderId }, orderIndex) => [id, { orderIndex, folderId }]));
  const current = snap.pages.filter((page) => page.spaceId === spaceId);
  if (!snap.spaces.some((space) => space.id === spaceId) || current.length !== order.size ||
    order.size !== ordered.length || current.some(({ id }) => !order.has(id))) throw new Error("Stale page order");
  const spaces = snap.spaces.map((space) => space.id === spaceId ? { ...space, folders } : space);
  const pages = snap.pages.map((page) => page.spaceId === spaceId
    ? { ...page, ...order.get(page.id) } : page);
  pages.sort((a, b) => a.orderIndex - b.orderIndex);
  writeLocalSnapshot({ ...snap, spaces, pages });
}

export async function deletePage(pageId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("delete_page", { pageId });
    return;
  }
  const snap = readLocalSnapshot();
  writeLocalSnapshot({
    ...snap,
    pages: snap.pages.filter((p) => p.id !== pageId),
    cards: snap.cards.filter((c) => c.pageId !== pageId),
    assets: snap.assets.filter((a) => a.pageId !== pageId),
  });
}

export async function upsertCard(card: CardRecord): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("upsert_card", { card });
    return;
  }
  const snap = readLocalSnapshot();
  const next = snap.cards.filter((c) => c.id !== card.id);
  next.push(card);
  writeLocalSnapshot({ ...snap, cards: next });
}

export async function updateCardsLayout(
  patches: CardLayoutPatch[],
): Promise<void> {
  if (patches.length === 0) return;
  if (isTauriRuntime()) {
    await invoke("update_cards_layout", { patches });
    return;
  }
  const snap = readLocalSnapshot();
  const patchMap = new Map(patches.map((p) => [p.id, p]));
  const cards = snap.cards.map((c) => {
    const patch = patchMap.get(c.id);
    return patch ? { ...c, ...patch } : c;
  });
  writeLocalSnapshot({ ...snap, cards });
}

export async function deleteCard(cardId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("delete_card", { cardId });
    return;
  }
  const snap = readLocalSnapshot();
  writeLocalSnapshot({
    ...snap,
    cards: snap.cards.filter((c) => c.id !== cardId),
    assets: snap.assets.filter((a) => a.cardId !== cardId),
  });
}

export async function storeMediaFile(params: {
  spaceId: string;
  pageId: string;
  cardId: string;
  beforeItemId?: string;
  file: File | string;
}): Promise<MediaItem> {
  const { spaceId, pageId, cardId, file } = params;
  const mimeType = typeof file === "string" ? "" : fileType(file.name);
  if (isTauriRuntime()) {
    const owner = { spaceId, pageId, cardId, beforeItemId: params.beforeItemId };
    const record = typeof file === "string"
      ? await invoke<AssetRecord>("store_asset_path", { path: file, ...owner })
      : await invoke<AssetRecord>("store_asset", await file.arrayBuffer(), {
          headers: {
            "x-petal-asset": btoa(String.fromCharCode(...new TextEncoder().encode(
              JSON.stringify({ ...owner, originalName: file.name }),
            ))),
          },
        });
    assetPaths.set(record.id, record.absPath);
    registerAsset(record);
    return {
      id: record.id,
      assetId: record.id,
      name: record.originalName,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      relPath: record.relPath,
      absPath: record.absPath,
      createdAt: record.createdAt,
    };
  }

  if (typeof file === "string") throw new Error("Expected a dropped file");
  const base64Data = await readFileAsBase64(file);
  const dataUrl = `data:${mimeType};base64,${base64Data}`;
  return {
    id: crypto.randomUUID(),
    name: file.name,
    mimeType,
    sizeBytes: file.size,
    previewUrl: dataUrl,
    createdAt: Date.now(),
  };
}

export async function saveConfig(config: AppConfig): Promise<AppConfig> {
  const normalized = normalizeConfig(config);
  if (isTauriRuntime()) {
    return invoke<AppConfig>("save_config", { config: normalized });
  }
  const snap = readLocalSnapshot();
  previewApiKey = normalized.openrouterApiKey;
  writeLocalSnapshot({ ...snap, config: normalized });
  return normalized;
}

export async function openDataFolder(dataDir: string): Promise<void> {
  if (isTauriRuntime() && dataDir) {
    await invoke("open_data_folder");
  }
}

export type DocumentStamp = { sizeBytes: number; modified: string };

export async function openVaultFile(item: MediaItem): Promise<DocumentStamp | null> {
  if (isTauriRuntime()) {
    return invoke<DocumentStamp | null>("open_vault_file", { assetId: item.assetId ?? item.id });
  }
  if (!item.previewUrl?.startsWith("data:")) throw new Error("Missing document");
  const link = document.createElement("a");
  link.download = item.name;
  link.href = item.previewUrl;
  link.click();
  return null;
}

export async function hideToTray(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("hide_to_tray");
  }
}

export async function quitApp(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("quit_app");
  }
}

export function resolveMediaSrc(item: MediaItem): string {
  // Refresh built-in illustration previews without rewriting saved cards.
  if (
    !item.absPath &&
    item.previewUrl?.startsWith("data:image/svg+xml;charset=utf-8,")
  ) {
    const sample = sampleArtwork.find(
      (image) =>
        image.id === item.id &&
        image.name === item.name &&
        image.mimeType === item.mimeType,
    );
    if (sample) return sample.previewUrl;
  }
  if (item.previewUrl?.startsWith("data:image/")) return item.previewUrl;
  const path = assetPaths.get(item.assetId ?? item.id);
  if (isTauriRuntime() && path) return convertFileSrc(path);
  return "";
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("File read error"));
    reader.readAsDataURL(file);
  });
}
