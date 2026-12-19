// Long documents and vector batches never pass through React state as strings.
export interface EmbeddingRequest {
  kind: "embed";
  key: string;
  model: string;
  input: string[];
  ids?: string[];
}

export interface ExcerptsRequest {
  kind: "excerpts";
  file: Blob;
  query: string;
}

async function embeddings({ key, model, input, ids }: EmbeddingRequest) {
  const response = await fetch("https://openrouter.ai/api/v1/embeddings", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model, input, encoding_format: "float" }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error();
  const { data } = await response.json();
  if (!Array.isArray(data) || data.length !== input.length) throw new Error();
  data.sort((a, b) => a.index - b.index);
  const length = data[0]?.embedding?.length;
  if (
    !length ||
    length > 16384 ||
    data.some(
      (item, i) =>
        item.index !== i ||
        !Array.isArray(item.embedding) ||
        item.embedding.length !== length ||
        !item.embedding.every(Number.isFinite),
    )
  )
    throw new Error();
  if (!ids) return data[0].embedding;
  const rows = data.map(({ embedding }, i) => ({ id: ids[i], vector: embedding }));
  return new TextEncoder().encode(JSON.stringify({ model, rows })).buffer;
}

async function excerpts({ file, query }: ExcerptsRequest) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  const text = new TextDecoder(encoding).decode(bytes).replace(/\s+/g, " ").trim();
  if (!text) return null;
  // Reserve four windows for coverage, including the beginning and end.
  // Fill the remainder with passages most closely matching the question.
  const width = 1400;
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu))].slice(0, 24);
  const count = Math.ceil(text.length / width);
  if (count <= 8) return text;
  const selected = new Set([0, Math.floor(count / 3), Math.floor((2 * count) / 3), count - 1]);
  const scores: { i: number; score: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (selected.has(i)) continue;
    const lower = text.slice(i * width, (i + 1) * width + 100).toLowerCase();
    scores.push({ i, score: terms.filter((term) => lower.includes(term)).length });
  }
  for (const { i } of scores.sort((a, b) => b.score - a.score).slice(0, 4)) selected.add(i);
  return [...selected]
    .sort((a, b) => a - b)
    .map((i) => text.slice(i * width, (i + 1) * width + 100))
    .join("\n[…]\n");
}

self.onmessage = async ({ data }: MessageEvent<EmbeddingRequest | ExcerptsRequest>) => {
  try {
    const result = await (data.kind === "embed" ? embeddings(data) : excerpts(data));
    self.postMessage({ result }, { transfer: result instanceof ArrayBuffer ? [result] : [] });
  } catch {
    self.postMessage({ failed: true });
  }
};
