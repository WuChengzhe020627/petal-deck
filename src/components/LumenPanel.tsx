import { useEffect, useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  Globe2,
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
import { useLumen, type LumenContext } from "@/hooks/useLumen";
import { acceptedFiles } from "@/lib/storage";
import { RecentChats, Transcript, WorkspaceFiles } from "./LumenConversation";
import { LumenMark } from "./LumenMark";
import { PetalTooltip } from "./ui/PetalTooltip";

interface LumenPanelProps extends LumenContext {
  onUnfinished: (unfinished: boolean) => void;
  onWidthChange: (nextWidth: number) => void;
  onWidthCommit: (finalWidth: number) => void;
  onSelectChatModel: (id: string) => void;
  onOpenSettings: () => void;
}

export function LumenPanel(props: LumenPanelProps) {
  const { config, onWidthChange, onWidthCommit, onSelectChatModel, onOpenSettings } = props;
  const { aiPanelCollapsed: collapsed, aiPanelWidth: width, chatModels, activeChatModelId } = config;
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const chat = useLumen(props);
  const { scope, draft, setDraft, busy } = chat;
  const unfinished = busy || !!draft.trim() || chat.files.length > 0 || !!chat.alternate;
  const { onUnfinished } = props;
  useLayoutEffect(() => onUnfinished(unfinished), [onUnfinished, unfinished]);
  const picker = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const resume = () => requestAnimationFrame(() => editor.current?.focus());
  const streaming = chat.stream !== undefined;
  const models = useButtonMenu();
  const { startResize, resizing } = useRailResize({
    side: "right",
    width,
    collapsed,
    onWidthChange,
    onWidthCommit,
  });

  const activeModel = chatModels.find((m) => m.id === activeChatModelId) ?? chatModels[0];

  const { setOpen } = models;
  useEffect(() => {
    if (collapsed) setOpen(false);
  }, [collapsed, setOpen]);

  return (
    <motion.div
      initial={false}
      animate={{
        width: collapsed ? 0 : width + 8,
        opacity: collapsed ? 0 : 1,
      }}
      transition={resizing || prefersReduced ? { duration: 0 } : railTransition}
      inert={collapsed}
      className="h-full shrink-0 overflow-clip flex items-stretch"
      aria-hidden={collapsed}
    >
      {/* 8px concentric gap drag handle between Main Canvas and Lumen Island */}
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        className="w-[8px] shrink-0 cursor-col-resize flex items-center justify-center group"
      >
        <div className="w-[2px] h-10 rounded-full bg-transparent group-hover:bg-[#D96B88]/45 transition-colors" />
      </div>

      {/* Right Floating Frosted White Island */}
      <section
        style={{ width }}
        aria-label={t("lumen.title")}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void chat.attach(Array.from(event.dataTransfer.files));
        }}
        className="h-full shrink-0 rounded-[20px] petal-island flex flex-col justify-between overflow-hidden"
      >
        {/* Top Conversation Strip */}
        <div className="shrink-0">
          <div className="h-11 px-3.5 flex items-center justify-between">
            <RecentChats key={String(collapsed)} chat={chat} />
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
          <div className="petal-divider mx-4" />
        </div>

        <div className="relative min-h-0 flex-1">
          <AnimatePresence initial={false}>
            {!chat.messages.length && !streaming && (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.22 }}
                className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center select-none"
              >
                <LumenMark className="w-14 h-14 mb-2.5" />
                <div className="font-display text-[23px] font-medium leading-7 text-(--ink-primary)">
                  {t("lumen.shellTitle")}
                </div>
                <p
                  key={activeModel?.id}
                  className="petal-reveal mt-1.5 text-[13px] text-(--ink-secondary) leading-relaxed max-w-[244px] text-balance [overflow-wrap:anywhere]"
                >
                  {config.openrouterApiKey.trim() && activeModel
                    ? t("lumen.shellReady", { model: activeModel.displayName })
                    : t("lumen.shellStatus")}
                </p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="mt-4 h-7 px-3.5 rounded-full bg-(--card-tint-rose) hover:bg-(--accent-soft) text-[12px] font-medium text-(--ink-primary) border border-(--card-border) flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="size-3 text-(--accent)" strokeWidth={1.5} />
                  {t("lumen.openSettings")}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          {(chat.messages.length > 0 || streaming) && (
            <Transcript key={chat.current?.id} ctx={props} chat={chat} />
          )}
        </div>

        {/* Bottom Inset Divider + Segmented Scope + Input Bar */}
        <div className="shrink-0">
          <div className="petal-divider mx-4" />
          <div className="p-3 space-y-2.5">
            {chat.error && (
              <div role="alert" className="flex items-center gap-1.5 text-[12px] text-(--danger)">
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
              <div role="status" className="text-center text-[11.5px] text-(--ink-muted)">
                {t(`lumen.${chat.index}`)}
              </div>
            )}
            {/* Spring Segmented Control */}
            <div className="flex items-center justify-center">
              <div className="relative isolate inline-flex items-center overflow-hidden p-0.5 rounded-full bg-(--accent-soft) border border-(--card-border)">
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
                        className={`relative px-4 py-1 rounded-full text-[12px] font-medium transition-colors duration-150 ${
                          active
                            ? "text-(--ink-primary)"
                            : "text-(--ink-secondary) hover:text-(--ink-primary)"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="lumen-scope-pill"
                            transition={prefersReduced ? { duration: 0 } : selectionSpring}
                            style={{ borderRadius: 999 }}
                            className="absolute inset-0 pointer-events-none bg-white shadow-(--shadow-active-pill)"
                          />
                        )}
                        <span className="relative z-10">
                          {option === "page" ? t("lumen.scopePage") : t("lumen.scopeGlobal")}
                        </span>
                      </button>
                    </PetalTooltip>
                  );
                })}
              </div>
            </div>

            {/* Unified Input Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void chat.send();
              }}
              className="petal-field rounded-[15px] p-2.5"
            >
              <DraftActions chat={chat} resume={resume} />
              {chat.web && (
                <p role="status" className="mb-1.5 text-[11.5px] text-(--accent-hover)">
                  {t("lumen.webNotice")}
                </p>
              )}
              {chat.files.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-1 petal-scroll max-h-16">
                  {chat.files.map((file, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-label={t("lumen.removeFile") + " " + file.name}
                      disabled={chat.composerLocked}
                      onClick={() => chat.remove(i)}
                      className="flex items-center gap-1 bg-(--accent-soft) text-(--accent-hover) max-w-full text-[11.5px] px-2 py-1 rounded-[9px]"
                    >
                      <span className="truncate">{file.name}</span>
                      {!chat.queued && <X className="size-3 shrink-0" strokeWidth={1.5} />}
                    </button>
                  ))}
                </div>
              )}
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
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!e.repeat && !chat.composerLocked) e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={t("lumen.inputPlaceholder")}
                className="petal-scroll w-full resize-none bg-transparent text-[13px] text-(--ink-primary) placeholder:text-(--ink-muted) outline-none leading-relaxed"
              />

              <div className="flex items-center justify-between pt-1.5 gap-2">
                {/* Morphing Inline Chat Model Switcher */}
                <div {...models.rootProps} className="relative min-w-0">
                  <PetalTooltip label={t("lumen.switchModel")} side="top">
                    <button
                      type="button"
                      {...models.triggerProps}
                      disabled={busy}
                      className="h-6 px-2.5 rounded-full bg-[#FBF1F3] hover:bg-[#FCE8EE] border border-[#EFE3E6] flex items-center gap-1 text-[11px] font-medium text-(--ink-secondary) hover:text-(--ink-primary) transition-colors max-w-full"
                    >
                      <span key={activeModel?.id} className="petal-reveal truncate">
                        {activeModel?.displayName ?? t("lumen.noModels")}
                      </span>
                      <ChevronDown className="w-3 h-3 text-(--ink-muted) shrink-0" strokeWidth={1.7} />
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
                    className="hidden"
                    type="file"
                    multiple
                    accept={acceptedFiles}
                    onChange={(event) => {
                      void chat.attach(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                  <PetalTooltip label={t("lumen.attach")} side="top">
                    <button
                      type="button"
                      aria-label={t("lumen.attach")}
                      disabled={chat.composerLocked}
                      onClick={() => picker.current?.click()}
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
