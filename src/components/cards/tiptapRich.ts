import { getSchema, InputRule, Node, type Extensions } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { DOMParser, DOMSerializer, type Node as DocumentNode } from "@tiptap/pm/model";
import { columnResizing, updateColumnsOnResize } from "@tiptap/pm/tables";
import { StarterKit } from "@tiptap/starter-kit";
import { renderMath } from "@/lib/renderMath";
import { observeTableScroll } from "@/lib/cardFade";
import { CalloutExtension } from "./tiptapCallout";
import "./noteRich.css";

// Keep KaTeX and the scroll wrappers out of the saved document. Source is
// serialized as a text child so the existing text index can also find it.
function formula(kind: "inline" | "block") {
  const inline = kind === "inline";
  const tag = inline ? "span" : "div";
  return Node.create({
    name: inline ? "inlineMath" : "blockMath",
    group: kind,
    inline,
    atom: true,
    addAttributes: () => ({
      latex: { default: "", rendered: false, parseHTML: (el) => el.textContent ?? "" },
    }),
    parseHTML: () => [{ tag: tag + '[data-petal-math="' + kind + '"]' }],
    renderHTML: ({ node }) => [tag, { "data-petal-math": kind }, node.attrs.latex],
    renderText: ({ node }) => node.attrs.latex,
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement(tag);
        dom.dataset.latex = node.attrs.latex;
        renderMath(dom, node.attrs.latex, !inline);
        return { dom, ignoreMutation: () => true };
      };
    },
  });
}

export function isFormula(node: DocumentNode) {
  return node.type.name === "inlineMath" || node.type.name === "blockMath";
}

function wrapTable(table: HTMLTableElement, node: DocumentNode) {
  const dom = document.createElement("div");
  dom.className = "petal-note-table petal-scroll";
  table.replaceWith(dom);
  dom.append(table);
  const columns = document.createElement("colgroup");
  table.prepend(columns);
  updateColumnsOnResize(node, columns, table, 88);
  return { dom, columns };
}

const NoteTable = Table.extend({
  renderHTML: () => ["table", ["tbody", 0]],
  addProseMirrorPlugins() {
    // The same editor starts read-only and is reused when Edit is toggled.
    // The plugin checks view.editable at pointer time.
    return [
      columnResizing({ View: null, cellMinWidth: 80, defaultCellMinWidth: 88 }),
      ...this.parent?.() ?? [],
    ];
  },
  addNodeView() {
    return ({ node }) => {
      const table = document.createElement("table");
      const { dom, columns } = wrapTable(table, node);
      return {
        dom,
        contentDOM: table.createTBody(),
        destroy: observeTableScroll(dom),
        update(next) {
          if (next.type !== node.type) return false;
          updateColumnsOnResize(next, columns, table, 88);
          return true;
        },
        ignoreMutation: (change) => change.type !== "selection" &&
          (change.target === dom || change.target === table || columns.contains(change.target)),
      };
    };
  },
});

// A span can otherwise allocate a huge cell map while opening a pasted table.
// Save only geometry and paragraph counts. The visible document is the only
// source of text for splitting, including after later edits.
function span(cell: HTMLElement, name: "colspan" | "rowspan") {
  const n = Number(cell.getAttribute(name));
  if (!Number.isInteger(n) || n < 2 || n > (name === "colspan" ? 32 : 512)) return 1;
  if (name === "rowspan") {
    const row = cell.closest("tr");
    if (!row || row.rowIndex + n > (row.closest("table")?.rows.length ?? 0)) return 1;
  }
  return n;
}

const cellAttributes = () => ({
  colspan: { default: 1, parseHTML: (el: HTMLElement) => span(el, "colspan") },
  rowspan: { default: 1, parseHTML: (el: HTMLElement) => span(el, "rowspan") },
  colwidth: {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const widths = el.getAttribute("colwidth")?.split(",").map(Number);
      return widths?.length === span(el, "colspan") && widths.every(n =>
        Number.isFinite(n) && (n === 0 || (n >= 80 && n <= 16384))) ? widths : null;
    },
  },
  parts: {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const counts = el.dataset.petalParts?.split(",").map(Number);
      const size = span(el, "colspan") * span(el, "rowspan");
      return size > 1 && counts?.length === size && counts.every(n => Number.isSafeInteger(n) && n >= 0)
        ? counts : null;
    },
    renderHTML: (attrs: { parts?: number[] }) =>
      attrs.parts ? { "data-petal-parts": attrs.parts.join(",") } : {},
  },
});

const NoteTaskItem = TaskItem.extend({
  addNodeView() {
    const render = this.parent?.();
    if (!render) return null;
    return props => {
      const view = render(props);
      // The input already has the same accessible name. Keep the library's
      // styling span out of the reading order without changing saved HTML.
      view.dom.querySelector(":scope > label > input[aria-label] + span")?.setAttribute("aria-hidden", "true");
      return view;
    };
  },
  addInputRules() {
    return [
      new InputRule({
        // StarterKit consumes "- " on an empty paragraph, but keeps it
        // inside a new bullet. Lift only this item in either case.
        find: /^(?:- )?\[([ xX])\] $/,
        handler: ({ state, range, match, chain }) => {
          const start = state.doc.resolve(range.from);
          if (start.depth !== 3 || start.node(1).type.name !== "bulletList" ||
              start.node(2).childCount !== 1 || start.parentOffset || range.to !== start.end()) return null;
          const applied = chain().liftListItem("listItem").wrapInList("taskList")
            .command(({ tr }) => {
              tr.delete(tr.mapping.map(range.from), tr.mapping.map(range.to));
              return true;
            })
            .updateAttributes("taskItem", { checked: match[1] !== " " }).run();
          if (!applied) return null;
        },
      }),
      ...this.parent?.() ?? [],
    ];
  },
});

export function noteExtensions(taskLabel: () => string): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // An appended paragraph changes the stored note on a selection-only transaction.
      trailingNode: false,
    }),
    TaskList,
    NoteTaskItem.configure({
      nested: true,
      a11y: { checkboxLabel: (node) => node.textContent || taskLabel() },
      // The NoteCard capture handler updates the corresponding document node.
      onReadOnlyChecked: () => true,
    }),
    CalloutExtension,
    NoteTable,
    TableRow,
    TableCell.extend({ addAttributes: cellAttributes }),
    TableHeader.extend({ addAttributes: cellAttributes }),
    formula("inline"),
    formula("block"),
  ];
}

const schema = getSchema(noteExtensions(() => ""));
const serializer = DOMSerializer.fromSchema(schema);

export function parseNote(html: string, targetSchema = schema) {
  // An inert template prevents loading pasted/archived resources. Only nodes
  // accepted by the editor schema are ever attached to a live document.
  const template = document.createElement("template");
  template.innerHTML = html || "";
  return DOMParser.fromSchema(targetSchema).parse(template.content);
}

// The DOM selection can lead the editor state by one selectionchange.
// Serialize that exact range, without KaTeX's duplicate visual/MathML trees.
export function noteSelectionText(range: Range) {
  const fragment = range.cloneContents();
  fragment.querySelectorAll('.ProseMirror-trailingBreak, li > label[contenteditable="false"]').forEach(el => el.remove());
  for (const item of fragment.querySelectorAll<HTMLElement>("li[data-checked]")) {
    item.dataset.type = "taskItem";
  }
  for (const math of fragment.querySelectorAll<HTMLElement>("[data-petal-math][data-latex]")) {
    const tex = math.dataset.latex!;
    // The Markdown reader distinguishes dollar amounts from inline math.
    const alternate = /[\n$]|^\s|\s$/.test(tex) || /^\d/.test(math.nextSibling?.textContent ?? "");
    math.textContent = math.dataset.petalMath === "block" ? "$$" + tex + "$$"
      : alternate ? "\\(" + tex + "\\)" : "$" + tex + "$";
  }
  const doc = DOMParser.fromSchema(schema).parse(fragment, { preserveWhitespace: "full" });
  return doc.textBetween(0, doc.content.size, "\n\n", node =>
    node.type.name === "hardBreak" ? "\n" : isFormula(node) ? node.attrs.latex : "");
}

export function previewNote(html: string) {
  const doc = parseNote(html);
  const fragment = serializer.serializeFragment(doc.content);
  for (const link of fragment.querySelectorAll("a")) link.replaceWith(...link.childNodes);
  for (const checkbox of fragment.querySelectorAll("input")) checkbox.disabled = true;
  // The editor inserts its own trailing break for caret placement. Keep even
  // empty rows at their true height when showing a static proposal.
  for (const block of fragment.querySelectorAll("p,h1,h2,h3")) {
    if (!block.lastChild || block.lastChild instanceof HTMLBRElement) {
      block.append(document.createElement("br"));
    }
  }
  const tables = fragment.querySelectorAll("table");
  let index = 0;
  doc.descendants((node) => {
    if (node.type.name === "table") wrapTable(tables[index++], node);
  });
  for (const math of fragment.querySelectorAll<HTMLElement>("[data-petal-math]")) {
    math.dataset.latex = math.textContent ?? "";
    renderMath(math, math.dataset.latex, math.dataset.petalMath === "block");
  }
  return fragment;
}
