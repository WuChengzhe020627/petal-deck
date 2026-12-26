import { folderPath } from "@/lib/folders";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, FileText, Globe2, Library, Pencil, Trash2 } from "lucide-react";
import type { LumenContext, useLumen } from "@/hooks/useLumen";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { popoverMotion, selectionSpring } from "@/lib/motion";
import type { Citation, Message, Session } from "@/lib/chat";
import type { WebSource } from "@/lib/lumenWeb";
import { WebLink } from "./cards/WebLink";
import { sourceCard } from "@/lib/knowledge";
import type { MediaCardData } from "@/types/workspace";
import { ContentHeight } from "./ui/ContentHeight";
import { PetalTooltip } from "./ui/PetalTooltip";
import { StagingPreview } from "./StagingPreview";
import { WorkspacePlanView } from "./WorkspacePlanView";
import { OrganizationView } from "./OrganizationView";
import { MarkdownAnswer } from "./MarkdownAnswer";

type Chat = ReturnType<typeof useLumen>;
type Props = { chat: Chat; ctx: LumenContext };
const iconButton =
  "shrink-0 grid place-items-center size-6 rounded-[8px] text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--accent) disabled:opacity-40";
export function RecentChats({ chat }: { chat: Chat }) {
  const { t, locale } = useI18n();
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    [locale],
  );
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Session>();
  const [deleting, setDeleting] = useState<Session>();
  const [title, setTitle] = useState("");
  const reduced = useReducedMotion();
  useDismissMenu(open, root, setOpen);
  function rename() {
    if (editing && title.trim()) void chat.modify(editing.id, title);
    setEditing(undefined);
  }
  return (
    <div ref={root} className="relative min-w-0 flex-1 mr-2">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t("lumen.history")}
        disabled={chat.busy}
        onClick={() => {
          setOpen(!open);
          setDeleting(undefined);
          setEditing(undefined);
        }}
        className="h-7 px-2.5 max-w-full rounded-full hover:bg-(--accent-soft) flex items-center gap-1.5 text-[12.5px] font-medium text-(--ink-primary) transition-colors"
      >
        <span className="truncate">{chat.current?.title ?? t("lumen.history")}</span>
        <ChevronDown className="size-3.5 shrink-0 text-(--ink-muted)" strokeWidth={1.5} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            {...popoverMotion(reduced)}
            inert={!open || chat.busy}
            className="absolute top-9 left-0 -right-9 z-40 rounded-[16px] p-1.5 petal-popover text-[12.5px]"
          >
            <ContentHeight>
              {deleting ? (
                <div role="alertdialog" className="petal-fade-in p-2 text-(--ink-body)">
                  <p>{t("lumen.confirm")}</p>
                  <div className="mt-2 flex gap-2 justify-end">
                    <button type="button" onClick={() => setDeleting(undefined)}>
                      {t("settings.cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void chat.modify(deleting.id);
                        setOpen(false);
                      }}
                      className="rounded-[9px] bg-(--danger) px-3 h-7 text-white"
                    >
                      {t("sidebar.delete")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="petal-scroll max-h-[42vh]">
                  {!chat.sessions.length && (
                    <div className="p-3 text-(--ink-muted)">{t("lumen.historyEmpty")}</div>
                  )}
                  {chat.sessions.map((s) => (
                    <div
                      key={s.id}
                      className="relative group flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 hover:bg-(--card-tint-rose)"
                    >
                      {s.id === chat.current?.id && (
                        <motion.span
                          layoutId="lumen-session"
                          transition={reduced ? { duration: 0 } : selectionSpring}
                          className="absolute inset-0 rounded-[10px] bg-(--accent-soft) pointer-events-none"
                        />
                      )}
                      <div className="relative flex-1 min-w-0">
                        <div className="petal-name-line font-medium" data-editing={editing === s}>
                          {editing === s ? (
                            <input
                              type="text"
                              autoFocus
                              aria-label={t("lumen.rename")}
                              value={title}
                              maxLength={120}
                              onFocus={e => e.target.select()}
                              onChange={e => setTitle(e.target.value)}
                              onKeyDown={e => {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                if (e.key === "Escape" || e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (e.key === "Enter") rename();
                                  else setEditing(undefined);
                                }
                              }}
                              className="block w-full bg-transparent outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              className="block w-full text-left truncate after:absolute after:inset-x-0 after:top-0 after:h-[35px]"
                              onClick={() => {
                                void chat.select(s);
                                setOpen(false);
                              }}
                            >
                              {s.title}
                            </button>
                          )}
                        </div>
                        <span className="block truncate text-[11px] text-(--ink-secondary)">
                          {Number.isFinite(new Date(s.updatedAt).valueOf()) && date.format(s.updatedAt)}
                        </span>
                      </div>
                      <div className="relative flex w-12 shrink-0">
                        {editing === s ? (
                          <button
                            type="button"
                            className={`ml-auto petal-fade-in text-(--accent) ${iconButton}`}
                            onClick={rename}
                            aria-label={t("sidebar.save")}
                          >
                            <Check className="size-4" strokeWidth={1.5} />
                          </button>
                        ) : (
                          <div className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <PetalTooltip label={t("lumen.rename")}>
                              <button
                                type="button"
                                aria-label={t("lumen.rename")}
                                className={iconButton}
                                onClick={() => {
                                  setTitle(s.title);
                                  setEditing(s);
                                }}
                              >
                                <Pencil className="size-3.5" strokeWidth={1.5} />
                              </button>
                            </PetalTooltip>
                            <PetalTooltip label={t("lumen.remove")}>
                              <button
                                type="button"
                                aria-label={t("lumen.remove")}
                                className={iconButton}
                                onClick={() => setDeleting(s)}
                              >
                                <Trash2 className="size-3.5" strokeWidth={1.5} />
                              </button>
                            </PetalTooltip>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ContentHeight>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function location(ctx: LumenContext, pageId: string) {
  const page = ctx.pages.find((p) => p.id === pageId);
  const space = ctx.spaces.find((s) => s.id === page?.spaceId);
  return space && page ? [space.name, ...folderPath(space, page), page.title].join(" / ") : "";
}

export function WorkspaceFiles({ chat, ctx }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  useDismissMenu(open, root, setOpen);
  const files = open
    ? ctx.cards.flatMap((card) =>
        card.type === "media" && (chat.scope === "global" || card.pageId === ctx.pageId)
          ? (card.data as MediaCardData).items
              .filter((item) => !item.mimeType.startsWith("image/"))
              .map((item) => ({ card, item }))
          : [],
      )
    : [];
  return (
    <div ref={root} className="relative flex">
      <PetalTooltip label={t("lumen.files")} side="top">
        <button
          type="button"
          className={iconButton}
          aria-expanded={open}
          disabled={chat.composerLocked}
          aria-label={t("lumen.files")}
          onClick={() => setOpen(!open)}
        >
          <Library className="size-3.5" strokeWidth={1.5} />
        </button>
      </PetalTooltip>
      {open && (
        <motion.div
          {...popoverMotion(reduced, 3)}
          className="absolute bottom-8 -right-14 z-40 rounded-[14px] p-1.5 petal-popover petal-scroll text-[12px] w-[245px] max-h-52"
        >
          {!files.length && <p className="p-2 text-(--ink-secondary)">{t("lumen.filesEmpty")}</p>}
          {files.map(({ card, item }) => (
            <button
              type="button"
              key={card.id + "/" + item.id}
              onClick={() => {
                setOpen(false);
                void chat.attach([item], card.id);
              }}
              className="w-full text-left px-2 py-1.5 hover:bg-(--accent-soft) rounded-[8px]"
            >
              <span className="block truncate">{item.name}</span>
              <span className="block truncate text-[11px] text-(--ink-secondary)">
                {location(ctx, card.pageId)} / {card.title}
              </span>
            </button>
          ))}
        </motion.div>
      )}
    </div>
  );
}

function Source({ chat, ctx, hit, inline }: Props & { hit: Citation; inline?: boolean }) {
  const { t } = useI18n();
  const card = chat.verified.has(hit) && sourceCard(hit, ctx.cards, ctx.pages);
  const file =
    card &&
    card.type === "media" &&
    (card.data as MediaCardData).items.find((i) => (i.assetId ?? i.id) === hit.assetId);
  const path = card
    ? [location(ctx, card.pageId), card.title || t("canvas.untitledCard"), file && file.name]
        .filter(Boolean)
        .join(" / ")
    : t("lumen.missing");
  const label = "[" + hit.number + "]";
  return (
    <PetalTooltip label={card ? path + " · " + hit.content : path} side="top">
      <button
        type="button"
        disabled={!card}
        onClick={() => void chat.jump(hit)}
        aria-label={label + " " + path}
        className={`max-w-full text-[11.5px] text-(--accent-hover) disabled:text-(--ink-muted) rounded-[9px] hover:bg-(--accent-soft) ${
          inline
            ? "px-1.5 mx-0.5 bg-(--accent-soft) font-medium"
            : "flex gap-1.5 items-start px-1.5 py-0.5 text-left"
        }`}
      >
        <span>{label}</span>
        {!inline && <span className="text-(--ink-secondary)">{path}</span>}
      </button>
    </PetalTooltip>
  );
}

function WebCitation({ source }: { source: WebSource }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const host = new URL(source.url).hostname;
  return (
    <PetalTooltip side="top" label={host + " · " + source.title}>
      <button
        type="button"
        aria-label={t("lumen.revealWeb", { number: source.number }) + " · " + host}
        className="mx-0.5 inline-flex items-center gap-0.5 rounded-[9px] px-1.5 bg-(--accent-soft) text-[11.5px] font-medium text-(--accent-hover) hover:bg-(--card-tint-rose)"
        onClick={(event) => {
          // Citation numbers restart with each reply. Never interpret model
          // output as a URL or open an external site from the inline chip.
          const reply = event.currentTarget.closest("[data-lumen-reply]");
          const link = reply?.querySelector<HTMLElement>(
            `[data-web-source="${source.number}"] [role="link"]`,
          );
          if (!link) return;
          link.focus({ preventScroll: true });
          link.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "nearest" });
          link
            .getAnimations()
            .filter((a) => a.id === "petal-web-source")
            .forEach((a) => a.cancel());
          link.animate(
            [
              { backgroundColor: "var(--accent-soft)", boxShadow: "inset 0 0 0 1px var(--accent)" },
              { backgroundColor: "transparent", boxShadow: "inset 0 0 0 1px transparent" },
            ],
            { duration: reduced ? 0 : 1400, easing: "ease-out", id: "petal-web-source" },
          );
        }}
      >
        <Globe2 aria-hidden className="size-2.5" strokeWidth={1.5} />
        [W{source.number}]
      </button>
    </PetalTooltip>
  );
}

export function Transcript({ ctx, chat }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const el = viewport.current!;
    // Follow the composer edge only when the reader was already at the end.
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (chat.stream === "") pinned.current = true;
    const el = viewport.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages, chat.stream, chat.conflict]);
  return (
    <div
      ref={viewport}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
      }}
      role="log"
      className="petal-scroll h-full px-4 py-4 text-[13px] leading-[1.6] text-(--ink-body) space-y-4 select-text [overflow-wrap:anywhere]"
    >
      {chat.messages.map((message, i) => (
        <MessageRow
          key={message.id}
          message={message}
          stream={i === chat.messages.length - 1 ? chat.stream : undefined}
          chat={chat}
          ctx={ctx}
        />
      ))}
    </div>
  );
}

// Streaming only changes the last line. Reuse previous replies and their
// previews while the composer or typewriter updates.
const MessageRow = memo(
  function MessageRow({ chat, ctx, message, stream }: Props & { message: Message; stream?: string }) {
    const { t } = useI18n();
    const { content, stage, citations } = message;
    if (message.role === "user")
      return (
        <div className="max-w-[88%] w-fit ml-auto">
          <div className="mb-1 text-right text-[11px] text-(--ink-muted)">
            {citations.searched && <span>{t("lumen.web")} · </span>}
            {citations.organization ? t("organize.heading") : citations.scope === "global"
              ? t("lumen.all")
              : location(ctx, citations.pageId) || t("lumen.missing")}
          </div>
          <div className="rounded-[14px] px-3 py-2 bg-(--accent-soft) whitespace-pre-wrap">
            {citations.files?.map((name, i) => (
              <div key={i} className="flex gap-1 items-center text-[11.5px] text-(--accent-hover)">
                <FileText strokeWidth={1.5} className="size-3 shrink-0" />
                {name}
              </div>
            ))}
            {content}
          </div>
        </div>
      );
    return (
      <div data-lumen-reply>
        <MarkdownAnswer
          source={stream ?? content}
          streaming={stream !== undefined}
          pending={t(chat.searching ? "lumen.webSearching" : "lumen.pending")}
          citation={(id) => {
            const web = citations.web?.find((s) => "W" + s.number === id);
            if (web) return <WebCitation source={web} />;
            const hit = citations.sources.find((s) => String(s.number) === id);
            return hit ? <Source chat={chat} ctx={ctx} hit={hit} inline /> : "[" + id + "]";
          }}
        />
        {citations.sources.length > 0 && (
          <div
            className="mt-1.5 flex flex-col items-start [&>span]:max-w-full"
            aria-label={t("lumen.sources")}
          >
            {citations.sources.map((hit) => (
              <Source key={hit.number} chat={chat} ctx={ctx} hit={hit} />
            ))}
          </div>
        )}
        {!!citations.web?.length && (
          <div
            className="mt-2 space-y-1 text-[11.5px] text-(--ink-secondary)"
            aria-label={t("lumen.webSources")}
          >
            <div className="flex items-center gap-1">
              <Globe2 className="size-3" strokeWidth={1.5} />
              {t("lumen.webSources")}
            </div>
            {citations.web.map((source) => (
              <div key={source.number} data-web-source={source.number}>
                <WebLink
                  address={source.url}
                  label={source.title}
                  className="w-full px-1.5 py-1 hover:bg-(--accent-soft)"
                >
                  <span className="text-(--accent-hover)">[W{source.number}]</span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-(--ink-body)">{source.title}</span>
                    <span className="block truncate">{new URL(source.url).hostname}</span>
                  </span>
                </WebLink>
              </div>
            ))}
          </div>
        )}
        {citations.searched && !citations.web?.length && (
          <p className="mt-1 text-[11.5px] text-(--ink-secondary)">{t("lumen.webUncited")}</p>
        )}
        {(["stopped", "empty", "fallback", "partial"] as const).map(
          (k) =>
            citations[k] && (
              <p key={k} className="mt-1 text-[11.5px] text-(--ink-secondary)">
                {t(`lumen.${k}`)}
              </p>
            ),
        )}
        {stage && ("kind" in stage && stage.kind === "organization" ? (
          <OrganizationView plan={stage} spaces={ctx.spaces} pages={ctx.pages} busy={chat.busy}
            issue={chat.planFailure?.id === message.id ? t(`lumen.${chat.planFailure.issue}`) : undefined}
            onOpenPage={ctx.onOpenPage}
            onRun={(draft, action) => void chat.reviewMoves(message, draft, action)} />
        ) : "kind" in stage ? (
          <WorkspacePlanView
            plan={stage}
            spaces={ctx.spaces}
            pages={ctx.pages}
            busy={chat.busy}
            generating={chat.generating === message.id}
            issue={chat.planFailure?.id === message.id ? t(`lumen.${chat.planFailure.issue}`) : undefined}
            onRun={(draft, action) => void chat.runPlan(message, draft, action)}
            onStop={chat.stop}
          />
        ) : (
          <StagingPreview
            stage={stage}
            busy={chat.busy}
            conflict={chat.conflict === message.id}
            path={location(ctx, stage.pageId) || t("lumen.missing")}
            onResolve={(apply, count) => void chat.decide(message, apply, count)}
          />
        ))}
      </div>
    );
  },
  (prev, next) =>
    prev.ctx === next.ctx &&
    prev.message === next.message &&
    prev.stream === next.stream &&
    prev.chat.searching === next.chat.searching &&
    prev.chat.verified === next.chat.verified &&
    prev.chat.busy === next.chat.busy &&
    prev.chat.generating === next.chat.generating &&
    prev.chat.planFailure === next.chat.planFailure &&
    prev.chat.conflict === next.chat.conflict,
);
