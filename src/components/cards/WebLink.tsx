import { useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useI18n } from "@/i18n";
import { isTauriRuntime } from "@/lib/platform";
import { PetalTooltip } from "../ui/PetalTooltip";
import { CardField } from "./CardFields";

// Accept a pasted web address without asking the OS to interpret a scheme,
// credentials, file path or command from an imported card.
function webUrl(address: string) {
  const text = address.trim();
  if (!text || /[\\\x00-\x1f]/.test(text)) return;
  const explicit = /^https?:\/\//i.test(text);
  if (!explicit && !/^[^\s.:/?#@]+(?:\.[^\s.:/?#@]+)+(?::\d+)?(?:[/?#]|$)/.test(text)) return;
  try {
    const url = new URL(explicit ? text : `https://${text}`);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // An incomplete address can still be edited and saved.
  }
}

export function WebAddress({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  return (
    <div onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <CardField
        url
        label={label}
        value={value}
        onChange={onChange}
        className="text-[12px] text-(--ink-secondary)"
      />
      {!focused && value.trim() && !webUrl(value) && (
        <span role="status" className="text-[11.5px] text-(--danger)" data-find-ignore>
          {t("bookmarkCard.invalid")}
        </span>
      )}
    </div>
  );
}

export function WebLink({
  address,
  children,
  className,
  label,
}: {
  address: string;
  children: ReactNode;
  className: string;
  label: string;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const href = webUrl(address);
  const tooltip = href ? label : t("bookmarkCard.invalid");

  async function open(event: React.MouseEvent<HTMLButtonElement>) {
    if (!href) return;
    const selection = window.getSelection();
    if (
      event.detail &&
      selection &&
      !selection.isCollapsed &&
      event.currentTarget.contains(selection.anchorNode)
    )
      return;
    setFailed(false);
    try {
      if (isTauriRuntime()) await openUrl(href);
      else window.open(href, "_blank", "noopener,noreferrer");
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button
        type="button"
        role="link"
        aria-label={`${tooltip} · ${address}`}
        aria-disabled={!href}
        data-find-text
        onClick={(event) => void open(event)}
        className={`group/link flex items-start gap-2 min-w-0 max-w-full rounded-[9px] text-left select-text [overflow-wrap:anywhere] ${className}`}
      >
        {children}
        <PetalTooltip label={tooltip}>
          <ExternalLink
            className="size-3.5 mt-0.5 shrink-0 text-(--ink-muted) group-hover/link:text-(--accent) transition-colors"
            strokeWidth={1.5}
          />
        </PetalTooltip>
      </button>
      {failed && (
        <div role="status" data-find-ignore className="mt-1 text-[11.5px] text-(--danger)">
          {t("bookmarkCard.failed")}
        </div>
      )}
    </>
  );
}
