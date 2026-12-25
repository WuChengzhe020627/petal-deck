import MarkdownIt, { type Token } from "markdown-it";
import { encodeText, parseFragment } from "./noteMarkup";

// Only consume tokens. No model-supplied HTML, href, image, style, fence
// language or heading ID is copied into the Note schema or the transcript.
const maxNesting = 14;
const parser = new MarkdownIt({ html: false, linkify: false, maxNesting })
  .disable(["link", "image", "autolink", "reference", "entity"]);

// Reuse a failed lookahead in the same parser state. Many unmatched openers
// in an incomplete answer must not rescan the following 8 KiB each time.
const noCloser = new WeakMap<object, Map<string, { from: number; to: number }>>();

function closingDelimiter(state: { src: string }, start: number, end: number, delimiter: string) {
  const { src } = state;
  const misses = noCloser.get(state) ?? new Map<string, { from: number; to: number }>();
  const stop = Math.min(end, start + 8193);
  const previous = misses.get(delimiter);
  const cached = previous && start >= previous.from && start < previous.to;
  let i = cached ? previous.to : start;
  while (i < stop) {
    if (src.startsWith(delimiter, i)) return i;
    i += src[i] === "\\" ? 2 : 1;
  }
  misses.set(delimiter, { from: cached ? previous.from : start, to: i });
  noCloser.set(state, misses);
  return -1;
}

parser.inline.ruler.before("escape", "petal_math", (state, silent) => {
  const { src, pos, posMax } = state;
  const close = src.startsWith("\\(", pos) ? "\\)" : src.startsWith("\\[", pos) ? "\\]"
    : src.startsWith("$$", pos) ? "$$" : src[pos] === "$" ? "$" : "";
  if (!close) return false;
  const start = pos + close.length;
  const end = closingDelimiter(state, start, posMax, close);
  if (end <= start || end + close.length > posMax) return false;
  const value = src.slice(start, end);
  // Avoid pairing prices such as "$5 and $10" across a sentence.
  if (close === "$" && (/^\s|\s$|\n/.test(value) || /\d/.test(src[end + 1] ?? ""))) return false;
  if (!/[^\p{White_Space}\p{C}]/u.test(value) || [...value].length > 4096) return false;
  if (!silent) state.push("math_inline", "span", 0).content = value.trim();
  state.pos = end + close.length;
  return true;
});

parser.block.ruler.before("fence", "petal_display", (state, line, end, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false;
  const first = state.bMarks[line] + state.tShift[line];
  const open = state.src.slice(first, first + 2);
  const close = open === "$$" ? "$$" : open === "\\[" ? "\\]" : "";
  if (!close) return false;
  const at = closingDelimiter(state, first + 2, state.eMarks[end - 1], close);
  if (at < 0) return false;
  let last = line;
  while (last < end && state.eMarks[last] < at + 2) last++;
  if (last === end || state.src.slice(at + 2, state.eMarks[last]).trim()) return false;
  const value = state.getLines(line, last + 1, state.blkIndent, false).trim().slice(2, -2).trim();
  if (!/[^\p{White_Space}\p{C}]/u.test(value) || [...value].length > 4096) return false;
  if (silent) return true;
  const token = state.push("math_block", "div", 0);
  token.content = value;
  token.map = [line, last + 1];
  state.line = last + 1;
  return true;
}, { alt: ["paragraph", "blockquote", "list"] });

function inlineTokens(tokens: Token[], onText?: (text: string) => void, plainLines = false) {
  let result = "";
  for (const { type, content, tag, nesting } of tokens) {
    if (type === "text") {
      result += encodeText(content);
      if (content) onText?.(content);
    } else if (type === "math_inline") {
      result += '<span data-petal-math="inline">' + encodeText(content) + "</span>";
    } else if (type === "code_inline") {
      result += "<code>" + encodeText(content) + "</code>";
    } else if (type === "softbreak" || type === "hardbreak") {
      result += plainLines ? "</p><p>" : "<br>";
    } else if (tag === "em" || tag === "strong" || tag === "s") {
      result += nesting === 1 ? "<" + tag + ">" : "</" + tag + ">";
    } else {
      throw new TypeError();
    }
  }
  return result;
}

// Inline rewrites can introduce marks and math, never a block boundary.
// Plain edits keep their original wire format for replay of historical plans.
export function markdownReplacement(source: string) {
  if (/[\n\r\0]/.test(source)) throw new TypeError();
  const tokens = parser.parseInline(source, {})[0].children ?? [];
  const html = inlineTokens(tokens);
  if (!html.includes("<")) return undefined;
  parseFragment(html, true);
  return html;
}

function renderBlock(tokens: Token[], onText?: (text: string) => void) {
  let html = "";
  for (const [i, token] of tokens.entries()) {
    const { type, content, children, nesting } = token;
    const tag = /^h[456]$/.test(token.tag) ? "h3" : token.tag;
    if (type === "inline") {
      const parts = children ?? [];
      // Preserve the existing one-paragraph-per-line behavior for plain Notes.
      const plain = tokens.length === 3 && tokens[0].tag === "p" &&
        parts.every(t => t.type === "text" || t.type === "softbreak");
      html += inlineTokens(parts, onText, plain);
    } else if (type === "math_block") {
      html += '<div data-petal-math="block">' + encodeText(content) + "</div>";
    } else if (type === "code_block" || type === "fence") {
      html += "<pre><code>" + encodeText(content.replace(/\n$/, "")) + "</code></pre>";
    } else if (type === "hr") {
      html += "<hr>";
    } else if (tag === "table") {
      html += nesting === 1 ? "<table><tbody>" : "</tbody></table>";
    } else if (tag === "thead" || tag === "tbody") {
      continue;
    } else if (tag === "th" || tag === "td") {
      html += nesting === 1 ? "<" + tag + "><p>" : "</p></" + tag + ">";
    } else if (["p", "h1", "h2", "h3", "ul", "ol", "li", "blockquote", "tr"].includes(tag)) {
      html += nesting === 1 ? "<" + tag + ">" : "</" + tag + ">";
      if (nesting === 1 && ((tag === "li" && tokens[i + 1]?.tag !== "p") ||
        (tag === "blockquote" && tokens[i + 1]?.type === "blockquote_close"))) html += "<p></p>";
    } else {
      throw new TypeError();
    }
  }
  return html;
}

// The parser may silently discard deeply nested content or surplus cells.
// Prefer a readable verbatim block if the source cannot be represented.
function ensureComplete(tokens: Token[], source: string, offsets: number[]) {
  for (const [i, token] of tokens.entries()) {
    if (token.level >= maxNesting - 1) throw new TypeError();
    if (token.type !== "tr_open" || !token.map) continue;
    const [start, end] = token.map;
    const line = source.slice(offsets[start], offsets[end]).trim().replace(/^(?:>\s*)+\|/, "|");
    let cells = 0;
    for (let j = i + 1; tokens[j].type !== "tr_close"; j++) {
      if (tokens[j].type === "td_open" || tokens[j].type === "th_open") cells++;
    }
    const pipes = line.match(/(?<!\\)\|/g)?.length ?? 0;
    const outer = Number(line.startsWith("|")) + Number(/(?<!\\)\|$/.test(line));
    if (pipes + 1 - outer > cells) throw new TypeError();
  }
}

export function markdownBlocks(source: string, starts?: number[], onText?: (text: string) => void): string[] {
  source = source.replace(/[\0\p{Cs}]/gu, "\ufffd");
  if (!source.trim()) return [];
  const offsets = [0];
  for (const match of source.matchAll(/\r\n?|\n/g)) offsets.push(match.index + match[0].length);
  const blocks: string[] = [];
  const texts: string[] = [];
  try {
    const tokens = parser.parse(source, {});
    for (let i = 0; i < tokens.length;) {
      const first = i++;
      while (i < tokens.length && (tokens[i].level || tokens[i].nesting === -1)) i++;
      const row = tokens[first].map?.[0] ?? 0;
      starts?.push(offsets[row]);
      const group = tokens.slice(first, i);
      const before = texts.length;
      try {
        ensureComplete(group, source, offsets);
        const html = renderBlock(group, onText && (text => texts.push(text)));
        parseFragment(html);
        blocks.push(html);
      } catch {
        texts.length = before;
        const end = tokens[first].map?.[1];
        const raw = source.slice(offsets[row], end && offsets[end]).trimEnd();
        blocks.push("<p>" + encodeText(raw).replace(/\r\n?|\n/g, "<br>") + "</p>");
      }
    }
  } catch {
    // Oversized tables or excessive nesting must remain readable, even in
    // old conversations. Never try a less restrictive HTML parser.
    if (starts) starts.splice(0, starts.length, 0);
    return ["<p>" + encodeText(source).replace(/\r\n?|\n/g, "<br>") + "</p>"];
  }
  if (onText) texts.forEach(onText);
  return blocks;
}
