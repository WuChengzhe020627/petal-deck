import { invoke } from "@tauri-apps/api/core";
import type { AssetRecord, MediaItem } from "@/types/workspace";
import { isTauriRuntime } from "./platform";

export interface AssetQuery {
  id: string;
  term: string | RegExp;
  words?: string[];
  index: number;
  source?: ArrayBuffer | string;
}

export interface AssetSnippet {
  text: string;
  count: number;
  term?: string;
  words?: Map<string, AssetSnippet>;
  marks: number[];
  selected: number;
  leading: boolean;
  trailing: boolean;
}

const searchable = new Set<string>();
const revisions = new Map<string, number>();
let worker: Worker | undefined;
let cancel: (() => void) | undefined;
let generation = 0;
let queue = Promise.resolve();

export function registerAsset(asset: AssetRecord) {
  if (asset.hasText) searchable.add(asset.id);
}

// Change the worker cache key for just this document. Any old result still
// in flight belongs to the previous immutable card list, never the new one.
export function reviseAsset(id: string, hasText: boolean) {
  revisions.set(id, (revisions.get(id) ?? 0) + 1);
  if (hasText) searchable.add(id);
  else searchable.delete(id);
}

// Reindex and restore can replace the contents without changing any IDs.
export function resetAssetSearch() {
  generation++;
  searchable.clear();
  revisions.clear();
  cancel?.();
  worker?.terminate();
  worker = undefined;
  queue = Promise.resolve();
}

function request(query: AssetQuery) {
  return new Promise<AssetSnippet | null | "missing">((resolve) => {
    worker ??= new Worker(new URL("./assetSearch.worker.ts", import.meta.url), { type: "module" });
    const finish = (result: AssetSnippet | null | "missing") => {
      cancel = undefined;
      resolve(result);
    };
    cancel = () => finish(null);
    worker.onmessage = (event) => finish(event.data);
    worker.onerror = () => {
      worker?.terminate();
      worker = undefined;
      finish(null);
    };
    worker.postMessage(query, query.source instanceof ArrayBuffer ? [query.source] : []);
  });
}

// One in-flight body at a time, even for a card with many large attachments.
// A duplicate card or a new search term reuses the worker's decoded copy.
export function findInAsset(
  item: MediaItem, term: string | RegExp, index = 0, signal?: AbortSignal, words?: string[],
) {
  const id = item.assetId ?? item.id;
  const native = isTauriRuntime();
  const previewText = item.mimeType.startsWith("text/") || /\.(md|txt|csv|tsv|json)$/i.test(item.name);
  if (native ? !searchable.has(id) : !previewText || !item.previewUrl?.includes(";base64,")) {
    return Promise.resolve(null);
  }
  const version = generation;
  const revision = revisions.get(id) ?? 0;
  const task = queue.then(async () => {
    if (version !== generation || signal?.aborted) return null;
    const query = { id: JSON.stringify([id, revision]), term: typeof term === "string" ? term.toLowerCase() : term, index, words };
    const cached = await request(query);
    if (cached !== "missing") return cached;
    if (version !== generation || signal?.aborted) return null;
    const source = native
      ? await invoke<ArrayBuffer>("load_asset_text", { assetId: id })
      : item.previewUrl;
    if (version !== generation || source === undefined) return null;
    const hit = await request({ ...query, source });
    return hit === "missing" ? null : hit;
  }).catch(() => null);
  queue = task.then(() => {});
  return task;
}
