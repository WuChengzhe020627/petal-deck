import { useLayoutEffect, useRef, useState } from "react";
import { motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useUnsavedEdit } from "@/hooks/useUnsavedEdit";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { useI18n } from "@/i18n";
import { renderMath } from "@/lib/renderMath";
import { PetalPopover } from "../ui/PetalPopover";
import { insertNoteNode } from "./noteInsert";

export interface FormulaTarget {
  pos: number;
  node: Node;
  // A new formula lives only in the dialog until Save. Validate the original
  // insertion point against the exact document that opened the dialog.
  baseline?: Node;
}

interface Props {
  editor: Editor;
  target: FormulaTarget;
  onClose: () => void;
}

export function FormulaEditor({ editor, target: { pos, node, baseline }, onClose }: Props) {
  const { t } = useI18n();
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const [latex, setLatex] = useState<string>(node.attrs.latex);
  const [conflict, setConflict] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const dirty = latex !== node.attrs.latex;
  useUnsavedEdit(present && dirty);
  const canSave = /[^\p{White_Space}\p{C}]/u.test(latex) && !conflict;

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [conflict]);
  useLayoutEffect(() => {
    if (preview.current) renderMath(preview.current, latex, node.isBlock);
  }, [latex, node]);

  const close = () => {
    onClose();
    if (!editor.isDestroyed && editor.isEditable) editor.view.focus();
  };

  return (
    <motion.div
      inert={!present}
      aria-hidden={!present}
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--ink-primary)/15 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.14 }}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!dirty) close();
      }}
    >
      <PetalPopover className="petal-fixed-ink petal-popover petal-scroll max-h-full w-full max-w-[400px] rounded-[18px] p-4">
        <form
          role="dialog"
          aria-modal="true"
          aria-label={t("noteCard.formula")}
          className="flex flex-col gap-3 text-[13px]"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave || !present) return;
            if (dirty) {
              if (editor.isDestroyed || !editor.isEditable || (baseline
                ? editor.state.doc !== baseline
                : pos >= editor.state.doc.content.size || editor.state.doc.nodeAt(pos) !== node)) {
                setConflict(true);
                return;
              }
              if (baseline) {
                if (!insertNoteNode(editor, pos, node.type.create({ latex }), !!reduced)) {
                  setConflict(true);
                  return;
                }
              } else {
                editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex }));
              }
            }
            close();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
            if (event.key === "Enter" && event.target === input.current && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }
            if (event.key !== "Tab") return;
            const last = canSave ? save.current : cancel.current;
            if (event.shiftKey && event.target === input.current) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && event.target === last) {
              event.preventDefault();
              input.current?.focus();
            }
          }}
        >
          <label className="flex flex-col gap-2 font-medium">
            {t("noteCard.formula")}
            <textarea
              ref={input}
              value={latex}
              placeholder={t("noteCard.formulaPlaceholder")}
              rows={3}
              spellCheck={false}
              onChange={(event) => setLatex(event.target.value)}
              className="petal-field petal-scroll resize-none rounded-[10px] p-2.5 font-mono font-normal"
            />
          </label>
          <div className="petal-scroll flex h-20 flex-col items-center text-[15px]">
            <div className="my-auto shrink-0" ref={preview} />
          </div>
          {conflict && <p role="alert" className="petal-reveal text-(--danger)">
            {t(baseline ? "noteCard.insertConflict" : "noteCard.formulaConflict")}
          </p>}
          <div className="flex justify-end gap-2">
            <button ref={cancel} type="button" className="petal-tool" onClick={close}>
              {t("sidebar.cancel")}
            </button>
            <button ref={save} type="submit" disabled={!canSave}
              className="rounded-full bg-(--accent) px-3.5 text-white transition-colors hover:bg-(--accent-hover) disabled:opacity-50">
              {t("sidebar.save")}
            </button>
          </div>
        </form>
      </PetalPopover>
    </motion.div>
  );
}
