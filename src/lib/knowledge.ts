import { invoke } from "@tauri-apps/api/core";
import { findInAsset } from "./assetSearch";
import { lumenRanking } from "./lumenTerms";
import { limitText } from "./limitText";
import { cardFields } from "./workspaceSearch";
import { isTauriRuntime } from "./platform";
import assetTypes from "./assetTypes.json";
import { fileType } from "./storage";
import type { AppConfig, CardRecord, MediaCardData, MediaItem, PageRecord } from "@/types/workspace";
import type { Citation, Hit } from "./chat";
import type { LumenWork } from "./lumen.worker";

function work<T>(data: LumenWork, signal: AbortSignal) {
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
    try { worker.postMessage(data); }
    catch { cancel(); }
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
const fileIssues = ["fileType", "noText", "tooLarge", "desktopOnly", "fileCount", "fileReadFailed"] as const;
export type FileIssue = typeof fileIssues[number];

export function attachmentIssue(error: unknown): FileIssue | undefined {
  // Local extraction and the vault's text revision use different error names.
  if (error === "No text" || error === "Missing attachment text") return "noText";
  return fileIssues.find(issue => issue === error);
}

function attachmentKind(extension: string, type: string) {
  if (["image/png", "image/jpeg", "image/webp", "image/gif"].includes(type)) return "image";
  if (type.startsWith("text/") || type === "application/json") return "plain";
  if (["pdf", "docx", "xlsx"].includes(extension)) return "document";
}

// The vault can also store formats that Lumen cannot read. Keep the native
// filter small while applying exactly the same checks to files, drops and paste.
export const acceptedAttachments = Object.entries(assetTypes)
  .filter(([extension, type]) => attachmentKind(extension, type))
  .map(([extension]) => "." + extension)
  .join(",");

// The native command accepts only a count. It returns actual selected file
// names and prepared bodies, never a path that another request could reopen.
export async function pickLumenFiles(remaining: number): Promise<Attachment[]> {
  const data = await invoke<ArrayBuffer>("pick_lumen_files", { remaining });
  const frame = new DataView(data);
  let offset = 0;
  const next = () => {
    const length = frame.getUint32(offset, true);
    offset += 4;
    if (!length || length > frame.byteLength - offset) throw "pickerFailed";
    const part = new Uint8Array(data, offset, length);
    offset += length;
    return part;
  };
  const files: Attachment[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  while (offset < frame.byteLength) {
    if (files.length >= remaining) throw "fileCount";
    const name = decoder.decode(next());
    const type = fileType(name);
    const kind = attachmentKind(name.split(".").pop()!.toLowerCase(), type);
    if (!kind) throw "fileType";
    const image = kind === "image";
    const bytes = next();
    if (bytes.length > (image ? 5 : 32) * 1024 ** 2) throw "tooLarge";
    files.push({ name, image, file: new Blob([bytes], { type: image ? type : "text/plain" }) });
  }
  return files;
}

export async function readAttachment(source: File | MediaItem, cardId?: string): Promise<Attachment> {
  const { name } = source;
  let type;
  try {
    type = fileType(name);
  } catch {
    throw "fileType";
  }
  const extension = name.split(".").pop()!.toLowerCase();
  const kind = attachmentKind(extension, type);
  if (!kind) throw "fileType";
  const image = kind === "image";
  const plain = kind === "plain";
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
        headers: { "x-petal-extension": extension },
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
  if (!file.size) throw image ? "fileReadFailed" : "noText";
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
    reader.onerror = () => reject("fileReadFailed");
    reader.readAsDataURL(attachment.file);
  });
}

type Chunk = { id: string; content: string };

// A render or the start of a question can replace the polling loop while a
// paid batch is in flight. Share that one batch across both callers. Only a
// scope/consent change should interrupt an already submitted batch. SQLite
// still checks generation, model and each live passage before writing.
export class EmbeddingBatches {
  private active?: {
    task: AbortController;
    result: ReturnType<typeof indexBatch>;
    observers: Set<() => void>;
    submitted?: string[];
    pageId: string | null;
    model: string;
    key: string;
  };

  cancel() {
    this.active?.task.abort();
    this.active = undefined;
  }

  async run(config: AppConfig, pageId: string | null, signal: AbortSignal, started: () => void) {
    signal.throwIfAborted();
    const model = config.embeddingModel;
    const key = config.openrouterApiKey.trim();
    const current = this.active;
    if (current && (current.pageId !== pageId || current.model !== model || current.key !== key)) this.cancel();
    if (!this.active) {
      const task = new AbortController();
      const observers = new Set<() => void>();
      const result = indexBatch(config, pageId, task.signal, ids => {
        if (this.active?.task !== task) return;
        this.active.submitted = ids;
        for (const notify of observers) notify();
      }).finally(() => {
        if (this.active?.task === task) this.active = undefined;
      });
      this.active = { task, result, observers, model, key, pageId };
    }
    const batch = this.active;
    batch.observers.add(started);
    if (batch.submitted) started();
    // Stop must release the composer immediately, even when another caller
    // owns the worker. Before submission, losing the last observer cancels it.
    let detach: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      const abort = () => {
        batch.observers.delete(started);
        if (batch === this.active && !batch.submitted && !batch.observers.size) this.cancel();
        reject(signal.reason);
      };
      signal.addEventListener("abort", abort, { once: true });
      detach = () => signal.removeEventListener("abort", abort);
    });
    try {
      const progress = await Promise.race([batch.result, cancelled]);
      if (progress !== "stalled" || current !== batch || !batch.submitted) return progress;

      // A later save can join an older request after replacing every passage
      // in it. SQLite then writes zero rows. Resume only if the local queue
      // has moved on to disjoint IDs in the same index generation.
      signal.throwIfAborted();
      const pending = await invoke<Chunk[]>("pending_chunks", { pageId, model });
      signal.throwIfAborted();
      if (!pending.length) return "complete";
      const previous = batch.submitted;
      const generation = previous[0].match(/^\d+:/)?.[0];
      return generation && pending.every(row => row.id.startsWith(generation) && !previous.includes(row.id))
        ? "advanced" : "stalled";
    } finally {
      detach!();
      batch.observers.delete(started);
    }
  }
}

// No SQLite transaction spans a provider request.
async function indexBatch(
  config: AppConfig,
  pageId: string | null,
  signal: AbortSignal,
  started: (ids: string[]) => void,
) {
  signal.throwIfAborted();
  const key = config.openrouterApiKey.trim();
  const model = config.embeddingModel;
  const rows = await invoke<Chunk[]>("pending_chunks", { pageId, model });
  signal.throwIfAborted();
  if (!rows.length) return "complete";
  const ids = rows.map(r => r.id);
  started(ids);
  const payload = await work<ArrayBuffer>(
    {
      kind: "embed",
      model,
      key,
      ids,
      input: rows.map((r) => redact(r.content, key)),
    },
    signal,
  );
  signal.throwIfAborted();
  const written = await invoke<number>("store_embeddings", payload);
  signal.throwIfAborted();
  // A rejected batch must never start an unbounded paid retry loop.
  return written > 0 ? "advanced" : "stalled";
}

interface Retrieval {
  hits: Hit[];
  fallback: boolean;
  partial: boolean;
}

export async function pageOverview(
  page: PageRecord, cards: CardRecord[], locale: AppConfig["locale"],
): Promise<Retrieval> {
  if (isTauriRuntime()) return {
    hits: await invoke<Hit[]>("page_overview", { pageId: page.id }),
    partial: false, fallback: false,
  };
  const hits: Hit[] = [];
  const ordered = cards.filter(c => c.pageId === page.id)
    .sort((a, b) => a.y - b.y || a.x - b.x || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  for (const card of ordered) {
    const fields = cardFields(card, locale).map(f => f.value);
    if (card.showTitle) fields.unshift(card.title);
    const content = limitText(fields.filter(Boolean).join("\n").trim(), 1000);
    if (!content) continue;
    hits.push({
      spaceId: page.spaceId, pageId: page.id, cardId: card.id, id: card.id,
      assetId: null, content,
    });
    if (hits.length === 8) break;
  }
  return { hits, partial: false, fallback: false };
}

export async function retrieve(
  query: string,
  pageId: string | null,
  config: AppConfig,
  cards: CardRecord[],
  pages: PageRecord[],
  signal: AbortSignal,
  nextBatch: () => ReturnType<EmbeddingBatches["run"]> | undefined,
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
        nextBatch(),
      ]);
      if (queryVector.status === "fulfilled" && batch.status === "fulfilled") {
        // Allow one more batch for a page. Never put a whole vault rebuild
        // on the critical path of a single user question.
        if (pageId && batch.value === "advanced") await nextBatch();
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
        hit: { ...base, content: limitText(content, 1200, start), id: card.id, assetId: null },
        matches,
        title: card.title.toLowerCase(),
      });
    }
    if (card.type === "media") {
      for (const item of (card.data as MediaCardData).items) {
        const found = await findInAsset(item, ranking.pattern, 0, signal);
        if (found) {
          const assetId = item.assetId ?? item.id;
          results.push({
            hit: { ...base, content: limitText(found.text, found.text.length), id: assetId, assetId },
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

// Layout, tint and showTitle replace the card, but preserve its immutable
// data object. An edit immediately loses that proof, even before SaveQueue
// has persisted it. Bind an attachment to just its own record.
function evidence(card: CardRecord, assetId: string | null) {
  if (assetId === null) return card.data;
  if (card.type === "media") return (card.data as MediaCardData).items
    .find(item => (item.assetId ?? item.id) === assetId);
}

// The vault resolves these at load time. Restoring on another machine must
// not change the identity of the cited record or expose paths to the worker.
function portableItem({ absPath: _abs, relPath: _rel, ...item }: MediaItem) {
  return item;
}

function portableEvidence(card: CardRecord, body: object) {
  if (card.type !== "media") return body;
  if (body !== card.data) return portableItem(body as MediaItem);
  return { ...body, items: (body as MediaCardData).items.map(portableItem) };
}

type Version = { title: string; type: string; createdAt: number; hash: string };
const versions = new WeakMap<object, Map<string, Version>>();

function version(card: CardRecord, body: object) {
  const saved = versions.get(body)?.get(card.id);
  if (saved?.title === card.title && saved.type === card.type && saved.createdAt === card.createdAt) return saved.hash;
}

export function prepareVersions(sources: Citation[], cards: CardRecord[], signal: AbortSignal) {
  if (!sources.length) return;
  const lookup = sources.length > 8 ? new Map(cards.map(card => [card.id, card])) : undefined;
  const pending = new Map<string, { card: CardRecord; body: object }>();
  for (const hit of sources) {
    const card = lookup ? lookup.get(hit.cardId) : cards.find(c => c.id === hit.cardId);
    const body = card && evidence(card, hit.assetId);
    if (card && body && !version(card, body)) pending.set(JSON.stringify([card.id, hit.assetId]), { card, body });
  }
  if (!pending.size) return;
  const rows = [...pending.values()];
  return (async () => {
    for (let index = 0; index < rows.length; index += 12) {
      const batch = rows.slice(index, index + 12);
      const input = batch.map(({ card, body }) => [card.id, card.type, card.createdAt, card.title, portableEvidence(card, body)]);
      const hashes = await work<string[]>({ kind: "versions", input }, signal);
      signal.throwIfAborted();
      batch.forEach(({ card, body }, i) => {
        const records = versions.get(body) ?? new Map<string, Version>();
        records.set(card.id, { title: card.title, type: card.type, createdAt: card.createdAt, hash: hashes[i] });
        versions.set(body, records);
      });
    }
  })();
}

export function contentVersion(card: CardRecord, assetId: string | null) {
  const body = evidence(card, assetId);
  return body && version(card, body);
}

export function sourceCard(hit: Citation, cards: CardRecord[], pages: PageRecord[]) {
  const card = cards.find(c => c.id === hit.cardId && c.pageId === hit.pageId);
  if (!card || !pages.some(p => p.id === hit.pageId && p.spaceId === hit.spaceId)) return;
  const body = evidence(card, hit.assetId);
  if (!body) return;
  const current = hit.contentVersion ? version(card, body) === hit.contentVersion : card.updatedAt === hit.revision;
  if (current) return card;
}

export async function verifiedSources(sources: Citation[]) {
  if (!isTauriRuntime()) return sources.filter(s => s.id === (s.assetId ?? s.cardId));
  const ids = [...new Set(sources.map(s => s.id).filter(Boolean))];
  if (!ids.length) return [];
  const owners = await invoke<Omit<Hit, "content">[]>("valid_chunks", { ids });
  const valid = new Map(owners.map(owner => [owner.id, owner]));
  return sources.filter(s => {
    const owner = valid.get(s.id);
    return owner && owner.spaceId === s.spaceId && owner.pageId === s.pageId &&
      owner.cardId === s.cardId && owner.assetId === s.assetId;
  });
}
