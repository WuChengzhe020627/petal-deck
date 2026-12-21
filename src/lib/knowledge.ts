import { invoke } from "@tauri-apps/api/core";
import { findInAsset } from "./assetSearch";
import { lumenRanking } from "./lumenTerms";
import { cardFields } from "./workspaceSearch";
import { isTauriRuntime } from "./platform";
import { fileType } from "./storage";
import type { AppConfig, CardRecord, MediaCardData, MediaItem, PageRecord } from "@/types/workspace";
import type { Citation, Hit } from "./chat";
import type { EmbeddingRequest, ExcerptsRequest } from "./lumen.worker";

function work<T>(data: EmbeddingRequest | ExcerptsRequest, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./lumen.worker.ts", import.meta.url), { type: "module" });
    const finish = () => {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      finish();
      reject(new Error());
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = cancel;
    worker.onmessage = ({ data }) => {
      finish();
      if (data.failed) reject(new Error());
      else resolve(data.result);
    };
    worker.postMessage(data);
  });
}

export function redact(text: string, key: string) {
  return key ? text.replaceAll(key, "[…]") : text;
}

export type Attachment = {
  name: string;
  file: Blob;
  image: boolean;
  cardId?: string;
  assetId?: string;
  revision?: string;
};
export type FileIssue = "fileType" | "noText" | "tooLarge" | "desktopOnly" | "fileCount";

export async function readAttachment(source: File | MediaItem, cardId?: string): Promise<Attachment> {
  const { name } = source;
  let type;
  try {
    type = fileType(name);
  } catch {
    throw "fileType";
  }
  const image = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(type);
  const plain = type.startsWith("text/") || type === "application/json";
  if (!plain && !image && !/\.(pdf|docx|xlsx)$/i.test(name)) throw "fileType";
  if ((source instanceof File ? source.size : source.sizeBytes) > (image ? 5 : 128) * 1024 ** 2)
    throw "tooLarge";
  let file: Blob;
  let assetId: string | undefined;
  let revision: string | undefined;
  if (source instanceof File) {
    if (image || (plain && !isTauriRuntime())) file = source.slice(0, source.size, type);
    else {
      if (!isTauriRuntime()) throw "desktopOnly";
      const body = await invoke<ArrayBuffer>("extract_document", await source.arrayBuffer(), {
        headers: { "x-petal-extension": name.split(".").pop()!.toLowerCase() },
      });
      file = new Blob([body]);
    }
  } else {
    assetId = source.assetId ?? source.id;
    if (image) throw "fileType";
    if (isTauriRuntime()) {
      revision = await invoke<string>("asset_revision", { cardId, assetId });
      file = new Blob([await invoke<ArrayBuffer>("load_asset_text", { assetId })]);
    } else {
      if (!plain || !source.previewUrl?.startsWith("data:")) throw "desktopOnly";
      file = await (await fetch(source.previewUrl)).blob();
    }
  }
  if (!file.size) throw "noText";
  return { name, file, image, cardId, assetId, revision };
}

export async function readMaterial(attachment: Attachment, query: string, signal: AbortSignal) {
  if (!attachment.image) {
    const text = await work<string | null>({ kind: "excerpts", file: attachment.file, query }, signal);
    if (!text) throw "noText";
    return { name: attachment.name, text };
  }
  return new Promise<{ image: string }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ image: String(reader.result) });
    reader.onerror = () => reject("noText");
    reader.readAsDataURL(attachment.file);
  });
}

type Chunk = { id: string; content: string };

// No SQLite transaction spans a provider request.
export async function indexBatch(
  config: AppConfig,
  pageId: string | null,
  signal: AbortSignal,
  started: () => void,
) {
  signal.throwIfAborted();
  const key = config.openrouterApiKey.trim();
  const model = config.embeddingModel;
  const rows = await invoke<Chunk[]>("pending_chunks", { pageId, model });
  signal.throwIfAborted();
  if (!rows.length) return 0;
  started();
  const payload = await work<ArrayBuffer>(
    {
      kind: "embed",
      model,
      key,
      ids: rows.map((r) => r.id),
      input: rows.map((r) => redact(r.content, key)),
    },
    signal,
  );
  signal.throwIfAborted();
  await invoke("store_embeddings", payload);
  return rows.length;
}

interface Retrieval {
  hits: Hit[];
  fallback: boolean;
  partial: boolean;
}

export async function retrieve(
  query: string,
  pageId: string | null,
  config: AppConfig,
  cards: CardRecord[],
  pages: PageRecord[],
  signal: AbortSignal,
  started: () => void,
): Promise<Retrieval> {
  if (!isTauriRuntime())
    return {
      hits: await previewSearch(query, pageId, cards, pages, signal),
      fallback: false,
      partial: false,
    };
  let vector: number[] = [];
  let fallback = false;
  const model = config.embeddingModel;
  if (config.semanticSearch && model) {
    try {
      // Qwen3 Embedding expects the retrieval task on the query side only.
      const question = /^qwen\/qwen3-embedding-/i.test(model)
        ? "Instruct: Retrieve workspace passages that answer the user's question.\nQuery: " + query
        : query;
      const [queryVector, batch] = await Promise.allSettled([
        work<number[]>(
          { kind: "embed", key: config.openrouterApiKey.trim(), model, input: [question] },
          signal,
        ),
        indexBatch(config, pageId, signal, started),
      ]);
      if (queryVector.status === "fulfilled" && batch.status === "fulfilled") {
        // Allow one more batch for a page. Never put a whole vault rebuild
        // on the critical path of a single user question.
        if (pageId && batch.value) await indexBatch(config, pageId, signal, started);
        vector = queryVector.value;
      } else fallback = true;
    } catch {
      fallback = true;
    }
  }
  signal.throwIfAborted();
  const result = await invoke<Retrieval>("retrieve", { query, pageId, model, vector });
  return { ...result, fallback: fallback || result.fallback };
}

// Browser preview has no SQLite. Rank only visible fields and worker-provided
// snippets, never card JSON, asset paths, preview URLs or arbitrary metadata.
async function previewSearch(
  query: string,
  pageId: string | null,
  cards: CardRecord[],
  pages: PageRecord[],
  signal: AbortSignal,
) {
  const ranking = lumenRanking(query);
  const results: { hit: Hit; matches: string[]; title: string }[] = [];
  for (const card of cards) {
    signal.throwIfAborted();
    if (pageId && card.pageId !== pageId) continue;
    const page = pages.find((p) => p.id === card.pageId);
    if (!page) continue;
    const base = { spaceId: page.spaceId, pageId: card.pageId, cardId: card.id };
    const content = [card.title, ...cardFields(card).map((f) => f.value)].join("\n");
    const lower = content.toLowerCase();
    const matches = ranking.collect(lower);
    if (matches.length) {
      const start = Math.max(0, lower.indexOf(matches[0]) - 240);
      results.push({
        hit: { ...base, content: content.slice(start, start + 1200), id: card.id, assetId: null },
        matches,
        title: card.title.toLowerCase(),
      });
    }
    if (card.type === "media") {
      for (const item of (card.data as MediaCardData).items) {
        const found = await findInAsset(item, ranking.pattern, 0, signal);
        if (found) {
          results.push({
            hit: { ...base, content: found.text, id: item.id, assetId: item.id },
            matches: ranking.collect(found.text.toLowerCase()),
            title: item.name.toLowerCase(),
          });
        }
      }
    }
  }
  return results
    .map(({ hit, matches, title }) => ({ hit, score: ranking.score(matches, title) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ hit }) => hit);
}

export function sourceCard(hit: Citation, cards: CardRecord[], pages: PageRecord[]) {
  const card = cards.find((c) => c.id === hit.cardId && c.pageId === hit.pageId);
  if (
    !card ||
    card.updatedAt !== hit.revision ||
    !pages.some((p) => p.id === hit.pageId && p.spaceId === hit.spaceId)
  )
    return;
  if (
    hit.assetId &&
    (card.type !== "media" ||
      !(card.data as MediaCardData).items.some((item) => (item.assetId ?? item.id) === hit.assetId))
  )
    return;
  return card;
}

export async function verifiedSources(sources: Citation[]) {
  if (!isTauriRuntime()) return sources;
  const ids = sources.map((s) => s.id).filter(Boolean);
  const valid = new Set(ids.length ? await invoke<string[]>("valid_chunks", { ids }) : []);
  return sources.filter((source) => valid.has(source.id));
}
