// Model patches address visible text, never bytes or DOM paths. Keep the
// original serialization, including extension attributes, outside each edit.
// The desktop validator independently replays these edits in db/chat/note.rs.
export type NoteEdit = { find: string; replace: string } | { deleteParagraph: string };
export type NoteDiff = { index: number; before: string; after: string | null };

export function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function encode(text: string) {
  return escapeText(text).replaceAll("\u00a0", "&nbsp;");
}

type Run = { offset: number; start: number; text: string };
type Block = { start: number; end: number; removable: boolean; text: string; runs: Run[] };
const inline = new Set(["strong", "b", "em", "i", "s", "u", "a", "code", "span", "mark", "br"]);
const tags = new Set([
  ...inline,
  "p",
  "h1",
  "h2",
  "h3",
  "div",
  "blockquote",
  "ul",
  "ol",
  "li",
  "label",
  "input",
  "pre",
  "hr",
]);

// Only the balanced subset emitted by the editor is addressable. Ambiguous
// markup, comments, raw-text elements and noncanonical entities fail closed.
function blocks(html: string) {
  const stack: string[] = [];
  const all: Block[] = [];
  let block: Block | undefined;
  for (const match of html.matchAll(/<[^<>]*>|[^<]+|</g)) {
    const token = match[0];
    const start = match.index;
    if (token[0] !== "<") {
      if (!block) continue;
      const text = token
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&nbsp;", "\u00a0")
        .replaceAll("&amp;", "&");
      if (encode(text) !== token) throw new TypeError();
      block.runs.push({ offset: block.text.length, start, text });
      block.text += text;
      continue;
    }
    const tag = /^<(\/?)([a-z0-9]+)(?: [^<>]*)?>$/.exec(token);
    if (!tag || !tags.has(tag[2]) || !balancedQuotes(token)) throw new TypeError();
    const [, close, name] = tag;
    const paragraph = name === "p" || /^h[123]$/.test(name);
    if (close) {
      if (stack.pop() !== name) throw new TypeError();
      if (paragraph) {
        if (!block) throw new TypeError();
        block.end = start + token.length;
        all.push(block);
        block = undefined;
      }
    } else {
      if (block && !inline.has(name)) throw new TypeError();
      if (paragraph) {
        if (stack.includes("pre")) throw new TypeError();
        block = { start, end: 0, removable: name === "p" && !stack.length, text: "", runs: [] };
      }
      if (block && name === "br") block.text += "\n";
      if (name !== "br" && name !== "input" && name !== "hr") stack.push(name);
    }
  }
  if (stack.length) throw new TypeError();
  return all;
}

function balancedQuotes(tag: string) {
  let quote = "";
  for (const ch of tag) {
    if (quote) {
      if (quote === ch) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
  }
  return !quote;
}

function validLine(text: unknown): text is string {
  return typeof text === "string" && !/[\r\n\0]|\p{Cs}/u.test(text) && /[^\p{White_Space}\p{C}]/u.test(text);
}

type Patch = { start: number; end: number; value: string };
function splice(source: string, patches: Patch[]) {
  let out = "",
    offset = 0;
  for (const patch of patches.sort((a, b) => a.start - b.start)) {
    if (patch.start < offset) throw new TypeError();
    out += source.slice(offset, patch.start) + patch.value;
    offset = patch.end;
  }
  return out + source.slice(offset);
}

// A phrase can include surrounding formatting, but the actual modification
// must fit in a single text run. Never guess how to redistribute rich marks.
function replaceRun(block: Block, at: number, find: string, replacement: string): Patch {
  let start = at,
    end = at + find.length;
  let run = block.runs.find((r) => r.offset <= start && end <= r.offset + r.text.length);
  if (!run) {
    const old = [...find],
      next = [...replacement];
    let left = 0,
      right = 0;
    const min = Math.min(old.length, next.length);
    while (left < min && old[left] === next[left]) left++;
    while (left + right < min && old.at(-1 - right) === next.at(-1 - right)) right++;
    start += old.slice(0, left).join("").length;
    end -= old.slice(old.length - right).join("").length;
    replacement = next.slice(left, next.length - right).join("");
    const possible = block.runs.filter((r) => r.offset <= start && end <= r.offset + r.text.length);
    if (possible.length !== 1) throw new TypeError();
    run = possible[0];
  }
  const offset = (p: number) => run.start + encode(run.text.slice(0, p - run.offset)).length;
  return { start: offset(start), end: offset(end), value: encode(replacement) };
}

export function editNote(html: string, edits: NoteEdit[]) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 24) throw new TypeError();
  const fields = blocks(html);
  const patches: Patch[] = [];
  const changed = new Map<number, Patch[] | null>();
  for (const edit of edits) {
    if (!edit || typeof edit !== "object") throw new TypeError();
    const remove = "deleteParagraph" in edit;
    const find = remove ? edit.deleteParagraph : edit.find;
    if (!validLine(find) || Object.keys(edit).length !== (remove ? 1 : 2)) throw new TypeError();
    let index = -1,
      at = -1;
    for (const [i, { text }] of fields.entries()) {
      const pos = remove ? (text === find ? 0 : -1) : text.indexOf(find);
      if (pos < 0) continue;
      if (index >= 0 || (!remove && text.indexOf(find, pos + 1) >= 0)) throw new TypeError();
      index = i;
      at = pos;
    }
    const block = fields[index];
    if (!block || changed.get(index) === null) throw new TypeError();
    if (remove) {
      if (!block.removable || changed.has(index)) throw new TypeError();
      patches.push({ start: block.start, end: block.end, value: "" });
      changed.set(index, null);
    } else {
      if (!validLine(edit.replace) || edit.replace === find) throw new TypeError();
      patches.push(replaceRun(block, at, find, edit.replace));
      const display = changed.get(index) ?? [];
      display.push({ start: at, end: at + find.length, value: edit.replace });
      changed.set(index, display);
    }
  }
  if (!fields.some((b, i) => changed.get(i) !== null && b.text.trim())) throw new TypeError();
  const diffs: NoteDiff[] = [];
  for (const [i, edits] of [...changed].sort(([a], [b]) => a - b)) {
    const before = fields[i].text;
    diffs.push({ index: i + 1, before, after: edits && splice(before, edits) });
  }
  return { html: splice(html, patches), diffs };
}
