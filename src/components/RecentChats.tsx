import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import type { useLumen } from "@/hooks/useLumen";
import { useI18n } from "@/i18n";
import type { Session } from "@/lib/chat";
import { restoreFocus } from "@/lib/restoreFocus";
import { ContentHeight } from "./ui/ContentHeight";
import { InlineRename } from "./ui/InlineRename";
import { PetalPopover } from "./ui/PetalPopover";
import { PetalTooltip } from "./ui/PetalTooltip";

const control = "grid place-items-center size-6 rounded-lg text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--accent) transition-colors";

export function RecentChats({ chat }: { chat: ReturnType<typeof useLumen> }) {
  const { t, locale } = useI18n();
  const date = useMemo(() => new Intl.DateTimeFormat(locale,
    { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), [locale]);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<Session>();
  useDismissMenu(open, root, setOpen);
  useLayoutEffect(() => {
    if (open && deleting) cancel.current?.focus({ preventScroll: true });
  }, [open, deleting]);

  function keep() {
    setDeleting(undefined);
    restoreFocus(() => origin.current);
  }
  function close() {
    setOpen(false);
    restoreFocus(() => opener.current);
  }

  return (
    <div ref={root} className="relative min-w-0 flex-1 mr-2"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (open && deleting && event.key === "Escape") {
          event.preventDefault();
          keep();
        }
      }}
    >
      <button ref={opener} type="button" aria-expanded={open} aria-label={t("lumen.history")}
        disabled={chat.busy}
        onClick={() => {
          setOpen(!open);
          setDeleting(undefined);
          setEditing(undefined);
        }}
        className="h-7 px-2.5 max-w-full rounded-full hover:bg-(--accent-soft) flex items-center gap-1.5 text-[12.5px] font-medium text-(--ink-primary) transition-colors"
      >
        <span className="truncate">{chat.current?.title ?? t("lumen.history")}</span>
        <ChevronDown className="size-3.5 shrink-0 text-(--ink-muted) transition-transform duration-200 motion-reduce:transition-none"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }} strokeWidth={1.5} />
      </button>
      <AnimatePresence>
        {open && (
          <PetalPopover inert={chat.busy} className="absolute top-9 left-0 -right-9 z-40 rounded-[16px] p-1.5 petal-popover text-[12.5px]">
            <ContentHeight>
              <div className="relative">
                {/* Keep the actual scroll container alive behind confirmation. */}
                <div inert={!!deleting} aria-hidden={!!deleting} data-history-list=""
                  className={`petal-scroll max-h-[42vh] transition-opacity duration-150 ${deleting ? "absolute top-0 inset-x-0 opacity-0" : ""}`}>
                  {chat.current && chat.hasDraft() && (
                    <button type="button" onClick={() => { void chat.select(); close(); }}
                      className="w-full rounded-[10px] px-2.5 py-2 text-left font-medium text-(--accent) hover:bg-(--accent-soft) transition-colors">
                      {t("lumen.resumeNew")}
                    </button>
                  )}
                  {!chat.sessions.length && <div className="p-3 text-(--ink-muted)">{t("lumen.historyEmpty")}</div>}
                  {chat.sessions.map(s => (
                    <div key={s.id} data-chat-row=""
                      className={`relative group flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 transition-colors ${s.id === chat.current?.id ? "bg-(--accent-soft)" : "hover:bg-(--card-tint-rose)"}`}>
                      <div className="relative flex-1 min-w-0">
                        <div className="petal-name-line font-medium h-5" data-editing={editing === s.id}>
                          {editing === s.id ? (
                            <InlineRename name={s.title} label={t("lumen.rename")} maxLength={120} saveOnBlur={false}
                              onClose={() => setEditing(undefined)}
                              onSave={name => void chat.modify(s.id, name)} />
                          ) : (
                            <button type="button" className="block w-full text-left truncate after:absolute after:inset-x-0 after:top-0 after:h-[35px]"
                              onClick={() => { void chat.select(s); close(); }}>
                              {s.title}
                            </button>
                          )}
                        </div>
                        <span className="block truncate text-[11px] text-(--ink-secondary)">
                          {chat.hasDraft(s.id) && <span className="text-(--accent) mr-1.5">{t("lumen.draftLabel")}</span>}
                          {Number.isFinite(new Date(s.updatedAt).valueOf()) && date.format(s.updatedAt)}
                        </span>
                      </div>
                      {editing !== s.id && (
                        <div className="relative flex opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <PetalTooltip label={t("lumen.rename")}>
                            <button type="button" aria-label={t("lumen.rename")} data-rename className={control}
                              onClick={() => setEditing(s.id)}>
                              <Pencil className="size-3.5" strokeWidth={1.5} />
                            </button>
                          </PetalTooltip>
                          <PetalTooltip label={t("lumen.remove")}>
                            <button type="button" aria-label={t("lumen.remove")} className={control}
                              onClick={event => { origin.current = event.currentTarget; setDeleting(s); }}>
                              <Trash2 className="size-3.5" strokeWidth={1.5} />
                            </button>
                          </PetalTooltip>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <AnimatePresence mode="popLayout">
                  {deleting && (
                    <PetalPopover role="alertdialog" aria-label={deleting.title} anchored className="p-2 text-(--ink-body)">
                      <p className="font-medium line-clamp-3 [overflow-wrap:anywhere] mb-1">{deleting.title}</p>
                      <p>{t(chat.hasDraft(deleting.id) ? "lumen.confirmDraft" : "lumen.confirm")}</p>
                      <div className="mt-2 flex gap-1 justify-end">
                        <button type="button" tabIndex={0} ref={cancel} onClick={keep} className="h-7 px-3 rounded-[9px] hover:bg-(--accent-soft) transition-colors">
                          {t("settings.cancel")}
                        </button>
                        <button type="button" tabIndex={0} onClick={() => { void chat.modify(deleting.id); close(); }}
                          className="rounded-[9px] bg-(--danger) px-3 h-7 text-white hover:opacity-90 transition-opacity">
                          {t("sidebar.delete")}
                        </button>
                      </div>
                    </PetalPopover>
                  )}
                </AnimatePresence>
              </div>
            </ContentHeight>
          </PetalPopover>
        )}
      </AnimatePresence>
    </div>
  );
}
