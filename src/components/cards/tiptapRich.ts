import { getSchema, Node, type Extensions } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { DOMParser, DOMSerializer, type Node as DocumentNode } from "@tiptap/pm/model";
import { StarterKit } from "@tiptap/starter-kit";
import { renderMath } from "@/lib/renderMath";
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

function wrapTable(table: HTMLTableElement, columns: number) {
  const dom = document.createElement("div");
  dom.className = "petal-note-table petal-scroll";
  dom.style.setProperty("--petal-columns", String(columns));
  table.replaceWith(dom);
  dom.append(table);
  return dom;
}

const NoteTable = Table.extend({
  renderHTML: () => ["table", ["tbody", 0]],
  addNodeView() {
    return ({ node }) => {
      const table = document.createElement("table");
      const dom = wrapTable(table, node.firstChild?.childCount ?? 1);
      return {
        dom,
        contentDOM: table.createTBody(),
        update(next) {
          if (next.type !== node.type) return false;
          dom.style.setProperty("--petal-columns", String(next.firstChild?.childCount ?? 1));
          return true;
        },
        ignoreMutation: (change) => change.type === "attributes" && change.target === dom,
      };
    };
  },
});

// Markdown tables are rectangular. Ignore untrusted pasted spans and width
// hints before ProseMirror allocates a cell map or renders inline attributes.
const cellAttributes = () => ({
  colspan: { default: 1, parseHTML: () => 1 },
  rowspan: { default: 1, parseHTML: () => 1 },
  colwidth: { default: null, parseHTML: () => null },
});

export function noteExtensions(taskLabel: () => string): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // An appended paragraph changes the stored note on a selection-only transaction.
      trailingNode: false,
    }),
    TaskList,
    TaskItem.configure({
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

export function previewNote(html: string) {
  const fragment = serializer.serializeFragment(parseNote(html).content);
  for (const link of fragment.querySelectorAll("a")) link.replaceWith(...link.childNodes);
  for (const checkbox of fragment.querySelectorAll("input")) checkbox.disabled = true;
  // The editor inserts its own trailing break for caret placement. Keep even
  // empty rows at their true height when showing a static proposal.
  for (const block of fragment.querySelectorAll("p,h1,h2,h3")) {
    if (!block.lastChild || block.lastChild instanceof HTMLBRElement) {
      block.append(document.createElement("br"));
    }
  }
  for (const table of fragment.querySelectorAll("table")) {
    wrapTable(table, table.rows[0]?.cells.length ?? 1);
  }
  for (const math of fragment.querySelectorAll<HTMLElement>("[data-petal-math]")) {
    renderMath(math, math.textContent ?? "", math.dataset.petalMath === "block");
  }
  return fragment;
}
