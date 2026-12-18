import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { useI18n } from "@/i18n";
import { PetalTooltip } from "./PetalTooltip";

interface InlineRenameProps {
  id?: string;
  label: string;
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
  returnFocus?: React.RefObject<HTMLButtonElement | null>;
}

export function InlineRename({
  id,
  label,
  name,
  onSave,
  onClose,
  returnFocus,
}: InlineRenameProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(name);
  const finished = useRef(false);

  function finish(save: boolean, keyboard = false) {
    if (finished.current) return;
    finished.current = true;
    const value = draft.trim();
    if (save && value && value !== name) onSave(value);
    onClose();
    if (keyboard && returnFocus) {
      requestAnimationFrame(() =>
        returnFocus.current?.focus({ preventScroll: true }),
      );
    }
  }

  return (
    <div
      className="flex flex-1 min-w-0 items-center gap-1.5 text-(--ink-primary)"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) finish(true);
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
          id={id}
          autoFocus
          aria-label={label}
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
          onClick={() => finish(true)}
          className="petal-reveal size-5 grid place-items-center rounded-full text-(--accent) bg-(--accent-soft) hover:bg-(--accent) hover:text-white transition-colors"
        >
          <Check className="size-3.5" strokeWidth={1.5} />
        </button>
      </PetalTooltip>
    </div>
  );
}
