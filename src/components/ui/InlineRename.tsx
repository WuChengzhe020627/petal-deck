import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { useI18n } from "@/i18n";
import { restoreFocus } from "@/lib/restoreFocus";
import { PetalTooltip } from "./PetalTooltip";

interface InlineRenameProps {
  id?: string;
  label: string;
  name: string;
  maxLength?: number;
  saveOnBlur?: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
  returnFocus?: React.RefObject<HTMLButtonElement | null>;
}

export function InlineRename({
  id,
  label,
  name,
  maxLength,
  saveOnBlur = true,
  onSave,
  onClose,
  returnFocus,
}: InlineRenameProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(name);
  const finished = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  function finish(save: boolean, keyboard = false) {
    if (finished.current) return;
    finished.current = true;
    const value = draft.trim();
    if (save && value && value !== name) onSave(value);
    if (keyboard) {
      const row = input.current?.closest(".petal-sidebar-row, [data-chat-row]");
      restoreFocus(() => returnFocus?.current ?? row?.querySelector<HTMLButtonElement>("[data-rename]"));
    }
    onClose();
  }

  return (
    <div
      data-save-on-blur={saveOnBlur ? "" : undefined}
      className="flex flex-1 min-w-0 items-center gap-1.5 text-(--ink-primary)"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) finish(saveOnBlur);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key !== "Escape" && event.key !== "Enter") return;
        event.stopPropagation();
        event.preventDefault();
        finish(event.key === "Enter", true);
      }}
    >
      <span className="flex-1 min-w-0">
        <input
          ref={input}
          id={id}
          autoFocus
          aria-label={label}
          maxLength={maxLength}
          value={draft}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setDraft(event.target.value)}
          className="block w-full bg-transparent outline-none"
        />
      </span>
      <PetalTooltip label={t("settings.saveName")}>
        <button
          type="button"
          aria-label={t("settings.saveName")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => finish(true, true)}
          className="petal-reveal size-5 grid place-items-center rounded-full text-(--accent) bg-(--accent-soft) hover:bg-(--accent) hover:text-white transition-colors"
        >
          <Check className="size-3.5" strokeWidth={1.5} />
        </button>
      </PetalTooltip>
    </div>
  );
}
