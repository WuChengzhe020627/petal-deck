import { pageLabels } from "@/lib/pageLabels";
import { folderPath } from "@/lib/folders";
import { observeSize } from "@/lib/observeSize";
import { memo, useLayoutEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FileText, Globe2, Library } from "lucide-react";
import type { LumenContext, useLumen } from "@/hooks/useLumen";
import { useButtonMenu } from "@/hooks/useButtonMenu";
import { useI18n } from "@/i18n";
import { PetalPopover } from "./ui/PetalPopover";
import type { Citation, Message } from "@/lib/chat";
import type { WebSource } from "@/lib/lumenWeb";
import { WebLink } from "./cards/WebLink";
import { sourceCard } from "@/lib/knowledge";
import type { CardRecord, MediaCardData } from "@/types/workspace";
import { PetalTooltip } from "./ui/PetalTooltip";
import { StagingPreview } from "./StagingPreview";
import { WorkspacePlanView } from "./WorkspacePlanView";
import { OrganizationView } from "./OrganizationView";
import { MarkdownAnswer } from "./MarkdownAnswer";

type Chat = ReturnType<typeof useLumen>;
type Props = { chat: Chat; ctx: LumenContext };
const iconButton =
  "shrink-0 grid place-items-center size-6 rounded-[8px] text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--accent) disabled:opacity-40";
function location(ctx: LumenContext, pageId: string) {
  const entry = pageLabels(ctx.pages, ctx.config.locale).get(pageId);
  const space = ctx.spaces.find(s => s.id === entry?.page.spaceId);
  return space && entry ? [space.name, ...folderPath(space, entry.page), entry.label].join(" / ") : "";
}

function cardPath(ctx: LumenContext, card: CardRecord, untitled: string) {
  const title = card.showTitle && card.title.trim() ? card.title : untitled;
  return [location(ctx, card.pageId), title].filter(Boolean).join(" / ");
}

export function WorkspaceFiles({ chat, ctx }: Props) {
  const { t } = useI18n();
  const menu = useButtonMenu(ctx.config.aiPanelCollapsed);
  const files = menu.open
    ? ctx.cards.flatMap((card) =>
        card.type === "media" && (chat.scope === "global" || card.pageId === ctx.pageId)
          ? (card.data as MediaCardData).items
              .filter((item) => !item.mimeType.startsWith("image/"))
              .map((item) => ({ card, item }))
          : [],
      )
    : [];
  return (
    <div {...menu.rootProps} className="relative flex">
      <PetalTooltip label={t("lumen.files")} side="top">
        <button
          type="button"
          className={iconButton}
          {...menu.triggerProps}
          disabled={chat.composerLocked}
          aria-label={t("lumen.files")}
        >
          <Library className="size-3.5" strokeWidth={1.5} />
        </button>
      </PetalTooltip>
      <AnimatePresence>
        {menu.open && (
          <PetalPopover offset={3} style={{ transformOrigin: "bottom right" }}
            className="absolute bottom-8 -right-14 z-40 rounded-[14px] p-1.5 petal-popover text-[12px] w-[245px]">
            {!files.length && <p role="status" className="p-2 text-(--ink-secondary)">{t("lumen.filesEmpty")}</p>}
            <div {...menu.listProps} className="relative petal-scroll max-h-52">
              {files.map(({ card, item }) => (
                <button key={card.id + "/" + item.id} type="button" role="menuitem" {...menu.itemProps}
                  onClick={() => {
                    menu.dismiss();
                    void chat.attach([item], card.id);
                  }}
                  className="block w-full text-left px-2 py-1.5 focus:bg-(--accent-soft) rounded-[8px] transition-colors"
                >
                  <span className="block truncate">{item.name}</span>
                  <span className="block truncate text-[11px] text-(--ink-secondary)">
                    {cardPath(ctx, card, t("canvas.untitledCard"))}
                  </span>
                </button>
              ))}
            </div>
          </PetalPopover>
        )}
      </AnimatePresence>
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
    ? [cardPath(ctx, card, t("canvas.untitledCard")), file && file.name]
        .filter(Boolean)
        .join(" / ")
    : t("lumen.missing");
  const label = "[" + hit.number + "]";
  // Historical excerpts can start with the title even after it is hidden.
  const tooltip = card && (card.showTitle || file) ? path + " · " + hit.content : path;
  return (
    <PetalTooltip label={tooltip} side="top">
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
        <span className="shrink-0 whitespace-nowrap">{label}</span>
        {!inline && <span className="min-w-0 text-(--ink-secondary)">{path}</span>}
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
    return observeSize(el, () => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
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
      className="petal-fade-in petal-scroll h-full px-4 py-4 text-[13px] leading-[1.6] text-(--ink-body) space-y-4 select-text [overflow-wrap:anywhere]"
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
          <OrganizationView plan={stage} message={message} cache={chat.reviews}
            spaces={ctx.spaces} pages={ctx.pages} cards={ctx.cards} busy={chat.busy}
            issue={chat.planFailure?.id === message.id ? t(`lumen.${chat.planFailure.issue}`) : undefined}
            onOpenPage={ctx.onOpenPage}
            onRun={(draft, action) => void chat.reviewMoves(message, draft, action)} />
        ) : "kind" in stage ? (
          <WorkspacePlanView
            plan={stage}
            message={message}
            cache={chat.reviews}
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
