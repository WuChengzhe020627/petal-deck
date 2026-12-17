import { useEffect, useMemo, useRef, useState } from "react";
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
  run: (editor: NonNullable<ReturnType<typeof useEditor>>) => void;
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

export function NoteCard({ data, editMode, onChange }: NoteCardProps) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const [slashState, setSlashState] = useState<{
    open: boolean;
    query: string;
    from: number;
    to: number;
  }>({ open: false, query: "", from: 0, to: 0 });
  const [slashIndex, setSlashIndex] = useState(0);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const filteredSlash = useMemo(() => {
    if (!slashState.open) return [];
    const q = slashState.query.toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (cmd) =>
        t(cmd.labelKey).toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.includes(q)),
    );
  }, [slashState.open, slashState.query, t]);

  const filteredSlashRef = useRef(filteredSlash);
  const slashStateRef = useRef(slashState);
  const slashIndexRef = useRef(slashIndex);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  useEffect(() => {
    filteredSlashRef.current = filteredSlash;
  }, [filteredSlash]);

  useEffect(() => {
    slashStateRef.current = slashState;
  }, [slashState]);

  useEffect(() => {
    slashIndexRef.current = slashIndex;
  }, [slashIndex]);

  const editor = useEditor({
    editable: editMode,
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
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
        if (!slashStateRef.current.open || filteredSlashRef.current.length === 0) {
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
          setSlashState((prev) => ({ ...prev, open: false }));
          return true;
        }
        return false;
      },
    },
    onFocus: () => setFocused(true),
    onBlur: () => {
      window.setTimeout(() => {
        setFocused(false);
        setSlashState((prev) => ({ ...prev, open: false }));
      }, 150);
    },
    onUpdate: ({ editor: ed }) => {
      onChangeRef.current({ html: ed.getHTML() });
      detectSlashTrigger(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      detectSlashTrigger(ed);
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editMode);
    if (!editMode) {
      setFocused(false);
      setSlashState((prev) => ({ ...prev, open: false }));
    }
  }, [editor, editMode]);

  function detectSlashTrigger(ed: NonNullable<typeof editor>) {
    const { selection } = ed.state;
    if (!selection.empty) {
      setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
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
      setSlashState({ open: true, query, from, to });
      setSlashIndex(0);
    } else {
      setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
    }
  }

  function executeSlashCommand(
    cmd: SlashCommandOption,
    targetEditor: NonNullable<typeof editor> | null = editorRef.current,
  ) {
    if (!targetEditor) return;
    const { from, to } = slashStateRef.current;
    targetEditor.chain().focus().deleteRange({ from, to }).run();
    cmd.run(targetEditor);
    setSlashState({ open: false, query: "", from: 0, to: 0 });
  }

  if (!editor) return null;

  return (
    <div className="relative h-full flex flex-col">
      {/* Subtle formatting bar shown only while focused in Edit mode */}
      {editMode && focused && (
        <div className="mb-2 flex items-center gap-0.5 px-1.5 py-1 rounded-[8px] bg-[#FFF7F9] border border-[#F0DFE3] w-fit shrink-0">
          <PetalTooltip label={t("noteCard.toolbarBold")}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBold().run();
              }}
              className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors ${
                editor.isActive("bold")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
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
                editor.isActive("italic")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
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
                editor.isActive("code")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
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
                editor.isActive("bulletList")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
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
                editor.isActive("taskList")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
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
                editor.isActive("callout")
                  ? "bg-[#C2436B] text-white"
                  : "text-[#716770] hover:bg-white hover:text-[#272127]"
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </PetalTooltip>
        </div>
      )}

      {/* Editor Body */}
      <div
        className={`flex-1 petal-scroll pr-1 ${
          !editMode ? "select-text cursor-default" : ""
        }`}
      >
        <EditorContent editor={editor} />
      </div>

      {/* Slash Command Menu */}
      {editMode && slashState.open && filteredSlash.length > 0 && (
        <div className="absolute left-0 bottom-1 w-52 rounded-[12px] bg-white/96 backdrop-blur-xl border border-[#F0DFE3] shadow-[var(--shadow-popover)] p-1 z-30">
          {filteredSlash.map((cmd, idx) => {
            const Icon = cmd.icon;
            const active = idx === slashIndex;
            return (
              <button
                key={cmd.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  executeSlashCommand(cmd);
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-[8px] text-[12.5px] transition-colors ${
                  active
                    ? "bg-[#FEF1F5] text-[#272127] font-medium"
                    : "text-[#716770] hover:bg-[#FBECF0] hover:text-[#272127]"
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-[#C2436B]" strokeWidth={1.7} />
                <span>{t(cmd.labelKey)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
