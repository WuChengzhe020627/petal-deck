import type { ButtonHTMLAttributes, ClipboardEventHandler } from "react";
import type { LucideIcon } from "lucide-react";
import { PetalTooltip } from "../ui/PetalTooltip";

export interface CardProps<T> {
  data: T;
  editMode: boolean;
  onChange: (next: T) => void;
  findQuery?: string;
}

export function matchesFind(value: string, query?: string) {
  return !!query && value.replace(/\s+/g, " ").toLowerCase().includes(query.toLowerCase());
}

// The same text determines intrinsic size and line breaks in both modes.
// A native textarea fills that rectangle so its default dimensions cannot
// change table track sizing, flex basis, or the height of a wrapped field.
export function InlineField({
  value,
  label,
  className,
  editMode,
  onChange,
  onPaste,
  multiline,
}: {
  value: string;
  label: string;
  className: string;
  editMode: boolean;
  onChange: (value: string) => void;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
  multiline?: boolean;
}) {
  return (
    <span
      className={`petal-name-line block whitespace-pre-wrap [overflow-wrap:anywhere] select-text ${className}`}
    >
      <span
        className={editMode ? "invisible" : undefined}
        aria-hidden={editMode || undefined}
        data-find-ignore={editMode ? "" : undefined}
      >
        {value}
        {(!value || value.endsWith("\n")) && <br />}
      </span>
      {editMode && (
        <textarea
          rows={1}
          autoComplete="off"
          aria-label={label}
          placeholder={label}
          value={value}
          onPaste={onPaste}
          onKeyDown={(event) => {
            if (
              multiline ||
              event.key !== "Enter" ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
          onChange={(e) => onChange(e.target.value)}
          className="block absolute inset-0 w-full h-full bg-transparent resize-none overflow-hidden outline-none placeholder:text-(--ink-muted)/70 whitespace-pre-wrap [overflow-wrap:anywhere]"
        />
      )}
    </span>
  );
}

export function CardAction({
  label,
  icon: Icon,
  danger,
  side,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  side?: "top" | "bottom";
}) {
  return (
    <PetalTooltip label={label} side={side}>
      <button
        {...props}
        type="button"
        aria-label={label}
        className={`grid place-items-center size-6 rounded-full transition-colors text-(--ink-secondary) disabled:opacity-30 enabled:hover:bg-(--accent-soft) aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent) ${
          danger ? "enabled:hover:text-(--danger)" : "enabled:hover:text-(--accent-hover)"
        }`}
      >
        <Icon className="size-3.5" strokeWidth={1.5} />
      </button>
    </PetalTooltip>
  );
}

// Keep labels at reading size while editing. URL fields use text inputs to
// avoid browser validation popovers.
export function CardField({
  label,
  value,
  onChange,
  multiline,
  url,
  className = "text-[12.5px] text-(--ink-body)",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  url?: boolean;
  className?: string;
}) {
  const props = {
    "aria-label": label,
    placeholder: label,
    value,
    autoComplete: "off",
    className: `block w-full min-w-0 bg-transparent outline-none placeholder:text-(--ink-muted)/70 ${className}`,
  };
  return (
    <div className="petal-name-line min-w-0">
      {multiline ? (
        <textarea
          {...props}
          rows={2}
          className={`${props.className} petal-scroll resize-none min-h-10 max-h-44 [field-sizing:content]`}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...props}
          type="text"
          inputMode={url ? "url" : undefined}
          spellCheck={url ? false : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

export function EmptyCard({ children }: { children: string }) {
  return (
    <div
      data-find-ignore
      className="select-none grid place-items-center h-full text-center text-[12px] text-(--ink-muted)"
    >
      {children}
    </div>
  );
}
