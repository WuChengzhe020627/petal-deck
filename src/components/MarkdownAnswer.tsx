import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { markdownBlocks } from "@/lib/markdown";
import { MarkdownBlock } from "./MarkdownBlock";

// These are display-only completions, never saved, sent to the model, or
// applied to Notes. At end/stop the shared parser always sees the exact answer.
function inlinePrefix(line: string) {
  const marks: string[] = [];
  let code = "";
  let math = "";
  let cut = line.length;
  for (const { 0: token, index } of line.matchAll(/\\.|\x60+|\$\$?|\*{1,3}|_{1,3}|~~/g)) {
    if (math) {
      if (token === math) {
        math = "";
        cut = line.length;
      }
    } else if (code) {
      if (token === code) code = "";
    } else if (
      token === "$$" ||
      token === "\\[" ||
      token === "\\(" ||
      (token === "$" && !/^\s|^\d+(?:[.,]\d+)?\s+\p{L}{2}/u.test(line.slice(index + 1)))
    ) {
      math = token === "\\[" ? "\\]" : token === "\\(" ? "\\)" : token;
      cut = index;
    } else if (token === "$" || token.startsWith("\\")) {
      continue;
    } else if (index + token.length === line.length) {
      cut = index; // may be just the first half of a closing delimiter
    } else if (token.startsWith("\x60")) {
      code = token;
    } else if (marks.at(-1) === token) {
      marks.pop();
    } else if (
      !/\s/.test(line[index + token.length]) &&
      !(token.startsWith("_") && /\w/.test(line[index - 1] ?? ""))
    ) {
      marks.push(token);
    }
  }
  const shown = line.slice(0, cut).trimEnd();
  return shown + code + marks.reverse().join("");
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|");

function streamingTail(text: string) {
  const lines = text.split("\n");
  let start = 0;
  let fence = "";
  let displayEnd = 0;
  let header = -1;
  let headerPrefix = "";
  let columns = 0;
  for (const [i, line] of lines.entries()) {
    const last = i === lines.length - 1;
    const trimmed = line.trim();
    if (start < displayEnd) {
      // The closing line belongs to the same display formula.
    } else if (fence) {
      if (trimmed.startsWith(fence)) fence = "";
      else if (last && trimmed && fence.startsWith(trimmed)) return text.slice(0, start);
    } else if (/^ {0,3}(?:\x60{3,}|~{3,})/.test(line)) {
      if (last) return text.slice(0, start);
      fence = trimmed.match(/^(?:\x60+|~+)/)![0];
    } else if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const close = trimmed[0] === "$" ? "$$" : "\\]";
      displayEnd = text.indexOf(close, start + line.indexOf(trimmed) + 2);
      if (displayEnd < 0) return text.slice(0, start);
      displayEnd += 2;
    } else if (
      trimmed.startsWith("|") ||
      (trimmed.includes("|") && !/[$\x60\\]/.test(trimmed)) ||
      (last && header >= 0 && (i > header + 1 || /^[-: \t]*$/.test(trimmed)))
    ) {
      // Buffer a prospective table until both header and separator exist.
      // Commit complete rows so each cell appears in its final column.
      if (header < 0) {
        header = i;
        columns = cells(trimmed).length;
        // Without an outer pipe, the first cell was already visible as
        // prose. Keep it in place while the remaining header is undecided.
        headerPrefix = text.slice(0, start) + inlinePrefix(line.slice(0, line.indexOf("|")));
      }
      if (last) {
        if (i === header) return headerPrefix;
        const parts = cells(trimmed);
        if (i === header + 1) {
          if (parts.length !== columns || !parts.every((cell) => /^:?-+:?$/.test(cell.trim())))
            return headerPrefix;
        } else if (!trimmed.endsWith("|") || parts.length < columns) return text.slice(0, start);
      }
    } else {
      header = -1;
      if (last) {
        const base = text.slice(0, start);
        if (/^(?:#{1,6}|[-+*>]|\d+[.)]|\\|~{1,2})$/.test(trimmed)) return base;
        if (/^\d{1,9}$/.test(trimmed) && /(?:^|\n) *\d+[.)]\s/.test(base)) return base;
        return base + inlinePrefix(line);
      }
    }
    start += line.length + 1;
  }
  return text;
}

type Cache = { prefix: string; blocks: string[] };
const empty: Cache = { prefix: "", blocks: [] };

function frame(source: string, streaming: boolean, cache: Cache) {
  if (!streaming) return { cache: empty, blocks: markdownBlocks(source) };
  const { prefix, blocks } = source.startsWith(cache.prefix) ? cache : empty;
  const starts: number[] = [];
  const tail = streamingTail(source.slice(prefix.length));
  const batch = [...blocks, ...markdownBlocks(tail, starts)];
  // A partial list marker or table separator can join the preceding block.
  // Keep one block of lookbehind so that an unfinished line cannot freeze it.
  const cut = starts.at(-2) ?? 0;
  const next = cut
    ? { prefix: source.slice(0, prefix.length + cut), blocks: batch.slice(0, -2) }
    : { prefix, blocks };
  return { cache: next, blocks: batch };
}

export function MarkdownAnswer({
  source,
  streaming,
  pending,
  citation,
}: {
  source: string;
  streaming: boolean;
  pending: string;
  citation: (id: string) => ReactNode;
}) {
  const cache = useRef<Cache>(empty);
  const result = useMemo(() => frame(source, streaming, cache.current), [source, streaming]);
  useLayoutEffect(() => {
    cache.current = result.cache;
  }, [result]);
  return (
    <div className="relative" role={streaming ? "status" : undefined}>
      <div className="petal-markdown">
        {result.blocks.map((html, i) => (
          <MarkdownBlock key={i} html={html} citation={streaming ? undefined : citation} />
        ))}
        {streaming && !result.blocks.length && <span className="text-(--ink-secondary)">{pending}</span>}
      </div>
      {streaming && (
        <span aria-hidden className="absolute bottom-1 -right-1.5 h-3 w-0.5 bg-(--accent) animate-pulse" />
      )}
    </div>
  );
}
