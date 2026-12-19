import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { createDocument, type Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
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
  Sparkles,
} from "lucide-react";
import { useI18n } from "@/i18n";
import type { NoteCardData } from "@/types/workspace";
import { PetalTooltip } from "../ui/PetalTooltip";
import { EditPopover, EditTools } from "./EditTools";
import { CalloutExtension } from "./tiptapCallout";

interface NoteCardProps {
  data: NoteCardData;
  editMode: boolean;
  onChange: (next: NoteCardData) => void;
}

interface SlashCommandOption {
  id: string;
  labelKey:
    | "noteCard.slashHeading2"
    | "noteCard.slashHeading3"
    | "noteCard.slashBullet"
    | "noteCard.slashTask"
    | "noteCard.slashCallout"
    | "noteCard.slashQuote"
    | "noteCard.slashCode";
  keywords: string[];
  icon: typeof Heading2;
  run: (editor: Editor) => void;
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
];

// Map the selection and undo steps through the changed range. Replacing the
// entire document for a small external edit would discard unrelated history.
function syncExternalNote(editor: Editor, html: string) {
  const { state } = editor;
  const next = createDocument(html || "<p></p>", editor.schema);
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
  const [focused, setFocused] = useState(false);
  const [slashState, setSlashState] = useState<{
    query: string;
    from: number;
    to: number;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  // Remember local edits before their props echo back. Do not reparse on input.
  const syncedHtml = useRef(data.html);

  const filteredSlash = useMemo(() => {
    if (!slashState) return [];
    const q = slashState.query.toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (cmd) =>
        t(cmd.labelKey).toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.includes(q)),
    );
  }, [slashState, t]);

  const filteredSlashRef = useRef(filteredSlash);
  const slashStateRef = useRef(slashState);
  const slashIndexRef = useRef(slashIndex);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedCommand = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<Editor | null>(null);

  const editor = useEditor({
    editable: editMode,
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
        a11y: { checkboxLabel: (node) => node.textContent || t("noteCard.task") },
        // The capture handler below updates the corresponding document node.
        onReadOnlyChecked: () => true,
      }),
      Placeholder.configure({
        placeholder: t("noteCard.placeholder"),
      }),
      CalloutExtension,
    ],
    content: data.html || "<p></p>",
    editorProps: {
      attributes: {
        class: "petal-prosemirror min-h-full",
      },
      handleKeyDown: (_view, event) => {
        if (!editorRef.current?.isEditable || event.isComposing || event.keyCode === 229) return false;
        if (!slashStateRef.current || filteredSlashRef.current.length === 0) {
          return false;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setSlashIndex(
            (prev) => (prev + 1) % filteredSlashRef.current.length,
          );
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setSlashIndex(
            (prev) =>
              (prev - 1 + filteredSlashRef.current.length) %
              filteredSlashRef.current.length,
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
    onBlur: () => {
      setFocused(false);
      setSlashState(null);
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      syncedHtml.current = html;
      onChange({ html });
      detectSlashTrigger(ed);
    },
    onSelectionUpdate: ({ editor: ed, transaction }) => {
      if (!transaction.getMeta("preventUpdate")) detectSlashTrigger(ed);
    },
  });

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
    if (!editMode) {
      setFocused(false);
      setSlashState(null);
    }
  }, [editor, editMode]);

  const showSlash = editMode && focused && slashState !== null && filteredSlash.length > 0;
  useLayoutEffect(() => {
    if (!editor || !editMode) return;
    // Chromium can deliver an input before ProseMirror observes the DOM
    // mutation. A preview must not commit in that gap, including during IME.
    const dom = editor.view.dom;
    const check = (event: Event) => {
      if (editor.view.composing || dom.textContent !== editor.state.doc.textContent ||
        syncedHtml.current !== data.html) event.preventDefault();
    };
    dom.addEventListener("petal:check-note", check);
    return () => dom.removeEventListener("petal:check-note", check);
  }, [editor, editMode, data.html]);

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
    // The formatting toolbar can still be opening as the user types "/".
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
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs, checked: input.checked,
      }));
    };
    dom.addEventListener("change", toggle, true);
    return () => dom.removeEventListener("change", toggle, true);
  }, [editor, editMode]);

  function detectSlashTrigger(ed: Editor) {
    if (!ed.isEditable || !ed.isFocused) return;
    const { selection } = ed.state;
    if (!selection.empty) {
      setSlashState(null);
      return;
    }
    const $from = selection.$from;
    const textBefore = $from.parent.textBetween(
      0,
      $from.parentOffset,
      undefined,
      "\ufffc",
    );
    const match = /(?:^|\s)\/([a-z0-9-]*)$/i.exec(textBefore);
    if (match) {
      const query = match[1] ?? "";
      const slashStartOffset = textBefore.lastIndexOf("/");
      const from = $from.start() + slashStartOffset;
      const to = $from.pos;
      setSlashState({ query, from, to });
      setSlashIndex(0);
    } else {
      setSlashState(null);
    }
  }

  function executeSlashCommand(
    cmd: SlashCommandOption,
    targetEditor = editorRef.current,
  ) {
    if (!targetEditor?.isEditable || !slashStateRef.current) return;
    const { from, to } = slashStateRef.current;
    targetEditor.chain().focus().deleteRange({ from, to }).run();
    cmd.run(targetEditor);
    setSlashState(null);
  }

  if (!editor) return null;
  const toolbarOpen = editMode && focused;
  const activeFormat = (name: string) => toolbarOpen && editor.isActive(name);

  return (
    <div className="relative h-full flex flex-col">
      {/* Subtle formatting bar shown only while focused in Edit mode */}
      <EditTools open={toolbarOpen}>
        <div className="petal-fixed-ink mb-2 flex flex-wrap max-w-full items-center gap-0.5 px-1.5 py-1 rounded-[8px] bg-(--card-tint-rose) border border-(--card-border) w-fit">
          <PetalTooltip label={t("noteCard.toolbarBold")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBold().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("bold")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <Bold className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
          <PetalTooltip label={t("noteCard.toolbarItalic")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleItalic().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("italic")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <Italic className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
          <PetalTooltip label={t("noteCard.toolbarCode")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleCode().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("code")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <Code className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
          <PetalTooltip label={t("noteCard.toolbarList")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBulletList().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("bulletList")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <List className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
          <PetalTooltip label={t("noteCard.toolbarTask")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleTaskList().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("taskList")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
          <PetalTooltip label={t("noteCard.toolbarCallout")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleCallout().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                activeFormat("callout")
                  ? "bg-(--accent) text-white"
                  : "text-(--ink-secondary) hover:bg-white hover:text-(--ink-primary)"
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
        </div>
      </EditTools>

      {/* Editor Body */}
      <div
        className={`flex-1 petal-scroll pr-1 ${
          !editMode ? "select-text cursor-default" : ""
        }`}
      >
        <EditorContent editor={editor} />
      </div>

      {/* Slash Command Menu */}
      {createPortal(
        <AnimatePresence>
          {showSlash && (
            <EditPopover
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
            </EditPopover>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
