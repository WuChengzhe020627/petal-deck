import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as DocNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection, handlePaste, isInTable, selectedRect, TableMap } from "@tiptap/pm/tables";
import type { EditorProps, EditorView } from "@tiptap/pm/view";
import { detectHostPlatform } from "@/lib/platform";
import { markdownBlocks } from "@/lib/markdown";
import { parseNote } from "./tiptapRich";

const formatted = /<(?:strong|em|s|h[1-3]|ul|ol|blockquote|pre|hr|code|table|br)>| data-petal-math=/;

function markdown(text: string) {
  // A Markdown source block copied together with its fence is common in chat.
  // Keep ordinary fenced examples in the code block grammar.
  const wrapped = /^\s*\x60{3}(?:md|markdown)[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}\s*$/i.exec(text);
  const source = wrapped?.[1] ?? text;
  if (!/[#*_~\x60|$\\>\n]|^\s*(?:[-+]|\d+[.)])\s/.test(source)) return "";
  const html = markdownBlocks(source).join("");
  return formatted.test(html) ? html : "";
}

// A web selection can include the same equation as visual glyphs, a hidden
// MathML tree and TeX. Collapse those into a single editable source node in
// an inert template. No clipboard element is mounted into the document.
function richSource(html: string) {
  if (!/katex|<math\b|data-(?:tex|latex|math|petal-math)|<table\b|application\/x-tex/i.test(html)) return "";
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const root = tpl.content;
  root.querySelectorAll("script,style,iframe,object,embed,link,meta").forEach(n => n.remove());
  for (const el of root.querySelectorAll<HTMLElement>(
    '[data-petal-math],[data-latex],[data-tex],[data-math],math,annotation[encoding="application/x-tex" i]',
  )) {
    if (!root.contains(el) || el.closest("pre,code")) continue;
    const wrapper = el.closest(".katex-display,.math-block") ??
      el.closest("[data-petal-math],.katex,.math-inline,mjx-container") ?? el;
    const raw = el.dataset?.latex ?? el.dataset?.tex ?? el.dataset?.math ??
      el.querySelector('annotation[encoding="application/x-tex" i]')?.textContent ??
      el.getAttribute("alttext") ?? (el.matches("[data-petal-math],annotation") ? el.textContent : null);
    if (!raw?.trim()) continue;
    const display = wrapper.matches('div[data-petal-math],.katex-display,.math-block,[display="block"],[display="true"]') ||
      el.getAttribute("display") === "block";
    const atom = document.createElement(display ? "div" : "span");
    atom.dataset.petalMath = display ? "block" : "inline";
    atom.textContent = raw.trim();
    wrapper.replaceWith(atom);
  }
  // Rich table cells may still contain literal TeX delimiters.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const candidates: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (/[$\\]/.test(node.data) && !node.parentElement?.closest("[data-petal-math],code,pre,math"))
      candidates.push(node);
  }
  for (const node of candidates) {
    const fragment = markdown(node.data);
    if (!fragment.includes("data-petal-math")) continue;
    const buffer = document.createElement("template");
    buffer.innerHTML = fragment;
    const first = buffer.content.firstElementChild;
    if (first?.matches("p") && !first.nextElementSibling) node.replaceWith(...first.childNodes);
    else node.replaceWith(buffer.content);
  }
  return root.querySelector("table,[data-petal-math]") ? tpl.innerHTML : "";
}

function pasteSlice(view: EditorView, doc: DocNode) {
  const { schema, selection } = view.state;
  const first = doc.firstChild;
  if (first && doc.childCount === 1 && first.type === schema.nodes.paragraph)
    return new Slice(first.content, 0, 0);
  let content = doc.content;
  const last = doc.lastChild;
  if (last && (last.type === schema.nodes.table || last.type === schema.nodes.blockMath ||
      last.type === schema.nodes.horizontalRule) && selection.$to.parentOffset === selection.$to.parent.content.size) {
    content = content.append(Fragment.from(schema.nodes.paragraph.create()));
  }
  return new Slice(content, 0, 0);
}

function insert(view: EditorView, event: ClipboardEvent, literal: boolean) {
  const clipboard = event.clipboardData;
  if (!clipboard || !view.editable || view.composing) return false;
  const { state } = view;
  const raw = clipboard.getData("text/plain");
  const explicit = clipboard.getData("text/markdown") || clipboard.getData("text/x-markdown");
  const html = clipboard.getData("text/html");
  const text = literal ? raw || explicit : explicit || raw;
  const { $from } = state.selection;
  const inCode = $from.parent.type.spec.code;
  const tr = closeHistory(state.tr);
  if (literal || inCode || $from.marks().some(mark => mark.type.spec.code)) {
    if (!text) return false;
    const plain = text.replace(/\r\n?/g, "\n");
    if (inCode || !plain.includes("\n")) tr.insertText(plain);
    else {
      const paragraphs = plain.split("\n").map(line =>
        state.schema.nodes.paragraph.create(null, line ? state.schema.text(line) : null));
      tr.replaceSelection(new Slice(Fragment.fromArray(paragraphs), 1, 1));
    }
  } else {
    // Let ProseMirror handle its own slices (checklists, cell ranges, links).
    if (html.includes("data-pm-slice")) return false;
    const source = markdown(text);
    const rich = !explicit && !source.includes("<table>") ? richSource(html) : "";
    const content = rich || source;
    if (!content) return false;
    const doc = parseNote(content, state.schema);
    if (!doc.content.size || (doc.childCount === 1 && doc.firstChild?.isTextblock && !doc.firstChild.content.size))
      return false;
    const table = doc.childCount === 1 && doc.firstChild?.type === state.schema.nodes.table
      ? doc.firstChild : null;
    if (isInTable(state) && (table || content.includes("<table") || state.selection instanceof CellSelection)) {
      const rect = selectedRect(state);
      const src = table && TableMap.get(table);
      const mismatch = src && state.selection instanceof CellSelection &&
        (src.width !== rect.right - rect.left || src.height !== rect.bottom - rect.top);
      if (mismatch || (!table && content.includes("<table"))) {
        // Native table paste clips the source to the selection. Keep all
        // blocks together after the table when there is no unambiguous fit.
        const end = rect.tableStart - 1 + rect.table.nodeSize;
        const after = state.schema.nodes.paragraph.create();
        tr.insert(end, doc.content.append(Fragment.from(after)));
        tr.setSelection(TextSelection.near(tr.doc.resolve(end + doc.content.size + 1)));
      } else {
        // Preserve rectangular cell selections and the table plugin's
        // expansion rules. A trailing paragraph would create a nested table.
        view.dispatch(tr);
        const handled = handlePaste(view, event, new Slice(doc.content, 0, 0));
        view.dispatch(closeHistory(view.state.tr));
        return handled;
      }
    } else tr.replaceSelection(pasteSlice(view, doc));
  }
  // This transaction is already formatted. Running the editor's paste rules
  // again would convert literal examples and turn code into links.
  if (tr.docChanged) {
    view.dispatch(tr.setMeta("paste", true).setMeta("preventAutolink", true).scrollIntoView());
    view.dispatch(closeHistory(view.state.tr));
  }
  return true;
}

export function noteDOMEvents(): EditorProps["handleDOMEvents"] {
  const mac = detectHostPlatform() === "macos";
  let plain = false;
  return {
    keydown: (view, e) => {
      plain = e.shiftKey && (e.ctrlKey || e.metaKey) && (e.code === "KeyV" || e.key.toLowerCase() === "v");
      // At a line boundary ProseMirror can select the next block (e.g. a
      // formula after a table). Bypass its arrow handler without preventing
      // the native macOS move or Shift-selection to the visual line edge.
      return mac && e.metaKey && !e.ctrlKey && !e.altKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !e.isComposing && e.keyCode !== 229 && !view.composing &&
        view.editable && view.state.selection instanceof TextSelection;
    },
    keyup: () => { plain = false; return false; },
    blur: () => { plain = false; return false; },
    paste: (view, event) => {
      const literal = plain;
      plain = false;
      if (!insert(view, event, literal)) return false;
      event.preventDefault();
      return true;
    },
  };
}
