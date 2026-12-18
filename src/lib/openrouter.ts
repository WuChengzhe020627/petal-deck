import type { OpenRouterModelOption } from "@/types/workspace";

export const CURATED_CHAT_MODELS: OpenRouterModelOption[] = [
  { id: "google/gemini-2.5-flash", name: "Google: Gemini 2.5 Flash", contextLength: 1048576 },
  { id: "google/gemini-2.5-pro", name: "Google: Gemini 2.5 Pro", contextLength: 1048576 },
  { id: "anthropic/claude-sonnet-4", name: "Anthropic: Claude Sonnet 4", contextLength: 200000 },
  { id: "anthropic/claude-3.5-haiku", name: "Anthropic: Claude 3.5 Haiku", contextLength: 200000 },
  { id: "openai/gpt-4o-mini", name: "OpenAI: GPT-4o Mini", contextLength: 128000 },
  { id: "openai/gpt-4.1", name: "OpenAI: GPT-4.1", contextLength: 1047576 },
  { id: "deepseek/deepseek-chat-v3-0324", name: "DeepSeek: V3", contextLength: 163840 },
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

interface RawOpenRouterResponse {
  data?: Array<{
    id?: string;
    name?: string;
    context_length?: number;
  }>;
}

async function fetchModelEndpoint(
  url: string,
  apiKey?: string,
): Promise<OpenRouterModelOption[]> {
  const headers: Record<string, string> = {};
  if (apiKey && apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const payload = (await response.json()) as RawOpenRouterResponse;
  const rows = Array.isArray(payload.data) ? payload.data : [];
  return rows
    .filter((item): item is { id: string; name?: string; context_length?: number } =>
      Boolean(item && typeof item.id === "string" && item.id.trim()),
    )
    .map((item) => ({
      id: item.id.trim(),
      name: (item.name ?? item.id).trim(),
      contextLength: item.context_length,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function fetchOpenRouterChatModels(
  apiKey?: string,
): Promise<OpenRouterModelOption[]> {
  return fetchModelEndpoint("https://openrouter.ai/api/v1/models", apiKey);
}

export async function fetchOpenRouterEmbeddingModels(
  apiKey?: string,
): Promise<OpenRouterModelOption[]> {
  const models = await fetchModelEndpoint("https://openrouter.ai/api/v1/embeddings/models", apiKey);
  return models.map((model) =>
    model.name && model.name !== model.id
      ? model
      : { ...model, name: embeddingModelName(model.id) },
  );
}
