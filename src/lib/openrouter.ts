import type { OpenRouterModelOption } from "@/types/workspace";

export const CURATED_CHAT_MODELS: OpenRouterModelOption[] = [
  { id: "google/gemini-2.5-flash", name: "Google: Gemini 2.5 Flash" },
  { id: "google/gemini-2.5-pro", name: "Google: Gemini 2.5 Pro" },
  { id: "anthropic/claude-sonnet-4", name: "Anthropic: Claude Sonnet 4" },
  { id: "anthropic/claude-3.5-haiku", name: "Anthropic: Claude 3.5 Haiku" },
  { id: "openai/gpt-4o-mini", name: "OpenAI: GPT-4o Mini" },
  { id: "openai/gpt-4.1", name: "OpenAI: GPT-4.1" },
  { id: "deepseek/deepseek-chat-v3-0324", name: "DeepSeek: V3" },
];

export const CURATED_EMBEDDING_MODELS: OpenRouterModelOption[] = [
  { id: "openai/text-embedding-3-small", name: "OpenAI: Text Embedding 3 Small" },
  { id: "openai/text-embedding-3-large", name: "OpenAI: Text Embedding 3 Large" },
  { id: "qwen/qwen3-embedding-8b", name: "Qwen: Qwen3 Embedding 8B" },
  { id: "cohere/embed-multilingual-v3.0", name: "Cohere: Embed Multilingual v3" },
  { id: "cohere/embed-english-v3.0", name: "Cohere: Embed English v3" },
];

// Older configs and custom IDs may have no catalog name available offline.
export function embeddingModelName(id: string): string {
  return (
    CURATED_EMBEDDING_MODELS.find((model) => model.id === id)?.name ??
    (id.split("/").pop() || id)
      .replace(/[-_]+/g, " ")
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
  );
}

// Keep credentials out of redirects, referrers and caches on all routes,
// including worker requests. The price check is a public, headerless GET.
const transport = {
  credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
} as const;
const base = "https://openrouter.ai/api/v1/";

export function routerGet(path: "key" | "models" | "embeddings/models", signal: AbortSignal, key?: string) {
  signal.throwIfAborted();
  return fetch(base + path, {
    ...transport, signal, headers: key?.trim() ? { Authorization: "Bearer " + key.trim() } : undefined,
  });
}

export function routerPost(path: "chat/completions" | "embeddings", signal: AbortSignal, key: string, body: unknown) {
  signal.throwIfAborted();
  if (!key.trim()) throw new Error();
  return fetch(base + path, {
    ...transport, signal, method: "POST",
    headers: { Authorization: "Bearer " + key.trim(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function testKey(apiKey: string, signal: AbortSignal) {
  const response = await routerGet("key", signal, apiKey);
  if (response.status === 401 || response.status === 403) return "invalidKey";
  if (!response.ok || !(await response.json())?.data) throw new Error();
  return "connected";
}

export async function fetchModels(mode: "chat" | "embedding", apiKey: string, signal: AbortSignal) {
  const response = await routerGet(mode === "chat" ? "models" : "embeddings/models", signal, apiKey);
  if (!response.ok) throw new Error();
  const rows = (await response.json())?.data;
  if (!Array.isArray(rows)) throw new Error();
  // A malformed or repeated catalog row must not hide valid models, change
  // the highlighted ID or create two keyboard targets with the same key.
  const models = new Map<string, OpenRouterModelOption>();
  for (const row of rows) {
    if (typeof row?.id !== "string") continue;
    const id = row.id.trim();
    if (!id || /[\s\p{C}]/u.test(id) || id in Object.prototype || models.has(id)) continue;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const fallback = mode === "embedding" ? embeddingModelName(id) : id;
    models.set(id, { id, name: name && name !== id ? name : fallback });
  }
  if (!models.size) throw new Error();
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
}
