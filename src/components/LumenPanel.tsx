import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  FolderTree,
  Globe2,
  Maximize2,
  Minimize2,
  Paperclip,
  Pencil,
  Plus,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import { useButtonMenu } from "@/hooks/useButtonMenu";
import { useRailResize } from "@/hooks/useRailResize";
import { useI18n } from "@/i18n";
import { railTransition, popoverMotion, selectionSpring } from "@/lib/motion";
import { railSizes } from "@/lib/railWidth";
import { useLumen, type LumenContext } from "@/hooks/useLumen";
import { acceptedAttachments } from "@/lib/knowledge";
import { detectHostPlatform, isTauriRuntime } from "@/lib/platform";
import { RecentChats, Transcript, WorkspaceFiles } from "./LumenConversation";
import { OrganizationPicker } from "./OrganizationPicker";
import { ContentHeight } from "./ui/ContentHeight";
import { LumenMark } from "./LumenMark";
import { PetalTooltip } from "./ui/PetalTooltip";

interface LumenPanelProps extends LumenContext {
  onUnfinished: (unfinished: boolean) => void;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onSelectChatModel: (id: string) => void;
  onOpenSettings: () => void;
}

// Reserve a readable strip of canvas and its 8 px divider. The container
// excludes the sidebar, so the limit follows its animation on the same frame.
const canvasAndGap = 300 + 8;

// Measure a hidden copy of the text at the actual panel width. Never reset
// the live textarea's height while typing, which loses the caret scroll.
function useDraftHeight() {
  const editor = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [compactHeight, setCompactHeight] = useState(42);
  const [fullHeight, setFullHeight] = useState(126);
  const limit = 6 * 21;
  useLayoutEffect(() => {
    const copy = mirror.current!;
    const observer = new ResizeObserver(() => {
      const height = Math.max(42, Math.min(limit, copy.offsetHeight));
      setCompactHeight(height);
      if (height < limit) setExpanded(false);
    });
    observer.observe(copy);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const field = editor.current!;
    const room = transcript.current!;
    const observer = new ResizeObserver(() => {
      // The transcript and draft share a fixed budget. Leave space for the
      // latest reply and stop at a complete line, even with several files.
      const total = Math.round(room.getBoundingClientRect().height + field.getBoundingClientRect().height);
      setFullHeight(Math.max(limit, Math.floor((total - 88) / 21) * 21));
      if (document.activeElement === field && field.selectionStart === field.value.length) {
        field.scrollTop = field.scrollHeight;
      }
    });
    observer.observe(field);
    observer.observe(room);
    return () => observer.disconnect();
  }, []);
  return {
    editor,
    transcript,
    mirror,
    expanded,
    setExpanded,
    expandable: compactHeight >= limit && fullHeight > limit,
    height: expanded ? fullHeight : compactHeight,
  };
}

// A name change should only affect this pill. Animate its natural width
// without scaling the glyphs or replaying the empty conversation.
function ModelLabel({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const width = useRef<number>(undefined);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const label = ref.current!;
    const before = width.current;
    const after = label.offsetWidth;
    width.current = after;
    if (reduced || before === undefined || before === after) return;
    const resize = label.animate({ width: [before + "px", after + "px"] }, { duration: 210, easing: "ease-out" });
    return () => {
      if (resize.playState === "running") width.current = label.getBoundingClientRect().width;
      resize.cancel();
    };
  }, [name, reduced]);
  return (
    <span ref={ref} className="truncate">
      <span className="petal-fade-in" key={name}>{name}</span>
    </span>
  );
}

// A visible prefix makes the destination explicit, survives draft recovery
// and can always be removed without losing an attachment or the question.
function PlanMenu({ disabled, choose }: { disabled: boolean; choose: (prefix: string) => void }) {
  const { t } = useI18n();
  const menu = useButtonMenu();
  const reduced = useReducedMotion();
  return (
    <div {...menu.rootProps} className="relative">
      <PetalTooltip label={t("lumen.planStart")}>
        <button type="button" {...menu.triggerProps} aria-label={t("lumen.planStart")} disabled={disabled}
          className="size-7 rounded-full grid place-items-center text-(--ink-secondary) hover:bg-(--accent-soft) aria-expanded:bg-(--accent-soft) aria-expanded:text-(--accent) transition-colors">
          <FolderTree className="size-3.5" strokeWidth={1.5} />
        </button>
      </PetalTooltip>
      <AnimatePresence>
        {menu.open && !disabled && (
          <motion.div {...popoverMotion(reduced)} style={{ transformOrigin: "top right" }}
            className="absolute right-0 top-9 z-40 w-[226px] petal-popover rounded-[14px] p-1.5">
            <div {...menu.listProps}>
              {["/space", "/pages", "/organize"].map(prefix => (
                <button key={prefix} {...menu.itemProps} type="button" role="menuitem"
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[12px] text-(--ink-primary) hover:bg-(--accent-soft) focus:bg-(--accent-soft) transition-colors"
                  onClick={() => { menu.dismiss(); choose(prefix); }}>
                  {t(prefix === "/space" ? "lumen.planNew" : prefix === "/pages" ? "lumen.planHere" : "organize.heading")}
                  <span aria-hidden className="text-[11px] text-(--ink-muted)">{prefix}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function LumenPanel(props: LumenPanelProps) {
  const { config, onWidthChange, onWidthCommit, onSelectChatModel, onOpenSettings } = props;
  const { aiPanelCollapsed: collapsed, aiPanelWidth: width, chatModels, activeChatModelId } = config;
  const fitted = `clamp(${railSizes.right.min}px, 100cqw - ${canvasAndGap}px, ${width}px)`;
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const chat = useLumen(props);
  const { scope, draft, setDraft, busy } = chat;
  const unfinished = busy || !!draft.trim() || chat.files.length > 0 || !!chat.alternate;
  const { onUnfinished } = props;
  useLayoutEffect(() => onUnfinished(unfinished), [onUnfinished, unfinished]);
  const picker = useRef<HTMLInputElement>(null);
  const { editor, transcript, mirror, expanded, expandable, height, setExpanded } = useDraftHeight();
  const resume = () => requestAnimationFrame(() => editor.current?.focus({ preventScroll: true }));
  const streaming = chat.stream !== undefined;
  const empty = !chat.messages.length && !streaming;
  const greeting = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  // Anchor the empty state to the island. If a very tall draft would cover
  // it, dissolve it in place rather than pushing it behind the header.
  useLayoutEffect(() => {
    const mark = greeting.current;
    const info = details.current;
    const space = transcript.current;
    if (!empty || !mark || !space || !info) return;
    const fit = () => {
      const available = space.clientHeight - mark.parentElement!.offsetTop - 20;
      const compact = available < mark.offsetHeight;
      const hidden = available < info.offsetTop;
      if (info.inert !== compact) info.inert = compact;
      if (mark.inert !== hidden) mark.inert = hidden;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(mark);
    observer.observe(space);
    return () => observer.disconnect();
  }, [empty]);
  const models = useButtonMenu();
  const { startResize, resizing } = useRailResize({
    side: "right",
    width,
    collapsed,
    onWidthChange,
    onWidthCommit,
  });

  const activeModel = chatModels.find((m) => m.id === activeChatModelId) ?? chatModels[0];

  const hint = config.openrouterApiKey.trim() && activeModel
    ? t("lumen.shellReady", { model: activeModel.displayName })
    : t("lumen.shellStatus");
  const { setOpen } = models;
  useEffect(() => {
    if (collapsed) setOpen(false);
  }, [collapsed, setOpen]);

  return (
    <motion.div
      initial={false}
      animate={{
        "--lumen-open": collapsed ? 0 : 1,
        opacity: collapsed ? 0 : 1,
      }}
      style={{ width: `calc((${fitted} + 8px) * var(--lumen-open))` }}
      transition={resizing || prefersReduced ? { duration: 0 } : railTransition}
      inert={collapsed}
      className="h-full shrink-0 overflow-clip flex items-stretch"
      aria-hidden={collapsed}
    >
      {/* 8px concentric gap drag handle between Main Canvas and Lumen Island */}
      <div
        onMouseDown={event => {
          const area = event.currentTarget.closest<HTMLElement>(".petal-work-area");
          startResize(event, area ? area.clientWidth - canvasAndGap : undefined);
        }}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#D96B88]/45 transition-colors" />
      </div>

      {/* Right Floating Frosted White Island */}
      <section
        style={{ width: fitted }}
        aria-label={t("lumen.title")}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void chat.attach(Array.from(event.dataTransfer.files));
        }}
        className="h-full shrink-0 rounded-[20px] petal-island flex flex-col overflow-hidden [container-type:size]"
      >
        {/* Top Conversation Strip */}
        <div className="shrink-0">
          <div className="h-11 px-3.5 flex items-center justify-between">
            <RecentChats key={String(collapsed)} chat={chat} />
            <PlanMenu key={"plan-" + collapsed} disabled={busy} choose={prefix => {
              setDraft(prefix + " " + draft.trimStart().replace(/^\/(?:space|pages|organize)(?:\s+|$)/i, ""));
              resume();
            }} />
            <OrganizationPicker space={chat.picking} pages={props.pages} cards={props.cards}
              saves={props.saves} indexVersion={props.indexVersion}
              semanticModel={isTauriRuntime() ? (config.semanticSearch ? config.embeddingModel : "") : undefined}
              model={config.llmModel} onFinish={selection => {
                chat.finishPicking(selection);
                resume();
              }} />
            <PetalTooltip label={t("lumen.newChat")}>
              <button
                type="button"
                aria-label={t("lumen.newChat")}
                disabled={busy}
                onClick={() => void chat.select()}
                className="w-7 h-7 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
              >
                <Plus className="w-4 h-4" strokeWidth={1.6} />
              </button>
            </PetalTooltip>
          </div>
        </div>

        <div ref={transcript} className="relative min-h-[88px] flex-1">
          <AnimatePresence initial={false}>
            {empty && (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, pointerEvents: "none" }}
                transition={{ duration: prefersReduced ? 0 : 0.22 }}
                className="absolute inset-x-0 top-[calc(50cqh-198px)]"
              >
                <div
                  ref={greeting}
                  className="flex flex-col items-center px-6 text-center select-none transition-opacity duration-150 motion-reduce:transition-none inert:opacity-0"
                >
                  <LumenMark className="w-14 h-14 mb-2.5" />
                  <div className="font-display text-[23px] font-medium leading-7 text-(--ink-primary)">
                    {t("lumen.shellTitle")}
                  </div>
                  <div
                    ref={details}
                    className="flex flex-col items-center transition-opacity duration-150 motion-reduce:transition-none inert:opacity-0"
                  >
                    <p className="mt-1.5 text-[13px] text-(--ink-secondary) leading-relaxed max-w-[244px] min-h-[2lh] line-clamp-2 text-balance [overflow-wrap:anywhere]">
                      <span className="petal-fade-in" key={hint}>{hint}</span>
                    </p>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="mt-4 h-7 px-3.5 rounded-full bg-(--card-tint-rose) hover:bg-(--accent-soft) text-[12px] font-medium text-(--ink-primary) border border-(--card-border) flex items-center gap-1.5"
                    >
                      <SlidersHorizontal className="size-3 text-(--accent)" strokeWidth={1.5} />
                      {t("lumen.openSettings")}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {(chat.messages.length > 0 || streaming) && (
            <Transcript key={chat.messages[0]?.sessionId} ctx={props} chat={chat} />
          )}
        </div>

        <div className="min-h-0 flex flex-col p-3">
          <ContentHeight startClosed>
            {chat.error && (
              <div role="alert" className="flex items-center gap-1.5 text-[12px] text-(--danger) pb-2.5">
                <span className="flex-1">{chat.error}</span>
                <button type="button" aria-label={t("lumen.openSettings")} onClick={onOpenSettings}>
                  <SlidersHorizontal strokeWidth={1.5} className="size-3.5" />
                </button>
                <button type="button" aria-label={t("lumen.dismiss")} onClick={chat.clear}>
                  <X strokeWidth={1.5} className="size-3.5" />
                </button>
              </div>
            )}
            {chat.index && (
              <div role="status" className="text-center text-[11.5px] text-(--ink-muted) pb-2.5">
                {t(`lumen.${chat.index}`)}
              </div>
            )}
          </ContentHeight>
          {/* Animate only the local horizontal selection. The whole strip
                travels with the composer as attachments and lines change. */}
          <div className="relative flex shrink-0 items-center justify-center mb-2.5">
            <div className="relative isolate grid grid-cols-2 w-[210px] max-w-[calc(100%-60px)] overflow-hidden p-0.5 rounded-full bg-(--accent-soft) border border-(--card-border)">
              <motion.span
                aria-hidden
                initial={false}
                animate={{ x: scope === "page" ? "0%" : "100%" }}
                transition={prefersReduced ? { duration: 0 } : selectionSpring}
                className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full pointer-events-none bg-white shadow-(--shadow-active-pill)"
              />
              {(["page", "global"] as const).map((option) => {
                const active = scope === option;
                return (
                  <PetalTooltip
                    key={option}
                    label={t(option === "global" ? "lumen.all" : "lumen.current")}
                    side="top"
                  >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => chat.changeScope(option)}
                      aria-pressed={active}
                      className={`relative w-full whitespace-nowrap py-1 rounded-full text-[12px] font-medium transition-colors duration-150 ${
                        active ? "text-(--ink-primary)" : "text-(--ink-secondary) hover:text-(--ink-primary)"
                      }`}
                    >
                      <span className="relative z-10">
                        {option === "page" ? t("lumen.scopePage") : t("lumen.scopeGlobal")}
                      </span>
                    </button>
                  </PetalTooltip>
                );
              })}
            </div>
            <AnimatePresence initial={false}>
              {expandable && (
                <motion.div {...popoverMotion(prefersReduced, 2)} className="absolute right-1 flex">
                  <PetalTooltip label={t(expanded ? "lumen.collapseInput" : "lumen.expandInput")} side="top">
                    <button
                      type="button"
                      aria-label={t(expanded ? "lumen.collapseInput" : "lumen.expandInput")}
                      aria-expanded={expanded}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setExpanded(!expanded);
                        resume();
                      }}
                      className="grid size-6 place-items-center rounded-full text-(--ink-secondary) hover:bg-(--accent-soft) hover:text-(--accent)"
                    >
                      {expanded ? (
                        <Minimize2 size={14} strokeWidth={1.5} />
                      ) : (
                        <Maximize2 size={14} strokeWidth={1.5} />
                      )}
                    </button>
                  </PetalTooltip>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Unified Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void chat.send();
            }}
            className="petal-field rounded-[15px] p-2.5 min-h-0 flex flex-col"
          >
            <ContentHeight startClosed>
              <DraftActions chat={chat} resume={resume} />
              {chat.web && (
                <p role="status" className="mb-1.5 text-[11.5px] text-(--accent-hover)">
                  {t("lumen.webNotice")}
                </p>
              )}
              {chat.files.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-1 petal-scroll max-h-14">
                  {chat.files.map((file, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-label={t("lumen.removeFile") + " " + file.name}
                      disabled={chat.composerLocked}
                      onClick={() => chat.remove(i)}
                      className="flex items-center gap-1 bg-(--accent-soft) text-(--accent-hover) max-w-full text-[11.5px] px-2 h-[26px] rounded-[9px]"
                    >
                      <span className="truncate">{file.name}</span>
                      {!chat.queued && <X className="size-3 shrink-0" strokeWidth={1.5} />}
                    </button>
                  ))}
                </div>
              )}
            </ContentHeight>
            <div
              className="relative min-h-[42px] overflow-clip transition-[height] duration-200 ease-out motion-reduce:transition-none text-[13px] leading-[21px]"
              style={{ height }}
            >
              <div
                aria-hidden
                ref={mirror}
                data-draft={draft + "\u200b"}
                className="absolute invisible pointer-events-none inset-x-0 top-0 whitespace-pre-wrap [overflow-wrap:break-word] before:content-[attr(data-draft)]"
              />
              <textarea
                ref={editor}
                maxLength={16000}
                readOnly={chat.composerLocked}
                onPaste={(e) => {
                  if (!e.clipboardData.files.length) return;
                  e.preventDefault();
                  void chat.attach(Array.from(e.clipboardData.files));
                }}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Escape" && expanded) {
                    e.preventDefault();
                    setExpanded(false);
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!e.repeat && !chat.composerLocked) e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={t("lumen.inputPlaceholder")}
                className="petal-scroll block w-full h-full resize-none bg-transparent text-(--ink-primary) placeholder:text-(--ink-muted) outline-none"
              />
            </div>

            <div className="flex shrink-0 items-center justify-between pt-1.5 gap-2">
              {/* Morphing Inline Chat Model Switcher */}
              <div {...models.rootProps} className="relative min-w-0 [&>span]:max-w-full">
                <PetalTooltip label={t("lumen.switchModel")} side="top">
                  <button
                    type="button"
                    {...models.triggerProps}
                    disabled={busy}
                    className="h-6 px-2.5 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] border border-[#EFE3E6] flex items-center gap-1 text-[11px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) transition-colors max-w-full"
                  >
                    <ModelLabel name={activeModel?.displayName ?? t("lumen.noModels")} />
                    <ChevronDown
                      aria-hidden
                      className="size-3 text-(--ink-muted) shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none"
                      style={{ transform: models.open ? "rotate(180deg)" : "rotate(0deg)" }}
                      strokeWidth={1.7}
                    />
                  </button>
                </PetalTooltip>

                <AnimatePresence>
                  {models.open && (
                    <motion.div
                      {...popoverMotion(prefersReduced, 3)}
                      style={{ transformOrigin: "bottom left" }}
                      className="absolute left-0 bottom-8 w-[245px] rounded-[14px] petal-popover p-1.5 z-40"
                    >
                      <div {...models.listProps} className="relative max-h-48 petal-scroll space-y-0.5">
                        {chatModels.map((model) => {
                          const selected = model.id === activeModel?.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              {...models.itemProps}
                              onClick={() => {
                                onSelectChatModel(model.id);
                                models.dismiss();
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-left text-(--ink-primary) transition-colors focus:bg-[#FCE8EE]/75"
                            >
                              <div className="min-w-0">
                                <div className="text-[12px] font-medium truncate">{model.displayName}</div>
                                <div className="petal-model-id truncate">{model.modelId}</div>
                              </div>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-[#D96B88] shrink-0" strokeWidth={2} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <PetalTooltip label={t("lumen.webHint")} side="top">
                  <button
                    type="button"
                    aria-label={t("lumen.web")}
                    aria-pressed={chat.web}
                    disabled={chat.composerLocked}
                    onClick={chat.toggleWeb}
                    className="size-6 rounded-full grid place-items-center text-(--ink-secondary) hover:bg-(--accent-soft) aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent)"
                  >
                    <Globe2 className="size-3.5" strokeWidth={1.5} />
                  </button>
                </PetalTooltip>
                <WorkspaceFiles chat={chat} ctx={props} />
                <input
                  ref={picker}
                  className="sr-only pointer-events-none"
                  tabIndex={-1}
                  aria-hidden
                  type="file"
                  multiple
                  accept={acceptedAttachments}
                  disabled={chat.composerLocked}
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    void chat.attach(files);
                    resume();
                  }}
                />
                <PetalTooltip label={t("lumen.attach")} side="top">
                  <button
                    type="button"
                    aria-label={t("lumen.attach")}
                    disabled={chat.composerLocked}
                    onClick={() => {
                      if (isTauriRuntime() && detectHostPlatform() === "windows") {
                        void chat.attach("windowsPicker").then(resume);
                        return;
                      }
                      const input = picker.current;
                      if (!input) return;
                      // Use the native picker synchronously in Chromium/WebView2.
                      // WebKit exposes showPicker but can immediately cancel it.
                      try {
                        if ("chrome" in window && typeof input.showPicker === "function") input.showPicker();
                        else input.click();
                      } catch {
                        chat.pickerFailed();
                      }
                    }}
                    className="w-6 h-6 rounded-full hover:bg-[#FBF1F3] flex items-center justify-center text-(--ink-secondary) hover:text-(--ink-primary) transition-colors"
                  >
                    <Paperclip className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                </PetalTooltip>
                {streaming && !!draft.trim() && !chat.queued && (
                  <PetalTooltip label={t("lumen.queueMessage")} shortcut="Enter" side="top">
                    <button
                      type="submit"
                      aria-label={t("lumen.queueMessage")}
                      disabled={chat.composerLocked}
                      className="h-6 px-2 rounded-full bg-(--accent-soft) hover:bg-[#FCE8EE] text-[11.5px] font-medium text-(--accent-hover)"
                    >
                      {t("lumen.queue")}
                    </button>
                  </PetalTooltip>
                )}
                {streaming ? (
                  <PetalTooltip key="stop" label={t("lumen.stop")} side="top">
                    <button
                      type="button"
                      aria-label={t("lumen.stop")}
                      onClick={(event) => {
                        // The stream can settle before the browser finishes this click.
                        // Never let Stop submit the follow-up left in the composer.
                        event.preventDefault();
                        chat.stop();
                      }}
                      className="size-6 grid place-items-center rounded-full bg-(--accent) text-white"
                    >
                      <Square className="size-2.5" fill="currentColor" strokeWidth={1.5} />
                    </button>
                  </PetalTooltip>
                ) : (
                  <PetalTooltip key="send" label={t("lumen.send")} side="top">
                    <button
                      type="submit"
                      aria-label={t("lumen.send")}
                      disabled={busy || !draft.trim()}
                      className="w-6 h-6 rounded-full bg-(--accent) hover:bg-(--accent-hover) disabled:opacity-35 text-white flex items-center justify-center transition-colors"
                    >
                      <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                  </PetalTooltip>
                )}
              </div>
            </div>
          </form>
        </div>
      </section>
    </motion.div>
  );
}

function DraftActions({ chat, resume }: { chat: ReturnType<typeof useLumen>; resume: () => void }) {
  const { t } = useI18n();
  const { alternate, queued, paused } = chat;
  if (!queued && !alternate && !paused) return null;
  const label = t(
    alternate?.resume
      ? "lumen.resumeDraft"
      : alternate?.reason === "stopped"
        ? "lumen.editStopped"
        : "lumen.editFailed",
  );
  const remove = t(queued ? "lumen.removeQueued" : "lumen.dismiss");
  const icon = "grid place-items-center size-6 rounded-full hover:bg-white hover:text-(--accent)";
  return (
    <div className="mb-1.5 flex items-center gap-1 px-1 py-0.5 bg-(--accent-soft) text-[11.5px] text-(--ink-secondary) rounded-[10px]">
      {(queued || paused) && (
        <span role="status" className="ml-1 flex items-center gap-1">
          {queued && <Clock3 className="size-3" strokeWidth={1.5} />}
          {t(queued ? "lumen.queued" : "lumen.paused")}
        </span>
      )}
      {queued && (
        <div className="ml-auto flex items-center">
          <PetalTooltip label={t("lumen.editQueued")} side="top">
            <button
              type="button"
              className={icon}
              aria-label={t("lumen.editQueued")}
              onClick={() => {
                chat.editQueued();
                resume();
              }}
            >
              <Pencil className="size-3" strokeWidth={1.5} />
            </button>
          </PetalTooltip>
        </div>
      )}
      {alternate && (
        <button
          type="button"
          className="flex items-center gap-1.5 px-1.5 min-w-0 text-(--accent-hover) hover:underline"
          disabled={chat.composerLocked}
          onClick={() => {
            chat.swapDraft();
            resume();
          }}
        >
          <Pencil className="size-3 shrink-0" strokeWidth={1.5} />
          <span className="truncate">{label}</span>
        </button>
      )}
      <div className={queued ? "flex" : "ml-auto flex"}>
        <PetalTooltip label={remove} side="top">
          <button
            type="button"
            aria-label={remove}
            className={icon}
            onClick={() => {
              if (queued) chat.removeQueued();
              else if (alternate) chat.dismissDraft();
              else chat.editQueued();
              resume();
            }}
          >
            <X className="size-3.5" strokeWidth={1.5} />
          </button>
        </PetalTooltip>
      </div>
    </div>
  );
}
