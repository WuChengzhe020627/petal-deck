import type { AssetQuery, AssetSnippet } from "./assetSearch";

// Keep decoded text and per-query scans off the rendering thread. A dense
// document can contain millions of single-character hits. Store one position
// per block, then walk at most two blocks when moving the excerpt.
const BLOCK = 256;
const BUDGET = 96 * 1024 * 1024;
const cache = new Map<string, DocumentText>();
let retained = 0;

class DocumentText {
  readonly text: string;
  readonly lower: string;
  private term = "";
  private count = 0;
  private anchors: number[] = [];

  constructor(source: ArrayBuffer | string) {
    // Only the browser preview uses data URLs.
    const bytes = typeof source === "string"
      ? Uint8Array.from(atob(source.slice(source.indexOf(",") + 1)), (c) => c.charCodeAt(0))
      : source;
    this.text = new TextDecoder().decode(bytes).replace(/\s+/g, " ").trim();
    this.lower = this.text.toLowerCase();
  }

  get size() {
    return 2 * (this.text.length + this.lower.length) + this.anchors.length * 8;
  }

  find(term: string, index: number): AssetSnippet | null {
    if (!term) return null;
    if (this.term !== term) {
      this.term = term;
      this.count = 0;
      this.anchors = [];
      for (let i = this.lower.indexOf(term); i >= 0; i = this.lower.indexOf(term, i + term.length)) {
        if (this.count % BLOCK === 0) this.anchors.push(i);
        this.count++;
      }
    }
    if (!this.count) return null;
    index = Math.min(index, this.count - 1);
    const block = Math.floor(Math.max(0, index - 45) / BLOCK);
    let pos = this.anchors[block];
    const positions: number[] = [];
    for (let i = block * BLOCK; i < index; i++) {
      if (i >= index - 45) positions.push(pos);
      pos = this.lower.indexOf(term, pos + term.length);
    }
    const start = Math.max(0, pos - 45);
    const end = pos + term.length + 65;
    const selected = pos - start;
    while (pos >= 0 && pos + term.length <= end) {
      positions.push(pos);
      pos = this.lower.indexOf(term, pos + term.length);
    }
    return {
      count: this.count,
      term,
      text: this.text.slice(start, end),
      marks: positions.filter((p) => p >= start).map((p) => p - start),
      selected,
      leading: start > 0,
      trailing: end < this.text.length,
    };
  }

  // A partial hit helps the card satisfy an all-words query. Never count
  // individual words as page finds or build anchors for a common letter.
  findWords(words: string[]): AssetSnippet | null {
    const hits = new Map<string, AssetSnippet>();
    for (const term of words) {
      const pos = this.lower.indexOf(term);
      if (pos < 0) continue;
      const start = Math.max(0, pos - 45);
      const end = pos + term.length + 65;
      hits.set(term, {
        count: 0, term, selected: pos - start, marks: [pos - start],
        text: this.text.slice(start, end), leading: start > 0, trailing: end < this.text.length,
      });
    }
    // The same file may be shared by cards whose titles cover different words.
    const first = hits.values().next().value;
    return first ? { ...first, words: hits } : null;
  }
}

self.onmessage = ({ data }: MessageEvent<AssetQuery>) => {
  const { id, term, index, source, words } = data;
  let doc = cache.get(id);
  if (doc) {
    cache.delete(id);
    retained -= doc.size;
  } else if (source !== undefined) {
    doc = new DocumentText(source);
  } else {
    self.postMessage("missing");
    return;
  }
  // Lumen preview sends one literal alternation for all query terms.
  const literal = typeof term === "string" ? term : term.exec(doc.lower)?.[0];
  const result = literal ? doc.find(literal, index) : null;
  // Keep at least the current file even for the largest supported extraction.
  for (const [key, entry] of cache) {
    if (retained + doc.size <= BUDGET && cache.size < 256) break;
    retained -= entry.size;
    cache.delete(key);
  }
  cache.set(id, doc);
  retained += doc.size;
  self.postMessage(result ?? (words?.length ? doc.findWords(words) : null));
};
