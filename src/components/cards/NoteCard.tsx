import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { surfaceEasing } from "@/lib/motion";
import { warmMath } from "@/lib/renderMath";
import { observeTableScroll, tableTabStop } from "@/lib/cardFade";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { createTable } from "@tiptap/extension-table";
import { NodeSelection } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  CheckSquare,
  Code,
  Heading2,
  Heading3,
  Italic,
  List,
  MessageSquareQuote,
  Quote,
  Sigma,
  Sparkles,
  SquareFunction,
  Table2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type { NoteCardData } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { PetalPopover } from "../ui/PetalPopover";
import { FormulaEditor, type FormulaTarget } from "./FormulaEditor";
import { insertNoteNode } from "./noteInsert";
import { isFormula, noteExtensions, parseNote, previewNote } from "./tiptapRich";
import { noteDOMEvents } from "./notePaste";
import { NoteTableTools } from "./NoteTableTools";

// Render the schema once per proposal. Mounting an editor here would also
// install keyboard shortcuts, task toggles, and a document observer.
export const NotePreview = memo(function NotePreview({ html }: { html: string }) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = body.current!;
    root.replaceChildren(previewNote(html));
    const cleanup = Array.from(root.querySelectorAll<HTMLDivElement>(".petal-note-table"), observeTableScroll);
    return () => cleanup.forEach(stop => stop?.());
  }, [html]);
  return <div ref={body} data-note-preview="" className="petal-prosemirror whitespace-pre-wrap" />;
});

interface NoteCardProps {
  data: NoteCardData;
  editMode: boolean;
  onChange: (next: NoteCardData) => void;
}

const formats = [
  {
    name: "bold",
    label: "noteCard.toolbarBold",
    icon: Bold,
    run: (editor: Editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    name: "italic",
    label: "noteCard.toolbarItalic",
    icon: Italic,
    run: (editor: Editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    name: "code",
    label: "noteCard.toolbarCode",
    icon: Code,
    run: (editor: Editor) => editor.chain().focus().toggleCode().run(),
  },
  {
    name: "bulletList",
    label: "noteCard.toolbarList",
    icon: List,
    run: (editor: Editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    name: "taskList",
    label: "noteCard.toolbarTask",
    icon: CheckSquare,
    run: (editor: Editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    name: "callout",
    label: "noteCard.toolbarCallout",
    icon: MessageSquareQuote,
    run: (editor: Editor) => editor.chain().focus().toggleCallout().run(),
  },
] as const;

interface SlashCommandOption {
  id: string;
  labelKey:
    | "noteCard.slashHeading2"
    | "noteCard.slashHeading3"
    | "noteCard.slashBullet"
    | "noteCard.slashTask"
    | "noteCard.slashCallout"
    | "noteCard.slashQuote"
    | "noteCard.slashCode"
    | "noteCard.slashTable"
    | "noteCard.slashBlockMath"
    | "noteCard.slashInlineMath";
  keywords: string[];
  icon: typeof Heading2;
  run: (editor: Editor, openFormula: (target: FormulaTarget) => void, reduced: boolean) => void;
}

const SLASH_COMMANDS: SlashCommandOption[] = [
  {
    id: "h2",
    labelKey: "noteCard.slashHeading2",
    keywords: ["h2", "heading", "title"],
    icon: Heading2,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    labelKey: "noteCard.slashHeading3",
    keywords: ["h3", "heading", "sub"],
    icon: Heading3,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    labelKey: "noteCard.slashBullet",
    keywords: ["bullet", "list", "ul"],
    icon: List,
    run: (ed) => ed.chain().focus().toggleBulletList().run(),
  },
  {
    id: "task",
    labelKey: "noteCard.slashTask",
    keywords: ["task", "todo", "check"],
    icon: CheckSquare,
    run: (ed) => ed.chain().focus().toggleTaskList().run(),
  },
  {
    id: "callout",
    labelKey: "noteCard.slashCallout",
    keywords: ["callout", "tip", "rose", "note"],
    icon: Sparkles,
    run: (ed) => ed.chain().focus().toggleCallout().run(),
  },
  {
    id: "quote",
    labelKey: "noteCard.slashQuote",
    keywords: ["quote", "blockquote"],
    icon: Quote,
    run: (ed) => ed.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "code",
    labelKey: "noteCard.slashCode",
    keywords: ["code", "pre", "snippet"],
    icon: Code,
    run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "table",
    labelKey: "noteCard.slashTable",
    keywords: ["table", "grid", "表格"],
    icon: Table2,
    run: (ed, _openFormula, reduced) => {
      insertNoteNode(ed, ed.state.selection.from, createTable(ed.schema, 3, 3, true), reduced);
      ed.view.focus();
    },
  },
  {
    id: "blockMath",
    labelKey: "noteCard.slashBlockMath",
    keywords: ["math", "latex", "equation", "display", "block", "formula", "独立公式", "块级公式"],
    icon: Sigma,
    run: (ed, openFormula) => openFormula({
      pos: ed.state.selection.from, node: ed.schema.nodes.blockMath.create(), baseline: ed.state.doc,
    }),
  },
  {
    id: "inlineMath",
    labelKey: "noteCard.slashInlineMath",
    keywords: ["inline", "math", "latex", "equation", "formula", "行内公式"],
    icon: SquareFunction,
    run: (ed, openFormula) => openFormula({
      pos: ed.state.selection.from, node: ed.schema.nodes.inlineMath.create(), baseline: ed.state.doc,
    }),
  },
];

// Map the selection and undo steps through the changed range. Replacing the
// entire document for a small external edit would discard unrelated history.
function syncExternalNote(editor: Editor, html: string) {
  const { state } = editor;
  const next = parseNote(html, editor.schema);
  const start = state.doc.content.findDiffStart(next.content);
  const end = state.doc.content.findDiffEnd(next.content);
  if (start == null || !end) return;

  // Common prefixes and suffixes can overlap when a word repeats.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  let tr = state.tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
  if (!tr.doc.eq(next)) tr = state.tr.replaceWith(0, state.doc.content.size, next.content);
  editor.view.dispatch(tr.setMeta("preventUpdate", true).setMeta("addToHistory", false));
}

export function NoteCard({ data, editMode, onChange }: NoteCardProps) {
  const { t } = useI18n();
  const labels = useRef(t);
  const [focused, setFocused] = useState(false);
  const [formula, setFormula] = useState<FormulaTarget | null>(null);
  // A second equation can open during the first one's exit. Give it a fresh
  // dialog so neither the old draft nor the leaving pointer state survives.
  const formulaKey = useRef(0);
  const openFormula = (target: FormulaTarget) => {
    formulaKey.current++;
    setFormula(target);
  };
  const [initialContent] = useState(() => parseNote(data.html).toJSON());
  const reduced = useReducedMotion();
  const [slashState, setSlashState] = useState<{
    query: string;
    inTable: boolean;
    from: number;
    to: number;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  // Remember local edits before their props echo back. Do not reparse on input.
  const syncedHtml = useRef(data.html);

  const filteredSlash = useMemo(() => {
    if (!slashState) return [];
    const q = slashState.query.toLowerCase();
    return SLASH_COMMANDS.filter(
      (cmd) => !(slashState.inTable && cmd.id === "table") &&
        (!q || t(cmd.labelKey).toLowerCase().includes(q) || cmd.keywords.some((k) => k.includes(q))),
    );
  }, [slashState, t]);

  const filteredSlashRef = useRef(filteredSlash);
  const slashStateRef = useRef(slashState);
  const slashIndexRef = useRef(slashIndex);
  const menuRef = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const selectedCommand = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<Editor | null>(null);

  const extensions = useMemo(() => [
    ...noteExtensions(() => labels.current("noteCard.task")),
    Placeholder.configure({ placeholder: () => labels.current("noteCard.placeholder") }),
  ], []);
  const domEvents = useMemo(noteDOMEvents, []);
  const editor = useEditor({
    editable: editMode,
    immediatelyRender: false,
    extensions,
    content: initialContent,
    editorProps: {
      handleDOMEvents: domEvents,
      attributes: {
        class: "petal-prosemirror min-h-full",
      },
      handleClickOn: (view, _pos, node, pos) => {
        if (!view.editable || !isFormula(node)) return false;
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
        openFormula({ pos, node });
        return true;
      },
      handleKeyDown: (view, event) => {
        if (!editorRef.current?.isEditable || event.isComposing || event.keyCode === 229) return false;
        const selection = view.state.selection;
        if (event.key === "Enter" && selection instanceof NodeSelection && isFormula(selection.node)) {
          openFormula({ pos: selection.from, node: selection.node });
          return true;
        }
        if (!slashStateRef.current || filteredSlashRef.current.length === 0) {
          return false;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setSlashIndex((prev) => (prev + 1) % filteredSlashRef.current.length);
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setSlashIndex(
            (prev) => (prev - 1 + filteredSlashRef.current.length) % filteredSlashRef.current.length,
          );
          return true;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          const chosen = filteredSlashRef.current[slashIndexRef.current];
          if (chosen && editorRef.current) {
            executeSlashCommand(chosen, editorRef.current);
          }
          return true;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setSlashState(null);
          return true;
        }
        return false;
      },
    },
    onFocus: () => setFocused(true),
    onBlur: ({ event }) => {
      if (!toolbar.current?.contains(event.relatedTarget as Node | null)) setFocused(false);
      setSlashState(null);
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      syncedHtml.current = html;
      onChange({ ...data, html });
      detectSlashTrigger(ed);
    },
    onSelectionUpdate: ({ editor: ed, transaction }) => {
      if (!transaction.getMeta("preventUpdate")) detectSlashTrigger(ed);
    },
  });

  // Existing editors keep their document, selection and undo stack on a locale
  // change. Refresh decorations and empty task labels without a document edit.
  useLayoutEffect(() => {
    if (labels.current === t) return;
    labels.current = t;
    if (!editor || editor.isDestroyed) return;
    editor.view.updateState(editor.state);
    for (const checkbox of editor.view.dom.querySelectorAll('li > label > input[type="checkbox"]')) {
      const item = checkbox.closest("li")!;
      const node = editor.state.doc.nodeAt(editor.view.posAtDOM(item, 0) - 1);
      if (node?.type.name !== "taskItem" || node.textContent) continue;
      checkbox.setAttribute("aria-label", t("noteCard.task"));
      if (checkbox.nextElementSibling) checkbox.nextElementSibling.textContent = t("noteCard.task");
    }
  }, [editor, t]);

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed || data.html === syncedHtml.current) return;
    syncedHtml.current = data.html;
    setSlashState(null);
    syncExternalNote(editor, data.html);
  }, [editor, data.html]);

  useLayoutEffect(() => {
    if (!editor) return;
    editorRef.current = editor;
    editor.setEditable(editMode, false);
    editor.view.dom.querySelectorAll<HTMLElement>(".petal-note-table").forEach(tableTabStop);
    if (editMode) void warmMath();
    if (!editMode) {
      setFocused(false);
      setFormula(null);
      setSlashState(null);
    }
  }, [editor, editMode]);

  const showSlash = editMode && focused && slashState !== null && filteredSlash.length > 0;
  // Never animate the editable line or the caret. Ease the nearby blocks
  // below it when a return or soft wrap displaces existing text.
  useLayoutEffect(() => {
    if (!editor || !editMode || !focused || reduced) return;
    const root = editor.view.dom;
    const viewport = root.closest(".petal-scroll");
    if (!viewport) return;
    let last: DOMRectReadOnly | undefined;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const previous = last;
      last = contentRect;
      if (!previous || previous.width !== contentRect.width || editor.isDestroyed ||
          editor.view.composing || document.activeElement !== root) return;
      const delta = previous.height - contentRect.height;
      if (Math.abs(delta) < 1) return;
      const selection = window.getSelection();
      if (!selection?.isCollapsed) return;
      let node = selection.anchorNode;
      while (node && node.parentNode !== root) node = node.parentNode;
      // Table edits already animate the displaced cells. Translating the
      // following paragraph during resize delivery can toggle the scrollbar
      // and resize the table again in the same WebKit frame.
      if (!(node instanceof HTMLElement) || node.classList.contains("petal-note-table")) return;
      const end = viewport.getBoundingClientRect().bottom;
      // Limit travel to the gap between lines so the caret and active
      // paragraph cannot be obscured during a long paste.
      const offset = Math.sign(delta) * Math.min(8, Math.abs(delta));
      const displaced: Element[] = [];
      for (let next = node.nextElementSibling; next && next.getBoundingClientRect().top < end; next = next.nextElementSibling) {
        displaced.push(next);
      }
      for (const next of displaced) {
        next.animate([{ translate: "0 " + offset + "px" }, { translate: "0 0" }],
          { id: "note-wrap", duration: 160, easing: surfaceEasing });
      }
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [editor, editMode, focused, reduced]);
  useLayoutEffect(() => {
    if (!editor || !editMode) return;
    // Chromium can deliver an input before ProseMirror observes the DOM
    // mutation. A preview must not commit in that gap, including during IME.
    const dom = editor.view.dom;
    const check = (event: Event) => {
      // Checkbox labels and typeset formulae are non-editable views, not
      // document text. Block commits while a formula draft is still open.
      const body = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT, {
        acceptNode: (text) =>
          text.parentElement?.closest('li > label[contenteditable="false"],[data-petal-math]')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
      });
      let content = "";
      while (body.nextNode()) content += body.currentNode.textContent;
      if (
        formula ||
        editor.view.composing ||
        content !== editor.state.doc.textContent ||
        syncedHtml.current !== data.html
      )
        event.preventDefault();
    };
    dom.addEventListener("petal:check-note", check);
    return () => dom.removeEventListener("petal:check-note", check);
  }, [editor, editMode, data.html, formula]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!editor || !showSlash || !slashState || !menu) return;
    let anchor: { left: number; top: number };
    const align = () => {
      if (editor.isDestroyed || editor.state.selection.from !== slashState.to) return;
      const caret = editor.view.coordsAtPos(slashState.to);
      anchor = caret;
      const inset = 8;
      const gap = 6;
      const below = window.innerHeight - caret.bottom - gap - inset;
      const above = caret.top - gap - inset;
      const height = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
      const flip = height > below && above > below;
      const x = Math.min(caret.left, window.innerWidth - inset - menu.offsetWidth);
      menu.style.left = `${Math.max(inset, x)}px`;
      menu.style.top = flip ? "auto" : `${Math.max(inset, caret.bottom + gap)}px`;
      menu.style.bottom = flip ? `${Math.max(inset, window.innerHeight - caret.top + gap)}px` : "auto";
      menu.style.maxHeight = `${Math.min(window.innerHeight - 2 * inset, flip ? above : below)}px`;
      menu.style.transformOrigin = flip ? "bottom left" : "top left";
    };
    const dismiss = () => setSlashState(null);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      // WebKit can deliver the caret's automatic scroll after opening the menu.
      if (anchor && event.target instanceof Element && event.target.contains(editor.view.dom)) {
        const caret = editor.view.coordsAtPos(editor.state.selection.from);
        if (caret.top === anchor.top && caret.left === anchor.left) return;
      }
      dismiss();
    };
    align();
    // The card may be resizing while the user types "/".
    const observer = new ResizeObserver(align);
    const viewport = editor.view.dom.closest(".petal-scroll");
    if (viewport) observer.observe(viewport);
    window.addEventListener("resize", align);
    window.addEventListener("blur", dismiss);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", align);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [editor, showSlash, slashState]);

  useLayoutEffect(() => {
    filteredSlashRef.current = filteredSlash;
    slashStateRef.current = showSlash ? slashState : null;
    slashIndexRef.current = slashIndex;
    if (showSlash) selectedCommand.current?.scrollIntoView({ block: "nearest" });
  }, [filteredSlash, showSlash, slashState, slashIndex]);

  // Read mode permits checking a task without enabling text editing. Resolve
  // its current position on every change, including after reordering a list.
  useEffect(() => {
    if (!editor || editMode) return;
    const dom = editor.view.dom;
    const toggle = (event: Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") return;
      const item = input.closest("li");
      if (!item) return;
      const pos = editor.view.posAtDOM(item, 0) - 1;
      const node = pos >= 0 && editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== "taskItem") return;
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          checked: input.checked,
        }),
      );
    };
    dom.addEventListener("change", toggle, true);
    return () => dom.removeEventListener("change", toggle, true);
  }, [editor, editMode]);

  function detectSlashTrigger(ed: Editor) {
    if (!ed.isEditable || !ed.isFocused) return;
    const { selection } = ed.state;
    if (!selection.empty || ed.isActive("codeBlock") || ed.isActive("code")) {
      setSlashState(null);
      return;
    }
    const $from = selection.$from;
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
    const match = /(?:^|\s)\/([\p{L}0-9-]*)$/u.exec(textBefore);
    if (match) {
      const query = match[1] ?? "";
      const slashStartOffset = textBefore.lastIndexOf("/");
      const from = $from.start() + slashStartOffset;
      const to = $from.pos;
      setSlashState({ query, from, to, inTable: ed.isActive("table") });
      setSlashIndex(0);
    } else {
      setSlashState(null);
    }
  }

  function executeSlashCommand(cmd: SlashCommandOption, targetEditor = editorRef.current) {
    if (!targetEditor?.isEditable || !slashStateRef.current) return;
    const { from, to, query } = slashStateRef.current;
    const { state } = targetEditor;
    if (!state.selection.empty || state.selection.from !== to || state.doc.textBetween(from, to) !== "/" + query) return;
    // A deferred chain().focus() can take focus back from the formula dialog.
    targetEditor.view.dispatch(state.tr.delete(from, to));
    cmd.run(targetEditor, openFormula, !!reduced);
    setSlashState(null);
  }

  if (!editor) return null;
  const toolbarOpen = editMode && focused;

  return (
    <div className="h-full flex flex-col">
      {/* Subtle formatting bar shown only while focused in Edit mode */}
      <AnimatePresence>
        {toolbarOpen && (
          <PetalPopover className="petal-fixed-ink bento-no-drag absolute -top-3.5 left-2 @max-[190px]/card:left-0.5 z-20">
            <div
              ref={toolbar}
              onBlur={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget) &&
                  !event.relatedTarget?.closest?.("[data-note-table-tools]") &&
                  event.relatedTarget !== editor.view.dom
                )
                  setFocused(false);
              }}
              className="petal-note-tools flex items-center gap-0.5 px-1 py-0.5 rounded-[10px] bg-(--card-tint-rose) border border-(--card-border) shadow-(--shadow-active-pill) w-fit"
            >
              {formats.map(({ name, label, icon: Icon, run }) => (
                <PetalTooltip key={name} label={t(label)}>
                  <button
                    type="button"
                    aria-label={t(label)}
                    aria-pressed={editor.isActive(name)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => run(editor)}
                    className="w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors text-(--ink-secondary) hover:bg-white aria-pressed:bg-(--accent) aria-pressed:text-white"
                  >
                    <Icon className="w-3.5 h-3.5" strokeWidth={1.8} />
                  </button>
                </PetalTooltip>
              ))}
              <NoteTableTools editor={editor} />
            </div>
          </PetalPopover>
        )}
      </AnimatePresence>

      {/* Editor Body */}
      <div className={`flex-1 petal-scroll pr-1 ${!editMode ? "select-text cursor-default" : ""}`}>
        <EditorContent editor={editor} />
      </div>

      {createPortal(
        <AnimatePresence>
          {formula && editMode && (
            <FormulaEditor key={formulaKey.current} target={formula} editor={editor} onClose={() => setFormula(null)} />
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* Slash Command Menu */}
      {createPortal(
        <AnimatePresence>
          {showSlash && (
            <PetalPopover
              ref={menuRef}
              className="petal-fixed-ink petal-scroll fixed w-52 max-w-[calc(100vw-16px)] overscroll-contain rounded-[12px] petal-popover p-1 z-40"
            >
              {filteredSlash.map((cmd, idx) => {
                const Icon = cmd.icon;
                const active = idx === slashIndex;
                return (
                  <button
                    ref={active ? selectedCommand : undefined}
                    key={cmd.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (e.button === 0) executeSlashCommand(cmd);
                    }}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-[8px] text-[12.5px] transition-colors ${
                      active
                        ? "bg-(--accent-soft) text-(--ink-primary) font-medium"
                        : "text-(--ink-secondary) hover:bg-[#FBECF0] hover:text-(--ink-primary)"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-(--accent)" strokeWidth={1.7} />
                    <span>{t(cmd.labelKey)}</span>
                  </button>
                );
              })}
            </PetalPopover>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
