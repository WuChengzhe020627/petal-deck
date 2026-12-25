import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { surfaceEasing } from "@/lib/motion";

// Insert the complete structure in one undo step. A final table or equation
// needs an editable paragraph after it, even with trailingNode switched off.
export function insertNoteNode(editor: Editor, pos: number, node: Node, reduced: boolean) {
  const { state, view } = editor;
  const tr = closeHistory(state.tr);
  const at = state.doc.resolve(pos);
  if (!at.parent.isTextblock || at.parent.type.spec.code) return false;
  let start = pos;
  if (node.isInline) {
    tr.insert(pos, node);
  } else {
    const parent = at.node(-1);
    const index = at.index(-1);
    const before = at.parent.cut(0, at.parentOffset);
    const after = at.parent.cut(at.parentOffset);
    const blocks: Node[] = [];
    start = at.before();
    // A list item's first paragraph is required, even if it is empty.
    if (before.content.size || !parent.canReplaceWith(index, index + 1, node.type)) {
      blocks.push(before);
      start += before.nodeSize;
    }
    blocks.push(node);
    if (after.content.size) blocks.push(after);
    else if (!parent.maybeChild(index + 1)?.isTextblock) blocks.push(state.schema.nodes.paragraph.create());
    const replacement = Fragment.fromArray(blocks);
    if (!parent.canReplace(index, index + 1, replacement)) return false;
    tr.replaceWith(at.before(), at.after(), replacement);
  }
  const caret = start + (node.type.name === "table" ? 1 : node.nodeSize);
  tr.setSelection(TextSelection.near(tr.doc.resolve(caret)));
  view.dispatch(tr.scrollIntoView());
  const inserted = view.nodeDOM(start);
  if (!reduced && inserted instanceof HTMLElement) {
    inserted.animate(
      [{ opacity: 0, translate: node.isInline ? "0 0" : "0 6px" }, { opacity: 1, translate: "0 0" }],
      { id: "note-insert", duration: node.isInline ? 160 : 220, easing: surfaceEasing },
    );
  }
  return true;
}
